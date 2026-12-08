const MeetingAvailability = require('../../models/MeetingAvailability');
const {
  ALL_SLOTS,
  SLOT_STEP_MINUTES,
  WEEKDAY_NAMES,
  getAvailabilityConfig,
  invalidateAvailabilityCache,
  normalizeConfig,
  parseConfigInput,
} = require('../../utils/bookingWindow');
const { resolveHost, availabilityKeyFor, publicHost } = require('../../services/bookingHosts');

/* Every endpoint here acts on ONE host's schedule: `?hostId=<id>` (or a
   `hostId` in the body), defaulting to the default host — so a client that
   predates multiple hosts edits exactly the document it always did. An
   inactive host's schedule can still be edited ahead of re-activating them. */
const hostFrom = (req) => resolveHost(req.query.hostId ?? req.body?.hostId, { requireActive: false });

/** The payload both endpoints return, so the panel always renders the same shape. */
const present = (config, host) => ({
  host: host ? publicHost(host) : null,
  timezone: config.timezone,
  slotStepMinutes: config.slotStepMinutes,
  minNoticeMinutes: config.minNoticeMinutes,
  days: config.days,
  blockedDates: config.blockedDates,
  dateOverrides: config.dateOverrides,
  updatedAt: config.updatedAt || null,
  // Reference data for the editor — the grid it paints and the day labels —
  // so the panel doesn't hard-code either.
  allSlots: ALL_SLOTS,
  weekdayNames: WEEKDAY_NAMES,
});

// GET /admin/api/meeting-availability
// Creates the all-open default on first read (7 days, 00:00–23:45).
const show = async (req, res) => {
  const resolved = await hostFrom(req);
  if (!resolved.ok) return res.status(resolved.status).json({ status: 'error', message: resolved.message });
  const config = await getAvailabilityConfig(availabilityKeyFor(resolved.host));
  res.json({ status: 'success', data: present(config, resolved.host) });
};

// PUT /admin/api/meeting-availability
// Replaces the whole schedule in one write, so a save is atomic and the panel
// never has to reconcile a half-applied change.
const update = async (req, res) => {
  const resolved = await hostFrom(req);
  if (!resolved.ok) return res.status(resolved.status).json({ status: 'error', message: resolved.message });
  const key = availabilityKeyFor(resolved.host);

  const current = await getAvailabilityConfig(key);
  const parsed = parseConfigInput(req.body, current);
  if (!parsed.ok) {
    return res.status(400).json({ status: 'error', message: parsed.message });
  }

  const doc = await MeetingAvailability.findOneAndUpdate(
    { key },
    { $set: { ...parsed.value, updatedBy: req.user?._id || req.user?.id || null } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();

  /* Drop the read cache immediately so the very next public availability
     request reflects the change — the TTL is only a backstop for other
     processes. */
  invalidateAvailabilityCache(key);

  res.json({
    status: 'success',
    message: `Booking availability updated for ${resolved.host.name}`,
    data: present(normalizeConfig(doc), resolved.host),
  });
};

module.exports = { show, update, SLOT_STEP_MINUTES };
