/**
 * Admin → Host Unavailability: when each booking host (Anil, Anshu, …) cannot
 * take calls. Separate from Booking Availability (a host's weekly days and
 * slots): its own collection (models/HostUnavailability.js) and its own
 * endpoints, so saving one never changes the other.
 *
 *   GET    /admin/api/host-unavailability?hostId=   the host's blocks
 *   POST   /admin/api/host-unavailability           add one
 *   PUT    /admin/api/host-unavailability/:id       change one
 *   DELETE /admin/api/host-unavailability/:id       remove one
 *
 * Every change is saved on its own and applies to the website at once: a
 * blocked host can't be booked for the blocked times, and the next available
 * host in sort order takes them (services/bookingPlanner.js; the booking gate
 * in services/leadIntake.js checks again). The admin reschedule picker does
 * not apply blocks. Bookings already inside a block are kept; the response
 * counts them.
 */
const mongoose = require('mongoose');
const HostUnavailability = require('../../models/HostUnavailability');
const Meeting = require('../../models/Meeting');
const {
  ALL_SLOTS, WEEKDAY_NAMES, getAvailabilityConfig, weekdayOf, addDays,
} = require('../../utils/bookingWindow');
const { zonedTimeToUtc, wallClockInZone } = require('../../utils/timezone');
const {
  resolveHost, availabilityKeyFor, publicHost, meetingFilterFor,
} = require('../../services/bookingHosts');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SLOT_SET = new Set(ALL_SLOTS);
const END_SET = new Set([...ALL_SLOTS.slice(1), '24:00']);

const notFound = (res) => res.status(404).json({ status: 'error', message: 'That block no longer exists — reload the page.' });
const isId = (id) => mongoose.Types.ObjectId.isValid(String(id || '')) && /^[a-f0-9]{24}$/i.test(String(id));

const present = (b) => ({
  id: String(b._id),
  kind: b.kind,
  date: b.kind === 'date' ? b.date : null,
  weekday: b.kind === 'weekly' ? b.weekday : null,
  start: b.start,
  end: b.end,
  allDay: b.start === '00:00' && b.end === '24:00',
  note: b.note || '',
  updatedAt: b.updatedAt || null,
});

const sortBlocks = (list) => [...list].sort((a, b) => {
  if (a.kind !== b.kind) return a.kind === 'weekly' ? -1 : 1;
  const ka = a.kind === 'weekly' ? String(a.weekday) : a.date;
  const kb = b.kind === 'weekly' ? String(b.weekday) : b.date;
  if (ka !== kb) return ka < kb ? -1 : 1;
  return a.start < b.start ? -1 : a.start > b.start ? 1 : 0;
});

/**
 * Validate a block. `others` are the host's other blocks (for the overlap
 * check); `today` is the host's current calendar date.
 * @returns {{ok:true, value:object} | {ok:false, message:string}}
 */
