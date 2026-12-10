const FreeConsultationItem = require('../../models/FreeConsultationItem');
const Meeting = require('../../models/Meeting');
const { sendBookingEmails } = require('../../services/bookingMailer');
const { createContactEnquiry, createMeetingRequest } = require('../../services/leadIntake');
const { zonedTimeToUtc, isValidTimeZone } = require('../../utils/timezone');
const { addDays } = require('../../utils/bookingWindow');
const {
  resolveHost, listActiveHosts, publicHost,
} = require('../../services/bookingHosts');
const { studioToday, ROSTER_TIMEZONE } = require('../../services/bookingRoster');
const { buildPlanner } = require('../../services/bookingPlanner');
const { ingestSafe: crmIngest } = require('../../crm/services/leadIngest');
const { lookupLocation, publicIpOrNull } = require('../../services/geoLocation');
const logger = require('../../utils/logger');

/**
 * The visitor's IP for a booking. Bookings normally arrive via the Next.js
 * proxy (/content-api/consultation-leads), so req.ip is the web server, not the
 * visitor; the proxy passes the visitor's address in X-Visitor-Ip. A direct
 * caller could set that header to anything, but the result only feeds an
 * informational location — no more trusted than the name or email they type.
 */
const visitorIpOf = (req) => publicIpOrNull(req.get('x-visitor-ip')) || publicIpOrNull(req.ip);

/** Resolve and attach the visitor's location to a just-created meeting.
    Writes only userLocation, and leaves it empty when the lookup fails.
    Logs the outcome either way, so a missing location can be traced in the
    server log to its cause: no visitor IP reached the API, or the lookup failed. */
const captureMeetingLocation = async (meetingId, req) => {
  const ip = visitorIpOf(req);
  if (!ip) {
    logger.info(`Location not captured for meeting ${meetingId}: no public visitor IP `
      + `(x-visitor-ip: ${req.get('x-visitor-ip') || 'missing'}, req.ip: ${req.ip})`);
    return;
  }
  const userLocation = await lookupLocation(ip);
  if (!userLocation) {
    logger.warn(`Location not captured for meeting ${meetingId}: lookup failed for ${ip}`);
    return;
  }
  await Meeting.updateOne({ _id: meetingId }, { $set: { userLocation } });
  logger.info(`Location captured for meeting ${meetingId}: `
    + `${[userLocation.city, userLocation.country].filter(Boolean).join(', ')} (${userLocation.source})`);
};

const contact = async (req, res) => {
  const { name, email, phone, subject, message } = req.body;
  if (!name || !email || !message) return res.status(400).json({ status: 'error', message: 'Name, email, and message are required' });

  // Save, notify the owner, mirror to the CRM — the shared sequence in
  // services/leadIntake.js, also used by the WhatsApp agent gateway.
  const doc = await createContactEnquiry({ name, email, phone, subject, message });

  res.status(201).json({ status: 'success', message: 'Message sent successfully', data: doc });
};

const slotKeyOf = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 16);
};

/**
 * GET /api/contact/hosts
 *
 * The people a visitor can book a call with — active hosts only, in the
 * admin's display order, public fields only. Always includes at least the
 * default host while it is active.
 */
const hosts = async (req, res) => {
  const list = await listActiveHosts();
  res.json({ status: 'success', data: list.map(publicHost) });
};

/**
 * GET /api/contact/host[?date=YYYY-MM-DD]
 *
 * The person the booking page's host card shows for a studio date (default:
 * today) before a time is picked: the host assigned to that date when they
 * take any free slot, else whoever takes the first free slot
 * (services/bookingPlanner.js → viewerDay). Public fields only.
 */
const host = async (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? req.query.date : studioToday();
  const planner = await buildPlanner({ fromDate: date });
  res.json({ status: 'success', date, data: publicHost(await planner.featuredFor(date)) });
};

/**
 * GET /api/contact/availability
 *
 * Three modes, all reading the admin-configured schedules — the picker holds
 * no rule of its own:
 *
 *   ?date=YYYY-MM-DD[&tz=Area/City]  the day's bookable slots, each flagged
 *                                    booked/free, in the caller's timezone,
 *                                    plus the host bookable that day.
 *   ?month=YYYY-MM[&tz=Area/City]    which dates that month have any slot left,
 *                                    so the calendar can disable the rest.
 *   ?from=<iso>&to=<iso>             legacy: just the taken slot keys in a range.
 *
 * Date and month modes follow the admin's Booking Hosts schedule
 * (services/bookingPlanner.js): each time goes to its assigned host (time-slot
 * rule → date → month → weekday → everyday host → the founder): the assigned
 * host first, then every host in sort order when the assigned host can't
 * take it (outside their hours, blocked in Block Host, or booked). A time is
 * offered while ANY of them has it open and isn't blocked, and free while ANY
 * of them is also unbooked then. Day mode names, per slot, who takes it
 * (`hostId`, resolved in `hosts`), so the page shows the right host for the
 * time picked. A `host` parameter is ignored
 * there — visitors don't choose. The legacy range mode still reads `host`
 * (default: the founder).
 */
