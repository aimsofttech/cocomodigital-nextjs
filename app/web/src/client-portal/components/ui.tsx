"use client";

/**
 * Client Portal UI primitives.
 *
 * Small, dependency-free building blocks shared by every portal screen. They
 * take plain values (a status, a percentage, a name) rather than whole
 * entities, so they stay reusable once real NorthStar data replaces the mock.
 */

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FiX } from "react-icons/fi";

/* ------------------------------------------------------------------ */
/* Badge                                                              */
/* ------------------------------------------------------------------ */

export type BadgeTone =
  | "neutral"
  | "yellow"
  | "blue"
  | "violet"
  | "orange"
  | "green"
  | "red"
  | "slate"
  | "dark";

const TONE: Record<BadgeTone, string> = {
  neutral: "bg-neutral-100 text-neutral-800 border-neutral-300",
  yellow: "bg-[#fff9a8] text-black border-black",
  blue: "bg-sky-50 text-sky-800 border-sky-300",
  violet: "bg-violet-50 text-violet-800 border-violet-300",
  orange: "bg-orange-50 text-orange-800 border-orange-300",
  green: "bg-emerald-50 text-emerald-800 border-emerald-300",
  red: "bg-red-50 text-red-700 border-red-300",
  slate: "bg-slate-100 text-slate-700 border-slate-300",
  dark: "bg-black text-white border-black",
};

const DOT: Record<BadgeTone, string> = {
  neutral: "bg-neutral-400",
  yellow: "bg-black",
  blue: "bg-sky-500",
  violet: "bg-violet-500",
  orange: "bg-orange-500",
  green: "bg-emerald-500",
  red: "bg-red-500",
  slate: "bg-slate-400",
  dark: "bg-[#fff000]",
};

export function Badge({
  tone = "neutral",
  children,
  dot = true,
  className = "",
}: {
  tone?: BadgeTone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold transition-colors duration-300 ${TONE[tone]} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${DOT[tone]}`} aria-hidden />}
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Progress                                                           */
/* ------------------------------------------------------------------ */

export function ProgressBar({
  value,
  tone = "brand",
  size = "md",
  label,
  showValue = false,
}: {
  value: number;
  tone?: "brand" | "green" | "red" | "dark";
  size?: "sm" | "md" | "lg";
  label?: string;
  showValue?: boolean;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const fill =
    tone === "green"
      ? "bg-emerald-500"
      : tone === "red"
        ? "bg-red-500"
        : tone === "dark"
          ? "bg-black"
          : "bg-[#fff000] border-r-2 border-black";
  const h = size === "sm" ? "h-1.5" : size === "lg" ? "h-4" : "h-2.5";
  return (
    <div className="w-full">
      {(label || showValue) && (
        <div className="mb-1 flex items-center justify-between text-xs font-bold text-neutral-600">
          {label && <span>{label}</span>}
          {showValue && <span className="tabular-nums text-black">{pct}%</span>}
        </div>
      )}
      <div
        className={`cp-progress ${h} ${tone === "brand" ? "border border-black" : ""}`}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Progress"}
      >
        {pct > 0 && <div className={`cp-progress-fill ${fill}`} style={{ width: `${pct}%` }} />}
      </div>
    </div>
  );
}

/** Animated donut ring. Draws from 0 to `value` after mount. */
export function ProgressRing({
  value,
  size = 120,
  stroke = 12,
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  label?: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const ref = useRef<SVGCircleElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Start empty, then let the CSS transition draw the arc.
    el.style.strokeDashoffset = String(c);
    const id = requestAnimationFrame(() => {
      el.style.strokeDashoffset = String(c * (1 - pct / 100));
    });
    return () => cancelAnimationFrame(id);
  }, [c, pct]);

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#ececec" strokeWidth={stroke} />
        <circle
          ref={ref}
          className="cp-ring"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#111"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r - stroke / 2 - 3}
          fill="none"
          stroke="#fff000"
          strokeWidth={4}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-2xl font-black tabular-nums leading-none">{pct}%</span>
        {label && <span className="mt-1 text-[11px] font-bold uppercase tracking-wider text-neutral-500">{label}</span>}
      </div>
      <span className="sr-only">
        {label ?? "Progress"}: {pct}%
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Avatar                                                             */
/* ------------------------------------------------------------------ */

const AVATAR_BG = ["#fff000", "#111111", "#c7f0d8", "#cfe3ff", "#ffd9c2", "#e5d4ff"];

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function hashIndex(s: string, mod: number): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % mod;
}

export function Avatar({
  name,
  size = 36,
  ring = false,
  className = "",
}: {
  name: string;
  size?: number;
  ring?: boolean;
  className?: string;
}) {
  const bg = AVATAR_BG[hashIndex(name, AVATAR_BG.length)]!;
  const fg = bg === "#111111" ? "#fff000" : "#111";
  return (
    <span
      title={name}
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full border-2 border-black font-black ${ring ? "ring-2 ring-white" : ""} ${className}`}
      style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.max(10, size * 0.36) }}
    >
      {initials(name)}
    </span>
  );
}

