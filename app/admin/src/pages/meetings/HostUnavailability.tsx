import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  bookingHostApi,
  hostUnavailabilityApi,
  type BookingHost,
  type HostBlock,
  type HostBlockInput,
  type HostBlockKind,
} from '@/services/adminApi';
import PageHeader from '@/components/ui/PageHeader';
import ContentLoader from '@/components/ui/ContentLoader';
import Tooltip from '@/components/ui/Tooltip';
import {
  CalendarDaysIcon, CheckIcon, NoSymbolIcon, PencilSquareIcon, PlusIcon, UserIcon, XMarkIcon,
} from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';

/**
 * Admin → Block Host (the Host Unavailability module): when each booking host (Anil, Anshu, …) cannot
 * take calls: a whole date, a time range or a single 15-minute slot on a
 * date, or a weekday every week (all day or part of it).
 *
 * A separate module from Booking Availability (a host's weekly days and
 * slots): its own data and API (/admin/api/host-unavailability), so saving
 * one never changes the other. Each change is saved straight away and applies
 * to the website at once: the host can't be booked for the blocked times, and
 * the next available host in sort order (Booking Hosts → Order) takes them; a
 * time no host is free for can't be booked. Bookings already inside a block
 * are kept.
 *
 * `?host=<id>` picks the host; without it, the default host is shown.
 */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const pad = (n: number) => String(n).padStart(2, '0');
