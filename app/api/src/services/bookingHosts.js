'use strict';

/**
 * Booking hosts — the people a visitor can book a discovery call with.
 *
 * The rules that keep multi-host booking backward compatible all live here,
 * so no caller has to re-derive them:
 *
 *   • The DEFAULT host is the founder, the only host before this feature. It
 *     is created on first use, owns the original `default` availability
 *     document, and owns every meeting stored without a `hostId`. A request
 *     that names no host (the WhatsApp agent, an older web bundle, a direct
 *     API caller) books the default host — exactly what it did before.
 *
 *   • Every other host owns the availability document `host:<_id>` and
 *     reserves slots under a namespaced key, `<_id>|<utc minute>`. The
 *     default host keeps the bare `<utc minute>` key, so every existing
 *     meeting, index and query is unchanged; two hosts can hold the same
 *     instant, and one host can never hold it twice.
 */

const mongoose = require('mongoose');
const slugify = require('slugify');
const BookingHost = require('../models/BookingHost');
const { DEFAULT_AVAILABILITY_KEY, slotKeyOf } = require('../utils/bookingWindow');

const toSlug = (value) => slugify(String(value || ''), { lower: true, strict: true, trim: true });

/** What the default host is seeded with the first time anything needs it. */
const defaultHostSeed = () => {
  const name = process.env.DEFAULT_HOST_NAME || 'Anil Mahato';
  return {
    name,
    slug: toSlug(name) || 'founder',
    title: process.env.DEFAULT_HOST_TITLE || 'Founder',
    email: String(process.env.OWNER_EMAIL || 'anil@cocomadigital.com').trim().toLowerCase(),
    photo: '',
    bio: '',
    active: true,
    sortOrder: 0,
    isDefault: true,
  };
};

/**
 * The default host, creating it on first use. Never null.
 * @returns {Promise<object>} a lean BookingHost document
 */
/* `booking_hosts` is a new collection, and Mongoose builds its indexes in the
   background after connecting. Seeding before the partial unique index on
   `isDefault` exists would let two concurrent first requests each create a
   default host, so the first seed waits for the index build. Memoised: the
   wait happens once per process. */
let indexesReady = null;
const ensureIndexes = () => {
  if (!indexesReady) indexesReady = BookingHost.init().catch((err) => { indexesReady = null; throw err; });
  return indexesReady;
};

const findDefault = () => BookingHost.findOne({ isDefault: true }).sort({ createdAt: 1 }).lean();

const getDefaultHost = async () => {
  const found = await findDefault();
  if (found) return found;
  await ensureIndexes();
  const afterIndex = await findDefault();
  if (afterIndex) return afterIndex;
  try {
    return (await BookingHost.create(defaultHostSeed())).toObject();
  } catch (err) {
    // Two requests raced to seed it (or the seed slug is taken) — re-read.
    if (err && err.code === 11000) {
      const again = await findDefault();
      if (again) return again;
      const seed = defaultHostSeed();
      return (await BookingHost.create({ ...seed, slug: `${seed.slug}-${Date.now().toString(36)}` })).toObject();
    }
    throw err;
  }
};

const DISPLAY_ORDER = { sortOrder: 1, createdAt: 1, _id: 1 };

/**
 * The host the public booking page shows and books: the bookable one.
 *
 * "Bookable" is the host's `active` flag, and the admin keeps exactly one host
 * bookable — switching a host on switches every other host off
 * (makeSoleBookable). Should more than one be on anyway (data from before
 * that rule), the lowest display order wins; should none be, the host with the
 * lowest display order is used, so the page always has someone on it. Reading
 * it never changes any host's status. Never null.
 * @returns {Promise<object>} a lean BookingHost document
 */
const getFeaturedHost = async () => {
  const fallback = await getDefaultHost();
  const bookable = await BookingHost.findOne({ active: true }).sort(DISPLAY_ORDER).lean();
  if (bookable) return bookable;
  const first = await BookingHost.findOne({}).sort(DISPLAY_ORDER).lean();
  return first || fallback;
};

/**
 * Make `hostId` the only bookable host: switch it on and every other host
 * off. Meetings already booked with the others are untouched.
 * @returns {Promise<string[]>} names of the hosts that were switched off
 */
const makeSoleBookable = async (hostId, updatedBy = null) => {
  const others = await BookingHost.find({ _id: { $ne: hostId }, active: true }).select('name').lean();
  if (others.length) {
    await BookingHost.updateMany(
      { _id: { $in: others.map((h) => h._id) } },
      { $set: { active: false, updatedBy } },
    );
  }
  await BookingHost.updateOne({ _id: hostId }, { $set: { active: true, updatedBy } });
  return others.map((h) => h.name);
};