export function AvatarStack({ names, max = 4, size = 30 }: { names: string[]; max?: number; size?: number }) {
  const shown = names.slice(0, max);
  const extra = names.length - shown.length;
  return (
    <div className="flex items-center -space-x-2">
      {shown.map((n) => (
        <Avatar key={n} name={n} size={size} ring />
      ))}
      {extra > 0 && (
        <span
          className="inline-flex items-center justify-center rounded-full border-2 border-black bg-white text-[11px] font-black ring-2 ring-white"
          style={{ width: size, height: size }}
        >
          +{extra}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Layout helpers                                                     */
/* ------------------------------------------------------------------ */

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-bold uppercase tracking-wider text-neutral-500">{eyebrow}</div>}
        <h1 className="text-2xl font-black tracking-tight text-black sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-neutral-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({
  children,
  className = "",
  hover = false,
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  hover?: boolean;
  as?: "div" | "section" | "article";
}) {
  return <Tag className={`cp-card ${hover ? "cp-card-hover" : ""} ${className}`}>{children}</Tag>;
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-base font-black tracking-tight text-black">{children}</h2>
      {action}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-neutral-300 bg-white px-6 py-10 text-center">
      {icon && <div className="mb-3 text-3xl text-neutral-400">{icon}</div>}
      <p className="font-black text-black">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-neutral-600">{children}</div>}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`cp-skeleton ${className}`} aria-hidden />;
}

/** Full-page loading placeholder shaped like a dashboard. */
export function PageSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-64" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Skeleton className="h-64 lg:col-span-2" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal / side panel                                                 */
/* ------------------------------------------------------------------ */

export function Modal({
  open,
  onClose,
  title,
  children,
  side = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** Slide in from the right as a panel instead of a centred dialog. */
  side?: boolean;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="cp-root fixed inset-0 z-[100] flex" style={{ minHeight: 0, background: "transparent" }}>
      <button
        type="button"
        aria-label="Close"
        className="cp-fade absolute inset-0 cursor-default bg-black/50 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={
          side
            ? "cp-slide-in relative ml-auto flex h-full w-full max-w-2xl flex-col border-l-2 border-black bg-white outline-none"
            : "cp-pop relative m-auto flex max-h-[90vh] w-[min(640px,92vw)] flex-col overflow-hidden rounded-xl border-2 border-black bg-white shadow-[6px_6px_0_#fff000] outline-none"
        }
      >
        <div className="flex items-center justify-between gap-3 border-b-2 border-black px-5 py-4">
          <h2 id={titleId} className="min-w-0 truncate text-lg font-black text-black">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border-2 border-black p-1.5 transition hover:bg-[#fff000]"
            aria-label="Close"
          >
            <FiX />
          </button>
        </div>
        <div className="cp-scroll-thin flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Tabs (segmented)                                                   */
/* ------------------------------------------------------------------ */

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: NoInfer<T>) => void;
  options: { value: NoInfer<T>; label: ReactNode }[];
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-full border-2 border-black bg-white p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold transition-colors duration-200 ${
              active ? "bg-black text-[#fff000]" : "text-black hover:bg-neutral-100"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
