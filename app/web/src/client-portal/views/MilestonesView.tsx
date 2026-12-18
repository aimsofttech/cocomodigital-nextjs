"use client";

import NextLink from "next/link";
import { useMemo, useState } from "react";
import { FiCheckCircle, FiFlag } from "react-icons/fi";
import { ErrorState, MilestoneBadge } from "../components/domain";
import { Card, EmptyState, PageHeader, ProgressBar, Segmented, Skeleton } from "../components/ui";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { daysUntil, formatDate } from "../lib/dates";
import { portalApi, type MilestoneView } from "../services/portalApi";
import type { MilestoneState } from "../types";

const ORDER: { state: MilestoneState; title: string }[] = [
  { state: "overdue", title: "Overdue" },
  { state: "ongoing", title: "In progress" },
  { state: "upcoming", title: "Upcoming" },
  { state: "completed", title: "Completed" },
];

export default function MilestonesView() {
  const { data, error, loading, reload } = usePortalQuery((ctx) => portalApi.listMilestones(ctx));
  const [project, setProject] = useState("all");

  const projects = useMemo(() => {
    const m = new Map<string, string>();
    data?.forEach((x) => m.set(x.projectId, x.projectName));
    return [...m.entries()];
  }, [data]);

  const shown = (data ?? []).filter((m) => project === "all" || m.projectId === project);
  const next = shown.filter((m) => m.state !== "completed").sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];

  return (
    <div>
      <PageHeader title="Milestones" subtitle="The checkpoints each project is working towards." />

      {projects.length > 1 && (
        <div className="cp-scroll-thin -mx-1 mb-5 overflow-x-auto px-1 pb-1">
          <Segmented
            label="Project"
            value={project}
            onChange={setProject}
            options={[{ value: "all", label: "All projects" }, ...projects.map(([id, name]) => ({ value: id, label: <span className="max-w-[180px] truncate">{name}</span> }))]}
          />
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : shown.length === 0 ? (
        <EmptyState icon={<FiFlag />} title="No milestones yet" />
      ) : (
        <div key={project} className="space-y-8">
          {next && (
            <div className="cp-pop flex flex-col gap-4 rounded-xl border-2 border-black bg-black p-5 text-white shadow-[5px_5px_0_#fff000] sm:flex-row sm:items-center">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#fff000] text-xl text-black">
                <FiFlag />
              </span>
              <div className="flex-1">
                <div className="text-xs font-bold uppercase tracking-wider text-[#fff000]">Next milestone</div>
                <div className="text-xl font-black">{next.title}</div>
                <div className="text-sm text-white/70">
                  {next.projectName} · {formatDate(next.dueDate)}
                </div>
              </div>
              <div className="text-left sm:text-right">
                <div className="text-3xl font-black tabular-nums">{Math.abs(daysUntil(next.dueDate))}</div>
                <div className="text-xs font-bold uppercase tracking-wider text-white/60">{daysUntil(next.dueDate) < 0 ? "days overdue" : "days to go"}</div>
              </div>
            </div>
          )}

          {ORDER.map(({ state, title }) => {
            const group = shown.filter((m) => m.state === state);
            if (!group.length) return null;
            return (
              <section key={state}>
                <h2 className="mb-3 flex items-center gap-2 text-base font-black">
                  {title} <span className="text-sm text-neutral-500">{group.length}</span>
                </h2>
                <div className="cp-stagger grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {group.map((m) => (
                    <MilestoneCard key={m.id} m={m} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MilestoneCard({ m }: { m: MilestoneView }) {
  return (
    <NextLink href={`/client-portal/projects/${m.projectId}`}>
      <Card hover className={`h-full p-4 ${m.state === "overdue" ? "!shadow-[4px_4px_0_#ef4444]" : ""}`}>
        <div className="mb-2 flex items-start justify-between gap-2">
          <span className="font-black text-black">{m.title}</span>
          <MilestoneBadge state={m.state} />
        </div>
        <p className="text-sm text-neutral-600">{m.description}</p>
        <p className="mt-2 truncate text-xs font-bold text-neutral-500">{m.projectName}</p>
        <div className="mt-3">
          {m.state === "completed" ? (
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700">
              <FiCheckCircle /> Completed {formatDate(m.completedAt)}
            </span>
          ) : (
            <>
              <div className="mb-1 flex justify-between text-xs text-neutral-500">
                <span>Due {formatDate(m.dueDate)}</span>
                {m.taskCounts.total > 0 && (
                  <span>
                    {m.taskCounts.done}/{m.taskCounts.total} tasks
                  </span>
                )}
              </div>
              <ProgressBar value={m.progress} size="sm" tone={m.state === "overdue" ? "red" : "dark"} />
            </>
          )}
        </div>
      </Card>
    </NextLink>
  );
}
