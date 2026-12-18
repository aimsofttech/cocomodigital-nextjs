"use client";

import NextLink from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { FiCheckSquare, FiColumns, FiList, FiMessageCircle, FiSearch, FiX } from "react-icons/fi";
import { DueText, ErrorState, PriorityBadge, StatusBadge, TaskCard } from "../components/domain";
import { AvatarStack, EmptyState, PageHeader, Segmented, Skeleton } from "../components/ui";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { formatShort, timeAgo } from "../lib/dates";
import { PRIORITY_META, TASK_STATUS_META, TASK_STATUSES } from "../lib/status";
import { portalApi, type TaskView } from "../services/portalApi";
import type { Priority, TaskStatus } from "../types";

type View = "board" | "list";
type SortKey = "due" | "priority" | "updated" | "title";

export default function TasksView() {
  const { data, error, loading, reload } = usePortalQuery((ctx) => portalApi.listTasks(ctx));
  const router = useRouter();
  const pathname = usePathname() ?? "/client-portal/tasks";
  const search = useSearchParams();

  // Filters live in the URL so dashboard links ("Need your feedback") deep-link.
  const status = (search?.get("status") as TaskStatus | null) ?? null;
  const project = search?.get("project") ?? "";
  const priority = (search?.get("priority") as Priority | null) ?? null;
  const assignee = search?.get("assignee") ?? "";
  const [view, setView] = useState<View>("board");
  const [q, setQ] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>("due");

  function setParam(key: string, value: string | null) {
    const p = new URLSearchParams(search?.toString() ?? "");
    if (value) p.set(key, value);
    else p.delete(key);
    const s = p.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }

  const projects = useMemo(() => {
    const m = new Map<string, string>();
    data?.forEach((t) => m.set(t.projectId, t.projectName));
    return [...m.entries()];
  }, [data]);

  const people = useMemo(() => {
    const m = new Map<string, string>();
    data?.forEach((t) => t.assignees.forEach((a) => m.set(a.id, a.name)));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? []).filter(
      (t) =>
        (!status || t.status === status) &&
        (!project || t.projectId === project) &&
        (!priority || t.priority === priority) &&
        (!assignee || t.assigneeIds.includes(assignee)) &&
        (!unreadOnly || t.unreadComments > 0) &&
        (!needle || `${t.title} ${t.description} ${t.assignees.map((a) => a.name).join(" ")}`.toLowerCase().includes(needle)),
    );
  }, [data, status, project, priority, assignee, unreadOnly, q]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    list.sort((a, b) => {
      switch (sort) {
        case "priority":
          return PRIORITY_META[b.priority].rank - PRIORITY_META[a.priority].rank;
        case "updated":
          return b.updatedAt.localeCompare(a.updatedAt);
        case "title":
          return a.title.localeCompare(b.title);
        default:
          return (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999");
      }
    });
    return list;
  }, [filtered, sort]);

  const anyFilter = !!(status || project || priority || assignee || unreadOnly || q);

  return (
    <div>
      <PageHeader
        title="Tasks"
        subtitle="Every task the team is working on for you, who owns it, and where it stands."
        actions={
          <Segmented
            label="Layout"
            value={view}
            onChange={setView}
            options={[
              { value: "board", label: <><FiColumns /> Board</> },
              { value: "list", label: <><FiList /> List</> },
            ]}
          />
        }
      />

      {/* Filters */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_repeat(4,1fr)_auto]">
        <label className="relative block">
          <span className="sr-only">Search tasks</span>
          <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks or people" className="cp-input pl-10" />
        </label>
        <Select label="Project" value={project} onChange={(v) => setParam("project", v)} options={projects} all="All projects" />
        <Select
          label="Status"
          value={status ?? ""}
          onChange={(v) => setParam("status", v)}
          options={TASK_STATUSES.map((s) => [s, TASK_STATUS_META[s].label])}
          all="All statuses"
        />
        <Select
          label="Priority"
          value={priority ?? ""}
          onChange={(v) => setParam("priority", v)}
          options={(Object.keys(PRIORITY_META) as Priority[]).map((p) => [p, PRIORITY_META[p].label])}
          all="All priorities"
        />
        <Select label="Assignee" value={assignee} onChange={(v) => setParam("assignee", v)} options={people} all="Everyone" />
        <button
          type="button"
          onClick={() => setUnreadOnly((u) => !u)}
          aria-pressed={unreadOnly}
          className={`cp-btn text-sm ${unreadOnly ? "cp-btn-primary" : "cp-btn-ghost"}`}
        >
          <FiMessageCircle /> Unread
        </button>
      </div>

      {anyFilter && (
        <div className="mb-4 flex items-center gap-3 text-sm">
          <span className="text-neutral-600">
            Showing <strong className="text-black">{filtered.length}</strong> of {data?.length ?? 0} tasks
          </span>
          <button
            type="button"
            className="inline-flex items-center gap-1 font-bold underline"
            onClick={() => {
              setQ("");
              setUnreadOnly(false);
              router.replace(pathname, { scroll: false });
            }}
          >
            <FiX /> Clear filters
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-96" />
          ))}
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : filtered.length === 0 ? (
        <EmptyState icon={<FiCheckSquare />} title="No tasks match these filters" />
      ) : view === "board" ? (
        <Board tasks={sorted} only={status} />
      ) : (
        <ListTable tasks={sorted} sort={sort} onSort={setSort} />
      )}
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
  all,
}: {
  label: string;
  value: string;
  onChange: (v: string | null) => void;
  options: [string, string][];
  all: string;
}) {
  return (
    <label className="block">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value || null)} className="cp-input cursor-pointer appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22black%22 stroke-width=%223%22><path d=%22M6 9l6 6 6-6%22/></svg>')] bg-[length:12px] bg-[right_0.9rem_center] bg-no-repeat pr-9">
        <option value="">{all}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function Board({ tasks, only }: { tasks: TaskView[]; only: TaskStatus | null }) {
  const columns = only ? [only] : TASK_STATUSES;
  return (
    <div className="cp-scroll-thin -mx-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6">
      <div className="flex gap-4" style={{ minWidth: only ? undefined : columns.length * 280 }}>
        {columns.map((s) => {
          const col = tasks.filter((t) => t.status === s);
          const m = TASK_STATUS_META[s];
          return (
            <section key={s} aria-label={m.label} className={`flex flex-col rounded-xl border-2 border-black/10 bg-neutral-100/80 p-3 ${only ? "w-full" : "w-[280px] shrink-0"}`}>
              <header className="mb-3 flex items-center justify-between gap-2 px-1">
                <StatusBadge status={s} />
                <span className="rounded-full bg-white px-2 text-xs font-black tabular-nums">{col.length}</span>
              </header>
              <div className={`cp-stagger flex-1 space-y-3 ${only ? "grid gap-3 space-y-0 sm:grid-cols-2 xl:grid-cols-3" : ""}`}>
                {col.map((t) => (
                  <TaskCard key={t.id} t={t} />
                ))}
                {col.length === 0 && <p className="rounded-lg border-2 border-dashed border-neutral-300 py-6 text-center text-xs text-neutral-500">Nothing here</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function ListTable({ tasks, sort, onSort }: { tasks: TaskView[]; sort: SortKey; onSort: (s: SortKey) => void }) {
  const th = (key: SortKey | null, label: string, cls = "") => (
    <th scope="col" className={`px-3 py-3 text-left text-[11px] font-black uppercase tracking-wider text-neutral-600 ${cls}`} aria-sort={key && sort === key ? "ascending" : undefined}>
      {key ? (
        <button type="button" onClick={() => onSort(key)} className={`uppercase ${sort === key ? "text-black underline" : ""}`}>
          {label}
        </button>
      ) : (
        label
      )}
    </th>
  );
  return (
    <div className="cp-card overflow-hidden">
      <div className="cp-scroll-thin overflow-x-auto">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="border-b-2 border-black bg-neutral-50">
            <tr>
              {th("title", "Task", "pl-5")}
              {th(null, "Status")}
              {th("priority", "Priority")}
              {th(null, "Assigned to")}
              {th(null, "Start")}
              {th("due", "Deadline")}
              {th(null, "Progress")}
              {th("updated", "Updated", "pr-5")}
            </tr>
          </thead>
          <tbody className="cp-stagger divide-y divide-neutral-100">
            {tasks.map((t) => (
              <tr key={t.id} className="group transition hover:bg-[#fffde0]">
                <td className="max-w-[300px] py-3 pl-5 pr-3">
                  <NextLink href={`/client-portal/tasks/${t.id}`} className="block font-bold text-black group-hover:underline">
                    {t.parentTaskId && <span className="mr-1 text-neutral-400">↳</span>}
                    {t.title}
                    {t.unreadComments > 0 && <span className="ml-2 rounded-full bg-red-500 px-1.5 text-[10px] font-black text-white">{t.unreadComments} new</span>}
                  </NextLink>
                  <span className="block truncate text-xs text-neutral-500">{t.projectName}</span>
                </td>
                <td className="px-3 py-3"><StatusBadge status={t.status} /></td>
                <td className="px-3 py-3"><PriorityBadge priority={t.priority} /></td>
                <td className="px-3 py-3">
                  <div className="flex items-center gap-2">
                    <AvatarStack names={t.assignees.map((a) => a.name)} max={3} size={24} />
                    <span className="max-w-[120px] truncate text-xs text-neutral-600">{t.assignees.map((a) => a.name.split(" ")[0]).join(", ")}</span>
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-3 text-neutral-600">{formatShort(t.startDate)}</td>
                <td className="whitespace-nowrap px-3 py-3">
                  <div className="text-neutral-800">{formatShort(t.dueAt)}</div>
                  <DueText iso={t.dueAt} done={t.status === "completed"} />
                </td>
                <td className="w-32 px-3 py-3">
                  {t.progress === null ? (
                    <span className="text-xs text-neutral-400">—</span>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="cp-progress h-1.5 flex-1">
                        <div className="cp-progress-fill bg-black" style={{ width: `${t.progress}%` }} />
                      </div>
                      <span className="text-xs font-bold tabular-nums">{t.progress}%</span>
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap py-3 pl-3 pr-5 text-xs text-neutral-500">{timeAgo(t.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
