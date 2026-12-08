const mongoose = require('mongoose');

/**
 * Who is bookable on which day — the admin's day-wise schedule of booking
 * hosts (Admin → Booking Hosts → Bookable schedule).
 *
 * One document (`key: 'default'`). For a studio calendar date the bookable host
 * is decided by the first rule that matches (services/bookingRoster.js):
 *
 *   1. `dates`   — that exact date            ("2026-12-25" → Priya)
 *   2. `months`  — that whole month           ("2026-12"    → Priya)
 *   3. `weekly`  — that weekday, every week   (Saturday     → Priya)
 *   4. the host whose "Bookable" switch is on (the everyday host)
 *   5. the default host (the founder)
 *
 * Dates and months are studio-zone (IST) calendar dates. An entry whose host
 * has since been deleted is ignored. Nothing here changes a host's own
 * availability — the rostered host's own hours still decide the slots.
 */
const entry = (field, type) => new mongoose.Schema(
  {
    [field]: { type, required: true },
    hostId: { type: mongoose.Schema.Types.ObjectId, ref: 'BookingHost', required: true },
  },
  { _id: false }
);

const bookingRosterSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true },
    // 0 = Sunday … 6 = Saturday, matching Date#getDay.
    weekly: { type: [entry('weekday', Number)], default: [] },
    months: { type: [entry('month', String)], default: [] },
    dates: { type: [entry('date', String)], default: [] },
    updatedBy: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: 'booking_host_roster' }
);

module.exports = mongoose.model('BookingRoster', bookingRosterSchema);
