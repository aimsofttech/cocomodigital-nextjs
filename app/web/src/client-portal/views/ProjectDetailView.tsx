"use client";

import NextLink from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { FiArrowLeft, FiCalendar, FiFlag, FiInfo, FiUser, FiUsers } from "react-icons/fi";
import { ActivityList, ErrorState, HealthBadge, MilestoneBadge, PriorityBadge, StatusBadge, TaskCard } from "../components/domain";
import { DocumentTable } from "./DocumentsView";
import { Avatar, Card, EmptyState, PageSkeleton, ProgressBar, ProgressRing, SectionTitle, Segmented } from "../components/ui";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { daysUntil, formatDate, formatShort } from "../lib/dates";
import { TASK_STATUSES } from "../lib/status";
import { portalApi } from "../services/portalApi";

type Tab = "overview" | "tasks" | "team" | "activity" | "documents";

export default function ProjectDetailView() {
  const params = useParams<{ projectId: string }>();
  const projectId = params?.projectId ?? "";
  const { data, error, loading, reload } = usePortalQuery((ctx) => portalApi.getProject(ctx, projectId), [projectId]);
  const [tab, setTab] = useState<Tab>("overview");

  if (loading) return <PageSkeleton />;
  if (error || !data)
    return (
      <div className="space-y-4">
        <BackLink />
        <ErrorState error={error ?? new Error("Not found")} onRetry={reload} />
      </div>
    );

  const { project: p, milestones, tasks, activity, documents } = data;
  const left = daysUntil(p.dueDate);
  const topLevel = tasks.filter((t) => !t.parentTaskId);

  return (
    <div className="space-y-6">
      <BackLink />

      {/* Header card */}
      <Card className="overflow-hidden">
        <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[1fr_auto]">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <HealthBadge health={p.health} />
              <PriorityBadge priority={p.priority} />
              <span className="text-xs font-bold uppercase tracking-wider text-neutral-500">{p.category}</span>
            </div>
            <h1 className="text-2xl font-black tracking-tight text-black sm:text-3xl">{p.name}</h1>
            <p className="mt-2 max-w-3xl text-neutral-600">{p.description}</p>
            {p.statusNote && (
              <p className="mt-3 flex items-start gap-2 rounded-lg border-2 border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-900">
                <FiInfo className="mt-0.5 shrink-0" /> {p.statusNote}
              </p>
            )}
          </div>
          <div className="flex justify-center lg:justify-end">
            <ProgressRing value={p.progress} size={136} label="Complete" />
          </div>
        </div>
        <dl className="grid grid-cols-2 border-t-2 border-black bg-neutral-50 sm:grid-cols-4">
          <Fact icon={<FiCalendar />} label="Started" value={formatDate(p.startDate)} />
          <Fact
            icon={<FiFlag />}
            label={p.status === "completed" ? "Delivered" : "Expected delivery"}
            value={p.status === "completed" ? formatDate(p.completedAt) : formatDate(p.dueDate)}
            note={p.status === "completed" ? undefined : left < 0 ? `${-left} days late` : `${left} days left`}
            danger={p.status !== "completed" && left < 0}
          />
          <Fact icon={<FiUser />} label="Project manager" value={p.manager.name} note={p.manager.designation} />
          <Fact icon={<FiUsers />} label="Team" value={`${p.team.length} people`} note={`${p.taskCounts.total} tasks`} />
        </dl>
      </Card>

      <div className="cp-scroll-thin -mx-1 overflow-x-auto px-1 pb-1">
        <Segmented
          label="Project sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: "overview", label: "Overview" },
            { value: "tasks", label: <>Tasks <span className="text-[11px] opacity-70">{tasks.length}</span></> },
            { value: "team", label: <>Team <span className="text-[11px] opacity-70">{p.team.length}</span></> },
            { value: "activity", label: "Activity" },
            { value: "documents", label: <>Files <span className="text-[11px] opacity-70">{documents.length}</span></> },
          ]}
        />
      </div>

      <div key={tab} className="cp-fade">
        {tab === "overview" && (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <Card className="p-5 xl:col-span-2">
              <SectionTitle>Milestones</SectionTitle>
              {milestones.length === 0 ? (
                <EmptyState title="No milestones yet" />
              ) : (
                <ol className="cp-stagger relative space-y-5 before:absolute before:bottom-3 before:left-[11px] before:top-3 before:w-0.5 before:bg-neutral-200">
                  {milestones.map((m) => (
                    <li key={m.id} className="relative flex gap-4">
                      <span
                        className={`relative z-[1] mt-1 h-6 w-6 shrink-0 rounded-full border-2 border-black ${
                          m.state === "completed" ? "bg-emerald-500" : m.state === "overdue" ? "bg-red-500" : m.state === "ongoing" ? "bg-[#fff000]" : "bg-white"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-black">{m.title}</span>
                          <MilestoneBadge state={m.state} />
                        </div>
                        <p className="text-sm text-neutral-600">{m.description}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500">
                          <span>{m.completedAt ? `Completed ${formatShort(m.completedAt)}` : `Due ${formatShort(m.dueDate)}`}</span>
                          {m.taskCounts.total > 0 && (
                            <span>
                              {m.taskCounts.done}/{m.taskCounts.total} tasks
                            </span>
                          )}
                        </div>
                        {m.state !== "completed" && m.taskCounts.total > 0 && (
                          <div className="mt-2 max-w-sm">
                            <ProgressBar value={m.progress} size="sm" tone="dark" />
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Card>

            <div className="space-y-6">
              <Card className="p-5">
                <SectionTitle>Deliverables</SectionTitle>
                <ul className="space-y-4">
                  {p.deliverables.map((d) => (
                    <li key={d.id}>
                      <div className="mb-1 flex justify-between gap-2 text-sm">
                        <span className="font-bold text-black">{d.item}</span>
                        <span className="tabular-nums text-neutral-600">
                          {d.delivered} / {d.agreed}
                        </span>
                      </div>
                      <ProgressBar value={(d.delivered / Math.max(1, d.agreed)) * 100} size="sm" tone={d.delivered >= d.agreed ? "green" : "brand"} />
                    </li>
                  ))}
                </ul>
              </Card>
              <Card className="p-5">
                <SectionTitle>Task status</SectionTitle>
                <ul className="space-y-2">
                  {TASK_STATUSES.filter((s) => p.taskCounts[s] > 0).map((s) => (
                    <li key={s} className="flex items-center justify-between">
                      <StatusBadge status={s} />
                      <span className="font-black tabular-nums">{p.taskCounts[s]}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>
        )}

        {tab === "tasks" && (
          <div className="space-y-6">
            {TASK_STATUSES.map((s) => {
              const group = topLevel.filter((t) => t.status === s);
              if (!group.length) return null;
              return (
                <section key={s}>
                  <div className="mb-3 flex items-center gap-2">
                    <StatusBadge status={s} />
                    <span className="text-sm font-bold text-neutral-500">{group.length}</span>
                  </div>
                  <div className="cp-stagger grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {group.map((t) => (
                      <div key={t.id}>
                        <TaskCard t={t} compact />
                        {t.subtaskCounts.total > 0 && (
                          <p className="mt-1 pl-1 text-xs text-neutral-500">
                            {t.subtaskCounts.done}/{t.subtaskCounts.total} subtasks done
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {tab === "team" && (
          <div className="cp-stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {p.team.map((m) => {
              const mine = tasks.filter((t) => t.assigneeIds.includes(m.id));
              const active = mine.filter((t) => t.status !== "completed");
              return (
                <Card key={m.id} className="p-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={m.name} size={44} />
                    <div className="min-w-0">
                      <div className="truncate font-black text-black">
                        {m.name}
                        {m.id === p.managerId && <span className="ml-2 rounded bg-black px-1.5 py-0.5 text-[10px] font-black text-[#fff000]">PM</span>}
                      </div>
                      <div className="truncate text-sm text-neutral-600">{m.designation}</div>
                    </div>
                  </div>
                  <div className="mt-3 text-xs font-bold uppercase tracking-wider text-neutral-500">
                    {active.length} active · {mine.length - active.length} done
                  </div>
                  <ul className="mt-2 space-y-1">
                    {active.slice(0, 3).map((t) => (
                      <li key={t.id}>
                        <NextLink href={`/client-portal/tasks/${t.id}`} className="flex items-center justify-between gap-2 text-sm hover:underline">
                          <span className="truncate">{t.title}</span>
                          <StatusBadge status={t.status} />
                        </NextLink>
                      </li>
                    ))}
                    {active.length === 0 && <li className="text-sm text-neutral-500">No open tasks on this project.</li>}
                  </ul>
                </Card>
              );
            })}
          </div>
        )}

        {tab === "activity" && (
          <Card className="p-5">
            <ActivityList items={activity} showProject={false} />
          </Card>
        )}

        {tab === "documents" && <DocumentTable docs={documents} showProject={false} />}
      </div>
    </div>
  );
}

function BackLink() {
  return (
    <NextLink href="/client-portal/projects" className="inline-flex items-center gap-1.5 text-sm font-bold text-neutral-600 hover:text-black">
      <FiArrowLeft /> All projects
    </NextLink>
  );
}

function Fact({ icon, label, value, note, danger }: { icon: React.ReactNode; label: string; value: string; note?: string; danger?: boolean }) {
  return (
    <div className="border-black/10 p-4 [&:not(:last-child)]:border-r">
      <dt className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-500">
        {icon} {label}
      </dt>
      <dd className="mt-1 truncate font-black text-black">{value}</dd>
      {note && <dd className={`truncate text-xs ${danger ? "font-bold text-red-600" : "text-neutral-500"}`}>{note}</dd>}
    </div>
  );
}
