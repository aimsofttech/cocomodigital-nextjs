'use strict';

/**
 * Who can take a call: per studio date, and per 15-minute slot.
 *
 * The date's eligible hosts (the "pool"):
 *   • the host the admin's day-wise schedule names for the date
 *     (services/bookingRoster.js: specific date → month → weekday →
 *     everyday host → founder),
 *   • the everyday host (the one with the Bookable switch on), and
 *   • the founder (the default host),
 *   each once, in the admin's DISPLAY ORDER (sortOrder, then creation).
 *
 * The slot: a time is offered when at least one host in its date's pool has
 * it open in their own schedule: their weekly hours (Booking Availability),
 * past their minimum notice. Block Host (Host Unavailability) is NOT applied:
 * it is an independent module and never hides, disables or reassigns a time
 * (see getBookingRules in utils/bookingWindow.js). A time is free when at
 * least one of those hosts is also not booked then. A booking goes to the
 * first free host in display order. A time every host has open but is booked
 * for is shown as booked. A time no host has open is left out. So a booking
 * with one host never hides or disables a time that another eligible host
 * can take.
 *
 * The day host (`hostFor`): the scheduled host, or the founder when the
 * scheduled host has no free slot that day. This is still what the admin's
 * schedule preview shows. The booking page's host card shows `featuredFor`,
 * the first host in display order with a free slot that day.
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

/** The admin's display order: sortOrder, then creation time, then id. */
const byDisplayOrder = (a, b) => {
  const so = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
  if (so) return so;
  const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (ca !== cb) return ca - cb;
  return String(a._id) < String(b._id) ? -1 : String(a._id) > String(b._id) ? 1 : 0;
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
  /** The date's eligible hosts, in display order (see the header). */
  const candidatesFor = (date) => {
    if (pools.has(date)) return pools.get(date);
    const { host: scheduled, everyday } = resolve(date);
    const list = [];
    for (const h of [scheduled, everyday, defaultHost]) {
      if (h && !list.some((x) => sameHost(x, h))) list.push(h);
    }
    list.sort(byDisplayOrder);
    pools.set(date, list);
    return list;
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

  /** Does any eligible host have a free slot on studio date `date`? */
  const dateHasFree = async (date) => {
    for (const h of candidatesFor(date)) {
      for (const s of (await slotsOf(h, date)).upcoming) {
        if (!s.booked) return true;
      }
    }
    return false;
  };

  /**
   * Who the booking page's host card shows for a studio date: the first host
   * in display order with a free slot that day. If nobody has one, the day
   * host.
   */
  const featuredFor = async (date) => {
    for (const h of candidatesFor(date)) {
      if (await hasFree(h, date)) return h;
    }
    return (await hostFor(date)).host;
  };

  /**
   * The slots on a viewer-zone date, combined across every eligible host.
   * A time is listed when any host eligible on its own studio date has it
   * open; for a visitor far from the studio, one of their days spans two
   * studio days. It is `booked` when every such host is booked then.
   * `slot.hostId` is who would take it. It is internal and never sent to
   * visitors.
   */
  const viewerDay = async (viewerDate, viewerTz) => {
    const hosts = [];
    for (const d of [shiftDate(viewerDate, -1), viewerDate, shiftDate(viewerDate, 1)]) {
      for (const h of candidatesFor(d)) if (!hosts.some((x) => sameHost(x, h))) hosts.push(h);
    }

    const byKey = new Map();
    for (const h of hosts) {
      const config = await configOf(h);
      const { slots } = slotsForViewerDate(config, viewerDate, viewerTz, { includePast: true, now });
      for (const s of slots) {
        if (!candidatesFor(studioDateOf(s.startUtc)).some((x) => sameHost(x, h))) continue;
        if (!byKey.has(s.slotKey)) byKey.set(s.slotKey, { slot: s, hosts: [] });
        byKey.get(s.slotKey).hosts.push(h);
      }
    }

    const all = [...byKey.values()].sort((a, b) => Date.parse(a.slot.startUtc) - Date.parse(b.slot.startUtc));
    const slots = [];
    for (const { slot, hosts: offering } of all) {
      const open = [];
      for (const h of offering) if (await isOpenAt(h, slot.startUtc)) open.push(h);
      if (!open.length) continue; // past, or inside everyone's notice
      open.sort(byDisplayOrder);
      const cover = open.find((h) => !isBooked(h, slot.startUtc));
      slots.push({ ...slot, booked: !cover, hostId: cover ? String(cover._id) : null });
    }

    const featured = await featuredFor(viewerDate);
    return {
      host: featured,
      config: await configOf(featured),
      configured: all.length,
      slots,
    };
  };

  return {
    hostFor, featuredFor, viewerDay, candidatesFor, dateHasFree,
  };
};

/**
 * The hosts to try for a booking at `instant`, in display order (see the
 * header).
 * @returns {Promise<{candidates: object[]}>}
 */
const bookingCandidatesAt = async (instant, { now = Date.now() } = {}) => {
  const date = studioDateOf(instant);
  const planner = await buildPlanner({ fromDate: date, now });
  return { candidates: planner.candidatesFor(date) };
};

module.exports = { buildPlanner, bookingCandidatesAt };
