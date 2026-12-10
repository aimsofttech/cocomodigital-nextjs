import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  bookingHostApi,
  meetingAvailabilityApi,
  type AvailabilityConfig,
  type AvailabilityDay,
  type BookingHost,
} from '@/services/adminApi';
import PageHeader from '@/components/ui/PageHeader';
import ContentLoader from '@/components/ui/ContentLoader';
import Tooltip from '@/components/ui/Tooltip';
import {
  ArrowPathIcon, CheckIcon, ClockIcon, DocumentDuplicateIcon,
  ChevronDownIcon, GlobeAltIcon, UserIcon,
} from '@heroicons/react/24/outline';
import toast from 'react-hot-toast';

/**
 * The weekly booking schedule of ONE booking host: which weekdays are open
 * and which 15-minute slots each one offers. Blocking a host on a date, a
 * time or a weekday is a separate module, Host Unavailability
 * (pages/meetings/HostUnavailability.tsx). Blocked dates and date-specific
 * hours saved here before are kept in the database as they are (the save
 * leaves them out, so the API keeps them) but are no longer applied to
 * bookings.
 *
 * Everything on this page comes from (and goes back to) that host's
 * `meeting_availability` document — each host has their own, so editing one
 * never changes another's. The public Book-a-Call picker and the reschedule
 * form both read it through the API, so a save here changes what visitors can
 * book without a deploy — and the booking endpoint enforces the same rules,
 * so hiding a slot really does make it unbookable.
 *
 * `?host=<id>` picks the host; without it, the default host is shown.
 */

// Monday-first, which is how the calendar and a working week read — the
// underlying weekday numbers stay Date#getDay (0 = Sunday).
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const fmt12 = (slot: string): string => {
  const [h, m] = slot.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
};

/** "10:00 AM – 6:45 PM · 36 slots", or the gap-aware form when it isn't contiguous. */
const summarise = (day: AvailabilityDay, allSlots: string[]): string => {
  if (!day.enabled) return 'Closed';
  if (!day.slots.length) return 'Open, but no times selected';
  const sorted = [...day.slots].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const span = allSlots.filter((s) => s >= first && s <= last).length;
  const contiguous = span === sorted.length;
  const count = `${sorted.length} slot${sorted.length === 1 ? '' : 's'}`;
  if (sorted.length === allSlots.length) return `Open 24 hours · ${count}`;
  return contiguous
    ? `${fmt12(first)} – ${fmt12(last)} · ${count}`
    : `${fmt12(first)} – ${fmt12(last)} (with gaps) · ${count}`;
};

/** Deep copy so edits never mutate the last-saved snapshot we diff against. */
const cloneDays = (days: AvailabilityDay[]): AvailabilityDay[] =>
  days.map((d) => ({ ...d, slots: [...d.slots] }));

