"use client";

import NextLink from "next/link";
import { useMemo, useState } from "react";
import { ErrorState, HealthBadge } from "../components/domain";
import { Card, PageHeader, PageSkeleton } from "../components/ui";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { formatShort } from "../lib/dates";
import { MILESTONE_META } from "../lib/status";
import { portalApi } from "../services/portalApi";

const DAY = 86_400_000;

/** Gantt-style view of every project from start to expected delivery. */
export default function TimelineView() {
  const projectsQ = usePortalQuery((ctx) => portalApi.listProjects(ctx));
  const milestonesQ = usePortalQuery((ctx) => portalApi.listMilestones(ctx));
  // Fixed for the life of the page so the chart doesn't shift between renders.
  const [now] = useState(() => Date.now());

  const range = useMemo(() => {
    const ps = projectsQ.data ?? [];
    if (!ps.length) return null;
    const starts = ps.map((p) => new Date(p.startDate).getTime());
    const ends = ps.map((p) => new Date(p.completedAt ?? p.dueDate).getTime());
    const from = new Date(Math.min(...starts, now) - 7 * DAY);
    from.setDate(1);
    const to = Math.max(...ends, now) + 14 * DAY;
    const months: Date[] = [];
    const m = new Date(from);
    while (m.getTime() < to) {
      months.push(new Date(m));
      m.setMonth(m.getMonth() + 1);
    }
    return { from: from.getTime(), to, months };
  }, [projectsQ.data, now]);

  if (projectsQ.loading || milestonesQ.loading) return <PageSkeleton />;
  const error = projectsQ.error ?? milestonesQ.error;
  if (error) return <ErrorState error={error} onRetry={projectsQ.reload} />;
  if (!range || !projectsQ.data) return null;

  const span = range.to - range.from;
  const pos = (iso: string | number) => ((new Date(iso).getTime() - range.from) / span) * 100;
  const today = pos(now);

  // Newest work on top, finished projects last.
  const projects = [...projectsQ.data].sort((a, b) => Number(a.status === "completed") - Number(b.status === "completed") || a.dueDate.localeCompare(b.dueDate));

  return (
    <div>
      <PageHeader title="Project Timeline" subtitle="The journey of each project from kick-off to delivery, with its milestones." />

      <Card className="overflow-hidden">
        <div className="cp-scroll-thin overflow-x-auto">
          <div className="min-w-[900px]">
            {/* Month header */}
            <div className="relative ml-[260px] h-10 border-b-2 border-black bg-neutral-50">
              {range.months.map((m) => (
                <div key={m.toISOString()} className="absolute top-0 flex h-full items-center border-l border-neutral-300 pl-2 text-xs font-black uppercase tracking-wider text-neutral-500" style={{ left: `${pos(m.getTime())}%` }}>
                  {m.toLocaleString("en-IN", { month: "short", year: "2-digit" })}
                </div>
              ))}
            </div>

            <ul className="cp-stagger relative">
              {projects.map((p) => {
                const end = p.completedAt ?? p.dueDate;
                const left = pos(p.startDate);
                const width = Math.max(1.5, pos(end) - left);
                const ms = (milestonesQ.data ?? []).filter((m) => m.projectId === p.id);
                const barColor =
                  p.health === "completed" ? "bg-emerald-200" : p.health === "delayed" ? "bg-red-100" : p.health === "on_hold" ? "bg-orange-100" : "bg-white";
                const fillColor = p.health === "completed" ? "bg-emerald-500" : p.health === "delayed" ? "bg-red-400" : "bg-[#fff000]";
                return (
                  <li key={p.id} className="flex items-stretch border-b border-neutral-100 last:border-b-0">
                    <NextLink href={`/client-portal/projects/${p.id}`} className="w-[260px] shrink-0 border-r-2 border-black p-4 hover:bg-neutral-50">
                      <div className="truncate text-sm font-black text-black">{p.name}</div>
                      <div className="mt-1 flex items-center gap-2">
                        <HealthBadge health={p.health} />
                        <span className="text-xs font-bold tabular-nums text-neutral-500">{p.progress}%</span>
                      </div>
                    </NextLink>
                    <div className="relative flex-1 py-6">
                      {/* month gridlines */}
                      {range.months.map((m) => (
                        <span key={m.toISOString()} className="absolute inset-y-0 border-l border-neutral-100" style={{ left: `${pos(m.getTime())}%` }} />
                      ))}
                      <div
                        className={`absolute top-1/2 h-7 -translate-y-1/2 overflow-hidden rounded-full border-2 border-black ${barColor}`}
                        style={{ left: `${left}%`, width: `${width}%` }}
                        title={`${formatShort(p.startDate)} → ${formatShort(end)}`}
                      >
                        <div className={`cp-progress-fill h-full ${fillColor}`} style={{ width: `${p.progress}%`, borderRadius: 0 }} />
                      </div>
                      {ms.map((m) => (
                        <span
                          key={m.id}
                          className="group absolute top-1/2 z-[2] -translate-x-1/2 -translate-y-1/2"
                          style={{ left: `${pos(m.completedAt ?? m.dueDate)}%` }}
                        >
                          <span
                            className={`block h-3.5 w-3.5 rotate-45 border-2 border-black ${
                              m.state === "completed" ? "bg-emerald-500" : m.state === "overdue" ? "bg-red-500" : m.state === "ongoing" ? "bg-black" : "bg-white"
                            }`}
                            tabIndex={0}
                            aria-label={`${m.title}, ${MILESTONE_META[m.state].label}, ${formatShort(m.dueDate)}`}
                          />
                          <span className="pointer-events-none absolute bottom-full left-1/2 mb-2 hidden w-max max-w-[220px] -translate-x-1/2 rounded-lg border-2 border-black bg-white px-2.5 py-1.5 text-xs shadow-[3px_3px_0_#fff000] group-hover:block group-focus-within:block">
                            <strong className="block">{m.title}</strong>
                            {MILESTONE_META[m.state].label} · {formatShort(m.completedAt ?? m.dueDate)}
                          </span>
                        </span>
                      ))}
                    </div>
                  </li>
                );
              })}

              {/* Today marker */}
              <li aria-hidden className="pointer-events-none absolute inset-y-0 left-[260px] right-0 !border-0">
                <span className="absolute inset-y-0 w-0.5 bg-black" style={{ left: `${today}%` }}>
                  <span className="absolute -top-0 left-1/2 -translate-x-1/2 rounded-b bg-black px-1.5 text-[10px] font-black text-[#fff000]">TODAY</span>
                </span>
              </li>
            </ul>
          </div>
        </div>
      </Card>

      <div className="mt-4 flex flex-wrap gap-4 text-xs text-neutral-600">
        <Legend cls="rotate-45 bg-emerald-500" label="Milestone done" />
        <Legend cls="rotate-45 bg-black" label="Milestone in progress" />
        <Legend cls="rotate-45 bg-white" label="Upcoming milestone" />
        <Legend cls="rotate-45 bg-red-500" label="Overdue milestone" />
        <Legend cls="rounded-full bg-[#fff000]" label="Progress so far" />
      </div>
    </div>
  );
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-block h-3 w-3 border-2 border-black ${cls}`} /> {label}
    </span>
  );
}
