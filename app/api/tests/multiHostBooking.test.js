// End-to-end test of multi-host booking: several people a visitor can book a
// 15-minute call with, each with an independent schedule, through the real
// Express routes, controllers, Mongoose models, indexes and email templates.
//
// Covers: legacy meetings (no hostId) staying the default host's, host CRUD
// and its safety rules, per-host availability and date-specific hours,
// per-host double-booking protection (including a concurrent race), the
// admin meeting list filter, confirm and reschedule per host.
//
// Faked, as in meetingFlow.test.js: SMTP, Google Calendar, the CRM hook.
//
// Run with a disposable database — the script refuses any non-local URI:
//   MEETING_TEST_MONGO_URI=mongodb://127.0.0.1:27017/multi_host_test node tests/multiHostBooking.test.js
const assert = require('assert');
const path = require('path');
const http = require('http');

const MONGO_URI = process.env.MEETING_TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/multi_host_test';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(MONGO_URI)) {
  console.error(`Refusing to run against a non-local database: ${MONGO_URI}`);
  process.exit(1);
}

// ── environment: fake credentials so both integrations switch on ───────────
Object.assign(process.env, {
  SMTP_HOST: 'smtp.test.invalid', SMTP_USER: 'bookings@studio.test', SMTP_PASS: 'x',
  MAIL_FROM: 'Cocoma Digital <bookings@studio.test>', MAIL_BRAND: 'Cocoma Digital',
  OWNER_EMAIL: 'owner@studio.test', OWNER_NAME: 'Anil',
  ADMIN_PANEL_URL: 'https://admin.studio.test/admin',
  GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_REFRESH_TOKEN: 'token',
  MEETING_HOST_EMAIL: 'host@studio.test', MEETING_DURATION_MIN: '15',
});

// ── fake SMTP: capture every message ───────────────────────────────────────
const sent = [];
const nodemailer = require('nodemailer');
nodemailer.createTransport = () => ({
  sendMail: async (msg) => { sent.push(msg); return { messageId: `<${sent.length}@test>` }; },
  verify: async () => true,
});

// ── fake Google Calendar ───────────────────────────────────────────────────
const events = new Map();
let eventSeq = 0;
const calendarCalls = [];
let failNextInsert = false;
const gone = () => Object.assign(new Error('Not Found'), { code: 404 });
const fakeCalendar = {
  events: {
    insert: async ({ requestBody }) => {
      calendarCalls.push('insert');
      if (failNextInsert) { failNextInsert = false; throw new Error('Calendar API unavailable'); }
      const id = `evt${++eventSeq}`;
      const ev = { ...requestBody, id, status: 'confirmed', hangoutLink: `https://meet.google.com/test-${id}`, htmlLink: `https://calendar.test/${id}` };
      events.set(id, ev);
      return { data: ev };
    },
    patch: async ({ eventId, requestBody }) => {
      calendarCalls.push('patch');
      const ev = events.get(eventId);
      if (!ev) throw gone();
      Object.assign(ev, requestBody);
      return { data: ev };
    },
    delete: async ({ eventId }) => {
      calendarCalls.push('delete');
      if (!events.has(eventId)) throw gone();
      events.delete(eventId);
      return { data: '' };
    },
  },
};
const { google } = require('googleapis');
google.auth.OAuth2 = class { setCredentials() {} };
google.calendar = () => fakeCalendar;

// ── stub the CRM hook (its automations can send WhatsApp / place calls) ────
const leadIngestPath = require.resolve(path.join(__dirname, '../src/crm/services/leadIngest'));
require.cache[leadIngestPath] = { id: leadIngestPath, filename: leadIngestPath, loaded: true, exports: { ingestSafe: () => {}, ingest: async () => {} } };


require('express-async-errors');
const express = require('express');
const mongoose = require('mongoose');
const Meeting = require('../src/models/Meeting');
const BookingHost = require('../src/models/BookingHost');
const MeetingAvailability = require('../src/models/MeetingAvailability');
const { invalidateAvailabilityCache } = require('../src/utils/bookingWindow');

// ── app: the real routers, with the admin user already authenticated ───────
const asAdmin = (req, _res, next) => { req.user = { _id: 'admin-test' }; next(); };
const app = express();
app.use(express.json());
app.use('/api/contact', require('../src/routes/api/contact'));
app.use('/admin/api/meetings', asAdmin, require('../src/routes/admin/meeting'));
app.use('/admin/api/meeting-availability', asAdmin, require('../src/routes/admin/meetingAvailability'));
app.use('/admin/api/host-unavailability', asAdmin, require('../src/routes/admin/hostUnavailability'));
app.use('/admin/api/booking-hosts', asAdmin, require('../src/routes/admin/bookingHost'));
app.use(require('../src/middleware/errorHandler'));

