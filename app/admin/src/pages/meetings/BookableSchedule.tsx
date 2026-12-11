import { useEffect, useMemo, useState } from 'react';
import {
  bookingHostApi,
  type BookingHost,
  type BookingRoster,
  type BookingRosterPreviewDay,
  type BookingRosterTimeRule,
} from '@/services/adminApi';
import {
  ArrowPathIcon, CalendarDaysIcon, ChevronRightIcon, ClockIcon, EyeIcon, PlusIcon, TrashIcon, XMarkIcon,
} from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';

/**
 * "Who takes calls" — the admin's schedule of booking hosts.
 *
 * For each studio (IST) time the first matching rule wins: a time-slot rule
 * (on that date, then that weekday, then every day), then a specific date, a
 * whole month, a weekday. Anything no rule covers goes to the everyday host
 * (the Bookable switch in the table above), and if nobody is switched on, to
 * the default host. The website shows and books the host assigned to the
 * time the visitor picks; that host's own availability still decides the
 * times.
 */

type WeeklyRow = { weekday: number; hostId: string };
type TimeRow = BookingRosterTimeRule;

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
const fmtDate = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
};

/* Quarter-hour choices; "24:00" only ends a range. */
const QUARTERS = Array.from({ length: 96 }, (_, i) =>
  `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);
const fmtTime = (t: string) => {
  if (t === '24:00') return 'midnight';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const scopeOf = (t: TimeRow) => (t.date ? `d:${t.date}` : t.weekday !== undefined ? `w:${t.weekday}` : 'all');
const scopeLabel = (t: TimeRow) =>
  (t.date ? fmtDate(t.date) : t.weekday !== undefined ? `Every ${DAY_NAMES[t.weekday]}` : 'Every day');
const timeOrder = (a: TimeRow, b: TimeRow) => {
  // Every day, then weekdays (Monday first), then dates; each by start time.
  const rank = (t: TimeRow) => (t.date ? `2${t.date}` : t.weekday !== undefined ? `1${WEEK.indexOf(t.weekday)}` : '0');
  return rank(a).localeCompare(rank(b)) || a.from.localeCompare(b.from);
};
const cleanTimes = (list: TimeRow[] = []) => list.map((t) => ({
  ...(t.date ? { date: t.date } : {}),
  ...(!t.date && t.weekday !== undefined && t.weekday !== null ? { weekday: t.weekday } : {}),
  from: t.from, to: t.to, hostId: t.hostId,
})).sort(timeOrder);

const weeklyRows = (list: WeeklyRow[]) =>
  WEEK.map((wd) => ({ weekday: wd, hostId: list.find((e) => e.weekday === wd)?.hostId || '' }));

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
  const [times, setTimes] = useState<TimeRow[]>([]);
  const [preview, setPreview] = useState<BookingRosterPreviewDay[]>([]);

  /* The page always shows what the API has stored: every change is saved at
     once and the page then shows the API's answer, so a refresh never loses it. */
  const apply = (r: BookingRoster) => {
    setWeekly(weeklyRows(r.weekly || []));
    setTimes(cleanTimes(r.times));
    setPreview(r.preview || []);
  };

  /* First load, and again whenever the hosts change (the preview names them). */
  const [loadedOnce, setLoadedOnce] = useState(false);
  useEffect(() => {
    if (!loadedOnce) setLoading(true);
    bookingHostApi.getRoster()
      .then(({ data: res }: any) => { apply(res.data); setLoadedOnce(true); })
      .catch(() => toast.error('Failed to load the bookable schedule'))
      .finally(() => setLoading(false));
    // Runs on reloadKey only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);
  const nameOf = useMemo(() => {
    const map = new Map(hosts.map((h) => [h._id, h.name]));
    return (id: string) => map.get(id) || 'Removed host';
  }, [hosts]);
  const everyday = hosts.find((h) => h.active);
  const fallbackName = everyday?.name || hosts.find((h) => h.isDefault)?.name || 'the default host';

  /* Save one list to the API (the other is kept as stored) and show the
     result. On failure nothing on the page changes. */
  const persist = async (body: { weekly?: WeeklyRow[]; times?: TimeRow[] }, done: string): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    try {
      const { data: res }: any = await bookingHostApi.saveRoster({
        ...(body.weekly ? { weekly: body.weekly.filter((w) => w.hostId) } : {}),
        ...(body.times ? { times: body.times } : {}),
      });
      apply(res.data);
      toast.success(done);
      return true;
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save the bookable schedule');
      return false;
    } finally {
      setSaving(false);
    }
  };

  /* Add a time-slot rule. Two rules of the same scope (one date, one weekday)
     may not overlap — the API refuses that too. */
  const addTime = async (rule: TimeRow): Promise<boolean> => {
    const clash = times.find((t) => scopeOf(t) === scopeOf(rule) && t.from < rule.to && rule.from < t.to);
    if (clash) {
      toast.error(`Overlaps ${scopeLabel(clash)} ${fmtTime(clash.from)}–${fmtTime(clash.to)} (${nameOf(clash.hostId)}). Remove that one first.`);
      return false;
    }
    return persist(
      { times: [...times, rule].sort(timeOrder) },
      `${scopeLabel(rule)}, ${fmtTime(rule.from)}–${fmtTime(rule.to)} set to ${nameOf(rule.hostId)} — saved`,
    );
  };
  const removeTime = (rule: TimeRow) => persist(
    { times: times.filter((x) => !(scopeOf(x) === scopeOf(rule) && x.from === rule.from)) },
    `${scopeLabel(rule)}, ${fmtTime(rule.from)}–${fmtTime(rule.to)} removed`,
  );
  const setWeekday = (weekday: number, hostId: string) => persist(
    { weekly: weekly.map((x) => (x.weekday === weekday ? { ...x, hostId } : x)) },
    `${DAY_NAMES[weekday]}: ${hostId ? nameOf(hostId) : `no rule (${fallbackName})`} — saved`,
  );

  const today = todayIST();
  const pastTimes = times.filter((t) => t.date && t.date < today);
  // Exact-date rules (plus any older every-day rules, still listed so they can be removed).
  const dateTimes = times.filter((t) => t.weekday === undefined);
  const weekTimes = times.filter((t) => t.weekday !== undefined);


  const fieldCls = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm transition '
    + 'focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100';

  const hostSelect = (value: string, onChange: (v: string) => void, emptyLabel: string, id?: string) => (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={fieldCls}
    >
      <option value="">{emptyLabel}</option>
      {hosts.map((h) => (
        <option key={h._id} value={h._id}>{h.name}{h.title ? ` — ${h.title}` : ''}</option>
      ))}
    </select>
  );

  const sectionHead = (icon: JSX.Element, tone: string, title: string, text: string, extra?: JSX.Element) => (
    <div className="flex flex-wrap items-start gap-3 mb-4">
      <div className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${tone}`}>{icon}</div>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{text}</p>
      </div>
      {extra}
    </div>
  );

  return (
    <div className="mt-8 overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-5 py-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm">
          <CalendarDaysIcon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-gray-900">Bookable schedule</h2>
          <p className="text-xs text-gray-500">Who takes calls on which day and time</p>
        </div>
        {saving && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700" role="status">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-blue-300 border-t-transparent" /> Saving…
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 px-5 py-10 text-sm text-gray-400">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-transparent" /> Loading…
        </div>
      ) : (
        <>
          {/* ── Which rule wins ── */}
          <div className="flex flex-wrap items-center gap-2 border-b border-gray-100 bg-gray-50/70 px-5 py-3 text-xs">
            <span className="font-semibold text-gray-500">Which rule wins:</span>
            <span className="rounded-full bg-purple-100 px-2.5 py-0.5 font-medium text-purple-800">Specific time slot</span>
            <ChevronRightIcon className="h-3.5 w-3.5 text-gray-400" />
            <span className="rounded-full bg-green-100 px-2.5 py-0.5 font-medium text-green-800">Every week</span>
            <ChevronRightIcon className="h-3.5 w-3.5 text-gray-400" />
            <span className="rounded-full bg-yellow-100 px-2.5 py-0.5 font-medium text-yellow-800">Everyday host ({fallbackName})</span>
          </div>

          <div className="divide-y divide-gray-100">
            {/* ── Time-slot-wise (exact dates) ── */}
            <section className="p-5">
              {sectionHead(
                <ClockIcon className="h-5 w-5" />, 'bg-purple-50 text-purple-600', 'Specific time slots',
                'A host for a time on one exact date. Beats the Every week rules and the everyday host for that time only.',
                pastTimes.length > 0 ? (
                  <button type="button"
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-600 transition hover:bg-gray-50 disabled:opacity-50"
                    disabled={saving}
                    onClick={() => persist({ times: times.filter((x) => !x.date || x.date >= today) }, 'Past time slots cleared')}>
                    <TrashIcon className="h-3.5 w-3.5" /> Clear past time slots ({pastTimes.length})
                  </button>
                ) : undefined,
              )}
              <TimeRuleEditor kind="date" busy={saving} today={today} hostSelect={hostSelect} nameOf={nameOf}
                rules={dateTimes} onAdd={addTime} onRemove={removeTime} />
            </section>

            {/* ── Week-wise ── */}
            <section className="p-5">
              {sectionHead(
                <ArrowPathIcon className="h-5 w-5" />, 'bg-green-50 text-green-600', 'Every week',
                'A host for a time on a weekday, every week. Beats the everyday host for that time only; a specific time slot on that date beats it.',
              )}
              <TimeRuleEditor kind="weekly" busy={saving} today={today} hostSelect={hostSelect} nameOf={nameOf}
                rules={weekTimes} onAdd={addTime} onRemove={removeTime} />

              <div className="mt-6">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-gray-500">Whole day, every week</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
                  {weekly.map((w) => (
                    <div key={w.weekday}
                      className={`rounded-xl border p-3 transition ${w.hostId ? 'border-green-200 bg-green-50/60' : 'border-gray-200 bg-white'}`}>
                      <label className="mb-2 flex items-center justify-between text-xs font-semibold text-gray-700" htmlFor={`wk-${w.weekday}`}>
                        {DAY_NAMES[w.weekday]}
                        <span className={`h-2 w-2 rounded-full ${w.hostId ? 'bg-green-500' : 'bg-gray-300'}`} />
                      </label>
                      {hostSelect(
                        w.hostId,
                        (v) => { setWeekday(w.weekday, v); },
                        `No rule (${fallbackName})`,
                        `wk-${w.weekday}`,
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* ── Preview ── */}
            <section className="p-5">
              {sectionHead(
                <EyeIcon className="h-5 w-5" />, 'bg-blue-50 text-blue-600', 'Next 14 days',
                'Who the website books on each day. A crossed-out name has no free time that day (hours, Block Host or bookings), so the next host in sort order takes it. Time-slot rules for the day are listed under it and take those times.',
              )}
              <div className="mb-3 flex flex-wrap gap-1.5">
                {(Object.keys(SOURCE_LABEL) as BookingRosterPreviewDay['source'][]).map((s) => (
                  <span key={s} className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${SOURCE_STYLE[s]}`}>
                    {SOURCE_LABEL[s]}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                {preview.map((p) => {
                  const [y, m, d] = p.date.split('-').map(Number);
                  const dt = new Date(Date.UTC(y, m - 1, d));
                  const isToday = p.date === today;
                  return (
                    <div key={p.date} title={fmtDate(p.date)}
                      className={`flex flex-col rounded-xl border p-3 transition hover:shadow-sm ${
                        isToday ? 'border-blue-300 bg-blue-50/50 ring-1 ring-blue-200' : 'border-gray-200 bg-white'}`}>
                      <div className="mb-2 flex items-baseline justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                          {dt.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}
                        </span>
                        {isToday && <span className="text-[10px] font-bold uppercase text-blue-600">Today</span>}
                      </div>
                      <p className="text-2xl font-bold leading-none text-gray-900">
                        {d}
                        <span className="ml-1 text-xs font-medium text-gray-400">
                          {dt.toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' })}
                        </span>
                      </p>
                      <p className={`mt-2 truncate text-sm font-semibold ${p.fallback ? 'text-gray-400 line-through' : 'text-gray-900'}`}>
                        {p.hostName}
                      </p>
                      {p.fallback && (
                        <p className="truncate text-xs text-amber-700" title={`${p.hostName} has no free time this day, so ${p.takenByName} takes it`}>
                          No free time → <strong>{p.takenByName}</strong>
                        </p>
                      )}
                      {!p.open && (
                        <p className="text-xs font-medium text-red-600">No free slots left</p>
                      )}
                      <span className={`mt-2 self-start rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${SOURCE_STYLE[p.source]}`}>
                        {SOURCE_LABEL[p.source]}
                      </span>
                      {(p.times || []).length > 0 && (
                        <div className="mt-2 space-y-1 border-t border-gray-100 pt-2">
                          {(p.times || []).map((t) => (
                            <p key={`${t.scope}@${t.from}`} className="flex items-center gap-1 truncate text-[11px] text-amber-800"
                              title={`${fmtTime(t.from)}–${fmtTime(t.to)}: ${t.hostName}`}>
                              <ClockIcon className="h-3 w-3 flex-shrink-0" />
                              <span className="truncate">{fmtTime(t.from)}–{fmtTime(t.to)} {t.hostName}</span>
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

/** The add form and list for one kind of time-slot rule: an exact date, or a weekday every week. */
function TimeRuleEditor({
  kind, busy, rules, today, hostSelect, nameOf, onAdd, onRemove,
}: {
  kind: 'date' | 'weekly';
  /** A save is in flight: adding and removing wait for it. */
  busy: boolean;
  rules: TimeRow[];
  today: string;
  hostSelect: (value: string, onChange: (v: string) => void, emptyLabel: string, id?: string) => JSX.Element;
  nameOf: (id: string) => string;
  onAdd: (rule: TimeRow) => Promise<boolean>;
  onRemove: (rule: TimeRow) => unknown;
}) {
  const [date, setDate] = useState('');
  const [weekday, setWeekday] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [hostId, setHostId] = useState('');
  const id = (k: string) => `rs-${kind}-${k}`;

  const add = async () => {
    if (kind === 'date' && !date) { toast.error('Pick the date first.'); return; }
    if (kind === 'weekly' && weekday === '') { toast.error('Pick the weekday first.'); return; }
    if (!from || !to) { toast.error('Pick a start and an end time.'); return; }
    if (to <= from) { toast.error('The end time must be after the start time.'); return; }
    if (!hostId) { toast.error('Pick who takes calls in that time.'); return; }
    const rule: TimeRow = {
      ...(kind === 'date' ? { date } : { weekday: Number(weekday) }),
      from, to, hostId,
    };
    if (await onAdd(rule)) { setFrom(''); setTo(''); }
  };

  const fieldCls = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm transition '
    + 'focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100';
  const labelCls = 'mb-1.5 block text-xs font-semibold text-gray-600';

  return (
    <>
      <div className="grid grid-cols-1 items-end gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)_auto]">
        {kind === 'date' ? (
          <div>
            <label className={labelCls} htmlFor={id('date')}>Date</label>
            <input id={id('date')} type="date" className={fieldCls} value={date} min={today}
              onChange={(e) => setDate(e.target.value)} />
          </div>
        ) : (
          <div>
            <label className={labelCls} htmlFor={id('weekday')}>Weekday</label>
            <select id={id('weekday')} value={weekday} onChange={(e) => setWeekday(e.target.value)}
              className={fieldCls}>
              <option value="">Choose…</option>
              {WEEK.map((wd) => <option key={wd} value={wd}>Every {DAY_NAMES[wd]}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className={labelCls} htmlFor={id('from')}>From</label>
          <select id={id('from')} value={from} onChange={(e) => setFrom(e.target.value)}
            className={fieldCls}>
            <option value="">Start…</option>
            {QUARTERS.map((q) => <option key={q} value={q}>{fmtTime(q)}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor={id('to')}>To</label>
          <select id={id('to')} value={to} onChange={(e) => setTo(e.target.value)}
            className={fieldCls}>
            <option value="">End…</option>
            {[...QUARTERS.slice(1), '24:00'].filter((q) => !from || q > from)
              .map((q) => <option key={q} value={q}>{fmtTime(q)}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor={id('host')}>Host</label>
          {hostSelect(hostId, setHostId, 'Choose a host…', id('host'))}
        </div>
        <button type="button" onClick={add} disabled={busy}
          className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-50">
          <PlusIcon className="h-4 w-4" strokeWidth={2.5} /> {busy ? 'Saving…' : 'Add time slot'}
        </button>
      </div>
      {rules.length ? (
        <ul className="mt-3 flex max-h-48 flex-wrap gap-2 overflow-y-auto">
          {rules.map((t) => {
            const past = Boolean(t.date && t.date < today);
            const label = `${scopeLabel(t)}, ${fmtTime(t.from)}–${fmtTime(t.to)}`;
            return (
              <li key={`${scopeOf(t)}@${t.from}`}
                className={`inline-flex items-center gap-2 rounded-lg border py-1.5 pl-3 pr-1.5 text-sm ${
                  past ? 'border-gray-200 bg-gray-50 text-gray-400' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
                <ClockIcon className="h-4 w-4 flex-shrink-0 opacity-70" />
                <span><strong className="font-semibold">{label}</strong> <span className="opacity-60">·</span> {nameOf(t.hostId)}</span>
                {past && <span className="rounded bg-gray-200 px-1.5 text-[10px] font-semibold uppercase text-gray-500">Past</span>}
                <button type="button" aria-label={`Remove ${label}`} onClick={() => onRemove(t)} disabled={busy}
                  className="rounded-md p-1 text-gray-400 transition hover:bg-red-100 hover:text-red-600 disabled:opacity-40">
                  <XMarkIcon className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-gray-400">
          <ClockIcon className="h-3.5 w-3.5" /> No time slots yet.
        </p>
      )}
    </>
  );
}
