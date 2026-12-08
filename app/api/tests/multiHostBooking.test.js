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
const clearRoster = () => setRoster({ weekly: [], months: [], dates: [] });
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

  await test('only one host is bookable: the website lists and shows Priya alone', async () => {
    const { body } = await call('GET', '/api/contact/hosts');
    assert.deepStrictEqual(body.data.map((h) => h.name), ['Priya Sharma']);
    assert.strictEqual((await call('GET', '/api/contact/host')).body.data.id, String(priya._id));
    const anil = await BookingHost.findOne({ isDefault: true }).lean();
    assert.strictEqual(anil.active, false);
  });

  console.log('\nIndependent schedules');
  await test('the default host\'s booking does not mark the slot booked for another host', async () => {
    const { body } = await call('GET', `/api/contact/availability?date=${shared.date}&tz=Asia/Kolkata&host=${priya.slug}`);
    const slot = body.slots.find((s) => s.time === '11:00');
    assert.ok(slot, 'Priya offers 11:00');
    assert.strictEqual(slot.booked, false);
    assert.strictEqual(body.slots.length <= 36, true, 'only her business hours');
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

  await test('two simultaneous bookings for the same host and slot → exactly one wins', async () => {
    const s = slotOn(day2, '14:15');
    const res = await Promise.all([1, 2, 3].map(() => book(s, { host_id: priya._id })));
    const codes = res.map((r) => r.status).sort();
    assert.deepStrictEqual(codes, [201, 409, 409], JSON.stringify(codes));
  });

  await test('each host\'s own hours gate their bookings', async () => {
    const early = slotOn(day2, '03:00');
    const p = await book(early, { host_id: priya._id });
    assert.strictEqual(p.status, 400, 'outside Priya\'s hours');
    // The same time on a day scheduled to the default host, who is all-open.
    await setRoster({ dates: [{ date: day2, hostId: defaultHost.id }] });
    try {
      const a = await book(early);
      assert.strictEqual(a.status, 201, JSON.stringify(a.body));
      assert.strictEqual(String(a.body.data.hostId), defaultHost.id);
    } finally { await clearRoster(); }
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
    const p = await book(slotOn(day3, '12:15'), { host_id: priya._id });
    assert.strictEqual(p.status, 400, 'Priya\'s blocked date');
    await setRoster({ dates: [{ date: day3, hostId: defaultHost.id }] });
    try {
      const a = await book(slotOn(day3, '12:00'));
      assert.strictEqual(a.status, 201, 'default host still bookable on Priya\'s blocked date');
    } finally { await clearRoster(); }
  });

  console.log('\nDate-specific hours');
  await test('a date override replaces that date\'s slots for that host only', async () => {
    const pav = (await call('GET', `/admin/api/meeting-availability?hostId=${priya._id}`)).body.data;
    const save = await call('PUT', `/admin/api/meeting-availability?hostId=${priya._id}`, {
      days: pav.days, dateOverrides: [{ date: day2, slots: ['16:00', '16:15', '20:00'] }],
    });
    assert.strictEqual(save.status, 200, JSON.stringify(save.body));
    assert.deepStrictEqual(save.body.data.blockedDates, [day3], 'omitted blockedDates are kept');

    const feed = (await call('GET', `/api/contact/availability?date=${day2}&tz=Asia/Kolkata&host=${priya._id}`)).body;
    assert.deepStrictEqual(feed.slots.map((s) => s.time), ['16:00', '16:15', '20:00']);
    assert.strictEqual((await book(slotOn(day2, '10:00'), { host_id: priya._id })).status, 400);
    assert.strictEqual((await book(slotOn(day2, '20:00'), { host_id: priya._id })).status, 201, 'extra evening hour opened');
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
    assert.ok(hers.length >= 3 && hers.every((m) => String(m.hostId) === String(priya._id)));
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
    // The switched-off host can't be booked; their meetings are untouched.
    assert.strictEqual((await book(slotOn(day1, '15:00'), { host_id: priya._id })).status, 400);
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
    assert.strictEqual((await call('GET', `/api/contact/host?date=${sat}`)).body.data.id, String(t._id));
    assert.strictEqual((await call('DELETE', `/admin/api/booking-hosts/${t._id}`)).status, 200);
    const r = (await call('GET', '/admin/api/booking-hosts/roster')).body.data;
    assert.deepStrictEqual(r.dates, []);
    assert.strictEqual((await call('GET', `/api/contact/host?date=${sat}`)).body.data.id, defaultHost.id);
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
  await test('GET /api/contact/host returns the bookable host, public fields only', async () => {
    const out = await call('GET', '/api/contact/host');
    assert.strictEqual(out.status, 200);
    assert.strictEqual(out.body.data.id, String(priya._id));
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
    const who = async (d) => (await call('GET', `/api/contact/host?date=${d}`)).body.data.id;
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

  await test('a booking goes to the host bookable that day, who gets the emails; a stale host is refused', async () => {
    const n = sent.length;
    const b = await book(slotOn(sat, '21:00'));
    assert.strictEqual(b.status, 201, JSON.stringify(b.body));
    assert.strictEqual(String(b.body.data.hostId), defaultHost.id);
    const mails = await waitForMail(n, 2);
    assert.ok(mails.some((m) => recipients(m) === 'anil@studio.test,owner@studio.test'), `${mails.map(recipients)}`);
    const stale = await book(slotOn(sat, '21:15'), { host_id: String(priya._id) });
    assert.strictEqual(stale.status, 400);
    assert.match(stale.body.message, /not taking calls at that time/);
    const ok = await book(slotOn(mon, '11:00'), { host_id: String(priya._id) });
    assert.strictEqual(ok.status, 201, JSON.stringify(ok.body));
    assert.deepStrictEqual(ok.body.data.assignedTo, { name: 'Priya S.', email: 'priya.s@studio.test' });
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

  console.log('\nDefault host fallback (Anil covers a day the scheduled host cannot)');
  /* Fixture: Priya is the everyday host (Mon–Fri 10:00–18:45); Anil is
     all-open. Each scenario uses its own weekday, clears what it set, and
     never edits a host's status. */
  const hid = String(priya._id);
  const avOf = async (id) => (await call('GET', `/admin/api/meeting-availability${id ? `?hostId=${id}` : ''}`)).body.data;
  const putAv = (id, body) => call('PUT', `/admin/api/meeting-availability${id ? `?hostId=${id}` : ''}`, body);
  const dayFeed = async (d) => (await call('GET', `/api/contact/availability?date=${d}&tz=Asia/Kolkata`)).body;
  const openIn = async (d) => (await call('GET', `/api/contact/availability?month=${d.slice(0, 7)}&tz=Asia/Kolkata`)).body.openDates;
  const freeOf = (feed) => feed.slots.filter((x) => !x.booked);
  const priyaAv0 = await avOf(hid);
  const anilAv0 = await avOf('');
  const restore = async () => {
    await putAv(hid, { days: priyaAv0.days, blockedDates: priyaAv0.blockedDates, dateOverrides: priyaAv0.dateOverrides });
    await putAv('', { days: anilAv0.days, blockedDates: anilAv0.blockedDates, dateOverrides: anilAv0.dateOverrides });
  };
  const d1 = istDateOn(2, 30); // Tue
  const d2 = istDateOn(3, 30); // Wed
  const d3 = istDateOn(4, 30); // Thu
  const d4 = istDateOn(5, 30); // Fri
  const d5 = istDateOn(1, 37); // Mon

  await test('1. Priya blocked that day, Anil free → the date stays open and books Anil', async () => {
    await putAv(hid, { days: priyaAv0.days, blockedDates: [...priyaAv0.blockedDates, d1] });
    try {
      assert.ok((await openIn(d1)).includes(d1), 'date is selectable');
      const feed = await dayFeed(d1);
      assert.strictEqual(feed.host.id, defaultHost.id);
      assert.ok(freeOf(feed).length > 0);
      const slot = freeOf(feed).find((x) => x.time === '15:00');
      const b = await book({ date: d1, time: slot.time, startUtc: slot.startUtc }, { host_id: defaultHost.id });
      assert.strictEqual(b.status, 201, JSON.stringify(b.body));
      assert.strictEqual(String(b.body.data.hostId), defaultHost.id, 'booked with Anil');
      const stale = await book(slotOn(d1, '15:15'), { host_id: hid });
      assert.strictEqual(stale.status, 400, 'Priya is not taking that day');
      assert.strictEqual((await BookingHost.findById(hid).lean()).active, true, 'no status changed');
      assert.deepStrictEqual((await avOf(hid)).blockedDates.includes(d1), true, 'Priya\'s block kept');
    } finally { await restore(); }
  });

  await test('2. the scheduled host closed and no other host scheduled → Anil takes the day', async () => {
    await putAv(hid, { days: priyaAv0.days, dateOverrides: [...priyaAv0.dateOverrides, { date: d2, slots: [] }] });
    await setRoster({ dates: [{ date: d2, hostId: hid }] });
    try {
      const feed = await dayFeed(d2);
      assert.strictEqual(feed.host.id, defaultHost.id);
      const b = await book(slotOn(d2, '11:00'));
      assert.strictEqual(b.status, 201, JSON.stringify(b.body));
      assert.strictEqual(String(b.body.data.hostId), defaultHost.id);
    } finally { await clearRoster(); await restore(); }
  });

  await test('3. both free → the scheduled host keeps the day (multi-host as before)', async () => {
    const feed = await dayFeed(d3);
    assert.strictEqual(feed.host.id, hid);
    assert.strictEqual(feed.slots.length, 36, 'Priya\'s own hours, not Anil\'s');
    const b = await book(slotOn(d3, '12:00'), { host_id: hid });
    assert.strictEqual(b.status, 201, JSON.stringify(b.body));
    assert.strictEqual(String(b.body.data.hostId), hid);
  });

  await test('4. Anil unavailable, Priya free → Priya; Anil\'s block never touches her day', async () => {
    await putAv('', { days: anilAv0.days, blockedDates: [...anilAv0.blockedDates, d4] });
    try {
      assert.ok((await openIn(d4)).includes(d4));
      const feed = await dayFeed(d4);
      assert.strictEqual(feed.host.id, hid);
      assert.strictEqual(freeOf(feed).length, 36);
      const b = await book(slotOn(d4, '10:00'));
      assert.strictEqual(b.status, 201, JSON.stringify(b.body));
      assert.strictEqual(String(b.body.data.hostId), hid);
    } finally { await restore(); }
  });

  await test('5. everyone unavailable → the date is closed and nothing can be booked', async () => {
    await putAv(hid, { days: priyaAv0.days, blockedDates: [...priyaAv0.blockedDates, d5] });
    await putAv('', { days: anilAv0.days, blockedDates: [...anilAv0.blockedDates, d5] });
    try {
      assert.ok(!(await openIn(d5)).includes(d5), 'greyed out');
      const feed = await dayFeed(d5);
      assert.strictEqual(freeOf(feed).length, 0);
      assert.strictEqual((await book(slotOn(d5, '11:00'))).status, 400);
      assert.strictEqual((await book(slotOn(d5, '11:00'), { host_id: defaultHost.id })).status, 400);
    } finally { await restore(); }
  });

  await test('6/7. a booked slot shows as booked and cannot be booked again; once the scheduled host is full, Anil takes the day', async () => {
    const d6 = plusDays(d3, 7); // a Thursday a week later
    await putAv(hid, { days: priyaAv0.days, dateOverrides: [...priyaAv0.dateOverrides, { date: d6, slots: ['11:00', '11:15'] }] });
    try {
      const first = await book(slotOn(d6, '11:00'), { host_id: hid });
      assert.strictEqual(first.status, 201, JSON.stringify(first.body));
      let feed = await dayFeed(d6);
      assert.strictEqual(feed.host.id, hid, 'Priya still has 11:15 free');
      assert.deepStrictEqual(feed.slots.map((x) => [x.time, x.booked]), [['11:00', true], ['11:15', false]]);
      assert.strictEqual((await book(slotOn(d6, '11:00'), { host_id: hid })).status, 409, 'no double booking');
      assert.strictEqual((await book(slotOn(d6, '11:15'), { host_id: hid })).status, 201);
      feed = await dayFeed(d6);
      assert.strictEqual(feed.host.id, defaultHost.id, 'Priya is full → Anil');
      assert.ok(freeOf(feed).length > 0);
      assert.ok((await openIn(d6)).includes(d6));
      // Anil's own 11:00 is still free — Priya's meeting at that instant is hers alone.
      const anil1100 = feed.slots.find((x) => x.time === '11:00');
      assert.ok(anil1100 && !anil1100.booked);
      assert.strictEqual((await book(slotOn(d6, '11:00'))).status, 201);
      assert.strictEqual((await book(slotOn(d6, '11:00'))).status, 409, 'Anil cannot be double-booked either');
    } finally { await restore(); }
  });

  await test('admin preview shows who actually takes each day', async () => {
    await putAv(hid, { days: priyaAv0.days, blockedDates: [...priyaAv0.blockedDates, d1] });
    try {
      const pv = (await call('GET', `/admin/api/booking-hosts/roster/preview?from=${d1}&days=1`)).body.data[0];
      assert.strictEqual(pv.hostId, hid, 'scheduled: Priya');
      assert.strictEqual(pv.takenById, defaultHost.id);
      assert.strictEqual(pv.fallback, true);
      assert.strictEqual(pv.open, true);
    } finally { await restore(); }
  });

  server.close();
  await mongoose.disconnect();
  const failed = results.filter(([ok]) => !ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
