const mongoose = require('mongoose');

/**
 * Who is bookable on which day — the admin's day-wise schedule of booking
 * hosts (Admin → Booking Hosts → Bookable schedule).
 *
 * One document (`key: 'default'`). For a studio time (IST date + time) the
 * assigned host is decided by the first rule that matches
 * (services/bookingRoster.js):
 *
 *   1. `times`   — a time range, most specific scope first:
 *                  on that exact date, then on that weekday, then every day
 *                  ("Mon 15:00–17:00" → Ravi)
 *   2. `dates`   — that exact date            ("2026-12-25" → Priya)
 *   3. `months`  — that whole month           ("2026-12"    → Priya)
 *   4. `weekly`  — that weekday, every week   (Saturday     → Priya)
 *   5. the host whose "Bookable" switch is on (the everyday host)
 *   6. the default host (the founder)
 *
 * Dates, months and times are studio-zone (IST). An entry whose host has
 * since been deleted is ignored. Nothing here changes a host's own
 * availability — the assigned host's own hours still decide the slots.
 */
const entry = (field, type) => new mongoose.Schema(
  {
    [field]: { type, required: true },
    hostId: { type: mongoose.Schema.Types.ObjectId, ref: 'BookingHost', required: true },
  },
  { _id: false }
);

/* A time-range rule. Scope: `date` (that date), else `weekday` (every such
   weekday), else every day. `from` inclusive, `to` exclusive, "HH:mm". */
const timeEntry = new mongoose.Schema(
  {
    date: { type: String, default: undefined },
    weekday: { type: Number, default: undefined },
    from: { type: String, required: true },
    to: { type: String, required: true },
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
    times: { type: [timeEntry], default: [] },
    updatedBy: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: 'booking_host_roster' }
);

module.exports = mongoose.model('BookingRoster', bookingRosterSchema);
