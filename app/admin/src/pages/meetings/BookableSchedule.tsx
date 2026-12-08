import { useEffect, useMemo, useState } from 'react';
import {
  bookingHostApi,
  type BookingHost,
  type BookingRoster,
  type BookingRosterPreviewDay,
} from '@/services/adminApi';
import {
  ArrowPathIcon, CalendarDaysIcon, CheckIcon, PlusIcon, XMarkIcon,
} from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';

/**
 * Day-wise "who is bookable" — the admin's schedule of booking hosts.
 *
 * For each studio (IST) date the first matching rule wins: a specific date,
 * then a whole month, then a weekday. A day no rule covers goes to the
 * everyday host (the Bookable switch in the table above), and if nobody is
 * switched on, to the default host. The website shows and books whoever is
 * bookable on the date the visitor picks; that host's own availability still
 * decides the times.
 */

type WeeklyRow = { weekday: number; hostId: string };
type MonthRow = { month: string; hostId: string };
type DateRow = { date: string; hostId: string };

// Monday first, as the booking page's calendar shows it.
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SOURCE_LABEL: Record<BookingRosterPreviewDay['source'], string> = {
  date: 'Specific date',
  month: 'Month',
  weekday: 'Weekday',
  everyday: 'Everyday host',
  default: 'Default host',
};
const SOURCE_STYLE: Record<BookingRosterPreviewDay['source'], string> = {
  date: 'bg-purple-100 text-purple-800',
  month: 'bg-blue-100 text-blue-800',
  weekday: 'bg-green-100 text-green-800',
  everyday: 'bg-yellow-100 text-yellow-800',
  default: 'bg-gray-100 text-gray-600',
};

