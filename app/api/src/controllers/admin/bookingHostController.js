const mongoose = require('mongoose');
const BookingHost = require('../../models/BookingHost');
const Meeting = require('../../models/Meeting');
const MeetingAvailability = require('../../models/MeetingAvailability');
const HostUnavailability = require('../../models/HostUnavailability');
const {
  getAvailabilityConfig,
  invalidateAvailabilityCache,
} = require('../../utils/bookingWindow');
const {
  getDefaultHost, availabilityKeyFor, meetingFilterFor, toSlug, makeSoleBookable, assignmentFor,
} = require('../../services/bookingHosts');
const {
  getRoster, parseRosterInput, saveRoster, removeHostFromRoster, previewRoster,
} = require('../../services/bookingRoster');
const { buildPlanner } = require('../../services/bookingPlanner');

/* The schedule preview plus what actually happens each day: whether the
   scheduled host has a free slot, who takes the day if not (the founder,
   when he has one), and whether visitors can book the date at all (any
   eligible host free). */
const previewWithFallback = async (from, days) => {
  const preview = await previewRoster(from, days);
  if (!preview.length) return preview;
  const planner = await buildPlanner({ fromDate: preview[0].date, toDate: preview[preview.length - 1].date });
  const out = [];
  for (const p of preview) {
    const taking = await planner.hostFor(p.date);
    const free = await planner.dateHasFree(p.date);
    out.push({
      ...p,
      takenById: String(taking.host._id),
      takenByName: taking.host.name,
      fallback: taking.fallback,
      open: free,
    });
  }
  return out;
};

/**
 * Admin management of booking hosts — the people visitors can book a
 * discovery call with. Each host's schedule is edited separately, through
 * /admin/api/meeting-availability?hostId=<id>.
 *
 * Who takes a call is decided per time slot (services/bookingRoster.js):
 * time-slot rules first, then the day-wise schedule (specific dates, months,
 * weekdays), then the "everyday" host — the one with the Bookable switch
 * (`active`) on; at most one, so switching a host on switches the others
 * off — and, if nobody is switched on, the founder. The website shows and
 * books the host assigned to the time picked (with cover when that host
 * can't take it; services/bookingPlanner.js), and that host receives the
 * notifications.
 */

const EMAIL_RE = /^\S+@\S+\.\S+$/;
const isObjectId = (v) => mongoose.Types.ObjectId.isValid(v) && /^[a-f0-9]{24}$/i.test(String(v));

/**
 * Validate a create/update body. On update (`existing` given) any omitted
 * field keeps its stored value.
 * @returns {{ok:true, value:object} | {ok:false, message:string}}
 */
const parseHostInput = (body, existing = null) => {
  const src = body || {};
  const pick = (key, fallback) => (src[key] !== undefined ? src[key] : fallback);

  const name = String(pick('name', existing?.name) ?? '').trim();
  if (!name) return { ok: false, message: 'Name is required.' };
  if (name.length > 120) return { ok: false, message: 'Name must be 120 characters or fewer.' };

  const email = String(pick('email', existing?.email) ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return { ok: false, message: 'A valid email is required — booking notifications and calendar invites go there.' };
  }

  const title = String(pick('title', existing?.title) ?? '').trim();
  if (title.length > 120) return { ok: false, message: 'Title must be 120 characters or fewer.' };

  const bio = String(pick('bio', existing?.bio) ?? '').trim();
  if (bio.length > 600) return { ok: false, message: 'Bio must be 600 characters or fewer.' };

  const photo = String(pick('photo', existing?.photo) ?? '').trim();
  if (photo && !/^(https?:\/\/|\/)/i.test(photo)) {
    return { ok: false, message: 'Photo must be an http(s) URL or a site path starting with "/".' };
  }

  const sortOrder = Number(pick('sortOrder', existing?.sortOrder ?? 0));
  if (!Number.isFinite(sortOrder)) return { ok: false, message: 'Sort order must be a number.' };

  // New hosts start not bookable, so adding one never takes the booking
  // page away from the current host unless the admin asks for it.
  const activeRaw = pick('active', existing ? existing.active : false);
  const active = activeRaw === true || activeRaw === 'true' || activeRaw === 1 || activeRaw === '1';

  const slugRaw = src.slug !== undefined ? src.slug : existing?.slug;
  const slug = toSlug(slugRaw || name);
  if (!slug) return { ok: false, message: 'Could not build a URL slug from that name — please add one.' };

  return {
    ok: true,
    value: { name, email, title, bio, photo, sortOrder: Math.floor(sortOrder), active, slug },
  };
};

const actor = (req) => req.user?._id || req.user?.id || null;

const switchedOffNote = (names) =>
  (names.length ? ` ${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} no longer bookable.` : '');

