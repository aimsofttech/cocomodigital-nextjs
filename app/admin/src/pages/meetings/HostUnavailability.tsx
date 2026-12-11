import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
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
  ArrowPathIcon, ArrowRightIcon, CalendarDaysIcon, CalendarIcon, CheckIcon, ClockIcon, GlobeAltIcon,
  InformationCircleIcon, NoSymbolIcon, PencilSquareIcon, PlusIcon, TrashIcon, UserIcon,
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

  const initials = (hostName || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const upcomingCount = dated.length - past.length;

  const row = (b: HostBlock, label: string, isPast = false) => {
    const isEditing = editingId === b.id;
    const allDay = timeLabel(b) === 'All day';
    let tileTop = '';
    let tileBottom = '';
    if (b.kind === 'weekly') {
      tileTop = 'Every';
      tileBottom = WEEKDAYS[b.weekday ?? 0].slice(0, 3);
    } else if (b.date) {
      const [y, m, d] = b.date.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      tileTop = dt.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
      tileBottom = String(d);
    }
    return (
      <li key={b.id}
        className={`group flex items-center gap-4 rounded-xl border px-4 py-3 transition-colors ${
          isEditing ? 'border-amber-300 bg-amber-50 ring-2 ring-amber-100'
            : isPast ? 'border-gray-100 bg-gray-50/60'
              : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm'}`}>
        <div className={`flex h-12 w-12 flex-shrink-0 flex-col items-center justify-center rounded-lg leading-none ${
          isPast ? 'bg-gray-100 text-gray-400' : b.kind === 'weekly' ? 'bg-indigo-50 text-indigo-700' : 'bg-red-50 text-red-700'}`}>
          <span className="text-[10px] font-semibold uppercase tracking-wide">{tileTop}</span>
          <span className={`mt-1 font-bold ${b.kind === 'weekly' ? 'text-sm' : 'text-lg'}`}>{tileBottom}</span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-sm font-semibold ${isPast ? 'text-gray-400' : 'text-gray-900'}`}>{label}</span>
            {isPast && (
              <span className="rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gray-500">Past</span>
            )}
            {isEditing && (
              <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">Editing</span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
              isPast ? 'bg-gray-100 text-gray-400' : allDay ? 'bg-red-100 text-red-700' : 'bg-orange-50 text-orange-700'}`}>
              <ClockIcon className="h-3.5 w-3.5" />
              {timeLabel(b)}
            </span>
            {b.note && (
              <span className={`truncate text-xs ${isPast ? 'text-gray-400' : 'text-gray-500'}`} title={b.note}>{b.note}</span>
            )}
          </div>
        </div>

        <div className="flex flex-shrink-0 items-center gap-1">
          {!isPast && (
            <Tooltip content="Edit">
              <button type="button" onClick={() => startEdit(b)} disabled={busy} aria-label="Edit"
                className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-800 disabled:opacity-50">
                <PencilSquareIcon className="h-4 w-4" />
              </button>
            </Tooltip>
          )}
          <Tooltip content="Remove — the host is available again">
            <button type="button" onClick={() => remove([b.id])} disabled={busy} aria-label="Remove"
              className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50">
              <TrashIcon className="h-4 w-4" />
            </button>
          </Tooltip>
        </div>
      </li>
    );
  };

  const fieldCls = 'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm transition '
    + 'focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-100 disabled:bg-gray-50';
  const labelCls = 'mb-1.5 block text-xs font-semibold uppercase tracking-wide text-gray-500';

  const emptyState = (icon: ReactNode, title: string, text: string) => (
    <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-200 px-6 py-10 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-400">{icon}</div>
      <p className="text-sm font-semibold text-gray-700">{title}</p>
      <p className="mt-1 max-w-sm text-xs text-gray-500">{text}</p>
    </div>
  );

  return (
    <div>
      <PageHeader
        title={hostName ? `Block Host — ${hostName}` : 'Block Host'}
        breadcrumbs={[{ label: 'Contact' }, { label: 'Block Host' }]}
      />

      {/* ── Whose blocks ── */}
      <div className="mb-6 overflow-hidden rounded-xl border border-gray-100 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-4 p-5">
          <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-red-500 to-rose-600 text-base font-bold text-white shadow-sm">
            {hostName ? initials : <UserIcon className="h-6 w-6" />}
          </div>
          <div className="min-w-[14rem] flex-1">
            <label htmlFor="hu-host" className={labelCls}>Host</label>
            <div className="flex flex-wrap items-center gap-3">
              <select id="hu-host" value={hostId} onChange={(e) => switchHost(e.target.value)} disabled={busy}
                className={`${fieldCls} max-w-xs font-medium`}>
                {!hosts.length && hostId && <option value={hostId}>{hostName}</option>}
                {hosts.map((h) => (
                  <option key={h._id} value={h._id}>{h.name}{h.isDefault ? ' (default)' : ''}</option>
                ))}
              </select>
              {loading && (
                <span className="inline-flex items-center gap-1.5 text-xs text-gray-400">
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-gray-300 border-t-transparent" /> Loading…
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <CalendarDaysIcon className="h-4 w-4" /> {weekly.length} weekly
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">
              <NoSymbolIcon className="h-4 w-4" /> {upcomingCount} upcoming
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-600">
              <GlobeAltIcon className="h-4 w-4" /> {timezone}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-3 border-t border-gray-100 bg-gray-50/70 px-5 py-3">
          <InformationCircleIcon className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-500" />
          <p className="flex-1 text-xs leading-relaxed text-gray-600">
            When this host can&apos;t take calls. During a blocked time the website shows and books the next
            available host by sort order instead; if no host is free, that time can&apos;t be booked. Times are {timezone}.
          </p>
          <Link to={`/contact/meeting-availability${hostId ? `?host=${hostId}` : ''}`}
            className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline">
            Weekly booking availability <ArrowRightIcon className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* ── Add / edit ── */}
        <div className="lg:col-span-2">
          <div className={`rounded-xl border bg-white shadow-sm lg:sticky lg:top-4 ${editingId ? 'border-amber-300 ring-2 ring-amber-100' : 'border-gray-100'}`}>
            <div className={`flex items-start gap-3 rounded-t-xl border-b px-5 py-4 ${editingId ? 'border-amber-200 bg-amber-50' : 'border-gray-100'}`}>
              <div className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${editingId ? 'bg-amber-100 text-amber-700' : 'bg-red-50 text-red-600'}`}>
                {editingId ? <PencilSquareIcon className="h-5 w-5" /> : <NoSymbolIcon className="h-5 w-5" />}
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-900">{editingId ? 'Change this block' : `Make ${hostName || 'this host'} unavailable`}</p>
                <p className="mt-0.5 text-xs text-gray-500">Saved straight away.</p>
              </div>
            </div>

            <div className="space-y-4 p-5">
              <div>
                <span className={labelCls}>Repeat</span>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1">
                  {(['date', 'weekly'] as HostBlockKind[]).map((k) => (
                    <button key={k} type="button" onClick={() => set('kind', k)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-semibold transition ${
                        form.kind === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>
                      {k === 'date'
                        ? <><CalendarIcon className="h-4 w-4" /> A date</>
                        : <><ArrowPathIcon className="h-4 w-4" /> Every week</>}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="hu-when" className={labelCls}>{form.kind === 'date' ? 'Date' : 'Weekday'}</label>
                {form.kind === 'date' ? (
                  <input id="hu-when" type="date" value={form.date} min={today} onChange={(e) => set('date', e.target.value)}
                    aria-label="Date" className={fieldCls} />
                ) : (
                  <select id="hu-when" value={form.weekday} onChange={(e) => set('weekday', Number(e.target.value))}
                    aria-label="Weekday" className={fieldCls}>
                    {WEEKDAY_ORDER.map((wd) => <option key={wd} value={wd}>Every {WEEKDAYS[wd]}</option>)}
                  </select>
                )}
              </div>

              <div>
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-gray-200 px-3 py-2.5 transition hover:bg-gray-50">
                  <span>
                    <span className="block text-sm font-medium text-gray-900">All day</span>
                    <span className="block text-xs text-gray-500">Turn off to block a time range or a single slot</span>
                  </span>
                  <span className="relative inline-flex flex-shrink-0 items-center">
                    <input type="checkbox" className="peer sr-only" checked={form.allDay} onChange={(e) => set('allDay', e.target.checked)} />
                    <span className="h-6 w-11 rounded-full bg-gray-200 transition peer-checked:bg-red-600 peer-focus-visible:ring-2 peer-focus-visible:ring-red-200" />
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
                  </span>
                </label>
              </div>

              {!form.allDay && (
                <div>
                  <span className={labelCls}>Time</span>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <select value={form.start} onChange={(e) => {
                      const start = e.target.value;
                      setForm((f) => ({ ...f, start, end: f.end && f.end > start ? f.end : (ENDS[STARTS.indexOf(start)] || '') }));
                    }} aria-label="From" className={fieldCls}>
                      <option value="">From…</option>
                      {STARTS.map((t) => <option key={t} value={t}>{fmt12(t)}</option>)}
                    </select>
                    <span className="text-xs font-medium text-gray-400">to</span>
                    <select value={form.end} onChange={(e) => set('end', e.target.value)} aria-label="To" className={fieldCls}>
                      <option value="">To…</option>
                      {ENDS.filter((t) => !form.start || t > form.start).map((t) => <option key={t} value={t}>{fmt12(t)}</option>)}
                    </select>
                  </div>
                  <p className="mt-1.5 text-xs text-gray-500">
                    The end time is not included (2:00–3:00 PM leaves 3:00 PM open). A single slot is e.g. 10:00–10:15.
                  </p>
                </div>
              )}

              <div>
                <label htmlFor="hu-note" className={labelCls}>Note <span className="font-normal normal-case tracking-normal text-gray-400">(optional)</span></label>
                <input id="hu-note" value={form.note} onChange={(e) => set('note', e.target.value)} maxLength={200}
                  placeholder="e.g. Travelling, public holiday…" aria-label="Note" className={fieldCls} />
              </div>

              <div className="flex gap-2 pt-1">
                <button type="button" onClick={submit} disabled={busy || !hostId}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:opacity-50">
                  {editingId
                    ? <><CheckIcon className="h-4 w-4" strokeWidth={2.5} /> Save changes</>
                    : <><PlusIcon className="h-4 w-4" strokeWidth={2.5} /> Block</>}
                </button>
                {editingId && (
                  <button type="button" onClick={reset}
                    className="rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50">
                    Cancel
                  </button>
                )}
              </div>

              <p className="flex items-start gap-1.5 text-xs text-gray-400">
                <InformationCircleIcon className="mt-px h-3.5 w-3.5 flex-shrink-0" />
                Bookings already in that time are kept.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-6 lg:col-span-3">
          {/* ── Every week ── */}
          <div className="rounded-xl border border-gray-100 bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b border-gray-100 px-5 py-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                <CalendarDaysIcon className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-gray-900">Every week</p>
                <p className="text-xs text-gray-500">Repeats on the same weekday</p>
              </div>
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-600">{weekly.length}</span>
            </div>
            <div className="p-5">
              {weekly.length === 0
                ? emptyState(<ArrowPathIcon className="h-5 w-5" />, 'No weekly blocks',
                  `${hostName || 'This host'} follows their weekly availability every week.`)
                : <ul className="space-y-2">{weekly.map((b) => row(b, `Every ${WEEKDAYS[b.weekday ?? 0]}`))}</ul>}
            </div>
          </div>

          {/* ── Dates ── */}
          <div className="rounded-xl border border-gray-100 bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b border-gray-100 px-5 py-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-600">
                <NoSymbolIcon className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-gray-900">Dates, times and slots</p>
                <p className="text-xs text-gray-500">One-off blocks on a specific date</p>
              </div>
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-600">{dated.length}</span>
              {!!past.length && (
                <button type="button" onClick={() => remove(past.map((b) => b.id))} disabled={busy}
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-600 transition hover:bg-gray-50 disabled:opacity-50">
                  <TrashIcon className="h-3.5 w-3.5" /> Clear {past.length} past
                </button>
              )}
            </div>
            <div className="p-5">
              {dated.length === 0
                ? emptyState(<CalendarIcon className="h-5 w-5" />, 'No blocked dates or times',
                  'Use the form to block a whole day, a time range or a single slot.')
                : <ul className="space-y-2">{dated.map((b) => row(b, fmtDate(b.date || ''), (b.date || '') < today))}</ul>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
