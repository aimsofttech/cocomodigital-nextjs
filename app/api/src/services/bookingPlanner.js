'use strict';

/**
 * Who actually takes a call on a studio date — the scheduled host, or the
 * default host (the founder) as a fallback.
 *
 *   1. The host the admin's day-wise schedule names for the date
 *      (services/bookingRoster.js: specific date → month → weekday →
 *      everyday host → founder).
 *   2. If that host has no free slot left that day — the date is closed or
 *      blocked in their own availability, or every slot is booked or past —
 *      and they are not the founder, the founder takes the day, provided he
 *      has a free slot.
 *   3. Otherwise the scheduled host stays on the date, which then has nothing
 *      bookable.
 *
 * Each host's availability and bookings are their own: one host's blocked
 * date or booked slot never affects another's. Nothing here writes to the
 * database. The availability feed, the booking gate and the WhatsApp intake
 * all use this, so the calendar, the slots and the booking agree.
 */

const Meeting = require('../models/Meeting');
const { getAvailabilityConfig, slotsForViewerDate } = require('../utils/bookingWindow');
const { getDefaultHost, availabilityKeyFor, hostSlotKey } = require('./bookingHosts');
const { buildResolver, ROSTER_TIMEZONE, studioDateOf } = require('./bookingRoster');

const DAY_MS = 86_400_000;
const isDateStr = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const dateMs = (dateStr) => Date.parse(`${dateStr}T00:00:00Z`);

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
    if (!configs.has(key)) configs.set(key, await getAvailabilityConfig(key));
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

  const decided = new Map();
  /**
   * The host taking calls on a studio date.
   * @returns {Promise<{host: object, scheduled: object, source: string, fallback: boolean}>}
   */
  const hostFor = async (date) => {
    if (decided.has(date)) return decided.get(date);
    const { host: scheduled, source } = resolve(date);
    let result = { host: scheduled, scheduled, source, fallback: false };
    if (!scheduled.isDefault && !(await hasFree(scheduled, date)) && (await hasFree(defaultHost, date))) {
      result = { host: defaultHost, scheduled, source, fallback: true };
    }
    decided.set(date, result);
    return result;
  };

  /**
   * The bookable slots on a viewer-zone date, from the host taking that day.
   * A slot is kept only if its own studio date is taken by the same host
   * (for a visitor far from the studio, one of their days spans two studio
   * days), so every slot returned can be booked with the host returned.
   */
  const viewerDay = async (viewerDate, viewerTz) => {
    const { host } = await hostFor(viewerDate);
    const config = await configOf(host);
    const { slots: all } = slotsForViewerDate(config, viewerDate, viewerTz, { includePast: true, now });
    const mine = [];
    for (const s of all) {
      if (String((await hostFor(studioDateOf(s.startUtc))).host._id) === String(host._id)) mine.push(s);
    }
    const cutoff = now + config.minNoticeMinutes * 60_000;
    return {
      host,
      config,
      configured: mine.length,
      slots: mine
        .filter((s) => Date.parse(s.startUtc) > cutoff)
        .map((s) => ({ ...s, booked: isBooked(host, s.startUtc) })),
    };
  };

  return { hostFor, viewerDay, slotsOf, configOf };
};

/** The host taking a booking at `instant` (see the header). */
const hostTakingAt = async (instant, now = Date.now()) => {
  const date = studioDateOf(instant);
  const planner = await buildPlanner({ fromDate: date, now });
  return (await planner.hostFor(date)).host;
};

module.exports = { buildPlanner, hostTakingAt };
