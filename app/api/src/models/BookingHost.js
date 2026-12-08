const mongoose = require('mongoose');

/**
 * A person visitors can book a 15-minute discovery call with.
 *
 * Exactly one host is the default (`isDefault: true`): the founder, who was
 * the only host before multi-host booking. The default host is created on
 * first use (services/bookingHosts.js), owns the original `default`
 * availability document and every meeting that has no `hostId`, and cannot be
 * deleted — so existing bookings, the WhatsApp agent and any older client that
 * never sends a host keep working unchanged.
 *
 * Every other host owns the `meeting_availability` document keyed
 * `host:<_id>`; their schedules are fully independent.
 */
const bookingHostSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    /* Shown under the name on the booking page, e.g. "Founder". */
    title: { type: String, trim: true, default: '', maxlength: 120 },
    /* Receives this host's booking notifications and calendar invites. */
    email: { type: String, required: true, trim: true, lowercase: true },
    photo: { type: String, trim: true, default: '' },
    bio: { type: String, trim: true, default: '', maxlength: 600 },
    /* Inactive hosts are hidden from the booking page and cannot be booked.
       Their existing meetings are untouched. */
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    isDefault: { type: Boolean, default: false },
    updatedBy: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: 'booking_hosts' }
);

/* At most one default host, enforced by the database rather than by hope. */
bookingHostSchema.index(
  { isDefault: 1 },
  { unique: true, partialFilterExpression: { isDefault: true } }
);

module.exports = mongoose.model('BookingHost', bookingHostSchema);
