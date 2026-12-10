import { useEffect, useMemo, useState } from 'react';
import {
  bookingHostApi,
  type BookingHost,
  type BookingRoster,
  type BookingRosterPreviewDay,
  type BookingRosterTimeRule,
} from '@/services/adminApi';
import {
  CalendarDaysIcon, ClockIcon, PlusIcon, XMarkIcon,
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
          <h2 className="font-semibold text-gray-900">Bookable schedule — who takes calls on which day and time</h2>
        </div>
        {saving && <span className="text-xs text-gray-500" role="status">Saving…</span>}
      </div>

      {loading ? (
        <p className="px-5 py-6 text-sm text-gray-400">Loading…</p>
      ) : (
        <div className="p-5 space-y-6">
          {/* ── Time-slot-wise (exact dates) ── */}
          <section>
            <h3 className="text-sm font-semibold text-gray-800 mb-1 inline-flex items-center gap-1.5">
              <ClockIcon className="w-4 h-4 text-gray-400" /> Specific time slots
            </h3>
            <p className="text-xs text-gray-500 mb-3">
              A host for a time on one exact date. Beats the Every week rules and the everyday host for that time only.
            </p>
            <TimeRuleEditor kind="date" busy={saving} today={today} hostSelect={hostSelect} nameOf={nameOf}
              rules={dateTimes} onAdd={addTime} onRemove={removeTime} />
            {pastTimes.length > 0 && (
              <button type="button" className="text-xs text-blue-600 hover:underline mt-2"
                disabled={saving}
                onClick={() => persist({ times: times.filter((x) => !x.date || x.date >= today) }, 'Past time slots cleared')}>
                Clear past time slots ({pastTimes.length})
              </button>
            )}
          </section>

          {/* ── Week-wise ── */}
          <section>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">Every week</h3>
            <p className="text-xs text-gray-500 mb-3">
              A host for a time on a weekday, every week. Beats the everyday host for that time only; a
              specific time slot on that date beats it.
            </p>
            <TimeRuleEditor kind="weekly" busy={saving} today={today} hostSelect={hostSelect} nameOf={nameOf}
              rules={weekTimes} onAdd={addTime} onRemove={removeTime} />
            <p className="text-xs font-medium text-gray-600 mt-4 mb-2">Whole day, every week</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
              {weekly.map((w) => (
                <div key={w.weekday}>
                  <label className="text-xs font-medium text-gray-600" htmlFor={`wk-${w.weekday}`}>
                    {DAY_NAMES[w.weekday]}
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
          </section>

          {/* ── Preview ── */}
          <section>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">Next 14 days</h3>
            <p className="text-xs text-gray-500 mb-3">
              Who the website books on each day. A crossed-out
              name has no free time that day (hours, Block Host or bookings), so the next host in sort order takes it. Time-slot rules for the day are listed
              under it and take those times.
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
                  {(p.times || []).map((t) => (
                    <p key={`${t.scope}@${t.from}`} className="text-[11px] text-amber-800 truncate mt-0.5"
                      title={`${fmtTime(t.from)}–${fmtTime(t.to)}: ${t.hostName}`}>
                      <ClockIcon className="w-3 h-3 inline -mt-0.5" /> {fmtTime(t.from)}–{fmtTime(t.to)} {t.hostName}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          </section>
        </div>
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

  return (
    <>
      <div className="flex flex-wrap items-end gap-2 mb-3">
        {kind === 'date' ? (
          <div>
            <label className="text-xs font-medium text-gray-600 block" htmlFor={id('date')}>Date</label>
            <input id={id('date')} type="date" className="form-input" value={date} min={today}
              onChange={(e) => setDate(e.target.value)} />
          </div>
        ) : (
          <div>
            <label className="text-xs font-medium text-gray-600 block" htmlFor={id('weekday')}>Weekday</label>
            <select id={id('weekday')} value={weekday} onChange={(e) => setWeekday(e.target.value)}
              className="text-sm border border-gray-200 rounded-lg px-2 py-1.5">
              <option value="">Choose…</option>
              {WEEK.map((wd) => <option key={wd} value={wd}>Every {DAY_NAMES[wd]}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="text-xs font-medium text-gray-600 block" htmlFor={id('from')}>From</label>
          <select id={id('from')} value={from} onChange={(e) => setFrom(e.target.value)}
            className="text-sm border border-gray-200 rounded-lg px-2 py-1.5">
            <option value="">Start…</option>
            {QUARTERS.map((q) => <option key={q} value={q}>{fmtTime(q)}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs font-medium text-gray-600 block" htmlFor={id('to')}>To</label>
          <select id={id('to')} value={to} onChange={(e) => setTo(e.target.value)}
            className="text-sm border border-gray-200 rounded-lg px-2 py-1.5">
            <option value="">End…</option>
            {[...QUARTERS.slice(1), '24:00'].filter((q) => !from || q > from)
              .map((q) => <option key={q} value={q}>{fmtTime(q)}</option>)}
          </select>
        </div>
        <div className="min-w-[14rem]">
          <label className="text-xs font-medium text-gray-600 block" htmlFor={id('host')}>Host</label>
          {hostSelect(hostId, setHostId, 'Choose a host…', id('host'))}
        </div>
        <button type="button" onClick={add} disabled={busy} className="btn-secondary inline-flex items-center gap-1.5 disabled:opacity-50">
          <PlusIcon className="w-4 h-4" /> {busy ? 'Saving…' : 'Add time slot'}
        </button>
      </div>
      {rules.length ? (
        <ul className="flex flex-wrap gap-2 max-h-48 overflow-y-auto">
          {rules.map((t) => {
            const past = Boolean(t.date && t.date < today);
            const label = `${scopeLabel(t)}, ${fmtTime(t.from)}–${fmtTime(t.to)}`;
            return (
              <li key={`${scopeOf(t)}@${t.from}`} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm ${past ? 'border-gray-200 text-gray-400' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
                <span><strong>{label}</strong> — {nameOf(t.hostId)}</span>
                <button type="button" aria-label={`Remove ${label}`} onClick={() => onRemove(t)} disabled={busy}
                  className="text-gray-400 hover:text-red-600 disabled:opacity-40">
                  <XMarkIcon className="w-4 h-4" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs text-gray-400">No time slots yet.</p>
      )}
    </>
  );
}
