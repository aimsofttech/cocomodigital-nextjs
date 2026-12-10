'use strict';

/**
 * Day-wise bookable hosts. See models/BookingRoster.js for the rules; this is
 * the one place they are applied, so the booking page, the availability feed
 * and the booking gate can never disagree about who is bookable on a date.
 */

const mongoose = require('mongoose');
const BookingRoster = require('../models/BookingRoster');
const BookingHost = require('../models/BookingHost');
const { getDefaultHost } = require('./bookingHosts');
const { wallClockInZone, IST_TIMEZONE } = require('../utils/timezone');

/* Roster dates are the studio's calendar dates. */
const ROSTER_TIMEZONE = IST_TIMEZONE;
const DISPLAY_ORDER = { sortOrder: 1, createdAt: 1, _id: 1 };

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
const isDate = (s) => {
  const m = DATE_RE.exec(String(s || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};
const isMonth = (s) => {
  const m = MONTH_RE.exec(String(s || ''));
  return !!m && +m[2] >= 1 && +m[2] <= 12;
};
const weekdayOfDate = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
const addDays = (dateStr, n) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** The studio calendar date ("YYYY-MM-DD") an instant falls on. */
const studioDateOf = (instant) => wallClockInZone(new Date(instant), ROSTER_TIMEZONE)?.date || null;

/** Today's studio date. */
const studioToday = (now = Date.now()) => studioDateOf(now);

const emptyRoster = () => ({ weekly: [], months: [], dates: [] });

/** The stored roster (lean), or an empty one. */
const getRoster = async () => {
  const doc = await BookingRoster.findOne({ key: 'default' }).lean();
  return doc ? { weekly: doc.weekly || [], months: doc.months || [], dates: doc.dates || [], updatedAt: doc.updatedAt } : emptyRoster();
};

/**
 * Load the roster and hosts once and return a function resolving any studio
 * date to its bookable host — cheap to call for every date of a month.
 *
 * @returns {Promise<(dateStr: string) => {host: object, source: string, everyday: object}>}
 *   `source` says which rule decided: 'date' | 'month' | 'weekday' |
 *   'everyday' | 'default'. `everyday` is the everyday host (the founder
 *   when nobody's Bookable switch is on), whatever the date.
 */
const buildResolver = async () => {
  const defaultHost = await getDefaultHost();
  const [roster, hosts] = await Promise.all([
    getRoster(),
    BookingHost.find({}).sort(DISPLAY_ORDER).lean(),
  ]);
  const byId = new Map(hosts.map((h) => [String(h._id), h]));
  // The everyday host: the one with the Bookable switch on (lowest display
  // order if, from older data, more than one is on); otherwise the founder.
  const everyday = hosts.find((h) => h.active) || defaultHost;

  const pick = (list, field) => {
    const map = new Map();
    for (const e of list) {
      const h = byId.get(String(e.hostId));
      if (h) map.set(String(e[field]), h); // a deleted host's entry is ignored
    }
    return map;
  };
  const byDate = pick(roster.dates, 'date');
  const byMonth = pick(roster.months, 'month');
  const byWeekday = pick(roster.weekly, 'weekday');

  /* `everyday` rides along on every answer: the planner offers that host as
     cover for a time the day's own host cannot take (bookingPlanner.js). */
  const decide = (dateStr) => {
    if (byDate.has(dateStr)) return { host: byDate.get(dateStr), source: 'date' };
    const month = String(dateStr).slice(0, 7);
    if (byMonth.has(month)) return { host: byMonth.get(month), source: 'month' };
    const wd = isDate(dateStr) ? String(weekdayOfDate(dateStr)) : null;
    if (wd !== null && byWeekday.has(wd)) return { host: byWeekday.get(wd), source: 'weekday' };
    if (everyday && !everyday.isDefault) return { host: everyday, source: 'everyday' };
    return { host: defaultHost, source: 'default' };
  };
  return (dateStr) => ({ ...decide(dateStr), everyday });
};

/** The bookable host on one studio date. */
const bookableHostOn = async (dateStr) => (await buildResolver())(dateStr).host;

/** The bookable host for the studio date an instant falls on. */
const bookableHostAt = async (instant) => bookableHostOn(studioDateOf(instant));

/**
 * Validate an admin roster body. Every field is optional; an omitted field
 * keeps its stored value. Host ids must belong to existing hosts; an entry
 * with an empty hostId is dropped (that is how an entry is cleared).
 * @returns {Promise<{ok:true, value:object} | {ok:false, message:string}>}
 */
const parseRosterInput = async (body, current) => {
  const src = body || {};
  const hosts = await BookingHost.find({}).select('_id').lean();
  const known = new Set(hosts.map((h) => String(h._id)));
  const checkHost = (id, what) => {
    const v = String(id || '').trim();
    if (!v) return { skip: true };
    if (!mongoose.Types.ObjectId.isValid(v) || !known.has(v)) {
      return { error: `${what}: that host no longer exists — reload the page.` };
    }
    return { id: v };
  };

  const out = { weekly: current.weekly, months: current.months, dates: current.dates };

  if (src.weekly !== undefined) {
    if (!Array.isArray(src.weekly)) return { ok: false, message: '`weekly` must be a list.' };
    const seen = new Map();
    for (const e of src.weekly) {
      const wd = Number(e?.weekday);
      if (!Number.isInteger(wd) || wd < 0 || wd > 6) return { ok: false, message: 'A weekday must be 0 (Sunday) to 6 (Saturday).' };
      const h = checkHost(e?.hostId, 'Weekly schedule');
      if (h.error) return { ok: false, message: h.error };
      if (!h.skip) seen.set(wd, { weekday: wd, hostId: h.id });
    }
    out.weekly = [...seen.values()].sort((a, b) => a.weekday - b.weekday);
  }

  if (src.months !== undefined) {
    if (!Array.isArray(src.months)) return { ok: false, message: '`months` must be a list.' };
    const seen = new Map();
    for (const e of src.months) {
      const month = String(e?.month || '').trim();
      if (!isMonth(month)) return { ok: false, message: `"${month}" is not a month (YYYY-MM).` };
      const h = checkHost(e?.hostId, `Month ${month}`);
      if (h.error) return { ok: false, message: h.error };
      if (!h.skip) seen.set(month, { month, hostId: h.id });
    }
    out.months = [...seen.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
  }

  if (src.dates !== undefined) {
    if (!Array.isArray(src.dates)) return { ok: false, message: '`dates` must be a list.' };
    if (src.dates.length > 1000) return { ok: false, message: 'Too many dates — use a month or weekday rule instead.' };
    const seen = new Map();
    for (const e of src.dates) {
      const date = String(e?.date || '').trim();
      if (!isDate(date)) return { ok: false, message: `"${date}" is not a date (YYYY-MM-DD).` };
      const h = checkHost(e?.hostId, `Date ${date}`);
      if (h.error) return { ok: false, message: h.error };
      if (!h.skip) seen.set(date, { date, hostId: h.id });
    }
    out.dates = [...seen.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  return { ok: true, value: out };
};

/** Save a parsed roster. */
const saveRoster = async (value, updatedBy = null) => {
  await BookingRoster.updateOne(
    { key: 'default' },
    { $set: { ...value, updatedBy } },
    { upsert: true },
  );
  return getRoster();
};

/** Drop every roster entry for a host (used when the host is deleted). */
const removeHostFromRoster = async (hostId) => {
  await BookingRoster.updateOne(
    { key: 'default' },
    { $pull: { weekly: { hostId }, months: { hostId }, dates: { hostId } } },
  );
};

/**
 * Who is bookable on each of the next `days` studio dates from `from`.
 * @returns {Promise<Array<{date, weekday, hostId, hostName, source}>>}
 */
const previewRoster = async (from = studioToday(), days = 14) => {
  const resolve = await buildResolver();
  const start = isDate(from) ? from : studioToday();
  const n = Math.min(Math.max(Number(days) || 14, 1), 62);
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(start, i);
    const { host, source } = resolve(date);
    return { date, weekday: weekdayOfDate(date), hostId: String(host._id), hostName: host.name, source };
  });
};

module.exports = {
  ROSTER_TIMEZONE,
  studioDateOf,
  studioToday,
  getRoster,
  buildResolver,
  bookableHostOn,
  bookableHostAt,
  parseRosterInput,
  saveRoster,
  removeHostFromRoster,
  previewRoster,
};