let baseUrl;
const call = async (method, url, body) => {
  const res = await fetch(`${baseUrl}${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};
const waitForMail = async (from, n) => {
  for (let i = 0; i < 100 && sent.length < from + n; i++) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 50));
  return sent.slice(from);
};
const recipients = (m) => [].concat(m.to).map((x) => String(x).toLowerCase()).sort().join(',');

/* A Mon–Fri date in IST at least `minDays` ahead (+ `skip` more weekdays), and
   a slot on it. Priya is given Mon–Fri 10:00–18:45 IST hours below. */
const istWeekday = (minDays, skip = 0) => {
  let left = skip;
  for (let i = minDays; i < minDays + 30; i++) {
    const d = new Date(Date.now() + i * 86400000);
    const date = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (wd >= 1 && wd <= 5) {
      if (left === 0) return date;
      left -= 1;
    }
  }
  throw new Error('no weekday found');
};
const slotOn = (date, hhmm) => ({
  date, time: hhmm, startUtc: new Date(`${date}T${hhmm}:00+05:30`).toISOString(),
});
const book = (slot, extra = {}) => call('POST', '/api/contact/free-consultation', {
  name: 'Visitor', email: 'visitor@client.test',
  meeting_date: slot.date, meeting_time: slot.time, meeting_timezone: 'Asia/Kolkata',
  meeting_start_utc: slot.startUtc, ...extra,
});

const setRoster = (body) => call('PUT', '/admin/api/booking-hosts/roster', body);
const clearRoster = () => setRoster({ weekly: [], months: [], dates: [], times: [] });
/* The first IST date on weekday `wd` (0 = Sunday) at least `minDays` ahead. */
const istDateOn = (wd, minDays) => {
  for (let i = minDays; i < minDays + 14; i++) {
    const date = new Date(Date.now() + i * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (new Date(`${date}T12:00:00Z`).getUTCDay() === wd) return date;
  }
  throw new Error('no date found');
};
const plusDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push([true, name]); console.log(`  ✓ ${name}`); }
  catch (err) { results.push([false, name]); console.log(`  ✗ ${name}\n      ${err.stack.split('\n').slice(0, 3).join('\n      ')}`); }
};

(async () => {
  await mongoose.connect(MONGO_URI);
  await mongoose.connection.dropDatabase();
  await Promise.all([Meeting.syncIndexes(), BookingHost.syncIndexes(), MeetingAvailability.syncIndexes()]);
  invalidateAvailabilityCache();
  const server = http.createServer(app).listen(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const day1 = istWeekday(2);
  const day2 = istWeekday(2, 1);
  const day3 = istWeekday(2, 2);
  const shared = slotOn(day1, '11:00');
  let legacyId;
  let defaultHost;
  let priya;
  let priyaMeeting;

  console.log('\nFirst use on a fresh database');
  await test('concurrent first requests seed exactly one default host', async () => {
    /* A brand-new process on a brand-new database, firing the first lookups
       before Mongoose has finished building the new collection's indexes —
       the situation right after the first deploy. */
    const freshUri = MONGO_URI.replace(/\/[^/?]+(\?|$)/, '/multi_host_fresh_seed$1');
    const script = `
      const mongoose = require('mongoose');
      (async () => {
        await mongoose.connect(${JSON.stringify(freshUri)});
        await mongoose.connection.dropDatabase();
        const { getDefaultHost } = require(${JSON.stringify(path.join(__dirname, '../src/services/bookingHosts'))});
        const got = await Promise.all(Array.from({ length: 8 }, () => getDefaultHost()));
        const ids = new Set(got.map((h) => String(h._id)));
        const count = await mongoose.connection.collection('booking_hosts').countDocuments({ isDefault: true });
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
        console.log(JSON.stringify({ ids: ids.size, count }));
      })().catch((e) => { console.error(e); process.exit(1); });`;
    const out = require('child_process').execFileSync(process.execPath, ['-e', script], {
      cwd: path.join(__dirname, '..'), encoding: 'utf8',
    });
    const { ids, count } = JSON.parse(out.trim().split('\n').pop());
    assert.strictEqual(count, 1, `default hosts created: ${count}`);
    assert.strictEqual(ids, 1, 'every caller got the same host');
  });

  console.log('\nExisting data');
  await test('a meeting stored before hosts existed (no hostId) stays the default host\'s', async () => {
    // Inserted the way the old code wrote it: bare slot_key, no host fields.
    const legacy = await Meeting.create({
      userName: 'Legacy Lee', email: 'legacy@client.test', meetingDate: shared.date, meetingTime: shared.time,
      meetingTimezone: 'Asia/Kolkata', meeting_start_utc: shared.startUtc,
      slot_key: shared.startUtc.slice(0, 16), status: 'pending',
    });
    await Meeting.collection.updateOne({ _id: legacy._id }, { $unset: { hostId: '', hostName: '' } });
    legacyId = String(legacy._id);

    const { status, body } = await call('GET', `/api/contact/availability?date=${shared.date}&tz=Asia/Kolkata`);
    assert.strictEqual(status, 200);
    const slot = body.slots.find((s) => s.time === '11:00');
    assert.ok(slot && slot.booked, 'legacy meeting still marks its slot booked');
    assert.strictEqual(body.host.isDefault, true);
  });

  await test('the default host is seeded on first use and listed publicly', async () => {
    const { status, body } = await call('GET', '/api/contact/hosts');
    assert.strictEqual(status, 200);
    assert.strictEqual(body.data.length, 1);
    defaultHost = body.data[0];
    assert.strictEqual(defaultHost.isDefault, true);
    assert.strictEqual(defaultHost.name, 'Anil Mahato');
    assert.strictEqual(defaultHost.email, undefined, 'no email in the public payload');
  });

  console.log('\nHost management');
  await test("admin adds a host; their schedule starts as a copy of the default host's week", async () => {
    const { status, body } = await call('POST', '/admin/api/booking-hosts', {
      name: 'Priya Sharma', title: 'Head of Growth', email: 'Priya@Studio.test', active: true,
    });
    assert.strictEqual(status, 201, JSON.stringify(body));
    priya = body.data;
    assert.deepStrictEqual(body.switchedOff, ['Anil Mahato'], 'adding a bookable host switches the current one off');
    assert.strictEqual(priya.slug, 'priya-sharma');
    assert.strictEqual(priya.email, 'priya@studio.test');
    assert.strictEqual(priya.availabilityKey, `host:${priya._id}`);

    const av = await call('GET', `/admin/api/meeting-availability?hostId=${priya._id}`);
    assert.strictEqual(av.status, 200);
    assert.strictEqual(av.body.data.host.name, 'Priya Sharma');
    const anil = (await call('GET', '/admin/api/meeting-availability')).body.data;
    assert.deepStrictEqual(av.body.data.days, anil.days, 'same days (weekends included) and slots as the default host');
    assert.ok(av.body.data.days[0].enabled && av.body.data.days[6].enabled, 'Sat and Sun open, like Anil');

    // From here on Priya keeps her own business hours, to prove the schedules are independent.
    const business = av.body.data.days.map((d) => ({
      weekday: d.weekday,
      enabled: d.weekday >= 1 && d.weekday <= 5,
      slots: d.slots.filter((x) => x >= '10:00' && x <= '18:45'),
    }));
    const put = await call('PUT', `/admin/api/meeting-availability?hostId=${priya._id}`, { days: business });
    assert.strictEqual(put.status, 200, JSON.stringify(put.body));
    assert.strictEqual(put.body.data.days[1].slots.length, 36);
  });

  await test("the copy follows the default host's current hours, but not their personal dates", async () => {
    const anil = (await call('GET', '/admin/api/meeting-availability')).body.data;
    const custom = anil.days.map((d) => (d.weekday === 0 ? { ...d, enabled: false } : d));
    await call('PUT', '/admin/api/meeting-availability', { days: custom, blockedDates: [day3] });
    try {
      const t = (await call('POST', '/admin/api/booking-hosts', { name: 'Copy Check', email: 'cc@studio.test' })).body.data;
      const av = (await call('GET', `/admin/api/meeting-availability?hostId=${t._id}`)).body.data;
      assert.strictEqual(av.days[0].enabled, false, 'Sunday off, as Anil has it now');
      assert.strictEqual(av.days[6].enabled, true);
      assert.deepStrictEqual(av.blockedDates, [], "Anil's blocked dates are not copied");
      await call('DELETE', `/admin/api/booking-hosts/${t._id}`);
    } finally {
      await call('PUT', '/admin/api/meeting-availability', { days: anil.days, blockedDates: anil.blockedDates });
    }
  });

  await test("a host still on the old untouched Mon–Fri seed gets the default host's week (weekends open)", async () => {
    const { hostDefaultConfig } = require('../src/utils/bookingWindow');
    const t = (await call('POST', '/admin/api/booking-hosts', { name: 'Old Seed', email: 'old@studio.test' })).body.data;
    const key = `host:${t._id}`;
    // Put the schedule back exactly as hosts added before this change got it.
    await MeetingAvailability.updateOne({ key }, { $set: { days: hostDefaultConfig().days, updatedBy: null } });
    invalidateAvailabilityCache(key);
    const av = (await call('GET', `/admin/api/meeting-availability?hostId=${t._id}`)).body.data;
    const anil = (await call('GET', '/admin/api/meeting-availability')).body.data;
    assert.deepStrictEqual(av.days, anil.days);
    assert.ok(av.days[0].enabled && av.days[6].enabled, 'Sat and Sun open');
    await call('DELETE', `/admin/api/booking-hosts/${t._id}`);
  });

  await test('a Mon–Fri schedule an admin saved is left exactly as saved', async () => {
    invalidateAvailabilityCache(`host:${priya._id}`);
    const av = (await call('GET', `/admin/api/meeting-availability?hostId=${priya._id}`)).body.data;
    assert.strictEqual(av.days[0].enabled, false);
    assert.strictEqual(av.days[6].enabled, false);
    assert.strictEqual(av.days[1].slots.length, 36);
  });

  await test('validation: a host needs a name and a valid email', async () => {
    assert.strictEqual((await call('POST', '/admin/api/booking-hosts', { email: 'x@y.z' })).status, 400);
    assert.strictEqual((await call('POST', '/admin/api/booking-hosts', { name: 'No Mail', email: 'nope' })).status, 400);
    assert.strictEqual((await call('POST', '/admin/api/booking-hosts', { name: 'Bad Pic', email: 'a@b.c', photo: 'javascript:alert(1)' })).status, 400);
  });

  await test('a duplicate name gets a unique slug', async () => {
    const { status, body } = await call('POST', '/admin/api/booking-hosts', { name: 'Priya Sharma', email: 'p2@studio.test' });
    assert.strictEqual(status, 201);
    assert.strictEqual(body.data.slug, 'priya-sharma-2');
    // Never booked → can be deleted, and its schedule goes with it.
    const del = await call('DELETE', `/admin/api/booking-hosts/${body.data._id}`);
    assert.strictEqual(del.status, 200, JSON.stringify(del.body));
    assert.strictEqual(await MeetingAvailability.countDocuments({ key: `host:${body.data._id}` }), 0);
  });

  await test('a new host starts not bookable unless asked', async () => {
    const { body } = await call('POST', '/admin/api/booking-hosts', { name: 'Quiet Host', email: 'quiet@studio.test' });
    assert.strictEqual(body.data.active, false);
    assert.deepStrictEqual(body.switchedOff, []);
    await call('DELETE', `/admin/api/booking-hosts/${body.data._id}`);
  });

  await test('only one host is everyday bookable: the website lists Priya alone; the card shows her, the assigned host', async () => {
    const { body } = await call('GET', '/api/contact/hosts');
    assert.deepStrictEqual(body.data.map((h) => h.name), ['Priya Sharma']);
    // Priya is the everyday host, so she is assigned; Anil is only the fallback.
    assert.strictEqual((await call('GET', '/api/contact/host')).body.data.id, String(priya._id));
    const anil = await BookingHost.findOne({ isDefault: true }).lean();
    assert.strictEqual(anil.active, false);
  });

  console.log('\nIndependent schedules');
  await test('the default host\'s booking does not mark the slot booked for another host', async () => {
    const { body } = await call('GET', `/api/contact/availability?date=${shared.date}&tz=Asia/Kolkata&host=${priya.slug}`);
    const slot = body.slots.find((s) => s.time === '11:00');
    assert.ok(slot, 'Priya offers 11:00');
    assert.strictEqual(slot.booked, false, 'Anil is booked at 11:00 but Priya is free');
    assert.strictEqual(body.slots.length, 96, 'every eligible host\'s hours combined (Anil is all-open)');
    assert.strictEqual(slot.hostId, String(priya._id), 'each slot names who takes it');
    // The slot hosts are listed once, public fields only.
    const p = body.hosts.find((h) => h.id === slot.hostId);
    assert.strictEqual(p.name, 'Priya Sharma');
    assert.strictEqual(p.email, undefined, 'no email or other internal field');
  });

  await test('a visitor books Priya at the same instant the default host is busy → 201, owned by Priya', async () => {
    const n = sent.length;
    const { status, body } = await book(shared, { host_id: priya._id, name: 'Rahul Verma' });
    assert.strictEqual(status, 201, JSON.stringify(body));
    priyaMeeting = body.data;
    assert.strictEqual(String(priyaMeeting.hostId), String(priya._id));
    assert.strictEqual(priyaMeeting.hostName, 'Priya Sharma');
    assert.strictEqual(priyaMeeting.slot_key, `${priya._id}|${shared.startUtc.slice(0, 16)}`);
    assert.deepStrictEqual(priyaMeeting.assignedTo, { name: 'Priya Sharma', email: 'priya@studio.test' });

    const mails = await waitForMail(n, 2);
    const owner = mails.find((m) => recipients(m) === 'owner@studio.test,priya@studio.test');
    assert.ok(owner, `owner-side request goes to owner + host, got ${mails.map(recipients)}`);
    assert.match(owner.html, /Priya Sharma/);
    const user = mails.find((m) => recipients(m) === 'visitor@client.test');
    assert.match(user.html, /discovery call with Priya Sharma/);
  });

  await test('Priya cannot be double-booked at that instant (409)', async () => {
    const { status } = await book(shared, { host_id: priya._id });
    assert.strictEqual(status, 409);
  });

  await test('a booking naming no host goes to whoever is bookable that day (Priya, taken → 409)', async () => {
    const { status } = await book(shared);
    assert.strictEqual(status, 409);
  });

  await test('simultaneous bookings for the same host and slot → one per host, the loser moves to the next free host', async () => {
    const s = slotOn(day2, '14:15');
    const res = await Promise.all([1, 2, 3].map(() => book(s, { host_id: priya._id })));
    const codes = res.map((r) => r.status).sort();
    // Priya takes one, Anil (free at 14:15) takes the next, the third finds both held.
    assert.deepStrictEqual(codes, [201, 201, 409], JSON.stringify(codes));
    const hostsBooked = res.filter((r) => r.status === 201).map((r) => String(r.body.data.hostId)).sort();
    assert.deepStrictEqual(hostsBooked, [String(priya._id), defaultHost.id].sort(), 'never the same host twice');
  });

  await test('each host\'s own hours gate their bookings', async () => {
    const early = slotOn(day2, '03:00');
    // Outside Priya's hours: only Anil (all-open) can take it, whoever the page named.
    const a = await book(early, { host_id: priya._id });
    assert.strictEqual(a.status, 201, JSON.stringify(a.body));
    assert.strictEqual(String(a.body.data.hostId), defaultHost.id);
    // Anil now holds 03:00 and Priya doesn't work then → refused, never Priya.
    const again = await book(early, { host_id: priya._id });
    assert.strictEqual(again.status, 409, JSON.stringify(again.body));
    assert.strictEqual(await Meeting.countDocuments({ hostId: priya._id, meeting_start_utc: new Date(early.startUtc) }), 0);
  });

  await test('saving one host\'s schedule leaves the other\'s untouched', async () => {
    const before = (await call('GET', '/admin/api/meeting-availability')).body.data;
    const pav = (await call('GET', `/admin/api/meeting-availability?hostId=${priya._id}`)).body.data;
    const save = await call('PUT', `/admin/api/meeting-availability?hostId=${priya._id}`, {
      days: pav.days, blockedDates: [day3],
    });
    assert.strictEqual(save.status, 200, JSON.stringify(save.body));
    assert.deepStrictEqual(save.body.data.blockedDates, [day3]);
    const after = (await call('GET', '/admin/api/meeting-availability')).body.data;
    assert.deepStrictEqual(after.blockedDates, before.blockedDates);
    assert.deepStrictEqual(after.days, before.days);
    // Stored blocked dates are kept but no longer applied: Priya, the assigned
    // (everyday) host, still takes the booking.
    const p = await book(slotOn(day3, '12:15'), { host_id: priya._id });
    assert.strictEqual(p.status, 201, JSON.stringify(p.body));
    assert.strictEqual(String(p.body.data.hostId), String(priya._id), 'old blocked date not applied');
    await setRoster({ dates: [{ date: day3, hostId: defaultHost.id }] });
    try {
      const a = await book(slotOn(day3, '12:00'));
      assert.strictEqual(a.status, 201, 'default host still bookable on Priya\'s blocked date');
    } finally { await clearRoster(); }
  });

  console.log('\nDate-specific hours');
  await test('a host\'s stored date-specific hours and blocked dates are kept but no longer applied', async () => {
    const pav = (await call('GET', `/admin/api/meeting-availability?hostId=${priya._id}`)).body.data;
    const save = await call('PUT', `/admin/api/meeting-availability?hostId=${priya._id}`, {
      days: pav.days, dateOverrides: [{ date: day2, slots: ['16:00', '16:15', '20:00'] }],
    });
    assert.strictEqual(save.status, 200, JSON.stringify(save.body));
    assert.deepStrictEqual(save.body.data.blockedDates, [day3], 'omitted blockedDates are kept');
    assert.strictEqual(save.body.data.dateOverrides.length, 1, 'stored, never deleted');

    // Only Priya's WEEKLY hours count now. With Anil's weekday off, the feed is her 10:00–18:45.
    const anil = (await call('GET', '/admin/api/meeting-availability')).body.data;
    const offOn = (date) => {
      const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
      return anil.days.map((d) => (d.weekday === wd ? { ...d, enabled: false } : d));
    };
    await call('PUT', '/admin/api/meeting-availability', { days: offOn(day2) });
    try {
      const feed = (await call('GET', `/api/contact/availability?date=${day2}&tz=Asia/Kolkata`)).body;
      assert.strictEqual(feed.slots.length, 36, 'her override is not applied');
      assert.strictEqual((await book(slotOn(day2, '20:00'))).status, 400, 'the override\'s extra hour is not offered');
      const b = await book(slotOn(day2, '10:00'));
      assert.strictEqual(String(b.body.data.hostId), String(priya._id));
      // Her stored blocked date (day3) doesn't stop her either.
      await call('PUT', '/admin/api/meeting-availability', { days: offOn(day3) });
      const c = await book(slotOn(day3, '10:00'));
      assert.strictEqual(c.status, 201, JSON.stringify(c.body));
      assert.strictEqual(String(c.body.data.hostId), String(priya._id), 'old host blocked date ignored');
    } finally {
      await call('PUT', '/admin/api/meeting-availability', { days: anil.days });
    }
  });

  await test("removing a date's own hours or a blocked date (as the ✕ sends it) clears it for good", async () => {
    const hid = String(priya._id);
    const cur = (await call('GET', `/admin/api/meeting-availability?hostId=${hid}`)).body.data;
    const extra = plusDays(day3, 7);
    await call('PUT', `/admin/api/meeting-availability?hostId=${hid}`, {
      days: cur.days, dateOverrides: [...cur.dateOverrides, { date: extra, slots: [] }], blockedDates: [...cur.blockedDates, extra],
    });
    const saved = (await call('GET', `/admin/api/meeting-availability?hostId=${hid}`)).body.data;
    assert.ok(saved.dateOverrides.some((o) => o.date === extra) && saved.blockedDates.includes(extra));
    const out = await call('PUT', `/admin/api/meeting-availability?hostId=${hid}`, {
      days: saved.days, minNoticeMinutes: saved.minNoticeMinutes, timezone: saved.timezone,
      blockedDates: saved.blockedDates.filter((d) => d !== extra),
      dateOverrides: saved.dateOverrides.filter((o) => o.date !== extra),
    });
    assert.strictEqual(out.status, 200, JSON.stringify(out.body));
    invalidateAvailabilityCache();
    const after = (await call('GET', `/admin/api/meeting-availability?hostId=${hid}`)).body.data;
    assert.ok(!after.dateOverrides.some((o) => o.date === extra), 'date-specific entry gone after reload');
    assert.ok(!after.blockedDates.includes(extra), 'blocked date gone after reload');
    assert.deepStrictEqual(after.dateOverrides, cur.dateOverrides, 'the other entries are untouched');
  });

  await test('an invalid override is refused (400)', async () => {
    const pav = (await call('GET', `/admin/api/meeting-availability?hostId=${priya._id}`)).body.data;
    const bad = await call('PUT', `/admin/api/meeting-availability?hostId=${priya._id}`, {
      days: pav.days, dateOverrides: [{ date: day2, slots: ['16:07'] }],
    });
    assert.strictEqual(bad.status, 400);
  });

  console.log('\nAdmin meetings');
  await test('the meetings list filters by host; the default host owns legacy meetings', async () => {
    const mine = (await call('GET', `/admin/api/meetings?hostId=${defaultHost.id}&limit=100`)).body.data;
    assert.ok(mine.some((m) => String(m._id) === legacyId), 'legacy meeting is the default host\'s');
    assert.ok(mine.every((m) => !m.hostId || String(m.hostId) === defaultHost.id));
    const hers = (await call('GET', `/admin/api/meetings?hostId=${priya._id}&limit=100`)).body.data;
    assert.ok(hers.length >= 2 && hers.every((m) => String(m.hostId) === String(priya._id)));
    const all = (await call('GET', '/admin/api/meetings?limit=100')).body;
    assert.strictEqual(all.pagination.total, mine.length + hers.length);
  });

  await test('both hosts\' meetings at the same instant can be confirmed', async () => {
    const a = await call('PUT', `/admin/api/meetings/${legacyId}/confirm`);
    assert.strictEqual(a.status, 200, JSON.stringify(a.body));
    const p = await call('PUT', `/admin/api/meetings/${priyaMeeting._id}/confirm`);
    assert.strictEqual(p.status, 200, JSON.stringify(p.body));
    const ev = events.get(p.body.data.google_event_id);
    assert.ok(ev.attendees.some((x) => x.email === 'priya@studio.test'), 'host is on the calendar invite');
  });

  await test('the reschedule picker reads the meeting\'s own host schedule', async () => {
    const { body } = await call('GET', `/admin/api/meetings/availability?date=${day1}&excludeId=${priyaMeeting._id}`);
    assert.strictEqual(body.hostName, 'Priya Sharma');
    assert.strictEqual(body.slots.length, 36);
    assert.ok(!body.booked.includes('11:00'), 'her own meeting is excluded');
    const def = (await call('GET', `/admin/api/meetings/availability?date=${day1}&excludeId=${legacyId}`)).body;
    assert.strictEqual(def.slots.length, 96, 'default host is all-open');
  });

  await test('reschedule honours the meeting\'s host schedule and only that host\'s bookings', async () => {
    const out = await call('PUT', `/admin/api/meetings/${priyaMeeting._id}/reschedule`, { meetingDate: day1, meetingTime: '08:00' });
    assert.strictEqual(out.status, 400, 'outside Priya\'s hours');
    const legacy = await Meeting.findById(legacyId).lean();
    assert.strictEqual(legacy.status, 'confirmed');
    const ok = await call('PUT', `/admin/api/meetings/${priyaMeeting._id}/reschedule`, { meetingDate: day1, meetingTime: '11:30' });
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
    assert.strictEqual(ok.body.data.slot_key, `${priya._id}|${slotOn(day1, '11:30').startUtc.slice(0, 16)}`);
  });

  console.log('\nActivate / deactivate / delete');
  await test('switching the everyday host off gives unscheduled days to the default host', async () => {
    const off = await call('PUT', `/admin/api/booking-hosts/${priya._id}/status`, { active: false });
    assert.strictEqual(off.status, 200, JSON.stringify(off.body));
    assert.strictEqual(await BookingHost.countDocuments({ active: true }), 0);
    assert.strictEqual((await call('GET', '/api/contact/host')).body.data.id, defaultHost.id);
    const on = await call('PUT', `/admin/api/booking-hosts/${priya._id}/status`, { active: true });
    assert.strictEqual(on.status, 200);
  });

  await test('switching another host on switches the previous one off; the website follows', async () => {
    const on = await call('PUT', `/admin/api/booking-hosts/${defaultHost.id}/status`, { active: true });
    assert.strictEqual(on.status, 200, JSON.stringify(on.body));
    assert.deepStrictEqual(on.body.switchedOff, ['Priya Sharma']);
    assert.strictEqual(await BookingHost.countDocuments({ active: true }), 1);
    assert.strictEqual((await call('GET', '/api/contact/host')).body.data.id, defaultHost.id);
    const list = (await call('GET', '/api/contact/hosts')).body.data;
    assert.deepStrictEqual(list.map((h) => h.name), ['Anil Mahato']);
    // The switched-off host can't be booked — naming them books the day's host; their meetings are untouched.
    const named = await book(slotOn(day1, '15:00'), { host_id: priya._id });
    assert.strictEqual(named.status, 201, JSON.stringify(named.body));
    assert.strictEqual(String(named.body.data.hostId), defaultHost.id);
    await Meeting.deleteOne({ _id: named.body.data._id });
    const feed = (await call('GET', `/api/contact/availability?date=${day1}&host=${priya._id}`)).body;
    assert.strictEqual(feed.host.id, defaultHost.id, 'the feed shows the day\'s host, whatever is asked');
    assert.strictEqual((await Meeting.findById(priyaMeeting._id).lean()).status, 'confirmed');
    // And back: the edit form's checkbox does the same.
    const back = await call('PUT', `/admin/api/booking-hosts/${priya._id}`, { active: true });
    assert.strictEqual(back.status, 200, JSON.stringify(back.body));
    assert.deepStrictEqual(back.body.switchedOff, ['Anil Mahato']);
    assert.strictEqual(await BookingHost.countDocuments({ active: true }), 1);
  });

  await test('the bookable default host gets the notifications at its own email', async () => {
    // Anil's host email differs from the owner address → he is added.
    const upd = await call('PUT', `/admin/api/booking-hosts/${defaultHost.id}`, { email: 'anil@studio.test', active: true });
    assert.strictEqual(upd.status, 200, JSON.stringify(upd.body));
    const n = sent.length;
    const b = await book(slotOn(day3, '13:00'), { host_id: defaultHost.id });
    assert.strictEqual(b.status, 201, JSON.stringify(b.body));
    assert.deepStrictEqual(b.body.data.assignedTo, { name: 'Anil Mahato', email: 'anil@studio.test' });
    const mails = await waitForMail(n, 2);
    assert.ok(mails.some((m) => recipients(m) === 'anil@studio.test,owner@studio.test'),
      `owner-side request goes to owner + Anil, got ${mails.map(recipients)}`);
    // A WhatsApp-agent style booking (no host named) books whoever is bookable — Anil here.
    const wa = await book(slotOn(day3, '13:30'));
    assert.strictEqual(wa.status, 201);
    assert.strictEqual(String(wa.body.data.hostId), defaultHost.id);
    await call('PUT', `/admin/api/booking-hosts/${priya._id}/status`, { active: true });
  });

  await test('deleting the everyday host gives its days to the default host and drops its schedule entries', async () => {
    const t = (await call('POST', '/admin/api/booking-hosts', { name: 'Temp Host', email: 't@studio.test', active: true })).body.data;
    const sat = istDateOn(6, 40);
    await setRoster({ dates: [{ date: sat, hostId: t._id }] });
    const scheduledOn = async (d) => (await call('GET', `/admin/api/booking-hosts/roster/preview?from=${d}&days=1`)).body.data[0].hostId;
    assert.strictEqual(await scheduledOn(sat), String(t._id));
    assert.strictEqual((await call('DELETE', `/admin/api/booking-hosts/${t._id}`)).status, 200);
    const r = (await call('GET', '/admin/api/booking-hosts/roster')).body.data;
    assert.deepStrictEqual(r.dates, []);
    assert.strictEqual(await scheduledOn(sat), defaultHost.id);
    await call('PUT', `/admin/api/booking-hosts/${priya._id}/status`, { active: true });
  });

  await test('a host with meetings cannot be deleted (409); the default host never (400)', async () => {
    assert.strictEqual((await call('DELETE', `/admin/api/booking-hosts/${priya._id}`)).status, 409);
    const def = (await call('GET', '/admin/api/booking-hosts')).body.data.find((h) => h.isDefault);
    assert.strictEqual((await call('DELETE', `/admin/api/booking-hosts/${def._id}`)).status, 400);
    assert.ok(def.meetingCount >= 1);
  });

  await test('renaming a host updates the name on their upcoming meetings', async () => {
    const r = await call('PUT', `/admin/api/booking-hosts/${priya._id}`, { name: 'Priya S.', email: 'priya.s@studio.test' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    const m = await Meeting.findById(priyaMeeting._id).lean();
    assert.strictEqual(m.hostName, 'Priya S.');
    assert.deepStrictEqual(m.assignedTo, { name: 'Priya S.', email: 'priya.s@studio.test' });
    assert.strictEqual(r.body.data.slug, 'priya-sharma', 'slug stays unless changed');
  });

  console.log('\nThe booking page host');
  await test('GET /api/contact/host returns the assigned host (the everyday host, else the default host), public fields only', async () => {
    const monday = istDateOn(1, 30);
    const everyday = await BookingHost.findOne({ active: true }).sort({ sortOrder: 1, createdAt: 1 }).lean();
    const out = await call('GET', `/api/contact/host?date=${monday}`);
    assert.strictEqual(out.status, 200);
    assert.strictEqual(out.body.data.id, everyday && !everyday.isDefault ? String(everyday._id) : defaultHost.id);
    assert.strictEqual(out.body.data.email, undefined, 'public fields only');
  });

  await test('nobody switched on and no schedule → the default host; statuses untouched', async () => {
    await BookingHost.updateMany({}, { $set: { active: false } });
    try {
      assert.strictEqual((await call('GET', '/api/contact/host')).body.data.id, defaultHost.id);
      assert.strictEqual(await BookingHost.countDocuments({ active: true }), 0, 'reading never switches anyone on');
    } finally {
      await BookingHost.updateOne({ _id: priya._id }, { $set: { active: true } });
    }
  });

  await test('several bookable (older data) → the lowest display order, then the first added', async () => {
    await BookingHost.updateMany({}, { $set: { active: true, sortOrder: 0 } });
    const def = await BookingHost.findOne({ isDefault: true }).lean();
    assert.strictEqual((await call('GET', '/api/contact/host')).body.data.id, String(def._id));
    await BookingHost.updateOne({ _id: def._id }, { $set: { sortOrder: 5 } });
    assert.strictEqual((await call('GET', '/api/contact/host')).body.data.id, String(priya._id));
  });

  await test('an unknown host is refused on booking; the feed ignores a host parameter', async () => {
    assert.strictEqual((await book(slotOn(day1, '16:00'), { host_id: 'nobody' })).status, 400);
    assert.strictEqual((await call('GET', `/api/contact/availability?date=${day1}&host=nobody`)).status, 200);
    // Back to a clean state for the schedule tests: Priya everyday, normal order.
    await BookingHost.updateOne({ isDefault: true }, { $set: { sortOrder: 0, active: false } });
    await BookingHost.updateOne({ _id: priya._id }, { $set: { sortOrder: 1, active: true } });
  });

  console.log('\nBookable schedule (day-wise)');
  const sat = istDateOn(6, 20);
  const sun = plusDays(sat, 1);
  const mon = plusDays(sat, 2);
  const farMonday = istDateOn(1, 75);
  const farMonth = farMonday.slice(0, 7);

  await test('precedence: specific date → month → weekday → everyday host → default host', async () => {
    const save = await setRoster({
      weekly: [{ weekday: 6, hostId: defaultHost.id }],
      months: [{ month: farMonth, hostId: defaultHost.id }],
      dates: [{ date: sun, hostId: defaultHost.id }, { date: plusDays(farMonday, 1), hostId: String(priya._id) }],
    });
    assert.strictEqual(save.status, 200, JSON.stringify(save.body));
    // The schedule decides who is SCHEDULED (the admin preview shows it).
    const who = async (d) => (await call('GET', `/admin/api/booking-hosts/roster/preview?from=${d}&days=1`)).body.data[0].hostId;
    assert.strictEqual(await who(sat), defaultHost.id, 'Saturday rule');
    assert.strictEqual(await who(sun), defaultHost.id, 'specific date');
    assert.strictEqual(await who(mon), String(priya._id), 'no rule → everyday host');
    assert.strictEqual(await who(farMonday), defaultHost.id, 'month rule');
    assert.strictEqual(await who(plusDays(farMonday, 1)), String(priya._id), 'a date beats its month');
    const pv = (await call('GET', `/admin/api/booking-hosts/roster/preview?from=${sat}&days=3`)).body.data;
    assert.deepStrictEqual(pv.map((x) => x.source), ['weekday', 'date', 'everyday']);
    assert.deepStrictEqual(pv.map((x) => x.hostName), ['Anil Mahato', 'Anil Mahato', 'Priya S.']);
  });

  await test("the booking page feed follows the schedule: the day's host and that host's own hours", async () => {
    const satFeed = (await call('GET', `/api/contact/availability?date=${sat}&tz=Asia/Kolkata`)).body;
    assert.strictEqual(satFeed.host.id, defaultHost.id);
    assert.ok(satFeed.slots.length > 36, 'Anil\'s all-day hours on his Saturday');
    const nextSun = plusDays(sun, 7); // not scheduled → Priya, who doesn't work Sundays → Anil takes it
    const sunFeed = (await call('GET', `/api/contact/availability?date=${nextSun}&tz=Asia/Kolkata`)).body;
    assert.strictEqual(sunFeed.host.id, defaultHost.id, 'the default host covers Priya\'s day off');
    assert.ok(sunFeed.slots.length > 0);
    const monthOf = async (d) => (await call('GET', `/api/contact/availability?month=${d.slice(0, 7)}&tz=Asia/Kolkata`)).body.openDates;
    assert.ok((await monthOf(sat)).includes(sat), 'scheduled Saturday is open');
    assert.ok((await monthOf(nextSun)).includes(nextSun), 'Priya\'s Sunday is open, with Anil');
  });

  await test('a booking goes to the host bookable that day, who gets the emails; a stale host is reassigned', async () => {
    const n = sent.length;
    const b = await book(slotOn(sat, '21:00'));
    assert.strictEqual(b.status, 201, JSON.stringify(b.body));
    assert.strictEqual(String(b.body.data.hostId), defaultHost.id);
    const mails = await waitForMail(n, 2);
    assert.ok(mails.some((m) => recipients(m) === 'anil@studio.test,owner@studio.test'), `${mails.map(recipients)}`);
    // A host the page showed who can't take that time → the booking goes to one who can.
    const stale = await book(slotOn(sat, '21:15'), { host_id: String(priya._id) });
    assert.strictEqual(stale.status, 201, JSON.stringify(stale.body));
    assert.strictEqual(String(stale.body.data.hostId), defaultHost.id);
    assert.strictEqual(stale.body.host.id, defaultHost.id, 'the response names the assigned host');
    // Both free → the assigned host (Priya, the everyday host) gets it, not
    // Anil, although he is first in display order; whoever the page named.
    const first = await book(slotOn(mon, '11:00'), { host_id: defaultHost.id });
    assert.strictEqual(first.status, 201, JSON.stringify(first.body));
    assert.strictEqual(String(first.body.data.hostId), String(priya._id));
    assert.deepStrictEqual(first.body.data.assignedTo, { name: 'Priya S.', email: 'priya.s@studio.test' });
    assert.strictEqual(first.body.host.id, String(priya._id), 'the response names the assigned host');
    // Priya now booked at 11:00 → Anil, the fallback, takes the same time.
    const second = await book(slotOn(mon, '11:00'));
    assert.strictEqual(second.status, 201, JSON.stringify(second.body));
    assert.strictEqual(String(second.body.data.hostId), defaultHost.id);
    // Display order never decides who takes a time.
    await BookingHost.updateOne({ _id: priya._id }, { $set: { sortOrder: 9 } });
    try {
      const ok = await book(slotOn(mon, '11:15'));
      assert.strictEqual(String(ok.body.data.hostId), String(priya._id));
      assert.strictEqual((await call('GET', `/api/contact/host?date=${mon}`)).body.data.id, String(priya._id));
    } finally {
      await BookingHost.updateOne({ _id: priya._id }, { $set: { sortOrder: 1 } });
    }
  });

  await test('schedule validation; an empty host clears an entry', async () => {
    assert.strictEqual((await setRoster({ dates: [{ date: '2026-02-30', hostId: defaultHost.id }] })).status, 400);
    assert.strictEqual((await setRoster({ months: [{ month: '2026-13', hostId: defaultHost.id }] })).status, 400);
    assert.strictEqual((await setRoster({ weekly: [{ weekday: 9, hostId: defaultHost.id }] })).status, 400);
    assert.strictEqual((await setRoster({ weekly: [{ weekday: 1, hostId: new mongoose.Types.ObjectId().toString() }] })).status, 400);
    const cleared = await setRoster({ weekly: [{ weekday: 6, hostId: '' }] });
    assert.strictEqual(cleared.status, 200);
    assert.deepStrictEqual(cleared.body.data.weekly, []);
    assert.strictEqual(cleared.body.data.dates.length, 2, 'omitted lists are kept');
    await clearRoster();
  });

  console.log('\nAssigned host first, then the fallback');
  /* Fixture: Anil (the founder) is all-open and first in display order (0);
     Priya is the everyday host, Mon–Fri 10:00–18:45, second (1). With no
     schedule rule, Priya is the assigned host and Anil the fallback, whatever
     the display order. A host is
     unavailable at a time when it is outside their weekly hours or they are
     already booked then. Dates and times closed for everyone are set on the
     Booking Calendar (next section). Each scenario restores what it changed
     and never edits a host's status. */
  const hid = String(priya._id);
  const avOf = async (id) => (await call('GET', `/admin/api/meeting-availability${id ? `?hostId=${id}` : ''}`)).body.data;
  const putAv = (id, body) => call('PUT', `/admin/api/meeting-availability${id ? `?hostId=${id}` : ''}`, body);
  const dayFeed = async (d) => (await call('GET', `/api/contact/availability?date=${d}&tz=Asia/Kolkata`)).body;
  const openIn = async (d) => (await call('GET', `/api/contact/availability?month=${d.slice(0, 7)}&tz=Asia/Kolkata`)).body.openDates;
  const freeOf = (feed) => feed.slots.filter((x) => !x.booked);
  const timesOf = (feed) => feed.slots.map((x) => x.time);
  const priyaAv0 = await avOf(hid);
  const anilAv0 = await avOf('');
  const restore = async () => {
    await putAv(hid, { days: priyaAv0.days });
    await putAv('', { days: anilAv0.days });
  };
  const wdOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
  /* `av`'s week with `date`'s weekday changed by `fn`. */
  const weekWith = (av, date, fn) => av.days.map((d) => (d.weekday === wdOf(date) ? fn(d) : d));
  const dayOff = (av, date) => weekWith(av, date, (d) => ({ ...d, enabled: false }));
  const d1 = istDateOn(2, 30); // Tue
  const d2 = istDateOn(6, 30); // Sat
  const d3 = istDateOn(4, 30); // Thu
  const d5 = istDateOn(1, 37); // Mon

  await test('fixture: Anil first in display order, Priya second and the everyday host', async () => {
    const anil = await BookingHost.findOne({ isDefault: true }).lean();
    const p = await BookingHost.findById(hid).lean();
    assert.strictEqual(anil.sortOrder, 0);
    assert.strictEqual(p.sortOrder, 1);
    assert.strictEqual(p.active, true);
  });

  await test('scenario 1: Anil not available that day → the date stays open and the booking goes to Priya', async () => {
    await putAv('', { days: dayOff(anilAv0, d1) });
    try {
      assert.ok((await openIn(d1)).includes(d1), 'the date is still selectable');
      const feed = await dayFeed(d1);
      assert.strictEqual(freeOf(feed).length, 36, 'Priya\'s times are offered');
      assert.strictEqual(feed.host.id, hid, 'the card shows who will take the call');
      const b = await book(slotOn(d1, '15:00'), { host_id: defaultHost.id });
      assert.strictEqual(b.status, 201, JSON.stringify(b.body));
      assert.strictEqual(String(b.body.data.hostId), hid, 'never Anil on his day off');
      assert.strictEqual(b.body.host.id, hid, 'the response names the assigned host');
      assert.strictEqual((await book(slotOn(d1, '20:00'))).status, 400, 'outside Priya\'s hours nobody is free');
      const anil = await BookingHost.findOne({ isDefault: true }).lean();
      assert.strictEqual(anil.active, false, 'no status changed');
      assert.strictEqual((await BookingHost.findById(hid).lean()).active, true);
    } finally { await restore(); }
  });

  await test('Priya not working (Saturday) → visitors see Anil\'s times; he takes them, never double-booked', async () => {
    assert.ok((await openIn(d2)).includes(d2));
    const feed = await dayFeed(d2);
    assert.strictEqual(freeOf(feed).length, 96);
    const b = await book(slotOn(d2, '11:00'), { host_id: hid });
    assert.strictEqual(String(b.body.data.hostId), defaultHost.id);
    assert.strictEqual((await book(slotOn(d2, '11:00'))).status, 409, 'Anil held, Priya off → no double booking');
  });

  await test('both free → the assigned host takes it; a booked slot stays open while the fallback is free', async () => {
    let feed = await dayFeed(d3);
    assert.strictEqual(feed.slots.find((x) => x.time === '12:00').hostId, hid, 'the page shows Priya for 12:00');
    const first = await book(slotOn(d3, '12:00'), { host_id: defaultHost.id });
    assert.strictEqual(String(first.body.data.hostId), hid, 'Priya (assigned) before Anil (fallback), display order aside');
    feed = await dayFeed(d3);
    const at12 = feed.slots.find((x) => x.time === '12:00');
    assert.strictEqual(at12.booked, false, 'Priya is booked at 12:00 but Anil is free');
    assert.strictEqual(at12.hostId, defaultHost.id, 'the page now shows Anil for 12:00');
    const second = await book(slotOn(d3, '12:00'));
    assert.strictEqual(String(second.body.data.hostId), defaultHost.id, 'falls back to Anil automatically');
    const third = await book(slotOn(d3, '12:00'));
    assert.strictEqual(third.status, 409, 'both held → no double booking');
    feed = await dayFeed(d3);
    assert.strictEqual(feed.slots.find((x) => x.time === '12:00').booked, true, 'disabled only once everyone is booked');
    assert.ok((await openIn(d3)).includes(d3));
  });

  await test('scenario 4 (dates): no eligible host available → only then is the date disabled', async () => {
    await putAv(hid, { days: dayOff(priyaAv0, d5) });
    await putAv('', { days: dayOff(anilAv0, d5) });
    try {
      assert.ok(!(await openIn(d5)).includes(d5), 'greyed out');
      const feed = await dayFeed(d5);
      assert.strictEqual(freeOf(feed).length, 0);
      assert.strictEqual((await book(slotOn(d5, '11:00'))).status, 400);
    } finally { await restore(); }
    assert.ok((await openIn(d5)).includes(d5), 'reopens with the hosts\' hours');
  });

  await test('admin preview: the scheduled host, the day host, and whether visitors can book the date', async () => {
    await putAv(hid, { days: dayOff(priyaAv0, d1) });
    try {
      const pv = (await call('GET', `/admin/api/booking-hosts/roster/preview?from=${d1}&days=1`)).body.data[0];
      assert.strictEqual(pv.hostId, hid, 'scheduled: Priya');
      assert.strictEqual(pv.takenById, defaultHost.id);
      assert.strictEqual(pv.fallback, true);
      assert.strictEqual(pv.open, true);
    } finally { await restore(); }
  });

  const slotHost0 = (feed, time) => feed.slots.find((x) => x.time === time)?.hostId;
  let raviIdCache = null;
  const raviId0 = () => raviIdCache;

  console.log('\nPer-slot assignment');
  const bt2 = istDateOn(3, 44); // Wed
  const bt3 = istDateOn(4, 44); // Thu
  const bt4 = istDateOn(5, 44); // Fri

  await test('scenario 2: Priya (assigned) not available 14:00–15:00 → Anil takes those times; Priya keeps the rest; date and time unchanged', async () => {
    const gap = ['14:00', '14:15', '14:30', '14:45'];
    await putAv(hid, { days: weekWith(priyaAv0, bt2, (d) => ({ ...d, slots: d.slots.filter((x) => !gap.includes(x)) })) });
    try {
      const feed = await dayFeed(bt2);
      assert.strictEqual(freeOf(feed).length, 96, 'nothing hidden: Anil covers Priya\'s gap');
      assert.strictEqual(feed.slots.find((x) => x.time === '14:30').hostId, defaultHost.id);
      assert.strictEqual(feed.slots.find((x) => x.time === '15:00').hostId, hid);
      const inGap = await book(slotOn(bt2, '14:30'), { host_id: hid });
      assert.strictEqual(inGap.status, 201, JSON.stringify(inGap.body));
      assert.strictEqual(String(inGap.body.data.hostId), defaultHost.id, 'falls back to Anil');
      assert.strictEqual(inGap.body.data.meetingDate, bt2, 'date unchanged');
      assert.strictEqual(inGap.body.data.meetingTime, '14:30', 'time unchanged');
      assert.strictEqual(String((await book(slotOn(bt2, '13:45'))).body.data.hostId), hid);
      assert.strictEqual(String((await book(slotOn(bt2, '15:00'))).body.data.hostId), hid);
      // Anil now holds 14:30 and Priya doesn't work then → only that time is disabled.
      const after = await dayFeed(bt2);
      assert.strictEqual(after.slots.find((x) => x.time === '14:30').booked, true);
      assert.strictEqual(after.slots.find((x) => x.time === '14:45').booked, false);
      assert.strictEqual((await book(slotOn(bt2, '14:30'))).status, 409);
    } finally { await restore(); }
  });

  await test('scenario 3: a date assigned to Ravi → Ravi first, then every host in sort order', async () => {
    const t = await call('POST', '/admin/api/booking-hosts', { name: 'Ravi Kumar', email: 'ravi@studio.test' });
    assert.strictEqual(t.status, 201, JSON.stringify(t.body));
    const ravi = t.body.data;
    raviIdCache = String(ravi._id);
    await BookingHost.updateOne({ _id: ravi._id }, { $set: { sortOrder: 2 } });
    await setRoster({ dates: [{ date: bt3, hostId: ravi._id }] }); // Ravi is assigned on bt3
    try {
      assert.strictEqual((await dayFeed(bt3)).host.id, String(ravi._id), 'the card shows Ravi that day');
      assert.strictEqual(String((await book(slotOn(bt3, '12:15'))).body.data.hostId), String(ravi._id));
      // Ravi booked → Anil (sort 0), then Priya (sort 1).
      assert.strictEqual(String((await book(slotOn(bt3, '12:15'))).body.data.hostId), defaultHost.id);
      const feed = await dayFeed(bt3);
      assert.strictEqual(feed.slots.find((x) => x.time === '12:15').booked, false, 'the slot stays enabled');
      assert.strictEqual(feed.slots.find((x) => x.time === '12:15').hostId, hid);
      const b = await book(slotOn(bt3, '12:15'));
      assert.strictEqual(b.status, 201, JSON.stringify(b.body));
      assert.strictEqual(String(b.body.data.hostId), hid);
      assert.strictEqual((await book(slotOn(bt3, '12:15'))).status, 409, 'every host booked');
      // On other dates Ravi is a fallback too, after the everyday host.
      const r2 = await book(slotOn(plusDays(bt3, 7), '11:00'));
      assert.strictEqual(String(r2.body.data.hostId), hid, 'the everyday host first');
    } finally { await clearRoster(); }
  });

  await test('scenario 4: every host unavailable at a time → only that time is disabled', async () => {
    // Anil off 12:00–13:00 that day; Priya, then Ravi, booked at 12:30.
    const gap = ['12:00', '12:15', '12:30', '12:45'];
    await putAv('', { days: weekWith(anilAv0, bt4, (d) => ({ ...d, slots: d.slots.filter((x) => !gap.includes(x)) })) });
    try {
      assert.strictEqual(String((await book(slotOn(bt4, '12:30'))).body.data.hostId), hid);
      assert.strictEqual(slotHost0(await dayFeed(bt4), '12:30'), raviId0(), 'Ravi, next in sort order, covers');
      assert.strictEqual(String((await book(slotOn(bt4, '12:30'))).body.data.hostId), raviId0());
      const feed = await dayFeed(bt4);
      assert.strictEqual(feed.slots.find((x) => x.time === '12:30').booked, true);
      assert.strictEqual(feed.slots.find((x) => x.time === '12:15').booked, false, 'Priya covers 12:15');
      assert.ok(timesOf(feed).includes('13:00'));
      assert.ok((await openIn(bt4)).includes(bt4), 'the date stays open');
      assert.strictEqual((await book(slotOn(bt4, '12:30'))).status, 409);
    } finally { await restore(); }
  });

  await test('simultaneous requests for one time → one per host (assigned, then sort order), the rest refused', async () => {
    const s = slotOn(bt4, '10:30');
    const res = await Promise.all([1, 2, 3, 4].map(() => book(s)));
    assert.deepStrictEqual(res.map((r) => r.status).sort(), [201, 201, 201, 409]);
    const held = await Meeting.find({ meeting_start_utc: new Date(s.startUtc), status: 'pending' }).lean();
    assert.strictEqual(held.length, 3, 'exactly one meeting per host');
    assert.deepStrictEqual(held.map((m) => String(m.hostId)).sort(), [hid, defaultHost.id, raviId0()].sort());
  });

  console.log('\nBlock Host (a blocked host is skipped; the next in sort order takes the time)');
  const huUrl = (rest = '') => `/admin/api/host-unavailability${rest}`;
  const blocksOf = async (id) => (await call('GET', huUrl(`?hostId=${id}`))).body.data.blocks;
  const block = (body) => call('POST', huUrl(), body);
  const unblock = (id) => call('DELETE', huUrl(`/${id}`));
  const hu1 = istDateOn(2, 58); // Tue
  const hu2 = istDateOn(3, 58); // Wed
  const hu3 = istDateOn(4, 58); // Thu
  const hu4 = istDateOn(5, 58); // Fri
  /* Anil is the assigned host on these dates, so each test checks that a
     block never moves a booking away from the assigned host. */
  await setRoster({
    dates: [hu1, hu2, hu3, plusDays(hu3, 7), plusDays(hu4, 7), plusDays(hu2, 7)]
      .map((date) => ({ date, hostId: defaultHost.id })),
  });

  await test('admin blocks a whole date for Anil: stored in its own collection, listed per host, validated', async () => {
    const anilAvBefore = await avOf('');
    const r = await block({ hostId: defaultHost.id, kind: 'date', date: hu1, allDay: true, note: 'Travel' });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    assert.deepStrictEqual(r.body.data.blocks.map((b) => [b.kind, b.date, b.start, b.end, b.allDay, b.note]),
      [['date', hu1, '00:00', '24:00', true, 'Travel']]);
    assert.deepStrictEqual(await blocksOf(hid), [], 'Priya has none');
    const anilAvAfter = await avOf('');
    assert.deepStrictEqual(anilAvAfter.days, anilAvBefore.days, 'Booking Availability untouched');
    assert.deepStrictEqual(anilAvAfter.blockedDates, anilAvBefore.blockedDates);
    // Saving Booking Availability never touches the blocks.
    await putAv('', { days: anilAvBefore.days });
    assert.strictEqual((await blocksOf(defaultHost.id)).length, 1);

    assert.strictEqual((await block({ hostId: defaultHost.id, kind: 'date', date: hu1, start: '10:00', end: '11:00' })).status, 400, 'overlaps the whole-day block');
    assert.strictEqual((await block({ hostId: defaultHost.id, kind: 'date', date: hu2, start: '11:00', end: '10:00' })).status, 400, 'end before start');
    assert.strictEqual((await block({ hostId: defaultHost.id, kind: 'date', date: hu2, start: '10:10', end: '11:00' })).status, 400, 'off the grid');
    assert.strictEqual((await block({ hostId: defaultHost.id, kind: 'date', date: '2020-01-06', allDay: true })).status, 400, 'in the past');
    assert.strictEqual((await block({ hostId: defaultHost.id, kind: 'weekly', weekday: 9, allDay: true })).status, 400, 'not a weekday');
    assert.strictEqual((await block({ hostId: 'nobody', kind: 'date', date: hu2, allDay: true })).status, 404, 'unknown host');
  });

  /* A blocked host can't take the blocked times: the next available host in
     sort order (Anil 0, Priya 1, Ravi 2) does. Anil is the assigned host on
     these dates (set above). Only the blocked times move, never more. */
  await test('Anil blocked for a whole date → the date stays open; the next host in sort order takes it', async () => {
    assert.ok((await openIn(hu1)).includes(hu1), 'the date is still selectable');
    const feed = await dayFeed(hu1);
    assert.ok(freeOf(feed).every((x) => x.hostId !== defaultHost.id), 'Anil is never shown that day');
    assert.strictEqual(slotHost0(feed, '15:00'), hid, 'Priya (sort 1) in her hours');
    assert.strictEqual(slotHost0(feed, '20:00'), raviId0(), 'Ravi (sort 2) outside Priya\'s hours');
    assert.strictEqual(feed.host.id, hid, 'the card shows the lowest available host in sort order');
    const b = await book(slotOn(hu1, '15:00'), { host_id: defaultHost.id });
    assert.strictEqual(b.status, 201, JSON.stringify(b.body));
    assert.strictEqual(String(b.body.data.hostId), hid, 'never Anil while blocked');
    assert.strictEqual(b.body.host.id, hid, 'the response names the host booked');
    assert.strictEqual(String((await book(slotOn(hu1, '20:00'))).body.data.hostId), raviId0());
    assert.strictEqual((await BookingHost.findOne({ isDefault: true }).lean()).active, false, 'no status changed');
  });

  await test('Anil blocked 14:00–15:00 → only those times move; Anil keeps the rest', async () => {
    const r = await block({ hostId: defaultHost.id, kind: 'date', date: hu2, start: '14:00', end: '15:00' });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    const feed = await dayFeed(hu2);
    assert.strictEqual(freeOf(feed).length, 96, 'nothing hidden while another host is free');
    assert.strictEqual(slotHost0(feed, '13:45'), defaultHost.id);
    assert.strictEqual(slotHost0(feed, '14:30'), hid);
    assert.strictEqual(slotHost0(feed, '15:00'), defaultHost.id, 'the end is not included');
    const inBlock = await book(slotOn(hu2, '14:30'), { host_id: defaultHost.id });
    assert.strictEqual(String(inBlock.body.data.hostId), hid, 'Priya, next in sort order');
    assert.strictEqual(inBlock.body.data.meetingTime, '14:30', 'time unchanged');
    assert.strictEqual(String((await book(slotOn(hu2, '14:30'))).body.data.hostId), raviId0());
    assert.strictEqual((await book(slotOn(hu2, '14:30'))).status, 409, 'Anil blocked, the others booked');
    assert.strictEqual(String((await book(slotOn(hu2, '13:45'))).body.data.hostId), defaultHost.id);
  });

  await test('a single slot blocked → only that slot moves', async () => {
    const r = await block({ hostId: defaultHost.id, kind: 'date', date: hu2, start: '16:00', end: '16:15' });
    assert.strictEqual(r.status, 201);
    const feed = await dayFeed(hu2);
    assert.strictEqual(slotHost0(feed, '16:00'), hid);
    assert.strictEqual(slotHost0(feed, '16:15'), defaultHost.id);
    assert.strictEqual(String((await book(slotOn(hu2, '16:00'))).body.data.hostId), hid);
  });

  await test('weekly block (every Thursday, all day) → Thursdays go to the next host; removing it brings Anil back', async () => {
    const wd = wdOf(hu3);
    const r = await block({ hostId: defaultHost.id, kind: 'weekly', weekday: wd, allDay: true });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    const weekly = r.body.data.blocks.find((b) => b.kind === 'weekly');
    for (const d of [hu3, plusDays(hu3, 7)]) {
      assert.strictEqual(String((await book(slotOn(d, '11:00'))).body.data.hostId), hid, `Priya on ${d}`);
    }
    assert.strictEqual(slotHost0(await dayFeed(plusDays(hu3, 1)), '11:00'), hid, 'Friday: the everyday host, as normal');
    const ed = await call('PUT', huUrl(`/${weekly.id}`), { start: '13:00', end: '24:00' });
    assert.strictEqual(ed.status, 200, JSON.stringify(ed.body));
    assert.strictEqual(slotHost0(await dayFeed(hu3), '12:00'), defaultHost.id, 'mornings are Anil\'s again');
    assert.strictEqual(slotHost0(await dayFeed(hu3), '13:00'), hid);
    const del = await unblock(weekly.id);
    assert.strictEqual(del.status, 200);
    assert.ok(!del.body.data.blocks.some((b) => b.id === weekly.id));
    assert.strictEqual((await unblock(weekly.id)).status, 404, 'already gone');
    assert.strictEqual(String((await book(slotOn(hu3, '11:15'))).body.data.hostId), defaultHost.id, 'available again → Anil');
  });

  await test('every host blocked (whole day) → the date is greyed out and nothing can be booked', async () => {
    const d = plusDays(hu4, 7);
    const everyone = await BookingHost.find({}).lean();
    for (const h of everyone) await block({ hostId: String(h._id), kind: 'date', date: d, allDay: true });
    assert.ok(!(await openIn(d)).includes(d), 'date greyed out');
    assert.strictEqual(freeOf(await dayFeed(d)).length, 0);
    assert.strictEqual((await book(slotOn(d, '11:00'))).status, 400, 'refused at the booking gate too');
    assert.strictEqual(await Meeting.countDocuments({ meetingDate: d }), 0);
  });

  await test('a block over existing bookings keeps them and reports how many', async () => {
    const d = plusDays(hu2, 7);
    await book(slotOn(d, '10:00')); // Anil
    const r = await block({ hostId: defaultHost.id, kind: 'date', date: d, start: '09:00', end: '11:00' });
    assert.strictEqual(r.body.existingBookings, 1);
    assert.strictEqual(await Meeting.countDocuments({ hostId: defaultHost.id, meetingDate: d, meetingTime: '10:00', status: 'pending' }), 1, 'never deleted');
  });

  await test('the admin reschedule picker ignores blocks and follows Booking Availability', async () => {
    const d = plusDays(hu3, 14);
    const m = await book(slotOn(d, '12:00'));
    assert.strictEqual(String(m.body.data.hostId), hid, 'Priya, the everyday host');
    await block({ hostId: hid, kind: 'date', date: d, start: '10:00', end: '11:00' });
    const picker = (await call('GET', `/admin/api/meetings/availability?date=${d}&excludeId=${m.body.data._id}`)).body;
    assert.ok(picker.slots.includes('10:30') && picker.slots.includes('11:00'));
    const moved = await call('PUT', `/admin/api/meetings/${m.body.data._id}/reschedule`, { meetingDate: d, meetingTime: '10:30' });
    assert.strictEqual(moved.status, 200, JSON.stringify(moved.body));
  });
  await clearRoster();

  console.log('\nTime-slot assignment');
  const ravi = await BookingHost.findOne({ slug: 'ravi-kumar' }).lean();
  const rid = String(ravi._id);
  const ts = istDateOn(1, 65); // Mon: Priya (everyday) works 10:00–18:45
  const slotHost = (feed, time) => feed.slots.find((x) => x.time === time)?.hostId;
  const hostName = (feed, id) => feed.hosts.find((h) => h.id === id)?.name;

  await test('time-slot rules are validated; omitted lists are kept', async () => {
    const bad = async (times, why) => {
      const r = await setRoster({ times });
      assert.strictEqual(r.status, 400, `${why}: ${JSON.stringify(r.body)}`);
    };
    await bad([{ from: '15:00', to: '14:00', hostId: rid }], 'end before start');
    await bad([{ from: '15:10', to: '16:00', hostId: rid }], 'off the quarter hour');
    await bad([{ from: '25:00', to: '26:00', hostId: rid }], 'not a time');
    await bad([{ date: ts, weekday: 1, from: '15:00', to: '16:00', hostId: rid }], 'date and weekday');
    await bad([{ weekday: 8, from: '15:00', to: '16:00', hostId: rid }], 'not a weekday');
    await bad([{ date: '2026-02-30', from: '15:00', to: '16:00', hostId: rid }], 'not a date');
    await bad([{ from: '15:00', to: '16:00', hostId: new mongoose.Types.ObjectId().toString() }], 'unknown host');
    await bad([
      { weekday: 1, from: '15:00', to: '16:00', hostId: rid },
      { weekday: 1, from: '15:45', to: '17:00', hostId: hid },
    ], 'overlap in one scope');
    // Same times in different scopes are fine: the more specific one wins.
    const ok = await setRoster({
      dates: [{ date: plusDays(ts, 1), hostId: rid }],
      times: [
        { weekday: 1, from: '15:00', to: '16:00', hostId: rid },
        { date: ts, from: '15:00', to: '16:00', hostId: hid },
        { from: '23:00', to: '24:00', hostId: rid },
      ],
    });
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
    assert.strictEqual(ok.body.data.times.length, 3);
    const kept = await setRoster({ weekly: [] });
    assert.strictEqual(kept.body.data.times.length, 3, 'times kept when omitted');
    assert.strictEqual(kept.body.data.dates.length, 1, 'dates kept when omitted');
    await clearRoster();
    assert.strictEqual((await setRoster({ times: [] })).body.data.times.length, 0);
  });

  await test('weekday time slot → that host for those times only; the page shows each slot\'s host', async () => {
    await setRoster({ times: [{ weekday: 1, from: '15:00', to: '17:00', hostId: rid }] });
    try {
      const feed = await dayFeed(ts);
      assert.strictEqual(slotHost(feed, '14:45'), hid, 'before the rule: Priya (everyday)');
      assert.strictEqual(slotHost(feed, '15:00'), rid);
      assert.strictEqual(slotHost(feed, '16:45'), rid);
      assert.strictEqual(slotHost(feed, '17:00'), hid, 'the end is exclusive');
      assert.strictEqual(hostName(feed, rid), 'Ravi Kumar');
      assert.strictEqual(feed.host.id, hid, 'before a time is picked the card shows the day\'s host');
      assert.ok(feed.hosts.every((h) => h.email === undefined), 'public fields only');

      const n = sent.length;
      const b = await book(slotOn(ts, '15:30'), { host_id: hid });
      assert.strictEqual(b.status, 201, JSON.stringify(b.body));
      assert.strictEqual(String(b.body.data.hostId), rid, 'saved with the time\'s host, whoever the page named');
      assert.strictEqual(b.body.data.hostName, 'Ravi Kumar');
      assert.deepStrictEqual(b.body.data.assignedTo, { name: 'Ravi Kumar', email: 'ravi@studio.test' });
      assert.strictEqual(b.body.host.id, rid);
      const mails = await waitForMail(n, 2);
      assert.ok(mails.some((m) => recipients(m) === 'owner@studio.test,ravi@studio.test'), `${mails.map(recipients)}`);
      // Ravi booked → the next host in sort order: Anil (0), then Priya (1), then full.
      assert.strictEqual(slotHost(await dayFeed(ts), '15:30'), defaultHost.id);
      assert.strictEqual(String((await book(slotOn(ts, '15:30'))).body.data.hostId), defaultHost.id);
      assert.strictEqual(String((await book(slotOn(ts, '15:30'))).body.data.hostId), hid);
      assert.strictEqual((await book(slotOn(ts, '15:30'))).status, 409);
      // Other weekdays are unaffected.
      assert.strictEqual(slotHost(await dayFeed(plusDays(ts, 1)), '15:30'), hid);
    } finally { await clearRoster(); }
  });

  await test('precedence: date time slot → weekday time slot → specific date → everyday host', async () => {
    await setRoster({
      dates: [{ date: ts, hostId: defaultHost.id }],
      times: [
        { weekday: 1, from: '12:00', to: '14:00', hostId: rid },
        { date: ts, from: '13:00', to: '13:30', hostId: hid },
      ],
    });
    try {
      const feed = await dayFeed(ts);
      assert.strictEqual(slotHost(feed, '11:45'), defaultHost.id, 'the date rule (Anil)');
      assert.strictEqual(slotHost(feed, '12:30'), rid, 'the weekday time rule beats the date rule');
      assert.strictEqual(slotHost(feed, '13:15'), hid, 'the date time rule beats the weekday time rule');
      assert.strictEqual(slotHost(feed, '13:30'), rid);
      assert.strictEqual(slotHost(feed, '14:00'), defaultHost.id);
      assert.strictEqual(feed.host.id, defaultHost.id, 'the card shows the date\'s host');
      assert.strictEqual(String((await book(slotOn(ts, '13:15'))).body.data.hostId), hid);
      assert.strictEqual(String((await book(slotOn(ts, '12:45'))).body.data.hostId), rid);
      const pv = (await call('GET', `/admin/api/booking-hosts/roster/preview?from=${ts}&days=1`)).body.data[0];
      assert.deepStrictEqual(pv.times.map((t) => [t.scope, t.from, t.to, t.hostName]),
        [['date', '13:00', '13:30', 'Priya S.'], ['weekday', '12:00', '14:00', 'Ravi Kumar']]);
    } finally { await clearRoster(); }
  });

  await test('every-day time slot applies on days with no other rule, and the assigned host\'s own hours still count', async () => {
    const sat2 = istDateOn(6, 65); // Priya doesn't work Saturdays
    await setRoster({ times: [{ from: '20:00', to: '21:00', hostId: rid }] });
    try {
      const feed = await dayFeed(sat2);
      assert.strictEqual(slotHost(feed, '20:15'), rid);
      assert.strictEqual(slotHost(feed, '19:45'), defaultHost.id, 'Priya off → Anil, the fallback');
      assert.strictEqual(slotHost(await dayFeed(ts), '20:15'), rid, 'Mondays too');
    } finally { await clearRoster(); }
  });

  await test('nothing assigned → Anil, the default host, for every time; the booking saves him', async () => {
    await BookingHost.updateOne({ _id: priya._id }, { $set: { active: false } });
    try {
      const feed = await dayFeed(ts);
      assert.ok(feed.slots.length > 0);
      assert.ok(freeOf(feed).every((x) => x.hostId === defaultHost.id), 'every free slot is Anil\'s');
      assert.strictEqual(feed.host.id, defaultHost.id);
      const b = await book(slotOn(ts, '09:15'));
      assert.strictEqual(String(b.body.data.hostId), defaultHost.id);
      assert.strictEqual(b.body.host.name, 'Anil Mahato');
    } finally {
      await BookingHost.updateOne({ _id: priya._id }, { $set: { active: true } });
    }
  });

  await test('a new rule never changes who an existing booking is with', async () => {
    const b = await book(slotOn(ts, '11:00'));
    assert.strictEqual(String(b.body.data.hostId), hid);
    await setRoster({ times: [{ weekday: 1, from: '11:00', to: '12:00', hostId: rid }] });
    try {
      const m = await Meeting.findById(b.body.data._id).lean();
      assert.strictEqual(String(m.hostId), hid);
      assert.strictEqual(m.hostName, 'Priya S.');
      // The time stays bookable with Ravi now.
      assert.strictEqual(String((await book(slotOn(ts, '11:00'))).body.data.hostId), rid);
    } finally { await clearRoster(); }
  });

  await test('all three together: specific time slot → every-week time slot → everyday host, for either everyday host', async () => {
    const mon2 = istDateOn(1, 72); // a Monday
    const nextMon = plusDays(mon2, 7);
    await setRoster({
      times: [
        { weekday: 1, from: '14:00', to: '16:00', hostId: rid }, // every Monday 2–4 PM → Ravi
        { date: mon2, from: '15:00', to: '15:15', hostId: defaultHost.id }, // that Monday 3:00 PM → Anil
      ],
    });
    const check = async (everydayId) => {
      const a = await dayFeed(mon2);
      assert.strictEqual(slotHost(a, '13:45'), everydayId, 'outside every rule: the everyday host');
      assert.strictEqual(slotHost(a, '14:00'), rid, 'every-week time slot');
      assert.strictEqual(slotHost(a, '15:00'), defaultHost.id, 'the specific time slot beats the weekly one');
      assert.strictEqual(slotHost(a, '15:15'), rid, 'back to the weekly rule right after');
      assert.strictEqual(slotHost(a, '16:00'), everydayId);
      const b = await dayFeed(nextMon);
      assert.strictEqual(slotHost(b, '15:00'), rid, 'the specific slot is for that date only; the weekly rule repeats');
      assert.strictEqual(slotHost(await dayFeed(plusDays(mon2, 1)), '15:00'), everydayId, 'other weekdays: the everyday host');
    };
    try {
      // Everyday host Priya (not the default host).
      await check(hid);
      const booked = await book(slotOn(mon2, '15:00'), { host_id: hid });
      assert.strictEqual(String(booked.body.data.hostId), defaultHost.id, 'saved with the specific slot\'s host');
      const weekly = await book(slotOn(nextMon, '14:30'));
      assert.strictEqual(String(weekly.body.data.hostId), rid, 'saved with the weekly slot\'s host');
      const plain = await book(slotOn(mon2, '11:00'));
      assert.strictEqual(String(plain.body.data.hostId), hid, 'saved with the everyday host');
      // Switch the everyday host to Anil (the default): the rules still override him.
      assert.strictEqual((await call('PUT', `/admin/api/booking-hosts/${defaultHost.id}/status`, { active: true })).status, 200);
      assert.strictEqual((await BookingHost.findById(hid).lean()).active, false, 'only one everyday host');
      const a = await dayFeed(mon2);
      assert.strictEqual(slotHost(a, '13:45'), defaultHost.id);
      assert.strictEqual(slotHost(a, '14:15'), rid);
      assert.strictEqual(slotHost(a, '11:15'), defaultHost.id);
      const r = await book(slotOn(nextMon, '15:45'), { host_id: defaultHost.id });
      assert.strictEqual(String(r.body.data.hostId), rid);
      assert.strictEqual(r.body.host.name, 'Ravi Kumar', 'the confirmation names the assigned host');
    } finally {
      await call('PUT', `/admin/api/booking-hosts/${hid}/status`, { active: true });
      await clearRoster();
    }
  });

  console.log('\nAutomatic switching to the next available host (sort order)');
  await test('four hosts by sort order: blocked hosts are skipped one by one; all blocked → not bookable; unblocked → back to the first', async () => {
    const amit = (await call('POST', '/admin/api/booking-hosts', { name: 'Amit Sharma', email: 'amit@studio.test', sortOrder: 3 })).body.data;
    const order = [defaultHost.id, hid, rid, String(amit._id)]; // sort 0, 1, 2, 3
    // Anil is the everyday host, as in the admin's example.
    await call('PUT', `/admin/api/booking-hosts/${defaultHost.id}/status`, { active: true });
    const D = istDateOn(2, 86); // a Tuesday: everyone works 11:00
    const T = '11:00';
    const ids = [];
    const blockAt = async (hostId) => {
      const r = await block({ hostId, kind: 'date', date: D, start: T, end: '11:15' });
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      ids.push(r.body.data.blocks.find((x) => x.date === D && x.start === T).id);
    };
    const who = async () => slotHost(await dayFeed(D), T);
    try {
      assert.strictEqual(await who(), order[0], '1. first host available → Anil');
      await blockAt(order[0]);
      assert.strictEqual(await who(), order[1], '2. Anil blocked → Priya');
      assert.strictEqual(slotHost(await dayFeed(D), '11:15'), order[0], '6. only the blocked slot: Anil at 11:15');
      await blockAt(order[1]);
      assert.strictEqual(await who(), order[2], '3. Anil and Priya blocked → Ravi');
      await blockAt(order[2]);
      assert.strictEqual(await who(), order[3], '4. three blocked → Amit');
      const b = await book(slotOn(D, T), { host_id: order[0] });
      assert.strictEqual(b.status, 201, JSON.stringify(b.body));
      assert.strictEqual(String(b.body.data.hostId), order[3], '12. the booking saves the selected host');
      assert.strictEqual(b.body.data.hostName, 'Amit Sharma');
      assert.strictEqual(b.body.host.name, 'Amit Sharma');
      assert.strictEqual((await dayFeed(D)).slots.find((x) => x.time === T).booked, true, 'Amit booked, the rest blocked → shown booked (disabled)');
      assert.strictEqual((await book(slotOn(D, T))).status, 409, 'refused: Amit booked, the rest blocked');
      await blockAt(order[3]);
      assert.strictEqual((await book(slotOn(D, T))).status, 400, 'still refused with everyone blocked');
      assert.ok(!(await dayFeed(D)).slots.some((x) => x.time === T), '5. all blocked → not shown');
      assert.ok((await openIn(D)).includes(D), 'the rest of the date stays open');
      // 9. Anil unblocked → he is first again (Amit's booking stays his).
      await unblock(ids[0]);
      assert.strictEqual(await who(), order[0]);
      assert.strictEqual(String((await book(slotOn(D, T))).body.data.hostId), order[0]);
      assert.strictEqual(String((await Meeting.findById(b.body.data._id).lean()).hostId), order[3], 'existing booking untouched');
      // 7/8. A whole-day block on a date: every time that day goes to the next host.
      const D2 = plusDays(D, 7);
      await block({ hostId: order[0], kind: 'date', date: D2, allDay: true });
      const feed2 = await dayFeed(D2);
      assert.ok(freeOf(feed2).every((x) => x.hostId !== order[0]));
      assert.strictEqual(feed2.host.id, order[1], 'the card shows Priya, next in sort order');
      assert.strictEqual(slotHost(await dayFeed(plusDays(D2, 7)), T), order[0], 'the following week Anil is back');
      // 10. Sort order decides: Ravi moved ahead of Priya → Ravi is next.
      await BookingHost.updateOne({ _id: rid }, { $set: { sortOrder: 1 } });
      await BookingHost.updateOne({ _id: hid }, { $set: { sortOrder: 2 } });
      assert.strictEqual(slotHost(await dayFeed(D2), T), rid);
    } finally {
      await BookingHost.updateOne({ _id: hid }, { $set: { sortOrder: 1 } });
      await BookingHost.updateOne({ _id: rid }, { $set: { sortOrder: 2 } });
      await call('PUT', `/admin/api/booking-hosts/${hid}/status`, { active: true });
    }
  });

  await test('deleting a host removes their time-slot rules', async () => {
    const t = (await call('POST', '/admin/api/booking-hosts', { name: 'Temp Host', email: 'temp@studio.test' })).body.data;
    await setRoster({ times: [{ from: '08:00', to: '09:00', hostId: t._id }] });
    assert.strictEqual((await call('DELETE', `/admin/api/booking-hosts/${t._id}`)).status, 200);
    assert.deepStrictEqual((await call('GET', '/admin/api/booking-hosts/roster')).body.data.times, []);
  });

  server.close();
  await mongoose.disconnect();
  const failed = results.filter(([ok]) => !ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
