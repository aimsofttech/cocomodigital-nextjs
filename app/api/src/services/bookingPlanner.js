'use strict';

/**
 * Who takes a call: per 15-minute slot, and per studio date.
 *
 * The slot's ASSIGNED host comes from the admin's Booking Hosts schedule
 * (services/bookingRoster.js), first match wins:
 *   time-slot rule (that date → that weekday → every day) → specific date →
 *   month → weekday → the everyday host (Bookable switch on) → the founder
 *   (the default host).
 * So the founder is assigned only where nothing else is.
 *
 * Who actually takes the slot, in this order, the first who has the time
 * open in their own Booking Availability (weekly hours, past their minimum
 * notice) and is not already booked then:
 *   1. the assigned host,
 *   2. the date's day host (when a time rule named someone else),
 *   3. the everyday host,
 *   4. the founder.
 * Hosts 2–4 are cover, so a time the assigned host can't take is still
 * offered when someone else can. A time every one of them has open but is
 * booked for is shown as booked. A time none of them has open is left out.
 * Block Host (Host Unavailability) is NOT applied: it is an independent
 * module and never hides, disables or reassigns a time (see getBookingRules
 * in utils/bookingWindow.js).
 *
 * The day host (`hostFor`): the date's scheduled host, or the founder when
 * the scheduled host has no free slot that day. The admin's schedule preview
 * shows this. The booking page's host card shows `viewerDay(...).host` until a
 * slot is picked, then that slot's own host.
 *
 * Each host's availability and bookings are their own. Nothing here writes to
 * the database. The availability feed, the booking gate and the WhatsApp
 * intake all use this, so the calendar, the slots and the booking agree.
 */

const Meeting = require('../models/Meeting');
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


  /** `host`'s slots on studio date `date`, each flagged booked, with past/notice ones dropped. */
  const slotsOf = async (host, date) => {
    const config = await configOf(host);
    const cutoff = now + config.minNoticeMinutes * 60_000;
    const { slots } = slotsForViewerDate(config, date, ROSTER_TIMEZONE, { includePast: true, now });
    return {
      configured: slots.length,
      upcoming: slots
        .filter((s) => Date.parse(s.startUtc) > cutoff)
        .map((s) => ({ ...s, booked: isBooked(host, s.startUtc) })),
    };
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
  const isOpenAt = async (host, startUtc) => {
    const config = await configOf(host);
    const ms = Date.parse(startUtc);
    if (!(ms > now + config.minNoticeMinutes * 60_000)) return false;
    const wall = wallIn(config.timezone, ms);
    const key = `${availabilityKeyFor(host)}@${wall.date}`;
    if (!openTimes.has(key)) openTimes.set(key, new Set(enabledSlotsOn(config, wall.date)));
    return openTimes.get(key).has(wall.time);
  };

  const pools = new Map();
  /** Every host who may take some time on studio date `date`: the time-rule
      hosts, the day host, the everyday host and the founder. */
  const candidatesFor = (date) => {
    if (!pools.has(date)) {
      const { host: scheduled, everyday } = resolve(date);
      pools.set(date, uniqueHosts([
        ...resolve.timeRulesOn(date).map((r) => r.host), scheduled, everyday, defaultHost,
      ]));
    }
    return pools.get(date);
  };

  /**
   * Who may take the time `startUtc`, in the order they are tried: the
   * assigned host, then cover (see the header).
   * @returns {{assigned: object, source: string, order: object[]}}
   */
  const candidatesAt = (startUtc) => {
    const wall = wallIn(ROSTER_TIMEZONE, Date.parse(startUtc));
    const assigned = resolve.at(wall.date, wall.time);
    const { host: scheduled, everyday } = resolve(wall.date);
    return {
      assigned: assigned.host,
      source: assigned.source,
      order: uniqueHosts([assigned.host, scheduled, everyday, defaultHost]),
    };
  };

  const decided = new Map();
  /**
   * The day host: the scheduled host, or the founder when the scheduled host
   * has no free slot that day. Used by the admin's schedule preview.
   * @returns {Promise<{host: object, scheduled: object, everyday: object, source: string, fallback: boolean}>}
   */
  const hostFor = async (date) => {
    if (decided.has(date)) return decided.get(date);
    const { host: scheduled, source, everyday } = resolve(date);
    let result = { host: scheduled, scheduled, everyday, source, fallback: false };
    if (!scheduled.isDefault && !(await hasFree(scheduled, date)) && (await hasFree(defaultHost, date))) {
      result = { host: defaultHost, scheduled, everyday, source, fallback: true };
    }
    decided.set(date, result);
    return result;
  };

  /**
   * The slots on a viewer-zone date. A time is listed when any host who may
   * take it (candidatesAt) has it open; for a visitor far from the studio,
   * one of their days spans two studio days. It is `booked` when every such
   * host is booked then. `slot.hostId` is who takes it: the assigned host
   * when they can, else the first free cover.
   *
   * `host` is who the card shows before a slot is picked: the date's day
   * host when they take any free slot that day, else whoever takes the
   * first free slot, else the day host (hostFor).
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
    const featured = free.some((x) => sameHost(x.host, scheduled))
      ? scheduled
      : free.length ? free[0].host : (await hostFor(viewerDate)).host;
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
    hostFor, featuredFor, viewerDay, candidatesFor, candidatesAt, dateHasFree,
  };
};

/**
 * The hosts to try for a booking at `instant`, in order: the assigned host
 * first, then cover (see the header).
 * @returns {Promise<{candidates: object[], assigned: object}>}
 */
const bookingCandidatesAt = async (instant, { now = Date.now() } = {}) => {
  const date = studioDateOf(instant);
  const planner = await buildPlanner({ fromDate: date, now });
  const { order, assigned } = planner.candidatesAt(new Date(instant).toISOString());
  return { candidates: order, assigned };
};

module.exports = { buildPlanner, bookingCandidatesAt };