const parseBlock = (body, others, today) => {
  const src = body || {};
  const kind = src.kind === 'weekly' ? 'weekly' : src.kind === 'date' ? 'date' : null;
  if (!kind) return { ok: false, message: 'Choose what to block: a date or a weekday every week.' };
  const allDay = src.allDay === true || src.allDay === 'true';
  const start = allDay ? '00:00' : String(src.start || '').trim();
  const end = allDay ? '24:00' : String(src.end || '').trim();
  const note = String(src.note || '').trim().slice(0, 200);

  let date = null;
  let weekday = null;
  if (kind === 'date') {
    date = String(src.date || '').trim();
    if (!DATE_RE.test(date) || weekdayOf(date) === null) return { ok: false, message: 'Pick a valid date.' };
    if (today && date < today) return { ok: false, message: 'That date has already passed.' };
  } else {
    weekday = Number(src.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return { ok: false, message: 'Pick a weekday.' };
  }
  if (!SLOT_SET.has(start)) return { ok: false, message: 'Pick a start time on the 15-minute grid.' };
  if (!END_SET.has(end)) return { ok: false, message: 'Pick an end time on the 15-minute grid.' };
  if (end <= start) return { ok: false, message: 'The end time must be after the start time.' };

  const clash = others.find((o) => o.kind === kind
    && (kind === 'date' ? o.date === date : o.weekday === weekday)
    && o.start < end && start < o.end);
  if (clash) {
    const when = kind === 'date' ? date : `every ${WEEKDAY_NAMES[weekday]}`;
    return { ok: false, message: `That overlaps the block ${clash.start}–${clash.end} on ${when}. Edit that one instead.` };
  }
  return { ok: true, value: { kind, date, weekday, start, end, note } };
};

/** The host's pending/confirmed meetings, from now on, that fall inside `block`. */
const bookingsInside = async (host, timezone, block) => {
  const base = { $and: [meetingFilterFor(host), { status: { $in: ['pending', 'confirmed'] } }] };
  if (block.kind === 'date') {
    const from = zonedTimeToUtc(block.date, block.start, timezone);
    const to = block.end === '24:00'
      ? zonedTimeToUtc(addDays(block.date, 1), '00:00', timezone)
      : zonedTimeToUtc(block.date, block.end, timezone);
    if (!from || !to) return 0;
    base.$and.push({ meeting_start_utc: { $gte: from, $lt: to } });
    return Meeting.countDocuments(base);
  }
  base.$and.push({ meeting_start_utc: { $gte: new Date() } });
  const upcoming = await Meeting.find(base).select('meeting_start_utc').lean();
  return upcoming.filter((m) => {
    const wall = wallClockInZone(m.meeting_start_utc, timezone);
    return wall && weekdayOf(wall.date) === block.weekday && block.start <= wall.time && wall.time < block.end;
  }).length;
};

const targetHost = async (hostRef) => {
  const resolved = await resolveHost(hostRef, { requireActive: false });
  if (!resolved.ok) return resolved;
  const config = await getAvailabilityConfig(availabilityKeyFor(resolved.host));
  return { ok: true, host: resolved.host, timezone: config.timezone };
};

const listFor = async (host) => sortBlocks(await HostUnavailability.find({ hostId: host._id }).lean()).map(present);

const respond = async (res, t, message, block, status = 200) => {
  const kept = block ? await bookingsInside(t.host, t.timezone, block) : 0;
  res.status(status).json({
    status: 'success',
    message,
    existingBookings: kept,
    data: { host: publicHost(t.host), timezone: t.timezone, blocks: await listFor(t.host) },
  });
};

const describe = (v) => {
  const when = v.kind === 'date' ? v.date : `every ${WEEKDAY_NAMES[v.weekday]}`;
  const time = v.start === '00:00' && v.end === '24:00' ? 'all day' : `${v.start}–${v.end}`;
  return `${when}, ${time}`;
};

const userOf = (req) => req.user?._id || req.user?.id || null;

// GET /admin/api/host-unavailability?hostId=
const list = async (req, res) => {
  const t = await targetHost(req.query.hostId);
  if (!t.ok) return res.status(t.status).json({ status: 'error', message: t.message });
  res.json({
    status: 'success',
    data: { host: publicHost(t.host), timezone: t.timezone, blocks: await listFor(t.host) },
  });
};

// POST /admin/api/host-unavailability  { hostId, kind, date|weekday, allDay|start+end, note }
const create = async (req, res) => {
  const t = await targetHost(req.body?.hostId ?? req.query.hostId);
  if (!t.ok) return res.status(t.status).json({ status: 'error', message: t.message });
  const others = await HostUnavailability.find({ hostId: t.host._id }).lean();
  const today = wallClockInZone(new Date(), t.timezone)?.date || null;
  const parsed = parseBlock(req.body, others, today);
  if (!parsed.ok) return res.status(400).json({ status: 'error', message: parsed.message });
  await HostUnavailability.create({ ...parsed.value, hostId: t.host._id, updatedBy: userOf(req) });
  return respond(res, t, `${t.host.name} is unavailable ${describe(parsed.value)}`, parsed.value, 201);
};

// PUT /admin/api/host-unavailability/:id
const update = async (req, res) => {
  if (!isId(req.params.id)) return notFound(res);
  const existing = await HostUnavailability.findById(req.params.id).lean();
  if (!existing) return notFound(res);
  const t = await targetHost(String(existing.hostId));
  if (!t.ok) return res.status(t.status).json({ status: 'error', message: t.message });
  const others = (await HostUnavailability.find({ hostId: t.host._id }).lean())
    .filter((o) => String(o._id) !== String(existing._id));
  const today = wallClockInZone(new Date(), t.timezone)?.date || null;
  const merged = { ...existing, allDay: false, ...req.body };
  const parsed = parseBlock(merged, others, today);
  if (!parsed.ok) return res.status(400).json({ status: 'error', message: parsed.message });
  const result = await HostUnavailability.updateOne(
    { _id: existing._id },
    { $set: { ...parsed.value, updatedBy: userOf(req) } },
  );
  if (!result.matchedCount) return notFound(res);
  return respond(res, t, `Updated: ${t.host.name} unavailable ${describe(parsed.value)}`, parsed.value);
};

// DELETE /admin/api/host-unavailability/:id
const remove = async (req, res) => {
  if (!isId(req.params.id)) return notFound(res);
  const existing = await HostUnavailability.findById(req.params.id).lean();
  if (!existing) return notFound(res);
  const t = await targetHost(String(existing.hostId));
  if (!t.ok) return res.status(t.status).json({ status: 'error', message: t.message });
  const result = await HostUnavailability.deleteOne({ _id: existing._id });
  if (!result.deletedCount) return notFound(res);
  return respond(res, t, `${t.host.name} is available ${describe(existing)} again`, null);
};

module.exports = { list, create, update, remove };