const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const fmtDate = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
};
const fmtMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const weeklyRows = (list: WeeklyRow[]) =>
  WEEK.map((wd) => ({ weekday: wd, hostId: list.find((e) => e.weekday === wd)?.hostId || '' }));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export default function BookableSchedule({
  hosts,
  reloadKey,
}: {
  hosts: BookingHost[];
  /** Bumped by the parent when hosts change, so the preview refreshes. */
  reloadKey: number;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [weekly, setWeekly] = useState<WeeklyRow[]>(weeklyRows([]));
  const [months, setMonths] = useState<MonthRow[]>([]);
  const [dates, setDates] = useState<DateRow[]>([]);
  const [saved, setSaved] = useState<{ weekly: WeeklyRow[]; months: MonthRow[]; dates: DateRow[] }>({
    weekly: weeklyRows([]), months: [], dates: [],
  });
  const [preview, setPreview] = useState<BookingRosterPreviewDay[]>([]);

  // "Add dates" form.
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [dateHost, setDateHost] = useState('');
  const [newMonth, setNewMonth] = useState('');
  const [monthHost, setMonthHost] = useState('');

  const apply = (r: BookingRoster) => {
    const w = weeklyRows(r.weekly || []);
    const m = [...(r.months || [])].sort((a, b) => a.month.localeCompare(b.month));
    const d = [...(r.dates || [])].sort((a, b) => a.date.localeCompare(b.date));
    setWeekly(w); setMonths(m); setDates(d);
    setSaved({ weekly: w, months: m, dates: d });
    setPreview(r.preview || []);
  };

  const dirty = !same(weekly, saved.weekly) || !same(months, saved.months) || !same(dates, saved.dates);

  /* First load, and again whenever the hosts change (the preview names them).
     With unsaved edits, only the preview is refreshed so nothing is lost. */
  const [loadedOnce, setLoadedOnce] = useState(false);
  useEffect(() => {
    if (!loadedOnce) setLoading(true);
    bookingHostApi.getRoster()
      .then(({ data: res }: any) => {
        if (loadedOnce && dirty) setPreview(res.data.preview || []);
        else apply(res.data);
        setLoadedOnce(true);
      })
      .catch(() => toast.error('Failed to load the bookable schedule'))
      .finally(() => setLoading(false));
    // Runs on reloadKey only; `dirty`/`loadedOnce` are read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);
  const nameOf = useMemo(() => {
    const map = new Map(hosts.map((h) => [h._id, h.name]));
    return (id: string) => map.get(id) || 'Removed host';
  }, [hosts]);
  const everyday = hosts.find((h) => h.active);
  const fallbackName = everyday?.name || hosts.find((h) => h.isDefault)?.name || 'the default host';

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { data: res }: any = await bookingHostApi.saveRoster({
        weekly: weekly.filter((w) => w.hostId),
        months,
        dates,
      });
      apply(res.data);
      toast.success(res.message || 'Bookable schedule saved');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save the bookable schedule');
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setWeekly(saved.weekly); setMonths(saved.months); setDates(saved.dates);
  };

  const addMonth = () => {
    if (!newMonth) { toast.error('Pick a month first.'); return; }
    if (!monthHost) { toast.error('Pick who is bookable that month.'); return; }
    setMonths((prev) => [...prev.filter((m) => m.month !== newMonth), { month: newMonth, hostId: monthHost }]
      .sort((a, b) => a.month.localeCompare(b.month)));
    setNewMonth('');
  };

  const addDates = () => {
    if (!fromDate) { toast.error('Pick a date first.'); return; }
    if (!dateHost) { toast.error('Pick who is bookable on those dates.'); return; }
    const end = toDate || fromDate;
    if (end < fromDate) { toast.error('"To" must be on or after "From".'); return; }
    const list: string[] = [];
    for (let d = fromDate; d <= end && list.length <= 366; d = addDays(d, 1)) list.push(d);
    if (list.length > 366) { toast.error('That range is over a year — use a month or weekday rule instead.'); return; }
    setDates((prev) => [
      ...prev.filter((e) => !list.includes(e.date)),
      ...list.map((date) => ({ date, hostId: dateHost })),
    ].sort((a, b) => a.date.localeCompare(b.date)));
    setFromDate(''); setToDate('');
    toast.success(`${list.length} date${list.length === 1 ? '' : 's'} set to ${nameOf(dateHost)} — save to apply`);
  };

  const today = todayIST();
  const pastDates = dates.filter((d) => d.date < today);
  const pastMonths = months.filter((m) => m.month < today.slice(0, 7));

  const hostSelect = (value: string, onChange: (v: string) => void, emptyLabel: string, id?: string) => (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 w-full"
    >
      <option value="">{emptyLabel}</option>
      {hosts.map((h) => (
        <option key={h._id} value={h._id}>{h.name}{h.title ? ` — ${h.title}` : ''}</option>
      ))}
    </select>
  );

  return (
    <div className="card p-0 mt-6">
      <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center gap-3">
        <CalendarDaysIcon className="w-5 h-5 text-gray-400" />
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-gray-900">Bookable schedule — who takes calls on which day</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            For each date the first matching rule wins: <strong>specific date</strong> →{' '}
            <strong>month</strong> → <strong>weekday</strong>. Days no rule covers go to{' '}
            <strong>{fallbackName}</strong>{everyday ? ' (the Bookable switch above)' : ' (the default host — nobody is switched on above)'}.
            Dates are in India time. The website books whoever is bookable on the date the visitor picks,
            within that person&apos;s own availability, and they get the booking emails. If that person has
            no free time on a day (closed, blocked or fully booked), {hosts.find((h) => h.isDefault)?.name || 'the default host'}{' '}
            takes the day instead when he has free time.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={discard} disabled={!dirty || saving}
            className="btn-secondary inline-flex items-center gap-1.5 disabled:opacity-50">
            <ArrowPathIcon className="w-4 h-4" /> Discard
          </button>
          <button type="button" onClick={save} disabled={!dirty || saving}
            className="btn-primary inline-flex items-center gap-1.5 disabled:opacity-50">
            <CheckIcon className="w-4 h-4" /> {saving ? 'Saving…' : 'Save schedule'}
          </button>
        </div>
      </div>

      {loading ? (
        <p className="px-5 py-6 text-sm text-gray-400">Loading…</p>
      ) : (
        <div className="p-5 space-y-6">
          {/* ── Week-wise ── */}
          <section>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">Every week</h3>
            <p className="text-xs text-gray-500 mb-3">Who is bookable on each weekday, every week.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
              {weekly.map((w) => (
                <div key={w.weekday}>
                  <label className="text-xs font-medium text-gray-600" htmlFor={`wk-${w.weekday}`}>
                    {DAY_NAMES[w.weekday]}
                  </label>
                  {hostSelect(
                    w.hostId,
                    (v) => setWeekly((prev) => prev.map((x) => (x.weekday === w.weekday ? { ...x, hostId: v } : x))),
                    `No rule (${fallbackName})`,
                    `wk-${w.weekday}`,
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* ── Month-wise ── */}
          <section>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">Whole months</h3>
            <p className="text-xs text-gray-500 mb-3">Overrides the weekly rule for every day of that month.</p>
            <div className="flex flex-wrap items-end gap-2 mb-3">
              <div>
                <label className="text-xs font-medium text-gray-600 block" htmlFor="rs-month">Month</label>
                <input id="rs-month" type="month" className="form-input" value={newMonth} min={today.slice(0, 7)}
                  onChange={(e) => setNewMonth(e.target.value)} />
              </div>
              <div className="min-w-[14rem]">
                <label className="text-xs font-medium text-gray-600 block" htmlFor="rs-month-host">Bookable host</label>
                {hostSelect(monthHost, setMonthHost, 'Choose a host…', 'rs-month-host')}
              </div>
              <button type="button" onClick={addMonth} className="btn-secondary inline-flex items-center gap-1.5">
                <PlusIcon className="w-4 h-4" /> Add month
              </button>
            </div>
            {months.length ? (
              <ul className="flex flex-wrap gap-2">
                {months.map((m) => (
                  <li key={m.month} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm ${m.month < today.slice(0, 7) ? 'border-gray-200 text-gray-400' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>
                    <span><strong>{fmtMonth(m.month)}</strong> — {nameOf(m.hostId)}</span>
                    <button type="button" aria-label={`Remove ${fmtMonth(m.month)}`}
                      onClick={() => setMonths((prev) => prev.filter((x) => x.month !== m.month))}
                      className="text-gray-400 hover:text-red-600">
                      <XMarkIcon className="w-4 h-4" />
                    </button>
                  </li>
                ))}
                {pastMonths.length > 0 && (
                  <li>
                    <button type="button" className="text-xs text-blue-600 hover:underline py-1"
                      onClick={() => setMonths((prev) => prev.filter((x) => x.month >= today.slice(0, 7)))}>
                      Clear past months ({pastMonths.length})
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-xs text-gray-400">No month rules.</p>
            )}
          </section>

          {/* ── Day-wise ── */}
          <section>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">Specific dates</h3>
            <p className="text-xs text-gray-500 mb-3">
              Overrides everything else for those days. Pick one date, or a From–To range.
            </p>
            <div className="flex flex-wrap items-end gap-2 mb-3">
              <div>
                <label className="text-xs font-medium text-gray-600 block" htmlFor="rs-from">From</label>
                <input id="rs-from" type="date" className="form-input" value={fromDate} min={today}
                  onChange={(e) => setFromDate(e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 block" htmlFor="rs-to">To (optional)</label>
                <input id="rs-to" type="date" className="form-input" value={toDate} min={fromDate || today}
                  onChange={(e) => setToDate(e.target.value)} />
              </div>
              <div className="min-w-[14rem]">
                <label className="text-xs font-medium text-gray-600 block" htmlFor="rs-date-host">Bookable host</label>
                {hostSelect(dateHost, setDateHost, 'Choose a host…', 'rs-date-host')}
              </div>
              <button type="button" onClick={addDates} className="btn-secondary inline-flex items-center gap-1.5">
                <PlusIcon className="w-4 h-4" /> Add
              </button>
            </div>
            {dates.length ? (
              <ul className="flex flex-wrap gap-2 max-h-48 overflow-y-auto">
                {dates.map((d) => (
                  <li key={d.date} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm ${d.date < today ? 'border-gray-200 text-gray-400' : 'border-purple-200 bg-purple-50 text-purple-900'}`}>
                    <span><strong>{fmtDate(d.date)}</strong> — {nameOf(d.hostId)}</span>
                    <button type="button" aria-label={`Remove ${fmtDate(d.date)}`}
                      onClick={() => setDates((prev) => prev.filter((x) => x.date !== d.date))}
                      className="text-gray-400 hover:text-red-600">
                      <XMarkIcon className="w-4 h-4" />
                    </button>
                  </li>
                ))}
                {pastDates.length > 0 && (
                  <li>
                    <button type="button" className="text-xs text-blue-600 hover:underline py-1"
                      onClick={() => setDates((prev) => prev.filter((x) => x.date >= today))}>
                      Clear past dates ({pastDates.length})
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-xs text-gray-400">No specific dates.</p>
            )}
          </section>

          {/* ── Preview ── */}
          <section>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">Next 14 days</h3>
            <p className="text-xs text-gray-500 mb-3">
              Who the website books on each day, as saved{dirty ? ' — save to see your changes here' : ''}. A crossed-out
              name has no free time that day, so the default host takes it.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {preview.map((p) => (
                <div key={p.date} className="rounded-lg border border-gray-200 px-3 py-2">
                  <p className="text-xs text-gray-500">{fmtDate(p.date)}</p>
                  <p className={`text-sm font-semibold truncate ${p.fallback ? 'text-gray-400 line-through' : 'text-gray-900'}`}>
                    {p.hostName}
                  </p>
                  {p.fallback && (
                    <p className="text-xs text-amber-700 truncate" title={`${p.hostName} has no free time this day, so ${p.takenByName} takes it`}>
                      No free time → <strong>{p.takenByName}</strong>
                    </p>
                  )}
                  {!p.open && (
                    <p className="text-xs text-red-600">No free slots left</p>
                  )}
                  <span className={`inline-block mt-1 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded ${SOURCE_STYLE[p.source]}`}>
                    {SOURCE_LABEL[p.source]}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
