'use strict';

/**
 * Who takes a call: per 15-minute slot, and per studio date.
 *
 * The slot's ASSIGNED host comes from the admin's Booking Hosts schedule
 * (services/bookingRoster.js), first match wins:
 *   time-slot rule (that date → that weekday → every day) → specific date →
 *   month → weekday → the everyday host (Bookable switch on) → the founder
 *   (the default host).
 *
 * A host is AVAILABLE at a time when all of these hold:
 *   • the time is open in their own Booking Availability (weekly hours, past
 *     their minimum notice),
 *   • they are not blocked then in Block Host (Host Unavailability: a whole
 *     date, a time range or a single slot on a date, or a weekday every week —
 *     only the blocked times, never more), and
 *   • they are not already booked then.
 *
 * Who takes the slot: the assigned host when available; otherwise the first
 * available host in the admin's SORT ORDER (lowest first, then the first
 * added), across every booking host, whether or not their Everyday Bookable
 * switch is on. A time no host is available for is not offered: when every
 * host who has it open is booked it is shown as booked; when nobody has it
 * open (hours, notice or blocks) it is left out. A date with no time left is
 * greyed out.
 *
 * The day host (`hostFor`): the date's scheduled host, or — when they have no
 * free time that day — the first host in sort order who has. The admin's
 * schedule preview shows this. The booking page's host card shows
 * `viewerDay(...).host` until a slot is picked, then that slot's own host.
 *
 * Each host's availability, blocks and bookings are their own. Nothing here
 * writes to the database. The availability feed, the booking gate
 * (services/leadIntake.js) and the WhatsApp intake all use this, so the
 * calendar, the slots and the booking agree.
 */

const Meeting = require('../models/Meeting');
const BookingHost = require('../models/BookingHost');
const HostUnavailability = require('../models/HostUnavailability');
const {
  getBookingRules, slotsForViewerDate, enabledSlotsOn,
} = require('../utils/bookingWindow');
const { wallClockFormatter } = require('../utils/timezone');
const { getDefaultHost, availabilityKeyFor, hostSlotKey } = require('./bookingHosts');
const { buildResolver, ROSTER_TIMEZONE, studioDateOf } = require('./bookingRoster');

const DAY_MS = 86_400_000;
const isDateStr = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const dateMs = (dateStr) => Date.parse(`${dateStr}T00:00:00Z`);
const shiftDate = (dateStr, n) => new Date(dateMs(dateStr) + n * DAY_MS).toISOString().slice(0, 10);
const sameHost = (a, b) => String(a?._id) === String(b?._id);
/* The admin's sort order: lowest sortOrder first, then the first added. */
const byDisplayOrder = (a, b) => {
  const so = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
  if (so) return so;
  const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (ca !== cb) return ca - cb;
  return String(a._id) < String(b._id) ? -1 : String(a._id) > String(b._id) ? 1 : 0;
};
/* The list, each host once, in the order given. */
const uniqueHosts = (list) => {
  const out = [];
  for (const h of list) if (h && !out.some((x) => sameHost(x, h))) out.push(h);
  return out;
};

/**
 * Build a planner for studio dates in [fromDate, toDate] (inclusive). Loads
 * the schedule, hosts and the booked slots in that window once, so asking
 * about every date of a month stays cheap.
 *
 * @param {{fromDate: string, toDate?: string, now?: number}} opts
 */