/** A slug no other host uses: "priya", then "priya-2", "priya-3" … */
const uniqueSlug = async (base, excludeId = null) => {
  for (let i = 1; i < 500; i++) {
    const candidate = i === 1 ? base : `${base}-${i}`;
    const clash = await BookingHost.exists({
      slug: candidate,
      ...(excludeId ? { _id: { $ne: excludeId } } : {}),
    });
    if (!clash) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
};

/** Meeting counts per host: upcoming (still holding a slot) and all-time. */
const meetingCounts = async (hosts) => {
  const defaultHost = hosts.find((h) => h.isDefault);
  const now = new Date();
  const rows = await Meeting.aggregate([
    {
      $group: {
        _id: { $ifNull: ['$hostId', null] },
        total: { $sum: 1 },
        upcoming: {
          $sum: {
            $cond: [{
              $and: [
                { $in: ['$status', ['pending', 'confirmed']] },
                { $gte: ['$meeting_start_utc', now] },
              ],
            }, 1, 0],
          },
        },
      },
    },
  ]);
  const byHost = new Map();
  for (const r of rows) {
    // Meetings without a host belong to the default host.
    const id = r._id ? String(r._id) : String(defaultHost?._id || '');
    const cur = byHost.get(id) || { total: 0, upcoming: 0 };
    byHost.set(id, { total: cur.total + r.total, upcoming: cur.upcoming + r.upcoming });
  }
  return byHost;
};

const present = (host, counts) => ({
  ...host,
  availabilityKey: availabilityKeyFor(host),
  meetingCount: counts?.get(String(host._id))?.total || 0,
  upcomingMeetingCount: counts?.get(String(host._id))?.upcoming || 0,
});

// GET /admin/api/booking-hosts
const index = async (req, res) => {
  await getDefaultHost();
  const filter = {};
  if (req.query.active === 'true') filter.active = true;
  if (req.query.active === 'false') filter.active = false;
  const hosts = await BookingHost.find(filter).sort({ sortOrder: 1, createdAt: 1 }).lean();
  const counts = await meetingCounts(hosts.some((h) => h.isDefault)
    ? hosts
    : [...hosts, await getDefaultHost()]);
  res.json({ status: 'success', data: hosts.map((h) => present(h, counts)) });
};

// GET /admin/api/booking-hosts/:id
const show = async (req, res) => {
  if (!isObjectId(req.params.id)) return res.status(404).json({ status: 'error', message: 'Host not found' });
  const host = await BookingHost.findById(req.params.id).lean();
  if (!host) return res.status(404).json({ status: 'error', message: 'Host not found' });
  const counts = await meetingCounts([host, await getDefaultHost()]);
  res.json({ status: 'success', data: present(host, counts) });
};

// POST /admin/api/booking-hosts
// Creates the host and seeds their own schedule as a copy of the default
// host's weekly hours (weekends included), independent from then on.
const create = async (req, res) => {
  await getDefaultHost();
  const parsed = parseHostInput(req.body);
  if (!parsed.ok) return res.status(400).json({ status: 'error', message: parsed.message });

  const value = { ...parsed.value, slug: await uniqueSlug(parsed.value.slug) };
  let host;
  try {
    host = await BookingHost.create({
      ...value,
      isDefault: false,
      updatedBy: actor(req),
    });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({ status: 'error', message: 'Another host already uses that URL slug.' });
    }
    throw err;
  }

  // Seed the host's own availability document now, so the admin sees it at once.
  await getAvailabilityConfig(availabilityKeyFor(host));

  const switchedOff = host.active ? await makeSoleBookable(host._id, actor(req)) : [];

  res.status(201).json({
    status: 'success',
    message: `Booking host added — set their availability next.${switchedOff ? switchedOffNote(switchedOff) : ''}`,
    data: present(host.toObject(), null),
    switchedOff,
  });
};

// PUT /admin/api/booking-hosts/:id
const update = async (req, res) => {
  if (!isObjectId(req.params.id)) return res.status(404).json({ status: 'error', message: 'Host not found' });
  const host = await BookingHost.findById(req.params.id);
  if (!host) return res.status(404).json({ status: 'error', message: 'Host not found' });

  const parsed = parseHostInput(req.body, host.toObject());
  if (!parsed.ok) return res.status(400).json({ status: 'error', message: parsed.message });

  const value = { ...parsed.value };
  if (value.slug !== host.slug) value.slug = await uniqueSlug(value.slug, host._id);

  const wasBookable = host.active;

  Object.assign(host, value, { updatedBy: actor(req) });
  try {
    await host.save();
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({ status: 'error', message: 'Another host already uses that URL slug.' });
    }
    throw err;
  }

  /* Keep the display snapshot on this host's upcoming meetings in step with a
     rename, and their assignment (which drives who is emailed and invited)
     with a changed email. Past meetings keep the name they were booked under. */
  const upcoming = { ...meetingFilterFor(host), meeting_start_utc: { $gte: new Date() }, status: { $in: ['pending', 'confirmed'] } };
  await Meeting.updateMany(upcoming, { $set: { hostName: host.name } });
  const assignment = assignmentFor(host);
  if (assignment) {
    await Meeting.updateMany(
      { ...upcoming, assignedBy: 'booking' },
      { $set: { assignedTo: assignment } },
    );
  }

  const switchedOff = !wasBookable && host.active ? await makeSoleBookable(host._id, actor(req)) : [];

  res.json({
    status: 'success',
    message: `Booking host updated.${switchedOffNote(switchedOff)}`,
    data: present(host.toObject(), null),
    switchedOff,
  });
};

