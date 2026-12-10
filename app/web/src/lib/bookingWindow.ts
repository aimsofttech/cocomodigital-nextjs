/**
 * Client for the booking-availability feed.
 *
 * This file used to hold a copy of the booking rule (Mon–Sat, 10:00–18:45).
 * It no longer decides anything: which days are open, and which 15-minute
 * slots each day offers, is configured by the admin and served by the API, so
 * a schedule change reaches visitors without a deploy. Everything here just
 * fetches and shapes that answer.
 *
 * Requests go through the Next route at /content-api/meeting-availability,
 * which proxies to the Express API (see src/app/content-api/[...slug]/route.ts).
 */

const ENDPOINT = "/content-api/meeting-availability";
const HOST_ENDPOINT = "/content-api/meeting-host";

/** A person visitors can book a call with, as the API publishes them. */
export interface BookingHost {
  id: string;
  slug: string;
  name: string;
  title: string;
  /** Absolute URL or site path; "" when no photo was uploaded. */
  photo: string;
  bio: string;
  /** The founder — the only host before multi-host booking. */
  isDefault: boolean;
}

/**
 * The person bookable on a date (default: today) — chosen by the API from the
 * admin's day-wise schedule. Name, title and photo all come from here; nothing
 * about the host is written into the page. Once a date's slots load, the
 * day's own `host` (see fetchDayAvailability) takes over.
 *
 * Returns null when it can't be read; the booking then sends no host and the
 * API books whoever is bookable at that time.
 */
export async function fetchBookingHost(signal?: AbortSignal, date?: string): Promise<BookingHost | null> {
  try {
    const url = date ? `${HOST_ENDPOINT}?date=${encodeURIComponent(date)}` : HOST_ENDPOINT;
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    return data?.data?.id && data.data.name ? (data.data as BookingHost) : null;
  } catch {
    return null;
  }
}

/** "Priya Sharma" → "PS" — the avatar for a host without a photo. */
export function hostInitials(name: string): string {
  return String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export interface AvailabilitySlot {
  /** Wall-clock start in the viewer's own timezone, "HH:mm" (24h). */
  time: string;
  /** The exact instant, ISO-8601 UTC — what the booking POST reserves. */
  startUtc: string;
  /** Canonical slot id shared with the API: UTC truncated to the minute. */
  slotKey: string;
  /** Already held by another pending/confirmed meeting. */
  booked: boolean;
  /** Who takes this time (Admin → Booking Hosts); null when booked or not said. */
  host: BookingHost | null;
}

export interface DayAvailability {
  date: string;
  timezone: string;
  /** The admin has nothing configured for this date — not "today's slots ran out". */
  closed: boolean;
  slots: AvailabilitySlot[];
  /** Who the card shows for this date before a time is picked; null if
      the feed didn't say. Each slot names its own host. */
  host: BookingHost | null;
}

/** Shown when the selected day has no configured availability. */
export const CLOSED_DAY_MESSAGE =
  "We're not taking calls on this day — please pick another date.";

/** Shown when the day is open but every remaining slot has passed. */
export const NO_SLOTS_LEFT_MESSAGE = "No more slots today — pick another date.";

/** The viewer's IANA timezone, or "" during SSR. */
export function viewerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

/** Local calendar date as "YYYY-MM-DD" — never toISOString, which shifts to UTC. */
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

/** Local month as "YYYY-MM". */
export function localMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/* The feed names each slot's host by id and lists those hosts once. */
const isHost = (h: any): h is BookingHost => Boolean(h?.id && h.name);
function withHosts(slots: any[], hosts: unknown): AvailabilitySlot[] {
  const byId = new Map<string, BookingHost>();
  if (Array.isArray(hosts)) for (const h of hosts) if (isHost(h)) byId.set(h.id, h);
  return slots.map((s) => ({ ...s, host: (s?.hostId && byId.get(String(s.hostId))) || null }));
}

/**
 * The day's bookable slots, in the viewer's timezone.
 *
 * Never throws: an unreachable API yields a closed day, which the picker shows
 * as "pick another date" rather than offering slots the server would reject.
 */
export async function fetchDayAvailability(
  date: string,
  timeZone: string,
  signal?: AbortSignal,
  hostId?: string
): Promise<DayAvailability> {
  const qs = new URLSearchParams({ date });
  if (timeZone) qs.set("tz", timeZone);
  // Whose schedule — omitted, the API answers for the default host.
  if (hostId) qs.set("host", hostId);
  try {
    const res = await fetch(`${ENDPOINT}?${qs.toString()}`, {
      headers: { Accept: "application/json" },
      signal,
    });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    return {
      date,
      timezone: data?.timezone || timeZone,
      closed: Boolean(data?.closed),
      slots: Array.isArray(data?.slots) ? withHosts(data.slots, data.hosts) : [],
      host: data?.host?.id && data.host.name ? (data.host as BookingHost) : null,
    };
  } catch {
    return { date, timezone: timeZone, closed: true, slots: [], host: null };
  }
}

/**
 * Dates in `month` ("YYYY-MM") that still have at least one bookable slot, as
 * local "YYYY-MM-DD" keys — what the calendar greys the rest out with.
 *
 * Returns null (rather than an empty set) when the feed can't be read, so the
 * caller can leave every date clickable instead of disabling the whole month.
 */
export async function fetchOpenDates(
  month: string,
  timeZone: string,
  signal?: AbortSignal,
  hostId?: string
): Promise<Set<string> | null> {
  const qs = new URLSearchParams({ month });
  if (timeZone) qs.set("tz", timeZone);
  if (hostId) qs.set("host", hostId);
  try {
    const res = await fetch(`${ENDPOINT}?${qs.toString()}`, {
      headers: { Accept: "application/json" },
      signal,
    });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    if (!Array.isArray(data?.openDates)) return null;
    return new Set<string>(data.openDates);
  } catch {
    return null;
  }
}