const buildPlanner = async ({ fromDate, toDate = fromDate, now = Date.now() }) => {
  const resolve = await buildResolver();
  const defaultHost = await getDefaultHost();
  // Every booking host, in sort order: who is tried after the assigned host.
  const allHosts = (await BookingHost.find({}).lean()).sort(byDisplayOrder);

  const configs = new Map();
  const configOf = async (host) => {
    const key = availabilityKeyFor(host);
    // A host's Booking Availability (weekly days, slots, notice); Block Host is not applied.
    if (!configs.has(key)) configs.set(key, await getBookingRules(key));
    return configs.get(key);
  };

  // Every live reservation in the window (±2 days for zone spill-over).
  const from = new Date((isDateStr(fromDate) ? dateMs(fromDate) : now) - 2 * DAY_MS);
  const to = new Date((isDateStr(toDate) ? dateMs(toDate) : now) + 3 * DAY_MS);
  const taken = new Set((await Meeting.find({
    meeting_start_utc: { $gte: from, $lt: to },
    status: { $in: ['pending', 'confirmed'] },
  }).select('slot_key -_id').lean()).map((m) => m.slot_key).filter(Boolean));

  const isBooked = (host, startUtc) => taken.has(hostSlotKey(host, startUtc));

  /* Block Host entries in the window (weekly ones always), per host. */
  const windowFrom = from.toISOString().slice(0, 10);
  const windowTo = to.toISOString().slice(0, 10);
  const blocksByHost = new Map();
  for (const b of await HostUnavailability.find({
    $or: [{ kind: 'weekly' }, { kind: 'date', date: { $gte: windowFrom, $lte: windowTo } }],
  }).lean()) {
    const k = String(b.hostId);
    if (!blocksByHost.has(k)) blocksByHost.set(k, []);
    blocksByHost.get(k).push(b);
  }


  /** `host`'s slots on studio date `date`, each flagged booked, with past/notice ones dropped. */
  const slotsOf = async (host, date) => {
    const config = await configOf(host);
    const cutoff = now + config.minNoticeMinutes * 60_000;
    const { slots } = slotsForViewerDate(config, date, ROSTER_TIMEZONE, { includePast: true, now });
    const upcoming = [];
    for (const s of slots) {
      if (!(Date.parse(s.startUtc) > cutoff)) continue;
      if (await isBlockedAt(host, s.startUtc)) continue;
      upcoming.push({ ...s, booked: isBooked(host, s.startUtc) });
    }
    return { configured: slots.length, upcoming };
  };

  const hasFree = async (host, date) => (await slotsOf(host, date)).upcoming.some((s) => !s.booked);

  /* Is `host` open at `startUtc` by their own Booking Availability: weekly
     hours and notice? Bookings are checked separately. The
     open times of each (host, date) are worked out once. */
  const openTimes = new Map();
  const formatters = new Map();
  const wallIn = (tz, ms) => {
    if (!formatters.has(tz)) formatters.set(tz, wallClockFormatter(tz));
    return formatters.get(tz)(new Date(ms));
  };
  /* Is `host` blocked at `startUtc` in Block Host? Block times are in the
     host's own schedule timezone; `end` is exclusive. */
  const isBlockedAt = async (host, startUtc) => {
    const blocks = blocksByHost.get(String(host._id));
    if (!blocks?.length) return false;
    const config = await configOf(host);
    const wall = wallIn(config.timezone, Date.parse(startUtc));
    const weekday = new Date(`${wall.date}T12:00:00Z`).getUTCDay();
    return blocks.some((b) => (b.kind === 'date' ? b.date === wall.date : b.weekday === weekday)
      && b.start <= wall.time && wall.time < b.end);
  };

  const isOpenAt = async (host, startUtc) => {
    const config = await configOf(host);
    const ms = Date.parse(startUtc);
    if (!(ms > now + config.minNoticeMinutes * 60_000)) return false;
    const wall = wallIn(config.timezone, ms);
    const key = `${availabilityKeyFor(host)}@${wall.date}`;
    if (!openTimes.has(key)) openTimes.set(key, new Set(enabledSlotsOn(config, wall.date)));
    if (!openTimes.get(key).has(wall.time)) return false;
    return !(await isBlockedAt(host, startUtc));
  };

  const pools = new Map();
  /** Every host who may take some time on studio date `date`: the time-rule
      hosts, the day host, then every host in sort order. */
  const candidatesFor = (date) => {
    if (!pools.has(date)) {
      const { host: scheduled } = resolve(date);
      pools.set(date, uniqueHosts([
        ...resolve.timeRulesOn(date).map((r) => r.host), scheduled, ...allHosts, defaultHost,
      ]));
    }
    return pools.get(date);
  };

  /**
   * Who may take the time `startUtc`, in the order they are tried: the
   * assigned host, then every host in sort order (see the header).
   * @returns {{assigned: object, source: string, order: object[]}}
   */
  const candidatesAt = (startUtc) => {
    const wall = wallIn(ROSTER_TIMEZONE, Date.parse(startUtc));
    const assigned = resolve.at(wall.date, wall.time);
    return {
      assigned: assigned.host,
      source: assigned.source,
      order: uniqueHosts([assigned.host, ...allHosts, defaultHost]),
    };
  };

  const decided = new Map();
  /**
   * The day host: the scheduled host, or — when the scheduled host has no
   * free time that day (hours, blocks, bookings) — the first host in sort
   * order who has. Used by the admin's schedule preview.
   * @returns {Promise<{host: object, scheduled: object, everyday: object, source: string, fallback: boolean}>}
   */
  const hostFor = async (date) => {
    if (decided.has(date)) return decided.get(date);
    const { host: scheduled, source, everyday } = resolve(date);
    let result = { host: scheduled, scheduled, everyday, source, fallback: false };
    if (!(await hasFree(scheduled, date))) {
      for (const h of allHosts) {
        if (!sameHost(h, scheduled) && (await hasFree(h, date))) {
          result = { host: h, scheduled, everyday, source, fallback: true };
          break;
        }
      }
    }
    decided.set(date, result);
    return result;
  };

  /**
   * The slots on a viewer-zone date. A time is listed when any host who may
   * take it (candidatesAt) has it open; for a visitor far from the studio,
   * one of their days spans two studio days. It is `booked` when every such
   * host is booked then. `slot.hostId` is who takes it: the assigned host
   * when available, else the first available host in sort order.
   *
   * `host` is who the card shows before a slot is picked: the date's day
   * host when they take any free slot that day, else the lowest host in sort
   * order who takes one, else the day host (hostFor).
   */
  const viewerDay = async (viewerDate, viewerTz) => {
    const hosts = uniqueHosts([shiftDate(viewerDate, -1), viewerDate, shiftDate(viewerDate, 1)]
      .flatMap((d) => candidatesFor(d)));

    const byKey = new Map();
    for (const h of hosts) {
      const config = await configOf(h);
      const { slots } = slotsForViewerDate(config, viewerDate, viewerTz, { includePast: true, now });
      for (const s of slots) {
        if (!byKey.has(s.slotKey)) byKey.set(s.slotKey, { slot: s, hosts: [] });
        byKey.get(s.slotKey).hosts.push(h);
      }
    }

    const all = [...byKey.values()].sort((a, b) => Date.parse(a.slot.startUtc) - Date.parse(b.slot.startUtc));
    const slots = [];
    let configured = 0;
    for (const { slot, hosts: offering } of all) {
      const { order } = candidatesAt(slot.startUtc);
      const eligible = order.filter((h) => offering.some((x) => sameHost(x, h)));
      if (!eligible.length) continue;
      configured += 1;
      const open = [];
      for (const h of eligible) if (await isOpenAt(h, slot.startUtc)) open.push(h);
      if (!open.length) continue; // past, or inside everyone's notice
      const cover = open.find((h) => !isBooked(h, slot.startUtc));
      slots.push({ ...slot, booked: !cover, hostId: cover ? String(cover._id) : null, host: cover || null });
    }

    const { host: scheduled } = resolve(viewerDate);
    const free = slots.filter((x) => !x.booked);
    // The day's host when they take a free slot; else the lowest in sort order who does.
    const featured = free.some((x) => sameHost(x.host, scheduled))
      ? scheduled
      : allHosts.find((h) => free.some((x) => sameHost(x.host, h)))
        || (free.length ? free[0].host : (await hostFor(viewerDate)).host);
    return {
      host: featured,
      config: await configOf(featured),
      configured,
      slots,
    };
  };

  /** Does any host have a free slot on studio date `date`? */
  const dateHasFree = async (date) =>
    (await viewerDay(date, ROSTER_TIMEZONE)).slots.some((x) => !x.booked);

  /** Who the booking page's host card shows for a studio date (see viewerDay). */
  const featuredFor = async (date) => (await viewerDay(date, ROSTER_TIMEZONE)).host;

  return {
    hostFor, featuredFor, viewerDay, candidatesFor, candidatesAt, dateHasFree, isBlockedAt,
  };
};

/**
 * The hosts to try for a booking at `instant`, in order: the assigned host
 * first, then every host in sort order (see the header). `isBlocked(host)`
 * says whether a host is blocked at that instant in Block Host.
 * @returns {Promise<{candidates: object[], assigned: object, isBlocked: (host: object) => Promise<boolean>}>}
 */
const bookingCandidatesAt = async (instant, { now = Date.now() } = {}) => {
  const date = studioDateOf(instant);
  const planner = await buildPlanner({ fromDate: date, now });
  const iso = new Date(instant).toISOString();
  const { order, assigned } = planner.candidatesAt(iso);
  return { candidates: order, assigned, isBlocked: (host) => planner.isBlockedAt(host, iso) };
};

module.exports = { buildPlanner, bookingCandidatesAt };