// PUT /admin/api/booking-hosts/:id/status   { active: boolean }
// The "Everyday bookable" switch. On: this host is bookable on every day the
// day-wise schedule doesn't cover, and every other host is switched off. Off:
// those days fall back to the founder. Existing meetings are untouched.
const updateStatus = async (req, res) => {
  if (!isObjectId(req.params.id)) return res.status(404).json({ status: 'error', message: 'Host not found' });
  const { active } = req.body || {};
  if (typeof active !== 'boolean') {
    return res.status(400).json({ status: 'error', message: '`active` must be true or false.' });
  }
  const existing = await BookingHost.findById(req.params.id).lean();
  if (!existing) return res.status(404).json({ status: 'error', message: 'Host not found' });

  let switchedOff = [];
  if (active) {
    switchedOff = await makeSoleBookable(existing._id, actor(req));
  } else {
    await BookingHost.updateOne({ _id: existing._id }, { $set: { active: false, updatedBy: actor(req) } });
  }
  const host = await BookingHost.findById(existing._id).lean();
  res.json({
    status: 'success',
    message: active
      ? `${host.name} is now bookable on every day the schedule doesn't cover.${switchedOffNote(switchedOff)}`
      : `${host.name} is no longer the everyday host — unscheduled days go to the default host`,
    data: present(host, null),
    switchedOff,
  });
};

// DELETE /admin/api/booking-hosts/:id
// Only a host nobody has ever booked can be deleted — otherwise their meetings
// would lose the person they were booked with. Deactivate such a host instead.
// The default host can never be deleted.
const destroy = async (req, res) => {
  if (!isObjectId(req.params.id)) return res.status(404).json({ status: 'error', message: 'Host not found' });
  const host = await BookingHost.findById(req.params.id).lean();
  if (!host) return res.status(404).json({ status: 'error', message: 'Host not found' });
  if (host.isDefault) {
    return res.status(400).json({
      status: 'error',
      message: 'The default host cannot be deleted — it owns every booking made before multiple hosts existed. Deactivate it instead.',
    });
  }

  const meetings = await Meeting.countDocuments({ hostId: host._id });
  if (meetings > 0) {
    return res.status(409).json({
      status: 'error',
      message: `${host.name} has ${meetings} meeting${meetings === 1 ? '' : 's'} on record, so deleting would orphan them. Deactivate this host instead.`,
    });
  }

  await BookingHost.deleteOne({ _id: host._id });
  await removeHostFromRoster(host._id);
  const key = availabilityKeyFor(host);
  await MeetingAvailability.deleteOne({ key });
  await HostUnavailability.deleteMany({ hostId: host._id });
  invalidateAvailabilityCache(key);

  res.json({ status: 'success', message: 'Booking host deleted' });
};

// GET /admin/api/booking-hosts/roster
// The day-wise bookable schedule, plus who is bookable on the next 14 days.
const roster = async (req, res) => {
  const [value, preview] = await Promise.all([getRoster(), previewWithFallback()]);
  res.json({ status: 'success', data: { ...value, preview } });
};

// PUT /admin/api/booking-hosts/roster   { weekly?, months?, dates?, times? }
// Each list replaces the stored one; an omitted list is kept.
const updateRoster = async (req, res) => {
  const current = await getRoster();
  const parsed = await parseRosterInput(req.body, current);
  if (!parsed.ok) return res.status(400).json({ status: 'error', message: parsed.message });
  const value = await saveRoster(parsed.value, actor(req));
  const preview = await previewWithFallback();
  res.json({ status: 'success', message: 'Bookable schedule saved — the website follows it immediately', data: { ...value, preview } });
};

// GET /admin/api/booking-hosts/roster/preview?from=YYYY-MM-DD&days=N
const rosterPreview = async (req, res) => {
  res.json({ status: 'success', data: await previewWithFallback(req.query.from, req.query.days) });
};

module.exports = {
  index, show, create, update, updateStatus, destroy, parseHostInput, roster, updateRoster, rosterPreview,
};
