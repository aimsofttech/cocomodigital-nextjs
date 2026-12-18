"use client";

import NextLink from "next/link";
import { useMemo, useState } from "react";
import { FiSearch, FiStar, FiUsers } from "react-icons/fi";
import { ErrorState, StatusBadge } from "../components/domain";
import { Avatar, Card, EmptyState, Modal, PageHeader, Skeleton } from "../components/ui";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { portalApi, type TeamMemberView } from "../services/portalApi";

/**
 * Who works on the client's account. Shows only client-appropriate
 * information: name, designation, department, responsibilities and the
 * client's own tasks. No contact details, reporting lines or access levels
 * (the service never returns them).
 */
export default function TeamView() {
  const { data, error, loading, reload } = usePortalQuery((ctx) => portalApi.listTeam(ctx));
  const { data: projects } = usePortalQuery((ctx) => portalApi.listProjects(ctx));
  const [q, setQ] = useState("");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [open, setOpen] = useState<TeamMemberView | null>(null);

  const onProject = (m: TeamMemberView, id: string) => m.projects.some((p) => p.id === id);
  const shown = useMemo(
    () =>
      (data ?? []).filter(
        (m) =>
          (!projectId || onProject(m, projectId)) &&
          (!q.trim() || `${m.name} ${m.designation} ${m.department}`.toLowerCase().includes(q.trim().toLowerCase())),
      ),
    [data, q, projectId],
  );
  const selectedProject = projects?.find((p) => p.id === projectId);

  return (
    <div>
      <PageHeader
        title="Team Members"
        subtitle="The Cocoma people working on your account, what they're responsible for, and what they're on right now."
        actions={
          <label className="relative block w-full sm:w-64">
            <span className="sr-only">Search team</span>
            <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or role" className="cp-input pl-10" />
          </label>
        }
      />

      {projects && projects.length > 0 && (
        <div role="group" aria-label="Filter by project" className="cp-stagger mb-6 flex gap-3 overflow-x-auto pb-1">
          {[{ id: null as string | null, name: "All projects", count: data?.length }, ...projects.map((p) => ({ id: p.id as string | null, name: p.name, count: data?.filter((m) => onProject(m, p.id)).length }))].map((p) => {
            const active = projectId === p.id;
            return (
              <button
                key={p.id ?? "all"}
                type="button"
                aria-pressed={active}
                onClick={() => setProjectId(p.id)}
                className={`shrink-0 rounded-xl border-2 border-black px-4 py-2.5 text-left transition ${active ? "bg-[#fff000]" : "bg-white hover:bg-[#fff9a8]"}`}
              >
                <div className="max-w-[220px] truncate text-sm font-black text-black">{p.name}</div>
                <div className="flex items-center gap-1.5 text-xs text-neutral-600">
                  <FiUsers /> {p.count ?? "–"} people
                </div>
              </button>
            );
          })}
        </div>
      )}

      {selectedProject && (
        <p className="-mt-3 mb-5 text-sm text-neutral-600">
          Showing people on <strong className="text-black">{selectedProject.name}</strong>.{" "}
          <NextLink href={`/client-portal/projects/${selectedProject.id}`} className="font-bold text-black underline">
            Open project
          </NextLink>
        </p>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-56" />
          ))}
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : shown.length === 0 ? (
        <EmptyState icon={<FiUsers />} title={selectedProject && !q.trim() ? "No one is assigned to this project yet" : "No one matches that search"} />
      ) : (
        <div className="cp-stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((m) => {
            const current = m.tasks.filter((t) => t.status !== "completed" && (!projectId || t.projectId === projectId));
            return (
              <button key={m.id} type="button" onClick={() => setOpen(m)} className="text-left">
                <Card hover className="flex h-full flex-col p-5">
                  <div className="flex items-start gap-3">
                    <Avatar name={m.name} size={52} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-black text-black">{m.name}</span>
                        {m.isAccountLead && <FiStar className="shrink-0 fill-[#fff000] text-black" aria-label="Account lead" />}
                      </div>
                      <div className="truncate text-sm text-neutral-600">{m.designation}</div>
                      <div className="text-xs text-neutral-400">{m.department}</div>
                    </div>
                  </div>
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {m.responsibilities.slice(0, 3).map((r) => (
                      <li key={r} className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-bold text-neutral-700">
                        {r}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    <Mini label="Projects" value={m.projects.length} />
                    <Mini label="Active" value={m.activeTasks} />
                    <Mini label="Done" value={m.completedTasks} />
                  </div>
                  <div className="mt-4 border-t border-neutral-200 pt-3 text-xs">
                    {current[0] ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-neutral-600">
                          Now: <strong className="text-black">{current[0].title}</strong>
                        </span>
                        <StatusBadge status={current[0].status} />
                      </div>
                    ) : (
                      <span className="text-neutral-500">No open tasks right now.</span>
                    )}
                  </div>
                </Card>
              </button>
            );
          })}
        </div>
      )}

      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ""} side>
        {open && (
          <div className="space-y-6 p-5">
            <div className="flex items-center gap-4">
              <Avatar name={open.name} size={64} />
              <div>
                <div className="text-lg font-black">{open.name}</div>
                <div className="text-neutral-600">{open.designation}</div>
                <div className="text-sm text-neutral-400">{open.department}</div>
              </div>
            </div>
            <section>
              <h3 className="mb-2 text-sm font-black uppercase tracking-wider text-neutral-500">Responsibilities</h3>
              <ul className="list-inside space-y-1 text-sm">
                {open.responsibilities.map((r) => (
                  <li key={r} className="flex gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-black" /> {r}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3 className="mb-2 text-sm font-black uppercase tracking-wider text-neutral-500">On your projects</h3>
              <ul className="flex flex-wrap gap-2">
                {open.projects.map((p) => (
                  <li key={p.id}>
                    <NextLink href={`/client-portal/projects/${p.id}`} className="inline-block rounded-full border-2 border-black px-3 py-1 text-xs font-bold hover:bg-[#fff000]">
                      {p.name}
                    </NextLink>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3 className="mb-2 text-sm font-black uppercase tracking-wider text-neutral-500">Assigned tasks ({open.tasks.length})</h3>
              <ul className="divide-y divide-neutral-100 rounded-xl border-2 border-black">
                {open.tasks.map((t) => (
                  <li key={t.id}>
                    <NextLink href={`/client-portal/tasks/${t.id}`} className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-neutral-50">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold">{t.title}</span>
                        <span className="block truncate text-xs text-neutral-500">{t.projectName}</span>
                      </span>
                      <StatusBadge status={t.status} />
                    </NextLink>
                  </li>
                ))}
                {open.tasks.length === 0 && <li className="px-3 py-4 text-sm text-neutral-500">Oversees the account; no tasks assigned directly.</li>}
              </ul>
            </section>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-neutral-50 py-1.5">
      <div className="font-black tabular-nums">{value}</div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">{label}</div>
    </div>
  );
}