const availability = async (req, res) => {
  const { from, to, date, month, tz } = req.query;

  if (month || date) {
    // ── Month mode: which dates have a free slot ────────────────────────────
    if (month) {
      const m = /^(\d{4})-(\d{2})$/.exec(String(month).trim());
      const mon = m ? Number(m[2]) : NaN;
      if (!m || mon < 1 || mon > 12) {
        return res.status(400).json({ status: 'error', message: 'Invalid month. Expected YYYY-MM.' });
      }
      const first = `${m[1]}-${m[2]}-01`;
      const days = [];
      for (let d = first; d.slice(0, 7) === `${m[1]}-${m[2]}`; d = addDays(d, 1)) days.push(d);
      const zone = isValidTimeZone(tz) ? tz : ROSTER_TIMEZONE;
      const planner = await buildPlanner({ fromDate: first, toDate: days[days.length - 1] });
      const openDates = [];
      for (const d of days) {
        const day = await planner.viewerDay(d, zone);
        if (day.slots.some((x) => !x.booked)) openDates.push(d);
      }
      return res.json({
        status: 'success',
        month: `${m[1]}-${m[2]}`,
        timezone: zone,
        businessTimezone: ROSTER_TIMEZONE,
        openDates,
      });
    }

    // ── Day mode: the slot list the picker renders ──────────────────────────
    const zone = isValidTimeZone(tz) ? tz : ROSTER_TIMEZONE;
    const planner = await buildPlanner({ fromDate: date });
    const day = await planner.viewerDay(date, zone);
    // Everyone who takes a slot that day, public fields only.
    const slotHosts = new Map();
    for (const x of day.slots) if (x.host) slotHosts.set(String(x.host._id), publicHost(x.host));
    return res.json({
      status: 'success',
      date,
      timezone: zone,
      businessTimezone: day.config.timezone,
      host: publicHost(day.host),
      /* "Nothing is configured for this date" — distinct from a day whose
         slots have merely all passed, which the picker words differently. */
      closed: day.configured === 0,
      slots: day.slots.map((x) => ({
        time: x.time,
        startUtc: x.startUtc,
        slotKey: x.slotKey,
        booked: x.booked,
        // Who takes this time; null when it is booked with everyone.
        hostId: x.hostId,
      })),
      hosts: [...slotHosts.values()],
      booked: day.slots.filter((x) => x.booked).map((x) => x.slotKey),
    });
  }

  const resolved = await resolveHost(req.query.host);
  if (!resolved.ok) {
    return res.status(resolved.status).json({ status: 'error', message: resolved.message });
  }
  const { host } = resolved;

  // ── Legacy range mode — response shape deliberately unchanged ─────────────
  /* Scoped to the requested host (the default host when none is named) and
     answered in plain slot keys, as before — another host's bookings never
     show up as taken here. */
  const q = {
    // The default host's keys are the bare, un-namespaced ones.
    slot_key: host.isDefault ? { $exists: true, $not: /\|/ } : { $exists: true },
    status: { $in: ['pending', 'confirmed'] },
    ...(host.isDefault ? {} : { hostId: host._id }),
  };
  if (from || to) {
    q.meeting_start_utc = {};
    if (from) q.meeting_start_utc.$gte = new Date(from);
    if (to) q.meeting_start_utc.$lte = new Date(to);
  }
  const docs = await Meeting.find(q).select('slot_key -_id').lean();
  res.json({
    status: 'success',
    booked: docs.map((d) => d.slot_key).filter(Boolean).map((k) => k.split('|').pop()),
  });
};

