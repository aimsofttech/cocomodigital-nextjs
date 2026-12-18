/**
 * Date helpers. Formatting uses Intl only (no moment) so the portal adds no
 * weight. Mock data is placed relative to "now" so the demo always has
 * something overdue, something due this week and something just finished.
 */

const DAY = 86_400_000;

/** ISO date `days` from now, at a given hour (local). */
export function daysFromNow(days: number, hour = 10, minute = 0): string {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return new Date(d.getTime() + days * DAY).toISOString();
}

/** ISO timestamp `hours` ago. */
export function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

export function isPast(iso: string | null | undefined): boolean {
  return !!iso && new Date(iso).getTime() < Date.now();
}

/** Whole days from today to `iso` (negative = in the past). */
export function daysUntil(iso: string): number {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const target = new Date(iso);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - start.getTime()) / DAY);
}

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
const shortFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });

export function formatDate(iso: string | null | undefined): string {
  return iso ? dateFmt.format(new Date(iso)) : "—";
}

export function formatShort(iso: string | null | undefined): string {
  return iso ? shortFmt.format(new Date(iso)) : "—";
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return `${dateFmt.format(d)}, ${timeFmt.format(d)}`;
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", else a date. */
export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} days ago`;
  return formatShort(iso);
}

/** "Due today", "Due in 3 days", "2 days overdue". */
export function dueLabel(iso: string | null | undefined): { text: string; tone: "red" | "orange" | "neutral" } {
  if (!iso) return { text: "No deadline", tone: "neutral" };
  const n = daysUntil(iso);
  if (n < 0) return { text: `${Math.abs(n)} day${n === -1 ? "" : "s"} overdue`, tone: "red" };
  if (n === 0) return { text: "Due today", tone: "orange" };
  if (n === 1) return { text: "Due tomorrow", tone: "orange" };
  if (n <= 7) return { text: `Due in ${n} days`, tone: "orange" };
  return { text: `Due ${formatShort(iso)}`, tone: "neutral" };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
