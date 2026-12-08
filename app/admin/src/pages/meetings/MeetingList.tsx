import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import Calendar from 'react-calendar';
import {
  bookingHostApi, meetingApi, meetingAvailabilityApi,
  type AvailabilityConfig, type BookingHost,
} from '@/services/adminApi';
import PageHeader from '@/components/ui/PageHeader';
import DataTable from '@/components/ui/DataTable';
import TableFilter, {
  FilterField, FilterValues, isEmptyValue,
} from '@/components/ui/TableFilter';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Tooltip from '@/components/ui/Tooltip';
import { ImageCell } from '@/components/ui/MediaCell';
import {
  EyeIcon, TrashIcon, CheckCircleIcon, XCircleIcon, ArrowPathIcon,
  CalendarDaysIcon, EnvelopeIcon, PhoneIcon, BuildingOfficeIcon, UserPlusIcon,
} from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';

/* Which days are open and which slots each offers is the admin's own
   configuration (Contact → Booking Availability). Nothing about the window is
   declared here: the reschedule grid comes from /meetings/availability and the
   calendar's closed days from the config document, so this picker and the
   public one can never drift apart. */

/** True when the schedule has that weekday switched off (or empty). */
const isClosedDay = (
  config: AvailabilityConfig | null,
  d: Date | null | undefined
): boolean => {
  if (!config || !d) return false;
  const day = config.days.find((x) => x.weekday === d.getDay());
  return !day || !day.enabled || day.slots.length === 0;
};

/** The given day, or the next open one — keeps the picker off a closed day. */
const nextOpenDay = (config: AvailabilityConfig | null, from: Date): Date => {
  const d = new Date(from);
  for (let i = 0; i < 7 && isClosedDay(config, d); i++) d.setDate(d.getDate() + 1);
  return d;
};