// POST /api/contact/free-consultation
// When meeting_start_utc is provided (i.e. a /ScheduleMeeting submission), save
// to the Meeting collection as "pending" — no Google Meet link is created yet.
// The admin confirms the meeting from the admin panel, which triggers Meet creation.
// General consultation leads (no meeting_start_utc) still save to FreeConsultationItem.
const freeConsultation = async (req, res) => {
  const {
    name, email, phone, company, message, budget,
    service, source_page, notes, meeting_date, meeting_time, meeting_timezone,
    meeting_start_utc,
  } = req.body;
  // Accept both the new camelCase key and the legacy snake_case one.
  const consultationCategoryId = req.body.consultationCategoryId ?? req.body.consultation_category_id;
  if (!name || !email) return res.status(400).json({ status: 'error', message: 'Name and email are required' });

  /* The host the page showed for the chosen time. Optional, and it does not
     decide who is assigned: the server works the host out again from the
     admin's Booking Hosts schedule — the time's assigned host, else the
     first available host in sort order (services/bookingPlanner.js) — so the page can never
     pick the host. A host booked a moment ago never sends the visitor back to
     pick again while another host can take the call; the response names the
     host actually booked. A host that doesn't exist is refused. */
  const hostRef = req.body.host_id ?? req.body.hostId ?? req.body.host;

  /* Only a zone this runtime recognises is used. The browser can send '' (or
     a zone this ICU build doesn't know), and handing that to the date helpers
     throws — which used to 500 the booking and, once stored, made every email
     for the meeting fail to render. */
  const visitorTz = isValidTimeZone(meeting_timezone) ? meeting_timezone : null;

  // Recompute the UTC instant server-side from the wall-clock fields rather
  // than trusting the client's meeting_start_utc verbatim — a spoofed or
  // clock-skewed browser could otherwise store a UTC instant inconsistent
  // with the recorded meeting_date/meeting_time/meeting_timezone. Falls back
  // to the client-sent value only if the recompute can't be done (missing or
  // unrecognised timezone), so a booking never hard-fails on this.
  const recomputedUtc = meeting_date && meeting_time && visitorTz
    ? zonedTimeToUtc(meeting_date, meeting_time, visitorTz)
    : null;
  const clientUtc = meeting_start_utc ? new Date(meeting_start_utc) : null;
  const resolvedStartUtc = recomputedUtc
    || (clientUtc && !Number.isNaN(clientUtc.getTime()) ? clientUtc : null);

  const slot_key = slotKeyOf(resolvedStartUtc);

  // ── Meeting booking (from /ScheduleMeeting) ──────────────────────────────
  if (slot_key) {
    /* Slot gate, taken check, pending create, race guard, emails, CRM mirror —
       the shared sequence in services/leadIntake.js, also used by the WhatsApp
       agent gateway. The check runs on the resolved UTC instant, not on the
       wall-clock fields: a direct caller can omit meeting_date/meeting_time,
       or state a timezone they aren't in, and the instant they actually asked
       for is still the one measured against the studio's schedule. */
    /* Visitors don't choose who takes the call: the booking goes to the
       time's assigned host, else the first available host in sort order. A `host` the page
       sends is only checked to be real, so a garbled request fails cleanly.
       It does not change who is assigned. */
    if (hostRef !== undefined && hostRef !== null && String(hostRef).trim()) {
      const named = await resolveHost(hostRef, { requireActive: false });
      if (!named.ok) {
        return res.status(400).json({ status: 'error', message: named.message });
      }
    }
    const result = await createMeetingRequest({
      startUtc: resolvedStartUtc, visitorTz, meeting_date, meeting_time, meeting_timezone,
      name, email, phone, company, service, source_page, notes, message,
    });
    if (result.status === 'not_offered') {
      return res.status(400).json({ status: 'error', message: result.message });
    }
    if (result.status === 'taken') {
      return res.status(409).json({ status: 'error', message: result.message });
    }

    // Not awaited — the booking must not wait on (or fail because of) a
    // third-party geolocation lookup; the location is filled in moments later.
    // Website bookings only: the WhatsApp gateway has no visitor IP to resolve.
    captureMeetingLocation(result.doc._id, req)
      .catch((err) => logger.error(`Location capture failed for meeting ${result.doc._id}: ${err.message}`));

    return res.status(201).json({
      status: 'success',
      message: 'Meeting request submitted. You will receive a confirmation email once your meeting is approved.',
      data: result.doc,
      // Who the call is with — the confirmation screen shows this host.
      host: publicHost(result.host),
    });
  }

  // ── General consultation lead (no meeting slot) ───────────────────────────
  const doc = await FreeConsultationItem.create({
    consultationCategoryId, name, email, phone, company, message, budget,
    service, source_page, notes,
  });

  sendBookingEmails({ name, email, phone, company, message, budget, service, source_page, notes })
    .catch((err) => logger.error(`Consultation emails failed for ${email}: ${err.message}`));

  crmIngest({
    channel: 'consultation', externalCollection: 'free_consultation_item', externalId: doc._id,
    name, email, phone, company, message: message || notes,
    serviceInterest: service, budget, sourcePage: source_page,
  });

  res.status(201).json({ status: 'success', message: 'Consultation request submitted', data: doc });
};

module.exports = { contact, freeConsultation, availability, hosts, host };
