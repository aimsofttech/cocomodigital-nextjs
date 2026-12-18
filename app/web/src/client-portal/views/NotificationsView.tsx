"use client";

import NextLink from "next/link";
import { useState } from "react";
import { FiAlertCircle, FiBell, FiCheck, FiClock, FiFlag, FiMessageCircle, FiRefreshCw, FiUserPlus } from "react-icons/fi";
import { usePortalAuth } from "../auth/PortalAuthProvider";
import { ErrorState } from "../components/domain";
import { EmptyState, PageHeader, Segmented, Skeleton } from "../components/ui";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { formatDateTime, timeAgo } from "../lib/dates";
import { portalApi } from "../services/portalApi";
import type { NotificationKind } from "../types";

const KIND: Record<NotificationKind, { icon: React.ReactNode; label: string; bg: string }> = {
  needs_decision: { icon: <FiAlertCircle />, label: "Action needed", bg: "bg-[#fff000]" },
  task_comment: { icon: <FiMessageCircle />, label: "Comment", bg: "bg-sky-100" },
  task_update: { icon: <FiRefreshCw />, label: "Task update", bg: "bg-violet-100" },
  task_assigned: { icon: <FiUserPlus />, label: "Assignment", bg: "bg-emerald-100" },
  milestone: { icon: <FiFlag />, label: "Milestone", bg: "bg-emerald-100" },
  deadline: { icon: <FiClock />, label: "Deadline", bg: "bg-orange-100" },
};

export default function NotificationsView() {
  const { ctx } = usePortalAuth();
  const { data, error, loading, reload } = usePortalQuery((c) => portalApi.listNotifications(c));
  const [filter, setFilter] = useState<"all" | "unread">("all");

  const unread = data?.filter((n) => !n.read).length ?? 0;
  const shown = (data ?? []).filter((n) => filter === "all" || !n.read);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        subtitle="Task updates, new comments, assignments, milestones and deadlines."
        actions={
          unread > 0 && ctx ? (
            <button type="button" className="cp-btn cp-btn-ghost text-sm" onClick={() => portalApi.markNotificationsRead(ctx, "all")}>
              <FiCheck /> Mark all as read
            </button>
          ) : null
        }
      />
      <div className="mb-4">
        <Segmented
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All" },
            { value: "unread", label: <>Unread <span className="text-[11px] opacity-70">{unread}</span></> },
          ]}
        />
      </div>
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : shown.length === 0 ? (
        <EmptyState icon={<FiBell />} title={filter === "unread" ? "You're all caught up" : "No notifications yet"} />
      ) : (
        <ul key={filter} className="cp-stagger space-y-2">
          {shown.map((n) => {
            const k = KIND[n.kind];
            return (
              <li key={n.id}>
                <NextLink
                  href={n.href}
                  onClick={() => ctx && portalApi.markNotificationsRead(ctx, [n.id])}
                  className={`flex items-start gap-3 rounded-xl border-2 p-4 transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#fff000] ${
                    n.read ? "border-neutral-200 bg-white" : "border-black bg-[#fffde0]"
                  }`}
                >
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-black text-black ${k.bg}`}>{k.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2">
                      <span className={`text-sm ${n.read ? "font-bold" : "font-black"} text-black`}>{n.title}</span>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">{k.label}</span>
                    </span>
                    <span className="block text-sm text-neutral-600">{n.body}</span>
                    <time className="mt-1 block text-xs text-neutral-400" title={formatDateTime(n.at)}>
                      {timeAgo(n.at)}
                    </time>
                  </span>
                  {!n.read && <span className="cp-unread-dot mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" aria-label="Unread" />}
                </NextLink>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