// A meeting whose scheduled slot has already passed without being resolved.
function isExpired(row: any): boolean {
  if (row.meeting_start_utc) {
    const t = new Date(row.meeting_start_utc).getTime();
    if (!Number.isNaN(t)) return t < Date.now();
  }
  if (!row.meetingDate) return false;
  const t = new Date(`${row.meetingDate}T${(row.meetingTime || '00:00').slice(0, 5)}`).getTime();
  return !Number.isNaN(t) && t < Date.now();
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// Local YYYY-MM-DD (not toISOString, which would shift the date across UTC midnight).
function dateToYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatLongDate(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

// The admin panel always shows meeting/audit times in IST, regardless of the
// visitor's own timezone or the admin's own browser timezone — derived from
// meeting_start_utc (the real UTC instant), never the raw meetingDate/meetingTime
// wall-clock strings the visitor originally typed.
const IST_TZ = 'Asia/Kolkata';
function formatIST(utcIso?: string | Date | null): string | null {
  if (!utcIso) return null;
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) return null;
  const date = d.toLocaleDateString('en-IN', { timeZone: IST_TZ, day: '2-digit', month: 'short', year: 'numeric' });
  const time = d.toLocaleTimeString('en-IN', { timeZone: IST_TZ, hour: 'numeric', minute: '2-digit', hour12: true });
  return `${date} · ${time} IST`;
}

// Visitor's approximate location ("Mumbai, Maharashtra, India"), resolved from
// their IP at booking time. Empty for older meetings and failed lookups. The
// region is skipped when it just repeats the city (e.g. "Delhi, Delhi").
function formatLocation(loc?: { city?: string; region?: string; country?: string } | null): string | null {
  const region = loc?.region && loc.region.toLowerCase() !== (loc?.city || '').toLowerCase() ? loc.region : '';
  const parts = [loc?.city, region, loc?.country].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

// The meeting's start as IST "HH:mm" — the zone the reschedule grid works in.
function istHHmm(utcIso?: string | Date | null): string {
  if (!utcIso) return '';
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { timeZone: IST_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

// Pending requests are rejected; confirmed (still upcoming) meetings cancelled.
function canReject(row: any): boolean {
  return (row.status === 'pending' || row.status === 'confirmed') && !isExpired(row);
}

// "14:30" -> "2:30 PM" when hour12, otherwise passed through unchanged.
function formatSlotLabel(slot24: string, hour12: boolean): string {
  if (!hour12) return slot24;
  const [h, m] = slot24.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

const STATUS_COLORS: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-800',
  confirmed: 'bg-green-100 text-green-800',
  rejected: 'bg-red-100 text-red-800',
  completed: 'bg-blue-100 text-blue-800',
};

const StatusBadge = ({ status }: { status: string }) => (
  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium capitalize ${STATUS_COLORS[status] ?? 'bg-gray-100 text-gray-700'}`}>
    {status}
  </span>
);

// Service descriptions are stored as HTML; the card preview wants plain text.
function toPlainText(html?: string | null): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

/* The notes carry a trailing "Cart:" block of raw service ids. Once the API
   has resolved those into `cartItems` they're shown as cards instead, so the
   id list is dropped from the notes text (display only — the stored notes are
   untouched). */
function notesWithoutCart(notes: string, hasCartItems: boolean): string {
  if (!hasCartItems) return notes;
  const at = notes.lastIndexOf('Cart:');
  return at === -1 ? notes : notes.slice(0, at).trim();
}

// Public website — "View service" opens the card's page there, not in the admin.
const WEB_URL = ((import.meta as any).env?.VITE_WEB_URL || 'https://cocomadigital.com').replace(/\/+$/, '');

// One service card the visitor added to their call while booking.
const CartItemCard = ({ item }: { item: any }) => {
  if (item.missing) {
    return (
      <div className="flex items-center gap-3 border border-dashed border-gray-200 rounded-lg p-3 text-gray-400">
        <span className="text-xs">This service has since been deleted (ID: {item._id})</span>
      </div>
    );
  }
  const description = toPlainText(item.description);
  return (
    <div className="flex gap-3 border border-gray-200 rounded-lg p-3">
      <div className="shrink-0">
        <ImageCell src={item.thumbnail} alt={item.title} size="w-24 h-16" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="font-medium text-gray-900 leading-snug">{item.title}</p>
          {item.status === 0 && (
            <span className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600">Inactive</span>
          )}
        </div>
        {item.groupCategoryName && <p className="text-xs text-gray-500 mt-0.5">{item.groupCategoryName}</p>}
        {description && <p className="text-xs text-gray-600 mt-1 line-clamp-2">{description}</p>}
        {item.slug && (
          <a
            href={`${WEB_URL}/service/${encodeURIComponent(item.slug)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block text-xs text-blue-600 hover:underline mt-1"
          >
            View service
          </a>
        )}
      </div>
    </div>
  );
};

const BASE_FILTER_FIELDS: FilterField[] = [
  {
    key: 'status', label: 'Status', type: 'select', serverSide: true,
    options: [
      { value: 'pending', label: 'Pending' },
      { value: 'confirmed', label: 'Confirmed' },
      { value: 'rejected', label: 'Rejected' },
      { value: 'completed', label: 'Completed' },
    ],
  },
  { key: 'createdAt', label: 'Date Range', type: 'date-range', serverSide: false },
];

function getSessionKey(p: string) { return `crud_filter_${p.replace(/\//g, '_')}`; }

export default function MeetingList() {
  const { pathname } = useLocation();
  const sk = getSessionKey(pathname);

  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<number>(() => { try { return parseInt(sessionStorage.getItem(sk + '_ps') || '20'); } catch { return 20; } });
  const [pagination, setPagination] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [filterValues, setFilterValues] = useState<FilterValues>(() => { try { return JSON.parse(sessionStorage.getItem(sk) || '{}'); } catch { return {}; } });

  const [selected, setSelected] = useState<any>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);

  // Confirmation modals
  const [confirmTarget, setConfirmTarget] = useState<any>(null);
  const [rejectTarget, setRejectTarget] = useState<any>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<any>(null);
  const [rescheduleDate, setRescheduleDate] = useState<Date>(() => new Date());
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [rescheduleHour12, setRescheduleHour12] = useState(true);
  const [bookedTimes, setBookedTimes] = useState<Set<string>>(new Set());
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  /* The configured slots for the picked date, and whether the day is closed —
     both straight from the API, so the grid matches what visitors can book. */
  const [daySlots, setDaySlots] = useState<string[]>([]);
  const [dayClosed, setDayClosed] = useState(false);
  const [availabilityConfig, setAvailabilityConfig] = useState<AvailabilityConfig | null>(null);

  // Assign-to-team-member modal
  const [assignTarget, setAssignTarget] = useState<any>(null);
  const [assigneeList, setAssigneeList] = useState<any[]>([]);
  const [assigneesLoading, setAssigneesLoading] = useState(false);
  const [selectedAssignee, setSelectedAssignee] = useState<any>(null);

  const [stats, setStats] = useState<Record<string, number>>({});

  /* Booking hosts — the people visitors book with. Feeds the Host filter and
     column; a meeting without a host belongs to the default host. */
  const [hosts, setHosts] = useState<BookingHost[]>([]);
  useEffect(() => {
    bookingHostApi.getAll()
      .then(({ data: res }: any) => setHosts(res.data || []))
      .catch(() => { /* no Host filter; the list still loads */ });
  }, []);
  const defaultHostName = hosts.find((h) => h.isDefault)?.name || '';
  const hostNameOf = (row: any) => row.hostName || defaultHostName || '—';

  /* ?hostId=<id> (the Booking Hosts page links here) preselects the filter. */
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('hostId');
    if (id) setFilterValues((prev) => ({ ...prev, hostId: id }));
  }, []);

  const filterFields: FilterField[] = useMemo(() => (hosts.length > 1
    ? [
      BASE_FILTER_FIELDS[0],
      {
        key: 'hostId', label: 'Host', type: 'select', serverSide: true,
        options: hosts.map((h) => ({ value: h._id, label: h.isDefault ? `${h.name} (default)` : h.name })),
      },
      ...BASE_FILTER_FIELDS.slice(1),
    ]
    : BASE_FILTER_FIELDS), [hosts]);

  const serverFilters: Record<string, any> = {};
  filterFields.filter((f) => f.serverSide && !isEmptyValue(filterValues[f.key])).forEach((f) => {
    serverFilters[f.apiParam || f.key] = filterValues[f.key];
  });
  /* A remembered host filter for a host that no longer exists is dropped
     rather than sent (the API would answer 404). */
  if (serverFilters.hostId && hosts.length && !hosts.some((h) => h._id === serverFilters.hostId)) {
    delete serverFilters.hostId;
  }

  const fetchData = useCallback(() => {
    setLoading(true);
    meetingApi.getAll({ page, limit, search, ...serverFilters })
      .then(({ data: res }: any) => { setData(res.data || []); setPagination(res.pagination); })
      .finally(() => setLoading(false));
  }, [page, limit, search, JSON.stringify(serverFilters)]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    meetingApi.getStats().then(({ data: res }: any) => setStats(res.data || {})).catch(() => {});
  }, [data]);

  const handleFilterChange = (key: string, value: any) => {
    const next = { ...filterValues, [key]: value };
    setFilterValues(next);
    setPage(1);
    try { sessionStorage.setItem(sk, JSON.stringify(next)); } catch { /* noop */ }
  };
  const handleFilterReset = () => {
    setFilterValues({});
    setPage(1);
    try { sessionStorage.removeItem(sk); } catch { /* noop */ }
  };
  const handlePageSizeChange = (s: number) => { setLimit(s); setPage(1); try { sessionStorage.setItem(sk + '_ps', String(s)); } catch { /* noop */ } };

  const activeCount = filterFields.filter((f) => !isEmptyValue(filterValues[f.key])).length;

  // Called after the user clicks "Confirm" inside the confirm modal
  const executeConfirm = async () => {
    if (!confirmTarget) return;
    setActionLoading(true);
    try {
      await meetingApi.confirm(confirmTarget._id);
      toast.success('Meeting confirmed and emails sent');
      setConfirmTarget(null);
      if (selected?._id === confirmTarget._id) setSelected(null);
      fetchData();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to confirm meeting');
    } finally {
      setActionLoading(false);
    }
  };

  // Called after the user clicks "Reject" inside the reject modal
  const executeReject = async () => {
    if (!rejectTarget) return;
    setActionLoading(true);
    try {
      const { data: res }: any = await meetingApi.reject(rejectTarget._id);
      toast.success(res?.message || 'Meeting rejected and user notified');
      setRejectTarget(null);
      if (selected?._id === rejectTarget._id) setSelected(null);
      fetchData();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to reject meeting');
    } finally {
      setActionLoading(false);
    }
  };

  const openReschedule = (row: any) => {
    setRescheduleTarget(row);
    setRescheduleDate(nextOpenDay(availabilityConfig, new Date()));
    setRescheduleTime('');
  };
  const closeReschedule = () => {
    if (actionLoading) return;
    setRescheduleTarget(null);
    setRescheduleDate(nextOpenDay(availabilityConfig, new Date()));
    setRescheduleTime('');
    setBookedTimes(new Set());
    setDaySlots([]);
  };

  // Called after the user picks a new date/time and clicks "Reschedule & Notify"
  const executeReschedule = async () => {
    if (!rescheduleTarget || !rescheduleTime) return;
    setActionLoading(true);
    try {
      await meetingApi.reschedule(rescheduleTarget._id, { meetingDate: dateToYMD(rescheduleDate), meetingTime: rescheduleTime });
      toast.success('Meeting rescheduled and emails sent');
      if (selected?._id === rescheduleTarget._id) setSelected(null);
      closeReschedule();
      fetchData();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to reschedule meeting');
    } finally {
      setActionLoading(false);
    }
  };

  // Owner delegates the meeting to a team member — opens the picker with the
  // admin users list (name + email) and preselects the current assignee.
  const openAssign = (row: any) => {
    setAssignTarget(row);
    setSelectedAssignee(row.assignedTo?.email ? row.assignedTo : null);
    setAssigneesLoading(true);
    meetingApi.getAssignees()
      .then(({ data: res }: any) => setAssigneeList(res.data || []))
      .catch(() => toast.error('Failed to load team members'))
      .finally(() => setAssigneesLoading(false));
  };
  const closeAssign = () => {
    if (actionLoading) return;
    setAssignTarget(null);
    setSelectedAssignee(null);
  };

  // Called after the owner picks a team member and clicks "Assign & Notify"
  const executeAssign = async () => {
    // actionLoading guard: a double-click must not fire two assignments
    // (each assignment sends its own emails to the assignee and the owner).
    if (!assignTarget || !selectedAssignee || actionLoading) return;
    setActionLoading(true);
    try {
      await meetingApi.assign(assignTarget._id, { name: selectedAssignee.name, email: selectedAssignee.email });
      toast.success('Meeting assigned and emails sent');
      if (selected?._id === assignTarget._id) setSelected(null);
      closeAssign();
      fetchData();
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to assign meeting');
    } finally {
      setActionLoading(false);
    }
  };

  /* The API already drops slots that have passed (it does so in the studio's
     timezone, which is the zone this form works in), so the list it returns is
     exactly what may be offered. */
  const visibleRescheduleSlots = daySlots;

  // Default the time picker to the meeting's own original time-of-day whenever
  // the target meeting or the picked date changes — admins usually keep the
  // same time and just move the day. Falls back to no selection if that slot
  // isn't valid (e.g. already past) for the newly-picked date.
  // The grid is in IST, so the original time is read from the UTC instant in
  // IST — meetingTime is the visitor's own wall-clock, in their zone.
  useEffect(() => {
    if (!rescheduleTarget) return;
    const originalTime = istHHmm(rescheduleTarget.meeting_start_utc) || (rescheduleTarget.meetingTime || '').slice(0, 5);
    setRescheduleTime(originalTime && visibleRescheduleSlots.includes(originalTime) ? originalTime : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rescheduleDate, rescheduleTarget, daySlots]);

  /* The configured schedule of the meeting's own host, used to grey out closed
     days in the calendar. Fetched per host — the per-date slot list below is
     the authoritative feed, this only decides which tiles are clickable. */
  const rescheduleHostId = rescheduleTarget?.hostId ? String(rescheduleTarget.hostId) : '';
  useEffect(() => {
    let cancelled = false;
    meetingAvailabilityApi.get(rescheduleHostId || undefined)
      .then(({ data: res }: any) => { if (!cancelled) setAvailabilityConfig(res?.data || null); })
      .catch(() => { if (!cancelled) setAvailabilityConfig(null); /* every tile clickable; the API is still the gate */ });
    return () => { cancelled = true; };
  }, [rescheduleHostId]);

  // Fetch the picked date's bookable slots, plus which of them another meeting
  // already holds, so the grid below shows exactly what can be chosen.
  useEffect(() => {
    if (!rescheduleTarget) { setBookedTimes(new Set()); setDaySlots([]); return; }
    let cancelled = false;
    setAvailabilityLoading(true);
    meetingApi
      .checkAvailability({
        // Always the studio's own zone — the admin panel's reschedule picker no
        // longer operates in the visitor's timezone (see meetingController).
        date: dateToYMD(rescheduleDate),
        excludeId: rescheduleTarget._id,
      })
      .then(({ data }: any) => {
        if (cancelled) return;
        setDaySlots(data?.slots || []);
        setBookedTimes(new Set(data?.booked || []));
        setDayClosed(Boolean(data?.closed));
      })
      .catch(() => {
        if (cancelled) return;
        setDaySlots([]);
        setBookedTimes(new Set());
        setDayClosed(false);
      })
      .finally(() => { if (!cancelled) setAvailabilityLoading(false); });
    return () => { cancelled = true; };
  }, [rescheduleTarget, rescheduleDate]);

  // If the currently-selected slot turns out to already be booked (race with
  // another booking, or it was auto-selected before availability loaded), drop it.
  useEffect(() => {
    if (rescheduleTime && bookedTimes.has(rescheduleTime)) setRescheduleTime('');
  }, [bookedTimes, rescheduleTime]);

  // Deep link from the meeting emails:
  //   /contact/meetings?open=<id>&action=confirm|reject|reschedule|assign
  // Every email button opens this meeting's Details modal, where all four
  // action buttons are available (with their usual guards/tooltips).
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkHandled = useRef(false);
  useEffect(() => {
    const id = searchParams.get('open');
    if (!id || deepLinkHandled.current) return;
    deepLinkHandled.current = true; // StrictMode runs effects twice — fetch once
    meetingApi
      .getOne(id)
      .then(({ data: res }: any) => {
        // Only clear the query once handled, so an auth round-trip (401 →
        // login → back) still carries the deep link and re-triggers this.
        setSearchParams({}, { replace: true });
        const row = res?.data;
        if (!row) { toast.error('Meeting not found'); return; }
        setSelected(row);
      })
      .catch((e: any) => {
        // 401: the axios interceptor redirects to login preserving this URL —
        // keep the params so the modal opens after re-authentication.
        if (e?.response?.status === 401) { deepLinkHandled.current = false; return; }
        setSearchParams({}, { replace: true });
        toast.error('Meeting not found');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await meetingApi.delete(deleteId);
      toast.success('Deleted');
      setDeleteId(null);
      fetchData();
    } catch {
      toast.error('Failed to delete');
    } finally {
      setDeleting(false);
    }
  };

  const columns = [
    {
      key: 'userName', label: 'Name', sortable: true,
      render: (row: any) => <span className="font-medium text-gray-900">{row.userName || 'N/A'}</span>,
    },
    { key: 'email', label: 'Email', sortable: true, render: (row: any) => row.email || 'N/A' },
    { key: 'hostName', label: 'Host', render: (row: any) => hostNameOf(row) },
    { key: 'phone', label: 'Phone', render: (row: any) => row.phone || 'N/A' },
    { key: 'userLocation', label: 'Location', render: (row: any) => formatLocation(row.userLocation) || 'N/A' },
    {
      key: 'meetingDate', label: 'Meeting Date (IST)', sortable: true,
      render: (row: any) => formatIST(row.meeting_start_utc)
        ? <span className="whitespace-nowrap">{formatIST(row.meeting_start_utc)}</span>
        : row.meetingDate
        ? <span className="whitespace-nowrap">{row.meetingDate}{row.meetingTime ? ` · ${row.meetingTime}` : ''}</span>
        : 'N/A',
    },
    {
      key: 'status', label: 'Status', sortable: true,
      render: (row: any) => <StatusBadge status={row.status} />,
    },
    {
      key: 'createdAt', label: 'Submitted', sortable: true,
      render: (row: any) => row.createdAt ? new Date(row.createdAt).toLocaleDateString('en-IN', { timeZone: IST_TZ }) : 'N/A',
    },
  ];

  return (
    <div>
      <PageHeader
        title="Meeting Requests"
        breadcrumbs={[{ label: 'Contact' }, { label: 'Meetings' }]}
      />

      {/* Stats bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-5">
        {[
          { label: 'Pending', key: 'pending', color: 'text-yellow-600 bg-yellow-50' },
          { label: 'Confirmed', key: 'confirmed', color: 'text-green-600 bg-green-50' },
          { label: 'Rejected', key: 'rejected', color: 'text-red-600 bg-red-50' },
          { label: 'Completed', key: 'completed', color: 'text-blue-600 bg-blue-50' },
        ].map(({ label, key, color }) => (
          <div key={key} className={`card p-4 flex items-center gap-3 ${color}`}>
            <span className="text-2xl font-bold">{stats[key] ?? 'N/A'}</span>
            <span className="text-sm font-medium">{label}</span>
          </div>
        ))}
      </div>

      <TableFilter
        fields={filterFields}
        values={filterValues}
        onChange={handleFilterChange}
        onReset={handleFilterReset}
        activeCount={activeCount}
        loading={loading}
      />

      <div className="card">
        <DataTable
          columns={columns}
          data={data}
          loading={loading}
          pagination={pagination}
          onPageChange={setPage}
          onSearch={setSearch}
          pageSize={limit}
          onPageSizeChange={handlePageSizeChange}
          actions={(row: any) => (
            <div className="flex gap-1 justify-start">
              <Tooltip content="View details">
                <button
                  onClick={() => setSelected(row)}
                  className="p-1.5 rounded hover:bg-blue-50 text-blue-600"
                >
                  <EyeIcon className="w-4 h-4" />
                </button>
              </Tooltip>
            </div>
          )}
          deleteAction={(row: any) => (
            <Tooltip content="Delete">
              <button
                onClick={() => setDeleteId(row._id)}
                className="p-1.5 rounded hover:bg-red-50 text-gray-400 hover:text-red-500 transition-colors"
              >
                <TrashIcon className="w-4 h-4" />
              </button>
            </Tooltip>
          )}
        />
      </div>

      {/* ── Detail modal ────────────────────────────────────────────────────── */}
      <Modal isOpen={!!selected} onClose={() => setSelected(null)} title="Meeting Details" size="lg">
        {selected && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div><p className="text-xs text-gray-500">Name</p><p className="font-medium">{selected.userName || 'N/A'}</p></div>
              <div><p className="text-xs text-gray-500">Email</p><p>{selected.email || 'N/A'}</p></div>
              <div><p className="text-xs text-gray-500">Phone</p><p>{selected.phone || 'N/A'}</p></div>
              <div><p className="text-xs text-gray-500">Company</p><p>{selected.companyName || 'N/A'}</p></div>
              <div className="col-span-2 grid grid-cols-3 gap-3">
                <div><p className="text-xs text-gray-500">City</p><p>{selected.userLocation?.city || 'N/A'}</p></div>
                <div><p className="text-xs text-gray-500">Region</p><p>{selected.userLocation?.region || 'N/A'}</p></div>
                <div><p className="text-xs text-gray-500">Country</p><p>{selected.userLocation?.country || 'N/A'}</p></div>
              </div>
              <div>
                <p className="text-xs text-gray-500">Meeting Date &amp; Time (IST)</p>
                <p>{formatIST(selected.meeting_start_utc) || `${selected.meetingDate || 'N/A'}${selected.meetingTime ? ` · ${selected.meetingTime}` : ''}`}</p>
                {selected.meetingTimezone && (
                  <p className="text-xs text-gray-400">Visitor's local: {selected.meetingDate} {selected.meetingTime} ({selected.meetingTimezone})</p>
                )}
              </div>
              <div><p className="text-xs text-gray-500">Duration</p><p>{selected.duration || 15} minutes</p></div>
              <div><p className="text-xs text-gray-500">Status</p><StatusBadge status={selected.status} /></div>
              <div><p className="text-xs text-gray-500">Submitted (IST)</p><p>{selected.createdAt ? new Date(selected.createdAt).toLocaleString('en-IN', { timeZone: IST_TZ }) : 'N/A'}</p></div>
              {selected.confirmedAt && <div><p className="text-xs text-gray-500">Confirmed At (IST)</p><p>{new Date(selected.confirmedAt).toLocaleString('en-IN', { timeZone: IST_TZ })}</p></div>}
              {selected.rejectedAt && <div><p className="text-xs text-gray-500">Rejected At (IST)</p><p>{new Date(selected.rejectedAt).toLocaleString('en-IN', { timeZone: IST_TZ })}</p></div>}
              <div><p className="text-xs text-gray-500">Booked With (Host)</p><p>{hostNameOf(selected)}</p></div>
              {selected.assignedTo?.name && (
                <div>
                  <p className="text-xs text-gray-500">Assigned To</p>
                  <p>{selected.assignedTo.name}{selected.assignedTo.email ? ` (${selected.assignedTo.email})` : ''}</p>
                </div>
              )}
            </div>
            {selected.notes && notesWithoutCart(selected.notes, !!selected.cartItems?.length) && (
              <div><p className="text-xs text-gray-500 mb-1">Notes / Message</p><p className="bg-gray-50 p-3 rounded-lg whitespace-pre-wrap">{notesWithoutCart(selected.notes, !!selected.cartItems?.length)}</p></div>
            )}
            {selected.cartItems?.length > 0 && (
              <div>
                <p className="text-xs text-gray-500 mb-1">Services Added to Call ({selected.cartItems.length})</p>
                <div className="space-y-2">
                  {selected.cartItems.map((item: any) => <CartItemCard key={item._id} item={item} />)}
                </div>
              </div>
            )}
            {selected.meetLink && (
              <div>
                <p className="text-xs text-gray-500 mb-1">Google Meet Link</p>
                <Link to={selected.meetLink} target="_blank" rel="noopener noreferrer"
                  className="text-blue-600 underline break-all">{selected.meetLink}</Link>
              </div>
            )}
            <div className="flex gap-3 pt-2 border-t flex-wrap">
              <button
                onClick={() => { setSelected(null); setConfirmTarget(selected); }}
                disabled={selected.status !== 'pending' || isExpired(selected)}
                title={
                  selected.status !== 'pending'
                    ? `This meeting has already been ${selected.status}`
                    : isExpired(selected)
                    ? 'This meeting slot has already passed — reschedule it instead'
                    : undefined
                }
                className="btn-primary flex-1 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Confirm Meeting
              </button>
              <button
                onClick={() => { setSelected(null); setRejectTarget(selected); }}
                disabled={!canReject(selected)}
                title={
                  selected.status !== 'pending' && selected.status !== 'confirmed'
                    ? `This meeting has already been ${selected.status}`
                    : isExpired(selected)
                    ? 'This meeting slot has already passed — reschedule it instead'
                    : undefined
                }
                className="btn bg-red-500 text-white hover:bg-red-600 focus:ring-red-400 flex-1 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {selected.status === 'confirmed' ? 'Cancel Meeting' : 'Reject Meeting'}
              </button>
              <button
                onClick={() => { setSelected(null); openReschedule(selected); }}
                className="btn bg-purple-600 text-white hover:bg-purple-700 focus:ring-purple-500 flex-1 whitespace-nowrap"
              >
                Reschedule Meeting
              </button>
              <button
                onClick={() => { setSelected(null); openAssign(selected); }}
                className="btn bg-teal-600 text-white hover:bg-teal-700 focus:ring-teal-500 flex-1 whitespace-nowrap"
              >
                Assign Meeting
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── Confirm meeting modal ────────────────────────────────────────────── */}
      <Modal isOpen={!!confirmTarget} onClose={() => setConfirmTarget(null)} title="Confirm Meeting" size="sm">
        {confirmTarget && (
          <div className="flex flex-col items-center text-center gap-4">
            <div className="w-14 h-14 rounded-full bg-green-100 flex items-center justify-center">
              <CheckCircleIcon className="w-7 h-7 text-green-600" />
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-gray-900">Confirm this meeting?</p>
              <p className="text-sm text-gray-500">
                A Google Meet link will be generated and confirmation emails will be sent to both
                <span className="font-medium text-gray-700"> {confirmTarget.userName}</span> and the owner.
              </p>
            </div>
            {/* Meeting summary */}
            <div className="w-full rounded-lg border border-gray-100 bg-gray-50 divide-y divide-gray-100 text-left text-sm">
              <div className="flex items-center gap-2 px-3 py-2">
                <EnvelopeIcon className="w-4 h-4 text-gray-400 shrink-0" />
                <span className="text-gray-600 truncate">{confirmTarget.email}</span>
              </div>
              {confirmTarget.phone && (
                <div className="flex items-center gap-2 px-3 py-2">
                  <PhoneIcon className="w-4 h-4 text-gray-400 shrink-0" />
                  <span className="text-gray-600">{confirmTarget.phone}</span>
                </div>
              )}
              {(confirmTarget.meeting_start_utc || confirmTarget.meetingDate || confirmTarget.meetingTime) && (
                <div className="flex items-center gap-2 px-3 py-2">
                  <CalendarDaysIcon className="w-4 h-4 text-gray-400 shrink-0" />
                  <span className="text-gray-600">
                    {formatIST(confirmTarget.meeting_start_utc) || `${confirmTarget.meetingDate}${confirmTarget.meetingTime ? ` · ${confirmTarget.meetingTime}` : ''}`}
                  </span>
                </div>
              )}
              {confirmTarget.companyName && (
                <div className="flex items-center gap-2 px-3 py-2">
                  <BuildingOfficeIcon className="w-4 h-4 text-gray-400 shrink-0" />
                  <span className="text-gray-600">{confirmTarget.companyName}</span>
                </div>
              )}
            </div>
            <div className="flex gap-3 w-full">
              <button
                onClick={() => setConfirmTarget(null)}
                className="btn-secondary flex-1"
                disabled={actionLoading}
              >
                Cancel
              </button>
              <button
                onClick={executeConfirm}
                disabled={actionLoading}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-green-600 text-white font-medium text-sm hover:bg-green-700 disabled:opacity-60 transition-colors"
              >
                {actionLoading ? 'Confirming…' : 'Yes, Confirm'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── Reject meeting modal ─────────────────────────────────────────────── */}
      <Modal
        isOpen={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        title={rejectTarget?.status === 'confirmed' ? 'Cancel Meeting' : 'Reject Meeting'}
        size="sm"
      >
        {rejectTarget && (
          <div className="flex flex-col items-center text-center gap-4">
            <div className="w-14 h-14 rounded-full bg-orange-100 flex items-center justify-center">
              <XCircleIcon className="w-7 h-7 text-orange-500" />
            </div>
            <div className="space-y-1">
              {rejectTarget.status === 'confirmed' ? (
                <>
                  <p className="font-semibold text-gray-900">Cancel this confirmed meeting?</p>
                  <p className="text-sm text-gray-500">
                    The calendar event and its Google Meet link will be removed, and a cancellation
                    email will be sent to
                    <span className="font-medium text-gray-700"> {rejectTarget.userName}</span> and the owner.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold text-gray-900">Reject this meeting?</p>
                  <p className="text-sm text-gray-500">
                    A rejection email will be sent to
                    <span className="font-medium text-gray-700"> {rejectTarget.userName}</span> notifying
                    them that their request could not be approved. The owner is notified too.
                  </p>
                </>
              )}
            </div>
            {/* Meeting summary */}
            <div className="w-full rounded-lg border border-gray-100 bg-gray-50 divide-y divide-gray-100 text-left text-sm">
              <div className="flex items-center gap-2 px-3 py-2">
                <EnvelopeIcon className="w-4 h-4 text-gray-400 shrink-0" />
                <span className="text-gray-600 truncate">{rejectTarget.email}</span>
              </div>
              {(rejectTarget.meeting_start_utc || rejectTarget.meetingDate || rejectTarget.meetingTime) && (
                <div className="flex items-center gap-2 px-3 py-2">
                  <CalendarDaysIcon className="w-4 h-4 text-gray-400 shrink-0" />
                  <span className="text-gray-600">
                    {formatIST(rejectTarget.meeting_start_utc) || `${rejectTarget.meetingDate}${rejectTarget.meetingTime ? ` · ${rejectTarget.meetingTime}` : ''}`}
                  </span>
                </div>
              )}
            </div>
            <div className="flex gap-3 w-full">
              <button
                onClick={() => setRejectTarget(null)}
                className="btn-secondary flex-1"
                disabled={actionLoading}
              >
                Cancel
              </button>
              <button
                onClick={executeReject}
                disabled={actionLoading}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-orange-500 text-white font-medium text-sm hover:bg-orange-600 disabled:opacity-60 transition-colors"
              >
                {rejectTarget.status === 'confirmed'
                  ? (actionLoading ? 'Cancelling…' : 'Yes, Cancel Meeting')
                  : (actionLoading ? 'Rejecting…' : 'Yes, Reject')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── Reschedule meeting modal ─────────────────────────────────────────── */}
      <Modal isOpen={!!rescheduleTarget} onClose={closeReschedule} title="Reschedule Meeting" size="xl">
        {rescheduleTarget && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-purple-100 flex items-center justify-center flex-shrink-0">
                <ArrowPathIcon className="w-6 h-6 text-purple-600" />
              </div>
              <div>
                <p className="font-semibold text-gray-900">{rescheduleTarget.userName}</p>
                <p className="text-sm text-gray-500">
                  Currently (IST): {formatIST(rescheduleTarget.meeting_start_utc) || `${rescheduleTarget.meetingDate}${rescheduleTarget.meetingTime ? ` · ${rescheduleTarget.meetingTime}` : ''}`}
                  {isExpired(rescheduleTarget) ? ' — expired' : ''}
                </p>
                {rescheduleTarget.meetingTimezone && (
                  <p className="text-xs text-gray-400">
                    Visitor's local: {rescheduleTarget.meetingDate} {rescheduleTarget.meetingTime} ({rescheduleTarget.meetingTimezone})
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Left: calendar */}
              <div className="reschedule-calendar border border-gray-200 rounded-xl p-3">
                <Calendar
                  onChange={(d) => setRescheduleDate(d as Date)}
                  value={rescheduleDate}
                  minDate={new Date()}
                  prev2Label={null}
                  next2Label={null}
                  tileDisabled={({ date, view }) =>
                    view === 'month' && isClosedDay(availabilityConfig, date)
                  }
                />
              </div>

              {/* Right: date header + time-slot grid */}
              <div className="flex flex-col min-h-0">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div>
                    <p className="font-bold text-gray-900 text-sm leading-tight">{formatLongDate(rescheduleDate)}</p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {availabilityConfig?.timezone || IST_TZ} · 15 min · Google Meet
                    </p>
                  </div>
                  <div className="inline-flex bg-gray-100 border border-gray-200 rounded-full p-0.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => setRescheduleHour12(true)}
                      className={`text-xs font-bold rounded-full px-2.5 py-1 transition-colors ${rescheduleHour12 ? 'bg-gray-900 text-white' : 'text-gray-500'}`}
                    >
                      12h
                    </button>
                    <button
                      type="button"
                      onClick={() => setRescheduleHour12(false)}
                      className={`text-xs font-bold rounded-full px-2.5 py-1 transition-colors ${!rescheduleHour12 ? 'bg-gray-900 text-white' : 'text-gray-500'}`}
                    >
                      24h
                    </button>
                  </div>
                </div>

                {availabilityLoading && (
                  <p className="text-xs text-gray-400 mb-1.5" aria-live="polite">Checking availability…</p>
                )}

                {visibleRescheduleSlots.length === 0 ? (
                  <p className="text-sm text-gray-400 py-4">
                    {availabilityLoading
                      ? 'Loading available times…'
                      : dayClosed
                      ? 'No availability configured for this day — pick another date, or open it under Contact → Booking Availability.'
                      : 'No more slots today — pick another date.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 overflow-y-auto max-h-64 pr-1">
                    {visibleRescheduleSlots.map((slot) => {
                      const booked = bookedTimes.has(slot);
                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={booked}
                          title={booked ? 'Already booked' : undefined}
                          onClick={() => !booked && setRescheduleTime(slot)}
                          className={`text-sm font-semibold px-2 py-2 rounded-lg border transition-colors ${
                            booked
                              ? 'border-gray-200 text-gray-300 bg-gray-50 line-through cursor-not-allowed'
                              : rescheduleTime === slot
                              ? 'bg-purple-600 text-white border-purple-600'
                              : 'border-gray-200 hover:border-purple-400 text-gray-700'
                          }`}
                        >
                          {formatSlotLabel(slot, rescheduleHour12)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <p className="text-xs text-gray-500">
              {rescheduleTarget.meetLink
                ? 'The calendar event moves to the new time and keeps its existing Google Meet link. '
                : 'A Google Meet link will be generated. '}
              The updated details are emailed to{' '}
              <span className="font-medium text-gray-700">{rescheduleTarget.userName}</span> and the owner
              {rescheduleTarget.assignedTo?.name ? ` (and ${rescheduleTarget.assignedTo.name})` : ''}.
            </p>

            <div className="flex gap-3">
              <button onClick={closeReschedule} className="btn-secondary flex-1" disabled={actionLoading}>
                Cancel
              </button>
              <button
                onClick={executeReschedule}
                disabled={actionLoading || !rescheduleTime}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-purple-600 text-white font-medium text-sm hover:bg-purple-700 disabled:opacity-60 transition-colors"
              >
                {actionLoading ? 'Rescheduling…' : 'Reschedule & Notify'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── Assign meeting modal ─────────────────────────────────────────────── */}
      <Modal isOpen={!!assignTarget} onClose={closeAssign} title="Assign Meeting" size="lg">
        {assignTarget && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-teal-100 flex items-center justify-center flex-shrink-0">
                <UserPlusIcon className="w-6 h-6 text-teal-600" />
              </div>
              <div>
                <p className="font-semibold text-gray-900">Assign {assignTarget.userName}'s meeting</p>
                <p className="text-sm text-gray-500">
                  The selected team member, the owner and the visitor are notified by email. The
                  team member also receives all future updates (confirm / reject / reschedule)
                  for this meeting and is added to its calendar invite.
                </p>
              </div>
            </div>

            {assigneesLoading ? (
              <p className="text-sm text-gray-400 py-4 text-center">Loading team members…</p>
            ) : assigneeList.length === 0 ? (
              <p className="text-sm text-gray-400 py-4 text-center">No team members found.</p>
            ) : (
              <div className="max-h-64 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pr-1">
                {assigneeList.map((u: any) => (
                  <button
                    key={u.email}
                    type="button"
                    onClick={() => setSelectedAssignee(u)}
                    className={`text-left border rounded-lg px-3 py-2.5 transition-colors ${
                      selectedAssignee?.email === u.email
                        ? 'border-teal-500 bg-teal-50'
                        : 'border-gray-200 hover:border-teal-300'
                    }`}
                  >
                    <p className="font-medium text-gray-900 text-sm">{u.name}</p>
                    <p className="text-xs text-gray-500">{u.email}</p>
                  </button>
                ))}
              </div>
            )}

            {assignTarget.assignedTo?.email && (
              <p className="text-xs text-gray-500">
                Currently assigned to{' '}
                <span className="font-medium text-gray-700">{assignTarget.assignedTo.name}</span>{' '}
                ({assignTarget.assignedTo.email})
              </p>
            )}

            <div className="flex gap-3">
              <button onClick={closeAssign} className="btn-secondary flex-1" disabled={actionLoading}>
                Cancel
              </button>
              <button
                onClick={executeAssign}
                disabled={actionLoading || !selectedAssignee}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-teal-600 text-white font-medium text-sm hover:bg-teal-700 disabled:opacity-60 transition-colors"
              >
                {actionLoading ? 'Assigning…' : 'Assign & Notify'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── Delete confirmation ──────────────────────────────────────────────── */}
      <ConfirmDialog
        isOpen={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={handleDelete}
        message="Are you sure you want to delete this meeting request? This action cannot be undone."
        loading={deleting}
      />
    </div>
  );
}
