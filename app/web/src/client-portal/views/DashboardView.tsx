"use client";

import NextLink from "next/link";
import { useEffect, useState } from "react";
import {
  FiActivity,
  FiAlertOctagon,
  FiArrowRight,
  FiCheckCircle,
  FiClock,
  FiFolder,
  FiPauseCircle,
  FiPlayCircle,
  FiTrendingDown,
  FiUsers,
} from "react-icons/fi";
import { usePortalAuth } from "../auth/PortalAuthProvider";
import { ActivityList, DeadlineList, ErrorState, HealthBadge, StatusBadge } from "../components/domain";
import { Card, PageHeader, PageSkeleton, ProgressBar, ProgressRing, SectionTitle } from "../components/ui";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { formatShort } from "../lib/dates";
import { TASK_STATUS_META, TASK_STATUSES } from "../lib/status";
import { portalApi } from "../services/portalApi";
import type { TaskStatus } from "../types";

/** Counts up from 0 on mount; jumps straight to the value under reduced motion. */
function useCountUp(target: number, ms = 900) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setN(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      setN(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return n;
}

function Kpi({
  label,
  value,
  icon,
  tone = "white",
  hint,
  href,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone?: "white" | "yellow" | "dark" | "red";
  hint?: string;
  href?: string;
}) {
  const n = useCountUp(value);
  const bg =
    tone === "yellow" ? "bg-[#fff000]" : tone === "dark" ? "bg-black text-white" : tone === "red" ? "bg-red-50" : "bg-white";
  const inner = (
    <div className={`cp-card cp-card-hover flex h-full items-start justify-between gap-3 p-4 ${bg}`}>
      <div className="min-w-0">
        <div className={`text-xs font-bold uppercase tracking-wider ${tone === "dark" ? "text-white/60" : "text-neutral-600"}`}>{label}</div>
        <div className={`mt-1 text-3xl font-black tabular-nums ${tone === "red" && value > 0 ? "text-red-600" : ""}`}>{n}</div>
        {hint && <div className={`mt-0.5 truncate text-xs ${tone === "dark" ? "text-white/60" : "text-neutral-500"}`}>{hint}</div>}
      </div>
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 text-lg ${
          tone === "dark" ? "border-[#fff000] text-[#fff000]" : "border-black bg-white text-black"
        }`}
      >
        {icon}
      </span>
    </div>
  );
  return href ? (
    <NextLink href={href} className="block">
      {inner}
    </NextLink>
  ) : (
    inner
  );
}

function StatusChart({ data }: { data: Record<TaskStatus, number> }) {
  const max = Math.max(1, ...Object.values(data));
  return (
    <div className="flex h-44 items-end gap-2 sm:gap-3" role="img" aria-label="Tasks by status">
      {TASK_STATUSES.map((s, i) => {
        const v = data[s];
        const m = TASK_STATUS_META[s];
        const color =
          s === "completed" ? "bg-emerald-500" : s === "blocked" ? "bg-red-500" : s === "client_feedback" ? "bg-[#fff000]" : s === "on_hold" ? "bg-orange-400" : s === "under_review" ? "bg-violet-500" : s === "in_progress" ? "bg-sky-500" : "bg-slate-300";
        return (
          <div key={s} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5" title={`${m.label}: ${v}`}>
            <span className="text-xs font-black tabular-nums">{v}</span>
            <div
              className={`cp-bar w-full max-w-[44px] rounded-t-md border-2 border-black ${color}`}
              style={{ height: `${Math.max(4, (v / max) * 100)}%`, animationDelay: `${i * 70}ms` }}
            />
            <span className="h-7 text-center text-[10px] font-bold leading-tight text-neutral-500">{m.label.replace(" Required", "")}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function DashboardView() {
  const { user } = usePortalAuth();
  const { data, error, loading, reload } = usePortalQuery((ctx) => portalApi.getDashboard(ctx));

  if (loading) return <PageSkeleton />;
  if (error || !data) return <ErrorState error={error ?? new Error("No data")} onRetry={reload} />;

  const t = data.totals;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const openProjects = data.projects.filter((p) => p.status !== "completed");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={data.client.name}
        title={`${greeting}, ${user?.name.split(" ")[0] ?? "there"} 👋`}
        subtitle="Here's where every project stands today: what's done, what's in progress, and anything waiting on you."
      />

      {(data.needsYou.length > 0 || t.blocked > 0) && (
        <div className="cp-pop flex flex-col gap-3 rounded-xl border-2 border-black bg-[#fff000] p-4 shadow-[4px_4px_0_#111] sm:flex-row sm:items-center">
          <FiAlertOctagon className="shrink-0 text-2xl" aria-hidden />
          <div className="flex-1 text-sm">
            <p className="font-black text-black">
              {data.needsYou.length > 0
                ? `${data.needsYou.length} task${data.needsYou.length > 1 ? "s need" : " needs"} your feedback`
                : "Some work is blocked"}
            </p>
            <p className="text-black/75">
              {data.needsYou.map((x) => x.title).slice(0, 3).join(" · ")}
              {t.blocked > 0 && ` ${data.needsYou.length ? "· " : ""}${t.blocked} blocked task${t.blocked > 1 ? "s" : ""}`}
            </p>
          </div>
          <NextLink href="/client-portal/tasks?status=client_feedback" className="cp-btn bg-black !text-[#fff000] shadow-none">
            Review now <FiArrowRight />
          </NextLink>
        </div>
      )}

      {/* KPI grid */}
      <div className="cp-stagger grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Kpi label="Total projects" value={t.projects} icon={<FiFolder />} tone="dark" hint={`${t.completed} completed`} href="/client-portal/projects" />
        <Kpi label="Active" value={t.active} icon={<FiPlayCircle />} hint="Projects in progress" />
        <Kpi label="On hold" value={t.onHold} icon={<FiPauseCircle />} hint="Paused projects" />
        <Kpi label="Delayed" value={t.delayed} icon={<FiTrendingDown />} tone="red" hint="Behind schedule" />
        <Kpi label="Team members" value={t.employees} icon={<FiUsers />} hint="Working for you" href="/client-portal/team" />
        <Kpi label="Ongoing tasks" value={t.ongoingTasks} icon={<FiActivity />} hint="In progress or review" href="/client-portal/tasks" />
        <Kpi label="Completed tasks" value={t.completedTasks} icon={<FiCheckCircle />} hint="Signed off" href="/client-portal/tasks?status=completed" />
        <Kpi label="Pending tasks" value={t.pendingTasks} icon={<FiClock />} hint="Not started, waiting or paused" />
        <Kpi label="Need your feedback" value={t.feedbackRequired} icon={<FiAlertOctagon />} tone="yellow" href="/client-portal/tasks?status=client_feedback" />
        <Kpi label="Overdue tasks" value={t.overdue} icon={<FiClock />} tone="red" hint="Past their deadline" />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Overall progress */}
        <Card className="p-5">
          <SectionTitle>Overall completion</SectionTitle>
          <div className="flex flex-col items-center gap-4 py-2">
            <ProgressRing value={t.overallProgress} size={150} label="Open projects" />
            <p className="text-center text-sm text-neutral-600">
              Average progress across your {openProjects.length} open project{openProjects.length === 1 ? "" : "s"}.
            </p>
          </div>
        </Card>

        {/* Status chart */}
        <Card className="p-5 xl:col-span-2">
          <SectionTitle action={<NextLink href="/client-portal/tasks" className="text-xs font-bold underline">Open task board</NextLink>}>
            Tasks by status
          </SectionTitle>
          <StatusChart data={data.statusBreakdown} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Project progress */}
        <Card className="p-5 xl:col-span-2">
          <SectionTitle action={<NextLink href="/client-portal/projects" className="text-xs font-bold underline">All projects</NextLink>}>
            Project progress
          </SectionTitle>
          <ul className="cp-stagger space-y-4">
            {data.projects.map((p) => (
              <li key={p.id}>
                <NextLink href={`/client-portal/projects/${p.id}`} className="block rounded-lg p-2 transition hover:bg-neutral-50">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-black text-black">{p.name}</span>
                    <HealthBadge health={p.health} />
                  </div>
                  <ProgressBar value={p.progress} showValue tone={p.health === "completed" ? "green" : p.health === "delayed" ? "red" : "brand"} />
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
                    <span>
                      {p.taskCounts.completed}/{p.taskCounts.total} tasks done
                    </span>
                    {p.nextMilestone && (
                      <span>
                        Next: <strong className="text-black">{p.nextMilestone.title}</strong> · {formatShort(p.nextMilestone.dueDate)}
                      </span>
                    )}
                    <span>{p.status === "completed" ? `Delivered ${formatShort(p.completedAt)}` : `Expected ${formatShort(p.dueDate)}`}</span>
                  </div>
                </NextLink>
              </li>
            ))}
          </ul>
        </Card>

        {/* Deadlines */}
        <Card className="p-5">
          {data.overdue.length > 0 && (
            <div className="mb-5">
              <SectionTitle>
                <span className="text-red-600">Overdue</span>
              </SectionTitle>
              <DeadlineList items={data.overdue} empty="" />
            </div>
          )}
          <SectionTitle>Upcoming deadlines</SectionTitle>
          <DeadlineList items={data.upcoming} empty="Nothing due in the next three weeks." />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <SectionTitle>Recent activity</SectionTitle>
          <ActivityList items={data.recentActivity} />
        </Card>
        <Card className="p-5">
          <SectionTitle>Waiting on you</SectionTitle>
          {data.needsYou.length === 0 ? (
            <p className="py-6 text-center text-sm text-neutral-500">Nothing needs your feedback right now. 🎉</p>
          ) : (
            <ul className="cp-stagger space-y-2">
              {data.needsYou.map((x) => (
                <li key={x.id}>
                  <NextLink href={`/client-portal/tasks/${x.id}`} className="block rounded-lg border-2 border-black bg-[#fffde0] p-3 transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#111]">
                    <div className="text-sm font-black text-black">{x.title}</div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-neutral-600">
                      <span className="truncate">{x.projectName}</span>
                      <StatusBadge status={x.status} />
                    </div>
                  </NextLink>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