const isFeaturedHost = async (host) => {
  if (!host?._id) return false;
  const featured = await getFeaturedHost();
  return String(featured._id) === String(host._id);
};

/** The `meeting_availability` document key a host's schedule lives under. */
const availabilityKeyFor = (host) =>
  (!host || host.isDefault ? DEFAULT_AVAILABILITY_KEY : `host:${host._id}`);

/** The reservation key for `startUtc` with `host` (see the header comment). */
const hostSlotKey = (host, startUtc) => {
  const plain = slotKeyOf(startUtc);
  return !host || host.isDefault ? plain : `${host._id}|${plain}`;
};

/**
 * Mongo filter for the meetings that belong to `host`. The default host also
 * owns every meeting stored before hosts existed (no hostId at all).
 */
const meetingFilterFor = (host) =>
  (!host || host.isDefault
    ? { $or: [{ hostId: null }, { hostId: host?._id || null }] }
    : { hostId: host._id });

/**
 * Find a host by id or slug.
 *
 * @param {string|undefined|null} ref  an ObjectId string or a slug. Empty
 *   means "no host chosen" and resolves to the default host — the legacy
 *   single-host behaviour — whether or not it is currently listed as active.
 * @param {object} [opts]
 * @param {boolean} [opts.requireActive=true] refuse an explicitly named host
 *   that has been deactivated.
 * @returns {Promise<{ok:true, host:object} | {ok:false, status:number, message:string}>}
 */
const resolveHost = async (ref, { requireActive = true } = {}) => {
  const value = String(ref ?? '').trim();
  if (!value) return { ok: true, host: await getDefaultHost() };

  // Make sure the default exists even when it is addressed by id or slug.
  await getDefaultHost();
  const host = mongoose.Types.ObjectId.isValid(value) && /^[a-f0-9]{24}$/i.test(value)
    ? await BookingHost.findById(value).lean()
    : await BookingHost.findOne({ slug: value.toLowerCase() }).lean();

  if (!host) {
    return { ok: false, status: 404, message: 'That person is not available for bookings.' };
  }
  // The featured host is the one the booking page shows, so it stays
  // bookable whatever its active flag says (see getFeaturedHost).
  if (requireActive && !host.active && !(await isFeaturedHost(host))) {
    return { ok: false, status: 400, message: 'That person is not taking bookings right now. Please reload the page and pick a time again.' };
  }
  return { ok: true, host };
};

/** The host a stored meeting belongs to (default when it has no hostId). */
const hostForMeeting = async (meeting) => {
  if (meeting?.hostId) {
    const host = await BookingHost.findById(meeting.hostId).lean();
    if (host) return host;
  }
  return getDefaultHost();
};

/** Active hosts, in display order — what the booking page offers. */
const listActiveHosts = async () => {
  await getDefaultHost();
  return BookingHost.find({ active: true }).sort({ sortOrder: 1, createdAt: 1 }).lean();
};

/** The public face of a host — nothing internal (no email, no audit fields). */
const publicHost = (host) => ({
  id: String(host._id),
  slug: host.slug,
  name: host.name,
  title: host.title || '',
  photo: host.photo || '',
  bio: host.bio || '',
  isDefault: Boolean(host.isDefault),
});

/**
 * The `assignedTo` a new meeting with `host` should carry, or null.
 *
 * Booking a non-default host is, in effect, the visitor delegating the call
 * to that person — so it reuses the existing assignment machinery: the host
 * receives every owner-side email, is added to the calendar invite, and is
 * named as "Your Host" in the visitor's confirmation. The owner still sees
 * everything, as before. The default host is the owner, so nothing is set.
 */
const ownerAddress = () => String(process.env.OWNER_EMAIL || 'anil@cocomadigital.com').trim().toLowerCase();
const assignmentFor = (host) => {
  const email = String(host?.email || '').trim().toLowerCase();
  if (!email) return null;
  /* The default host's mail already goes to the owner address. Only when the
     host's own email is a different mailbox is it added, so they still get
     every notification for calls booked with them. */
  if (host.isDefault && email === ownerAddress()) return null;
  return { name: host.name, email };
};

module.exports = {
  toSlug,
  getDefaultHost,
  getFeaturedHost,
  makeSoleBookable,
  availabilityKeyFor,
  hostSlotKey,
  meetingFilterFor,
  resolveHost,
  hostForMeeting,
  listActiveHosts,
  publicHost,
  assignmentFor,
};
