'use strict';

/**
 * Who is assigned to take calls, by time slot, date, month and weekday. See
 * models/BookingRoster.js for the rules; this is the one place they are
 * applied, so the booking page, the availability feed and the booking gate
 * can never disagree about who is assigned to a time.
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
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const isTime = (s) => TIME_RE.test(String(s || ''));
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

const emptyRoster = () => ({ weekly: [], months: [], dates: [], times: [] });

/* A time rule as stored, without the keys its scope doesn't use. */
const cleanTime = (e) => ({
  ...(e.date ? { date: e.date } : {}),
  ...(e.date || e.weekday === undefined || e.weekday === null ? {} : { weekday: e.weekday }),
  from: e.from,
  to: e.to,
  hostId: e.hostId,
});

/** The stored roster (lean), or an empty one. */
const getRoster = async () => {
  const doc = await BookingRoster.findOne({ key: 'default' }).lean();
  return doc
    ? {
      weekly: doc.weekly || [],
      months: doc.months || [],
      dates: doc.dates || [],
      times: (doc.times || []).map(cleanTime),
      updatedAt: doc.updatedAt,
    }
    : emptyRoster();
};

/* Which scope a time rule has: 'date', 'weekday' or 'daily'. */
const timeScope = (e) => (e.date ? 'date' : Number.isInteger(e.weekday) ? 'weekday' : 'daily');

/**
 * Load the roster and hosts once and return a function resolving any studio
 * date to its day host — cheap to call for every date of a month.
 *
 * @returns {Promise<((dateStr: string) => {host: object, source: string, everyday: object}) & {
 *   at: (dateStr: string, time: string) => {host: object, source: string, rule?: object},
 *   timeRulesOn: (dateStr: string) => Array<{from, to, host, scope}>,
 * }>}
 *   The function itself answers for a whole date, ignoring time rules.
 *   `source` says which rule decided: 'date' | 'month' | 'weekday' |
 *   'everyday' | 'default'. `everyday` is the everyday host (the founder
 *   when nobody's Bookable switch is on), whatever the date.
 *   `at` answers for one studio time ("HH:mm"): a matching time rule first
 *   (source 'time'), else the date's answer.
 *   `timeRulesOn` lists the time rules that apply on a date, most specific
 *   scope first.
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
  /* Time rules, by scope. Within one scope ranges never overlap
     (parseRosterInput refuses that), so the first match is the only one. */
  const timed = { date: new Map(), weekday: new Map(), daily: [] };
  for (const e of roster.times || []) {
    const h = byId.get(String(e.hostId));
    if (!h) continue; // a deleted host's rule is ignored
    const rule = { ...cleanTime(e), host: h, scope: timeScope(e) };
    if (rule.scope === 'date') {
      if (!timed.date.has(e.date)) timed.date.set(e.date, []);
      timed.date.get(e.date).push(rule);
    } else if (rule.scope === 'weekday') {
      if (!timed.weekday.has(e.weekday)) timed.weekday.set(e.weekday, []);
      timed.weekday.get(e.weekday).push(rule);
    } else {
      timed.daily.push(rule);
    }
  }
  const timeRulesOn = (dateStr) => {
    const wd = isDate(dateStr) ? weekdayOfDate(dateStr) : null;
    return [
      ...(timed.date.get(dateStr) || []),
      ...(wd === null ? [] : timed.weekday.get(wd) || []),
      ...timed.daily,
    ];
  };

  const resolver = (dateStr) => ({ ...decide(dateStr), everyday });
  resolver.timeRulesOn = timeRulesOn;
  resolver.at = (dateStr, time) => {
    const rule = timeRulesOn(dateStr).find((r) => r.from <= time && time < r.to);
    if (rule) return { host: rule.host, source: 'time', rule };
    return decide(dateStr);
  };
  return resolver;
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

  const out = {
    weekly: current.weekly, months: current.months, dates: current.dates, times: current.times || [],
  };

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

  if (src.times !== undefined) {
    if (!Array.isArray(src.times)) return { ok: false, message: '`times` must be a list.' };
    if (src.times.length > 1000) return { ok: false, message: 'Too many time-slot rules.' };
    const list = [];
    for (const e of src.times) {
      const from = String(e?.from || '').trim();
      const to = String(e?.to || '').trim();
      const date = String(e?.date || '').trim();
      const hasWeekday = e?.weekday !== undefined && e?.weekday !== null && e?.weekday !== '';
      const weekday = hasWeekday ? Number(e.weekday) : null;
      if (date && hasWeekday) return { ok: false, message: 'A time-slot rule is for a date or a weekday, not both.' };
      if (date && !isDate(date)) return { ok: false, message: `"${date}" is not a date (YYYY-MM-DD).` };
      if (hasWeekday && (!Number.isInteger(weekday) || weekday < 0 || weekday > 6)) {
        return { ok: false, message: 'A weekday must be 0 (Sunday) to 6 (Saturday).' };
      }
      // "24:00" may end a range: the last slot of the day is 23:45.
      if (!isTime(from) || !(isTime(to) || to === '24:00')) {
        return { ok: false, message: 'Times must be HH:mm (24-hour), e.g. 15:00.' };
      }
      if (Number(from.slice(3)) % 15 || Number(to.slice(3)) % 15) {
        return { ok: false, message: 'Times must be on the quarter hour (:00, :15, :30 or :45).' };
      }
      if (!(from < to)) return { ok: false, message: `${from}–${to}: the end must be after the start.` };
      const h = checkHost(e?.hostId, `Time slot ${from}–${to}`);
      if (h.error) return { ok: false, message: h.error };
      if (h.skip) continue;
      list.push({
        ...(date ? { date } : {}),
        ...(hasWeekday ? { weekday } : {}),
        from, to, hostId: h.id,
      });
    }
    /* Two rules of the same scope (same date, same weekday, or both every
       day) may not overlap: which one wins would be a guess. */
    const scopeKey = (e) => (e.date ? `d:${e.date}` : e.weekday !== undefined ? `w:${e.weekday}` : 'all');
    list.sort((a, b) => (scopeKey(a) < scopeKey(b) ? -1 : scopeKey(a) > scopeKey(b) ? 1 : a.from < b.from ? -1 : 1));
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1];
      const b = list[i];
      if (scopeKey(a) === scopeKey(b) && b.from < a.to) {
        return { ok: false, message: `Time-slot rules ${a.from}–${a.to} and ${b.from}–${b.to} overlap on the same day. Change or remove one.` };
      }
    }
    out.times = list;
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
    { $pull: { weekly: { hostId }, months: { hostId }, dates: { hostId }, times: { hostId } } },
  );
};

/**
 * Who is assigned on each of the next `days` studio dates from `from`: the
 * day host, plus the time-slot rules that apply that day.
 * @returns {Promise<Array<{date, weekday, hostId, hostName, source, times}>>}
 */
const previewRoster = async (from = studioToday(), days = 14) => {
  const resolve = await buildResolver();
  const start = isDate(from) ? from : studioToday();
  const n = Math.min(Math.max(Number(days) || 14, 1), 62);
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(start, i);
    const { host, source } = resolve(date);
    const times = resolve.timeRulesOn(date).map((r) => ({
      from: r.from, to: r.to, scope: r.scope, hostId: String(r.host._id), hostName: r.host.name,
    }));
    return {
      date, weekday: weekdayOfDate(date), hostId: String(host._id), hostName: host.name, source, times,
    };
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
