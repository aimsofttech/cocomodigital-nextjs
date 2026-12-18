"use client";

/**
 * Domain components: status badges, project and task cards, activity items,
 * deadline lists. Built on ui.tsx; take view models from the service layer.
 */

import NextLink from "next/link";
import {
  FiAlertTriangle,
  FiCheckCircle,
  FiClock,
  FiEdit3,
  FiFileText,
  FiFlag,
  FiMessageCircle,
  FiPlusCircle,
  FiRefreshCw,
  FiSend,
  FiThumbsUp,
  FiUserPlus,
} from "react-icons/fi";
import { dueLabel, formatShort, timeAgo } from "../lib/dates";
import { MILESTONE_META, PRIORITY_META, PROJECT_HEALTH_META, TASK_STATUS_META } from "../lib/status";
import type { TaskView } from "../services/portalApi";
import type { ActivityView, DeadlineItem, MilestoneState, Priority, ProjectHealth, ProjectSummary, TaskStatus } from "../types";
import { AvatarStack, Badge, Card, EmptyState, ProgressBar } from "./ui";

export function StatusBadge({ status }: { status: TaskStatus }) {
  const m = TASK_STATUS_META[status];
  return (
    <span title={m.hint}>
      <Badge tone={m.tone}>{m.label}</Badge>
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const m = PRIORITY_META[priority];
  return (
    <Badge tone={m.tone} dot={false}>
      {priority === "urgent" && <FiAlertTriangle className="text-[11px]" aria-hidden />}
      {m.label}
    </Badge>
  );
}

export function HealthBadge({ health }: { health: ProjectHealth }) {
  const m = PROJECT_HEALTH_META[health];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

export function MilestoneBadge({ state }: { state: MilestoneState }) {
  const m = MILESTONE_META[state];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}

export function DueText({ iso, done = false }: { iso: string | null; done?: boolean }) {
  if (done) return <span className="text-xs font-bold text-emerald-700">Done</span>;
  const d = dueLabel(iso);
  const cls = d.tone === "red" ? "text-red-600" : d.tone === "orange" ? "text-orange-600" : "text-neutral-500";
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-bold ${cls}`}>
      <FiClock aria-hidden /> {d.text}
    </span>
  );
}

export function ErrorState({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <EmptyState icon={<FiAlertTriangle />} title="We couldn't open this">
      <p>{error.message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="cp-btn cp-btn-ghost mt-3 text-sm">
          <FiRefreshCw /> Try again
        </button>
      )}
    </EmptyState>
  );
}

/* ------------------------------------------------------------------ */

export function ProjectCard({ p }: { p: ProjectSummary }) {
  const done = p.taskCounts.completed;
  return (
    <NextLink href={`/client-portal/projects/${p.id}`} className="block focus:outline-none">
      <Card hover className="flex h-full flex-col p-5">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-neutral-500">{p.category}</div>
            <h3 className="line-clamp-2 text-lg font-black leading-snug text-black">{p.name}</h3>
          </div>
          <HealthBadge health={p.health} />
        </div>
        <p className="mb-4 line-clamp-2 text-sm text-neutral-600">{p.description}</p>
        <ProgressBar value={p.progress} label="Progress" showValue size="md" tone={p.health === "completed" ? "green" : "brand"} />
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Stat label="Tasks" value={`${done}/${p.taskCounts.total}`} />
          <Stat label="Feedback" value={p.taskCounts.client_feedback} highlight={p.taskCounts.client_feedback > 0} />
          <Stat label="Overdue" value={p.overdueTasks} danger={p.overdueTasks > 0} />
        </div>
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-neutral-200 pt-4">
          <AvatarStack names={p.team.map((t) => t.name)} max={4} size={28} />
          <span className="text-xs font-bold text-neutral-500">
            {p.status === "completed" ? `Delivered ${formatShort(p.completedAt)}` : `Due ${formatShort(p.dueDate)}`}
          </span>
        </div>
      </Card>
    </NextLink>
  );
}

function Stat({ label, value, highlight, danger }: { label: string; value: number | string; highlight?: boolean; danger?: boolean }) {
  return (
    <div className={`rounded-lg border px-2 py-1.5 ${danger ? "border-red-200 bg-red-50" : highlight ? "border-black bg-[#fff9a8]" : "border-neutral-200 bg-neutral-50"}`}>
      <div className={`text-base font-black tabular-nums ${danger ? "text-red-600" : "text-black"}`}>{value}</div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">{label}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function TaskCard({ t, compact = false }: { t: TaskView; compact?: boolean }) {
  return (
    <NextLink href={`/client-portal/tasks/${t.id}`} className="block focus:outline-none">
      <div
        className={`group rounded-lg border-2 border-black bg-white p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#fff000] ${
          t.status === "client_feedback" ? "ring-2 ring-[#fff000] ring-offset-1" : ""
        }`}
      >
        <div className="mb-2 flex items-start justify-between gap-2">
          <h4 className="line-clamp-2 text-sm font-black leading-snug text-black">{t.title}</h4>
          {t.unreadComments > 0 && (
            <span className="cp-unread-dot flex shrink-0 items-center gap-1 rounded-full bg-red-500 px-1.5 text-[10px] font-black leading-[18px] text-white" title="Unread comments">
              <FiMessageCircle aria-hidden /> {t.unreadComments}
            </span>
          )}
        </div>
        {!compact && <div className="mb-2 truncate text-xs text-neutral-500">{t.projectName}</div>}
        {t.progress !== null && t.status !== "completed" && t.status !== "not_started" && (
          <div className="mb-2.5">
            <ProgressBar value={t.progress} size="sm" tone="dark" />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <PriorityBadge priority={t.priority} />
          {compact && <StatusBadge status={t.status} />}
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <AvatarStack names={t.assignees.map((a) => a.name)} max={3} size={24} />
          <div className="flex items-center gap-2.5">
            {t.commentCount > 0 && (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-neutral-500">
                <FiMessageCircle aria-hidden /> {t.commentCount}
              </span>
            )}
            <DueText iso={t.dueAt} done={t.status === "completed"} />
          </div>
        </div>
      </div>
    </NextLink>
  );
}

/* ------------------------------------------------------------------ */

const ACTIVITY_ICON: Record<ActivityView["kind"], { icon: React.ReactNode; bg: string }> = {
  assigned: { icon: <FiUserPlus />, bg: "bg-sky-100 text-sky-700" },
  status: { icon: <FiRefreshCw />, bg: "bg-violet-100 text-violet-700" },
  done: { icon: <FiCheckCircle />, bg: "bg-emerald-100 text-emerald-700" },
  due_changed: { icon: <FiClock />, bg: "bg-orange-100 text-orange-700" },
  sent_for_review: { icon: <FiSend />, bg: "bg-violet-100 text-violet-700" },
  decision_given: { icon: <FiThumbsUp />, bg: "bg-[#fff9a8] text-black" },
  task_created: { icon: <FiPlusCircle />, bg: "bg-neutral-100 text-neutral-700" },
  comment: { icon: <FiMessageCircle />, bg: "bg-sky-100 text-sky-700" },
  milestone_completed: { icon: <FiFlag />, bg: "bg-emerald-100 text-emerald-700" },
  document_shared: { icon: <FiFileText />, bg: "bg-neutral-100 text-neutral-700" },
};

function activityText(a: ActivityView): React.ReactNode {
  const task = a.taskTitle ? <strong className="font-bold text-black">{a.taskTitle}</strong> : null;
  switch (a.kind) {
    case "assigned":
      return <>assigned <strong className="font-bold text-black">{a.subjectName}</strong> to {task}</>;
    case "status":
      return (
        <>
          moved {task} from {a.from ? TASK_STATUS_META[a.from].label : "—"} to{" "}
          <strong className="font-bold text-black">{a.to ? TASK_STATUS_META[a.to].label : "—"}</strong>
        </>
      );
    case "done":
      return <>completed {task}</>;
    case "due_changed":
      return <>changed the deadline of {task}{a.text ? ` — ${a.text}` : ""}</>;
    case "sent_for_review":
      return <>sent {task} for internal review</>;
    case "decision_given":
      return <>{a.text === "Approved" ? "approved" : "requested changes on"} {task}</>;
    case "task_created":
      return <>created a new task: {task}</>;
    case "comment":
      return <>commented on {task}</>;
    case "milestone_completed":
      return <>completed milestone <strong className="font-bold text-black">{a.text}</strong></>;
    case "document_shared":
      return <>shared <strong className="font-bold text-black">{a.text}</strong>{task ? <> on {task}</> : null}</>;
  }
}

export function ActivityList({ items, showProject = true }: { items: ActivityView[]; showProject?: boolean }) {
  if (!items.length) return <EmptyState icon={<FiEdit3 />} title="No activity yet" />;
  return (
    <ol className="cp-stagger relative space-y-4 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-0.5 before:bg-neutral-200">
      {items.map((a) => {
        const ic = ACTIVITY_ICON[a.kind];
        const body = (
          <>
            <span className={`relative z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-white text-sm ${ic.bg}`}>{ic.icon}</span>
            <span className="min-w-0 pt-1 text-sm text-neutral-600">
              <strong className="font-black text-black">{a.actorKind === "client" ? `${a.actorName} (you)` : a.actorName}</strong> {activityText(a)}
              <span className="mt-0.5 block text-xs text-neutral-400">
                {timeAgo(a.at)}
                {showProject && a.projectName ? ` · ${a.projectName}` : ""}
              </span>
            </span>
          </>
        );
        return (
          <li key={a.id}>
            {a.taskId ? (
              <NextLink href={`/client-portal/tasks/${a.taskId}`} className="flex gap-3 rounded-lg transition hover:bg-neutral-50">
                {body}
              </NextLink>
            ) : (
              <div className="flex gap-3">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------------ */

export function DeadlineList({ items, empty }: { items: DeadlineItem[]; empty: string }) {
  if (!items.length) return <p className="py-6 text-center text-sm text-neutral-500">{empty}</p>;
  return (
    <ul className="cp-stagger divide-y divide-neutral-100">
      {items.map((d) => {
        const date = new Date(d.dueAt);
        return (
          <li key={`${d.kind}-${d.id}`}>
            <NextLink href={d.href} className="flex items-center gap-3 rounded-lg px-1 py-2.5 transition hover:bg-neutral-50">
              <span className="flex w-11 shrink-0 flex-col items-center rounded-md border-2 border-black bg-white py-0.5 leading-none">
                <span className="text-[9px] font-black uppercase text-neutral-500">{date.toLocaleString("en-IN", { month: "short" })}</span>
                <span className="text-base font-black text-black">{date.getDate()}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-black">{d.title}</span>
                <span className="block truncate text-xs text-neutral-500">
                  {d.kind === "milestone" ? "Milestone · " : d.kind === "project" ? "Project · " : ""}
                  {d.projectName}
                </span>
              </span>
              <DueText iso={d.dueAt} />
            </NextLink>
          </li>
        );
      })}
    </ul>
  );
}