const STARTS = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`);
const ENDS = [...STARTS.slice(1), '24:00'];

const fmt12 = (hhmm: string): string => {
  if (hhmm === '24:00') return '12:00 AM (midnight)';
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};
const fmtDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
};
const todayIn = (tz: string) => {
  try { return new Date().toLocaleDateString('en-CA', { timeZone: tz }); } catch { return new Date().toISOString().slice(0, 10); }
};
const timeLabel = (b: { allDay?: boolean; start: string; end: string }) => (
  b.allDay || (b.start === '00:00' && b.end === '24:00') ? 'All day' : `${fmt12(b.start)} – ${fmt12(b.end)}`
);

interface Form {
  kind: HostBlockKind;
  date: string;
  weekday: number;
  allDay: boolean;
  start: string;
  end: string;
  note: string;
}
const EMPTY: Form = { kind: 'date', date: '', weekday: 1, allDay: true, start: '', end: '', note: '' };

export default function HostUnavailability() {
  const [searchParams, setSearchParams] = useSearchParams();
  const hostParam = searchParams.get('host') || '';
  const [hosts, setHosts] = useState<BookingHost[]>([]);
  const [hostId, setHostId] = useState('');
  const [hostName, setHostName] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [blocks, setBlocks] = useState<HostBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    bookingHostApi.getAll()
      .then(({ data: res }: any) => setHosts(res.data || []))
      .catch(() => { /* the selector just shows the loaded host */ });
  }, []);

  const apply = (data: any) => {
    setHostId(data?.host?.id || '');
    setHostName(data?.host?.name || '');
    setTimezone(data?.timezone || 'Asia/Kolkata');
    setBlocks(data?.blocks || []);
  };

  const load = useCallback(() => {
    setLoading(true);
    setForm(EMPTY);
    setEditingId(null);
    hostUnavailabilityApi.list(hostParam || undefined)
      .then(({ data: res }: any) => apply(res.data))
      .catch((e: any) => toast.error(e?.response?.data?.message || 'Failed to load host unavailability'))
      .finally(() => setLoading(false));
  }, [hostParam]);

  useEffect(() => { load(); }, [load]);

  const today = todayIn(timezone);
  const weekly = useMemo(() => blocks.filter((b) => b.kind === 'weekly')
    .sort((a, b) => WEEKDAY_ORDER.indexOf(a.weekday ?? 0) - WEEKDAY_ORDER.indexOf(b.weekday ?? 0)
      || (a.start < b.start ? -1 : 1)), [blocks]);
  const dated = useMemo(() => blocks.filter((b) => b.kind === 'date'), [blocks]);
  const past = dated.filter((b) => (b.date || '') < today);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const reset = () => { setForm(EMPTY); setEditingId(null); };

  const afterWrite = (res: any) => {
    apply(res.data);
    toast.success(res.message || 'Saved');
    const kept = Number(res.existingBookings) || 0;
    if (kept > 0) {
      toast(`${kept} booking${kept === 1 ? '' : 's'} with ${hostName} already in that time ${kept === 1 ? 'is' : 'are'} kept — reschedule from Meeting Requests if needed.`,
        { icon: 'ℹ️', duration: 6000 });
    }
  };

  const submit = async () => {
    if (form.kind === 'date' && !form.date) { toast.error('Pick a date first.'); return; }
    if (!form.allDay) {
      if (!form.start || !form.end) { toast.error('Pick a start and an end time, or choose All day.'); return; }
      if (form.end <= form.start) { toast.error('The end time must be after the start time.'); return; }
    }
    const body: HostBlockInput = {
      hostId,
      kind: form.kind,
      ...(form.kind === 'date' ? { date: form.date } : { weekday: form.weekday }),
      allDay: form.allDay,
      ...(form.allDay ? {} : { start: form.start, end: form.end }),
      note: form.note,
    };
    setBusy(true);
    try {
      const { data: res }: any = editingId
        ? await hostUnavailabilityApi.update(editingId, body)
        : await hostUnavailabilityApi.create(body);
      afterWrite(res);
      reset();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Could not save — please try again');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (ids: string[]) => {
    setBusy(true);
    try {
      let last: any = null;
      for (const id of ids) ({ data: last } = await hostUnavailabilityApi.remove(id) as any);
      apply(last?.data);
      if (editingId && ids.includes(editingId)) reset();
      toast.success(ids.length === 1 ? (last?.message || 'Removed') : `${ids.length} past blocks cleared`);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Could not remove it — please try again');
      load();
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (b: HostBlock) => {
    setEditingId(b.id);
    setForm({
      kind: b.kind,
      date: b.date || '',
      weekday: b.weekday ?? 1,
      allDay: b.allDay,
      start: b.allDay ? '' : b.start,
      end: b.allDay ? '' : b.end,
      note: b.note || '',
    });
  };

  const switchHost = (id: string) => setSearchParams(id ? { host: id } : {});

  if (loading && !hostId) return <ContentLoader />;

  const row = (b: HostBlock, label: string, isPast = false) => (
    <li key={b.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm ${isPast ? 'text-gray-400' : ''} ${editingId === b.id ? 'bg-amber-50' : ''}`}>
      <span className={`font-semibold ${isPast ? '' : 'text-gray-900'}`}>{label}</span>
      <span className={isPast ? '' : 'text-red-700'}>{timeLabel(b)}</span>
      {b.note && <span className="text-xs text-gray-500">· {b.note}</span>}
      {isPast && <span className="text-xs">· past</span>}
      <span className="ml-auto flex items-center gap-1">
        {!isPast && (
          <Tooltip content="Edit">
            <button type="button" onClick={() => startEdit(b)} disabled={busy} aria-label="Edit"
              className="p-1 rounded hover:bg-gray-100 text-gray-500 hover:text-gray-800">
              <PencilSquareIcon className="w-4 h-4" />
            </button>
          </Tooltip>
        )}
        <Tooltip content="Remove — the host is available again">
          <button type="button" onClick={() => remove([b.id])} disabled={busy} aria-label="Remove"
            className="p-1 rounded hover:bg-red-50 text-gray-500 hover:text-red-700">
            <XMarkIcon className="w-4 h-4" />
          </button>
        </Tooltip>
      </span>
    </li>
  );

  const selectCls = 'text-sm border border-gray-200 rounded-lg px-2 py-1.5';

  return (
    <div>
      <PageHeader
        title={hostName ? `Block Host — ${hostName}` : 'Block Host'}
        breadcrumbs={[{ label: 'Contact' }, { label: 'Block Host' }]}
      />

      {/* ── Whose blocks ── */}
      <div className="card p-4 mb-5 flex flex-wrap items-center gap-3">
        <UserIcon className="w-5 h-5 text-gray-400 flex-shrink-0" />
        <label htmlFor="hu-host" className="text-sm text-gray-600">Host</label>
        <select id="hu-host" value={hostId} onChange={(e) => switchHost(e.target.value)} disabled={busy}
          className={`${selectCls} min-w-[14rem]`}>
          {!hosts.length && hostId && <option value={hostId}>{hostName}</option>}
          {hosts.map((h) => (
            <option key={h._id} value={h._id}>{h.name}{h.isDefault ? ' (default)' : ''}</option>
          ))}
        </select>
        {loading && <span className="text-xs text-gray-400">Loading…</span>}
        <span className="text-xs text-gray-500">
          When this host can&apos;t take calls. During a blocked time the website shows and books the next
          available host by sort order instead; if no host is free, that time can&apos;t be booked. Times are {timezone}.
        </span>
        <Link to={`/contact/meeting-availability${hostId ? `?host=${hostId}` : ''}`}
          className="ml-auto text-xs font-semibold text-blue-600 hover:underline">
          Weekly booking availability →
        </Link>
      </div>

      {/* ── Add / edit ── */}
      <div className="card p-4 mb-5 space-y-3">
        <div className="flex items-start gap-2">
          <NoSymbolIcon className="w-5 h-5 text-gray-400 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-gray-900">{editingId ? 'Change this block' : `Make ${hostName || 'this host'} unavailable`}</p>
            <p className="text-xs text-gray-500 mt-0.5">
              A whole date, a time range or a single slot on a date (e.g. 10:00–10:15), or a weekday every week.
              Saved straight away. The end time is not included (2:00–3:00 PM leaves 3:00 PM open).
              Bookings already in that time are kept.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden text-xs font-semibold">
            {(['date', 'weekly'] as HostBlockKind[]).map((k) => (
              <button key={k} type="button" onClick={() => set('kind', k)}
                className={`px-3 py-1.5 ${form.kind === k ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>
                {k === 'date' ? 'A date' : 'Every week'}
              </button>
            ))}
          </div>

          {form.kind === 'date' ? (
            <input type="date" value={form.date} min={today} onChange={(e) => set('date', e.target.value)}
              aria-label="Date" className={selectCls} />
          ) : (
            <select value={form.weekday} onChange={(e) => set('weekday', Number(e.target.value))}
              aria-label="Weekday" className={selectCls}>
              {WEEKDAY_ORDER.map((wd) => <option key={wd} value={wd}>Every {WEEKDAYS[wd]}</option>)}
            </select>
          )}

          <label className="inline-flex items-center gap-1.5 text-sm text-gray-700">
            <input type="checkbox" checked={form.allDay} onChange={(e) => set('allDay', e.target.checked)} />
            All day
          </label>

          {!form.allDay && (
            <>
              <select value={form.start} onChange={(e) => {
                const start = e.target.value;
                setForm((f) => ({ ...f, start, end: f.end && f.end > start ? f.end : (ENDS[STARTS.indexOf(start)] || '') }));
              }} aria-label="From" className={selectCls}>
                <option value="">From…</option>
                {STARTS.map((t) => <option key={t} value={t}>{fmt12(t)}</option>)}
              </select>
              <span className="text-xs text-gray-500">to</span>
              <select value={form.end} onChange={(e) => set('end', e.target.value)} aria-label="To" className={selectCls}>
                <option value="">To…</option>
                {ENDS.filter((t) => !form.start || t > form.start).map((t) => <option key={t} value={t}>{fmt12(t)}</option>)}
              </select>
            </>
          )}

          <input value={form.note} onChange={(e) => set('note', e.target.value)} maxLength={200}
            placeholder="Note (optional)" aria-label="Note" className={`${selectCls} w-48`} />

          <button type="button" onClick={submit} disabled={busy || !hostId}
            className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-red-600 text-white shadow-sm hover:bg-red-700 disabled:opacity-50">
            {editingId
              ? <><CheckIcon className="w-3.5 h-3.5" strokeWidth={2.5} /> Save</>
              : <><PlusIcon className="w-3.5 h-3.5" strokeWidth={2.5} /> Block</>}
          </button>
          {editingId && (
            <button type="button" onClick={reset}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200">
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* ── Every week ── */}
      <div className="card p-4 mb-5 space-y-3">
        <p className="text-sm font-semibold text-gray-900 flex items-center gap-2">
          <CalendarDaysIcon className="w-5 h-5 text-gray-400" /> Every week
        </p>
        {weekly.length === 0 ? (
          <p className="text-xs text-gray-400">No weekly blocks — {hostName || 'this host'} follows their weekly availability every week.</p>
        ) : (
          <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
            {weekly.map((b) => row(b, `Every ${WEEKDAYS[b.weekday ?? 0]}`))}
          </ul>
        )}
      </div>

      {/* ── Dates ── */}
      <div className="card p-4 mb-5 space-y-3">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <NoSymbolIcon className="w-5 h-5 text-gray-400" /> Dates, times and slots
          </p>
          {!!past.length && (
            <button type="button" onClick={() => remove(past.map((b) => b.id))} disabled={busy}
              className="ml-auto text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200">
              Clear {past.length} past
            </button>
          )}
        </div>
        {dated.length === 0 ? (
          <p className="text-xs text-gray-400">No blocked dates or times.</p>
        ) : (
          <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
            {dated.map((b) => row(b, fmtDate(b.date || ''), (b.date || '') < today))}
          </ul>
        )}
      </div>
    </div>
  );
}
