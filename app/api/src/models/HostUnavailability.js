const mongoose = require('mongoose');

/**
 * A time a booking host (Anil, Anshu, …) cannot take calls: Admin → Host
 * Unavailability. Kept in its own collection, apart from the host's weekly
 * Booking Availability (`meeting_availability`): saving one never touches the
 * other.
 *
 *   kind 'date'    one calendar date: the whole day (00:00–24:00), a time
 *                  range, or a single 15-minute slot.
 *   kind 'weekly'  every week on `weekday` (0 = Sunday … 6 = Saturday): the
 *                  whole day or a time range.
 *
 * Times are "HH:mm" on the 15-minute grid in the host's own schedule
 * timezone; `end` is exclusive and may be "24:00". A blocked host can't be
 * booked for the blocked times only: the website shows and books the next
 * available host in sort order instead, and a time no host is available for
 * can't be booked (services/bookingPlanner.js). Existing bookings inside a
 * block are never changed or deleted.
 */
const hostUnavailabilitySchema = new mongoose.Schema(
  {
    hostId: { type: mongoose.Schema.Types.ObjectId, ref: 'BookingHost', required: true, index: true },
    kind: { type: String, enum: ['date', 'weekly'], required: true },
    date: { type: String, trim: true, default: null },
    weekday: { type: Number, min: 0, max: 6, default: null },
    start: { type: String, required: true, trim: true },
    end: { type: String, required: true, trim: true },
    note: { type: String, trim: true, default: '', maxlength: 200 },
    updatedBy: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: 'host_unavailability' }
);

module.exports = mongoose.model('HostUnavailability', hostUnavailabilitySchema);