const sameDays = (a: AvailabilityDay[], b: AvailabilityDay[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/* A short list for the zone picker. Any IANA name can be typed — the API
   validates it. */
const COMMON_TIMEZONES = [
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'Europe/Berlin',
  'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Australia/Sydney', 'UTC',
];

/** The 15-minute grid — one button per slot, click to show/hide. */
function SlotGrid({
  allSlots, selected, onToggle,
}: { allSlots: string[]; selected: Set<string>; onToggle: (slot: string) => void }) {
  return (
    <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-1.5">
      {allSlots.map((slot) => {
        const on = selected.has(slot);
        return (
          <button
            key={slot}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(slot)}
            className={`text-[11px] font-semibold py-1.5 rounded-md border transition-colors ${
              on
                ? 'bg-green-600 text-white border-green-600 hover:bg-green-700'
                : 'bg-white text-gray-400 border-gray-200 hover:border-gray-400'
            }`}
          >
            {slot}
          </button>
        );
      })}
    </div>
  );
}

// The "Apply to every day" presets aren't stored anywhere — a preset counts as
// active whenever the schedule on screen already matches what clicking it would
// produce, so it also lights up when the same state is reached day by day.
const BUSINESS_FROM = '10:00';
const BUSINESS_TO = '18:45';

const sameList = (a: string[], b: string[]): boolean => {
  if (a.length !== b.length) return false;
  const sortedB = [...b].sort();
  return [...a].sort().every((s, i) => s === sortedB[i]);
};

/** Preset pill: filled when active, tinted-flat when not. */
const presetBtn = (active: boolean, tone: 'neutral' | 'green' | 'red'): string => {
  const base = 'inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors';
  const tones = {
    neutral: active
      ? 'bg-primary-600 border-primary-600 text-white shadow-sm hover:bg-primary-700'
      : 'bg-gray-100 border-transparent text-gray-700 hover:bg-gray-200',
    green: active
      ? 'bg-green-600 border-green-600 text-white shadow-sm hover:bg-green-700'
      : 'bg-green-50 border-transparent text-green-700 hover:bg-green-100',
    red: active
      ? 'bg-red-600 border-red-600 text-white shadow-sm hover:bg-red-700'
      : 'bg-red-50 border-transparent text-red-600 hover:bg-red-100',
  };
  return `${base} ${tones[tone]}`;
};

interface DayCardProps {
  day: AvailabilityDay;
  name: string;
  allSlots: string[];
  expanded: boolean;
  onToggleExpand: () => void;
  onChange: (next: AvailabilityDay) => void;
  onCopyTo: (weekday: number, targets: number[]) => void;
  weekdayNames: string[];
}

function DayCard({
  day, name, allSlots, expanded, onToggleExpand, onChange, onCopyTo, weekdayNames,
}: DayCardProps) {
  const selected = useMemo(() => new Set(day.slots), [day.slots]);
  const [rangeFrom, setRangeFrom] = useState('10:00');
  const [rangeTo, setRangeTo] = useState('18:45');
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyTargets, setCopyTargets] = useState<number[]>([]);

  const setSlots = (slots: string[]) =>
    onChange({ ...day, slots: [...new Set(slots)].sort() });

  const toggleSlot = (slot: string) =>
    setSlots(selected.has(slot) ? day.slots.filter((s) => s !== slot) : [...day.slots, slot]);

  const rangeSlots = () => allSlots.filter((s) => s >= rangeFrom && s <= rangeTo);
  const applyRange = (on: boolean) => {
    if (rangeFrom > rangeTo) {
      toast.error('The "from" time must be before the "to" time.');
      return;
    }
    const inRange = new Set(rangeSlots());
    setSlots(on
      ? [...day.slots, ...inRange]
      : day.slots.filter((s) => !inRange.has(s)));
  };

  return (
    <div className={`card p-0 overflow-hidden ${day.enabled ? '' : 'bg-gray-50'}`}>
      {/* ── Header row: on/off, name, summary, expander ── */}
      <div className="flex items-center gap-3 px-4 py-3">
        <Tooltip content={day.enabled ? `Disable ${name}` : `Enable ${name}`}>
          <button
            type="button"
            role="switch"
            aria-checked={day.enabled}
            aria-label={`${name} available`}
            onClick={() => onChange({ ...day, enabled: !day.enabled })}
            className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full transition-colors ${
              day.enabled ? 'bg-green-500' : 'bg-gray-300'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                day.enabled ? 'translate-x-[22px]' : 'translate-x-0.5'
              }`}
            />
          </button>
        </Tooltip>

        <div className="min-w-0 flex-1">
          <p className="font-semibold text-gray-900 text-sm">{name}</p>
          <p className={`text-xs ${day.enabled ? 'text-gray-500' : 'text-gray-400'}`}>
            {summarise(day, allSlots)}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleExpand}
          className="flex items-center gap-1 text-xs font-medium text-gray-600 hover:text-gray-900 px-2 py-1 rounded"
          aria-expanded={expanded}
        >
          {expanded ? 'Hide times' : 'Edit times'}
          <ChevronDownIcon className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {/* ── Slot editor ── */}
      {expanded && (
        <div className="border-t border-gray-100 px-4 py-3 space-y-3">
          {!day.enabled && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {name} is switched off — these times are kept, but no one can book them
              until the day is enabled again.
            </p>
          )}

          {/* Bulk tools */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={rangeFrom}
              onChange={(e) => setRangeFrom(e.target.value)}
              className="text-xs border border-gray-200 rounded-lg px-2 py-1.5"
              aria-label={`${name} range start`}
            >
              {allSlots.map((s) => <option key={s} value={s}>{fmt12(s)}</option>)}
            </select>
            <span className="text-xs text-gray-400">to</span>
            <select
              value={rangeTo}
              onChange={(e) => setRangeTo(e.target.value)}
              className="text-xs border border-gray-200 rounded-lg px-2 py-1.5"
              aria-label={`${name} range end`}
            >
              {allSlots.map((s) => <option key={s} value={s}>{fmt12(s)}</option>)}
            </select>
            <button type="button" onClick={() => applyRange(true)}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-green-50 text-green-700 hover:bg-green-100">
              Show range
            </button>
            <button type="button" onClick={() => applyRange(false)}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100">
              Hide range
            </button>

            <span className="w-px h-5 bg-gray-200 mx-1" />

            <button type="button" onClick={() => setSlots([...allSlots])}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200">
              All 24h
            </button>
            <button type="button" onClick={() => setSlots([])}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200">
              Clear
            </button>

            <span className="w-px h-5 bg-gray-200 mx-1" />

            <button type="button" onClick={() => { setCopyOpen((v) => !v); setCopyTargets([]); }}
              className="text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 inline-flex items-center gap-1">
              <DocumentDuplicateIcon className="w-3.5 h-3.5" /> Copy to…
            </button>
          </div>

          {copyOpen && (
            <div className="rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2.5 space-y-2">
              <p className="text-xs text-gray-600">
                Copy {name}'s times (and its on/off state) to:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {DAY_ORDER.filter((wd) => wd !== day.weekday).map((wd) => {
                  const on = copyTargets.includes(wd);
                  return (
                    <button
                      key={wd}
                      type="button"
                      onClick={() => setCopyTargets((prev) =>
                        on ? prev.filter((x) => x !== wd) : [...prev, wd])}
                      className={`text-xs font-medium px-2.5 py-1 rounded-full border transition-colors ${
                        on ? 'bg-blue-600 text-white border-blue-600' : 'bg-white border-gray-200 text-gray-600'
                      }`}
                    >
                      {weekdayNames[wd]}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!copyTargets.length}
                  onClick={() => { onCopyTo(day.weekday, copyTargets); setCopyOpen(false); setCopyTargets([]); }}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-600 text-white disabled:opacity-50"
                >
                  Copy
                </button>
                <button type="button" onClick={() => setCopyOpen(false)}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-600">
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* The 15-minute grid — one button per slot, click to show/hide */}
          <SlotGrid allSlots={allSlots} selected={selected} onToggle={toggleSlot} />
        </div>
      )}
    </div>
  );
}

export default function MeetingAvailability() {
  const [searchParams, setSearchParams] = useSearchParams();
  const hostParam = searchParams.get('host') || '';
  const [hosts, setHosts] = useState<BookingHost[]>([]);
  const [timezone, setTimezone] = useState('');
  const [savedTimezone, setSavedTimezone] = useState('');
  const [config, setConfig] = useState<AvailabilityConfig | null>(null);
  const [days, setDays] = useState<AvailabilityDay[]>([]);
  const [savedDays, setSavedDays] = useState<AvailabilityDay[]>([]);
  const [minNotice, setMinNotice] = useState(0);
  const [savedMinNotice, setSavedMinNotice] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [copyingDefault, setCopyingDefault] = useState(false);

  /* Everything the page edits, reset from a freshly loaded or saved config. */
  const applyConfig = (cfg: AvailabilityConfig) => {
    setConfig(cfg);
    setDays(cloneDays(cfg.days));
    setSavedDays(cloneDays(cfg.days));
    setMinNotice(cfg.minNoticeMinutes ?? 0);
    setSavedMinNotice(cfg.minNoticeMinutes ?? 0);
    setTimezone(cfg.timezone);
    setSavedTimezone(cfg.timezone);
  };

  useEffect(() => {
    bookingHostApi.getAll()
      .then(({ data: res }: any) => setHosts(res.data || []))
      .catch(() => { /* the selector just stays hidden; the default host still loads */ });
  }, []);

  const load = useCallback(() => {
    setLoading(true);
    setExpanded(null);
    meetingAvailabilityApi.get(hostParam || undefined)
      .then(({ data: res }: any) => {
        const cfg: AvailabilityConfig = res.data;
        applyConfig(cfg);
      })
      .catch((e: any) => toast.error(e?.response?.data?.message || 'Failed to load booking availability'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostParam]);

  useEffect(() => { load(); }, [load]);

  const dirty = !sameDays(days, savedDays)
    || minNotice !== savedMinNotice
    || timezone !== savedTimezone;

  const switchHost = (id: string) => {
    if (dirty && !window.confirm('Discard unsaved changes to this schedule?')) return;
    setSearchParams(id ? { host: id } : {});
  };

  // Warn before a tab close drops unsaved schedule edits.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const updateDay = (next: AvailabilityDay) =>
    setDays((prev) => prev.map((d) => (d.weekday === next.weekday ? next : d)));

  const copyTo = (from: number, targets: number[]) => {
    setDays((prev) => {
      const source = prev.find((d) => d.weekday === from);
      if (!source) return prev;
      return prev.map((d) => (targets.includes(d.weekday)
        ? { ...d, enabled: source.enabled, slots: [...source.slots] }
        : d));
    });
    toast.success(`Copied to ${targets.length} day${targets.length === 1 ? '' : 's'}`);
  };

  const applyToAll = (patch: (day: AvailabilityDay) => AvailabilityDay) =>
    setDays((prev) => prev.map(patch));

  /* Load the default host's weekly hours (days incl. weekends, slots,
     timezone, notice) into this host's form. Not saved until "Save changes". */
  const copyDefaultWeek = async () => {
    if (copyingDefault) return;
    setCopyingDefault(true);
    try {
      const { data: res }: any = await meetingAvailabilityApi.get();
      const base = res.data as AvailabilityConfig;
      setDays(cloneDays(base.days));
      setTimezone(base.timezone);
      setMinNotice(base.minNoticeMinutes ?? 0);
      toast.success(`Copied ${base.host?.name || 'the default host'}'s weekly hours — click Save changes to apply`);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to load the default schedule');
    } finally {
      setCopyingDefault(false);
    }
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { data: res }: any = await meetingAvailabilityApi.update({
        days, minNoticeMinutes: minNotice, timezone,
      }, config?.host?.id || hostParam || undefined);
      applyConfig(res.data as AvailabilityConfig);
      toast.success(`${res.message || 'Booking availability updated'} — visitors see it immediately`);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || 'Failed to save availability');
    } finally {
      setSaving(false);
    }
  };

  if (loading && !config) return <ContentLoader />;
  if (!config) {
    return (
      <div>
        <PageHeader title="Booking Availability" breadcrumbs={[{ label: 'Contact' }, { label: 'Availability' }]} />
        <div className="card p-6 text-center text-sm text-gray-500">
          Couldn't load the schedule.{' '}
          <button onClick={load} className="text-blue-600 underline">Try again</button>
        </div>
      </div>
    );
  }

  const allSlots = config.allSlots;
  const names = config.weekdayNames;
  const openCount = days.filter((d) => d.enabled && d.slots.length).length;

  const businessSlots = allSlots.filter((s) => s >= BUSINESS_FROM && s <= BUSINESS_TO);
  const allEnabled = days.length > 0 && days.every((d) => d.enabled);
  const allDisabled = days.length > 0 && days.every((d) => !d.enabled);
  const open24Active = allEnabled && days.every((d) => sameList(d.slots, allSlots));
  const businessHoursActive = allEnabled && days.every((d) => sameList(d.slots, businessSlots));

  return (
    <div>
      <PageHeader
        title={config.host ? `Booking Availability — ${config.host.name}` : 'Booking Availability'}
        breadcrumbs={[{ label: 'Contact' }, { label: 'Availability' }]}
        actions={
          <>
            <button
              onClick={() => {
                setDays(cloneDays(savedDays));
                setMinNotice(savedMinNotice);
                setTimezone(savedTimezone);
              }}
              disabled={!dirty || saving}
              className="btn-secondary inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <ArrowPathIcon className="w-4 h-4" /> Discard
            </button>
            <button
              onClick={save}
              disabled={!dirty || saving}
              className="btn-primary inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <CheckIcon className="w-4 h-4" /> {saving ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      />

      {/* ── Whose schedule ── */}
      <div className="card p-4 mb-5 flex flex-wrap items-center gap-3">
        <UserIcon className="w-5 h-5 text-gray-400 flex-shrink-0" />
        <label htmlFor="av-host" className="text-sm text-gray-600">Schedule for</label>
        <select
          id="av-host"
          value={config.host?.id || hostParam}
          onChange={(e) => switchHost(e.target.value)}
          disabled={!hosts.length || saving}
          className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 min-w-[14rem]"
        >
          {!hosts.length && config.host && <option value={config.host.id}>{config.host.name}</option>}
          {hosts.map((h) => (
            <option key={h._id} value={h._id}>
              {h.name}{h.isDefault ? ' (default)' : ''}{h.active ? '' : ' — inactive'}
            </option>
          ))}
        </select>
        {loading && <span className="text-xs text-gray-400">Loading…</span>}
        {config.host && !config.host.isDefault && (
          <button
            type="button"
            onClick={copyDefaultWeek}
            disabled={copyingDefault || saving}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
            title="Same days (weekends included), times and timezone as the default host"
          >
            <DocumentDuplicateIcon className="w-4 h-4" />
            {copyingDefault ? 'Copying…' : `Copy ${hosts.find((h) => h.isDefault)?.name || 'default host'}'s weekly hours`}
          </button>
        )}
        <span className="text-xs text-gray-500">
          Each person&apos;s weekly days and times are separate — saving here never changes anyone
          else&apos;s. To block a host on a date, a time or a weekday, use Block Host.
        </span>
        <Link to="/contact/host-unavailability" className="ml-auto text-xs font-semibold text-blue-600 hover:underline">
          Block host →
        </Link>
        <Link to="/contact/booking-hosts" className="text-xs font-semibold text-blue-600 hover:underline">
          Manage hosts →
        </Link>
      </div>

      {/* ── How this works ── */}
      <div className="card p-4 mb-5 space-y-3">
        <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <GlobeAltIcon className="w-5 h-5 text-gray-400 flex-shrink-0" />
            <span className="text-gray-600">Times below are</span>
            <input
              list="av-timezones"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value.trim())}
              aria-label="Schedule timezone"
              className="text-sm font-semibold text-gray-900 border border-gray-200 rounded-lg px-2 py-1 w-48"
            />
            <datalist id="av-timezones">
              {COMMON_TIMEZONES.map((z) => <option key={z} value={z} />)}
            </datalist>
            <span className="text-gray-600">
              — visitors see them converted to their own timezone automatically.
            </span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <ClockIcon className="w-5 h-5 text-gray-400 flex-shrink-0" />
            <span className="text-gray-600">
              {config.slotStepMinutes}-minute slots · {openCount} of 7 days open
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-semibold text-gray-500 mr-1">Apply to every day:</span>
          <button type="button"
            aria-pressed={open24Active}
            onClick={() => applyToAll((d) => ({ ...d, enabled: true, slots: [...allSlots] }))}
            className={presetBtn(open24Active, 'neutral')}>
            {open24Active && <CheckIcon className="w-3.5 h-3.5" strokeWidth={2.5} />}
            Open 24 hours
          </button>
          <button type="button"
            aria-pressed={businessHoursActive}
            onClick={() => applyToAll((d) => ({
              ...d, enabled: true, slots: [...businessSlots],
            }))}
            className={presetBtn(businessHoursActive, 'neutral')}>
            {businessHoursActive && <CheckIcon className="w-3.5 h-3.5" strokeWidth={2.5} />}
            10:00 AM – 6:45 PM
          </button>

          <span className="w-px h-5 bg-gray-200 mx-1" />

          <button type="button"
            aria-pressed={allEnabled}
            onClick={() => applyToAll((d) => ({ ...d, enabled: true }))}
            className={presetBtn(allEnabled, 'green')}>
            {allEnabled && <CheckIcon className="w-3.5 h-3.5" strokeWidth={2.5} />}
            Enable all days
          </button>
          <button type="button"
            aria-pressed={allDisabled}
            onClick={() => applyToAll((d) => ({ ...d, enabled: false }))}
            className={presetBtn(allDisabled, 'red')}>
            {allDisabled && <CheckIcon className="w-3.5 h-3.5" strokeWidth={2.5} />}
            Disable all days
          </button>

          <span className="w-px h-5 bg-gray-200 mx-1" />

          <label className="text-xs text-gray-600 inline-flex items-center gap-1.5">
            Minimum notice
            <input
              type="number"
              min={0}
              value={minNotice}
              onChange={(e) => setMinNotice(Math.max(0, Number(e.target.value) || 0))}
              className="w-20 text-xs border border-gray-200 rounded-lg px-2 py-1.5"
            />
            <Tooltip content="Slots starting sooner than this are hidden from visitors and rejected by the booking API. 0 means any future slot is bookable.">
              <span className="text-gray-400 cursor-help">minutes ⓘ</span>
            </Tooltip>
          </label>
        </div>

        {dirty && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            You have unsaved changes — visitors still see the previously saved schedule.
          </p>
        )}
      </div>

      {/* ── One card per weekday ── */}
      <div className="space-y-3">
        {DAY_ORDER.map((wd) => {
          const day = days.find((d) => d.weekday === wd);
          if (!day) return null;
          return (
            <DayCard
              key={wd}
              day={day}
              name={names[wd]}
              weekdayNames={names}
              allSlots={allSlots}
              expanded={expanded === wd}
              onToggleExpand={() => setExpanded((cur) => (cur === wd ? null : wd))}
              onChange={updateDay}
              onCopyTo={copyTo}
            />
          );
        })}
      </div>

      {config.updatedAt && (
        <p className="text-xs text-gray-400 mt-4">
          Last saved {new Date(config.updatedAt).toLocaleString('en-IN', { timeZone: config.timezone })}
        </p>
      )}
    </div>
  );
}
