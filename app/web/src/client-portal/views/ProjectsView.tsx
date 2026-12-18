"use client";

import { useMemo, useState } from "react";
import { FiFolder, FiSearch } from "react-icons/fi";
import { ErrorState, ProjectCard } from "../components/domain";
import { EmptyState, PageHeader, Segmented, Skeleton } from "../components/ui";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { portalApi } from "../services/portalApi";
import type { ProjectHealth } from "../types";

type Filter = "all" | ProjectHealth;

export default function ProjectsView() {
  const { data, error, loading, reload } = usePortalQuery((ctx) => portalApi.listProjects(ctx));
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: data?.length ?? 0 };
    data?.forEach((p) => (c[p.health] = (c[p.health] ?? 0) + 1));
    return c;
  }, [data]);

  const shown = useMemo(
    () =>
      (data ?? [])
        .filter((p) => filter === "all" || p.health === filter)
        .filter((p) => !q.trim() || `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q.trim().toLowerCase())),
    [data, filter, q],
  );

  const options = (["all", "active", "delayed", "planning", "on_hold", "completed"] as Filter[])
    .filter((f) => f === "all" || counts[f])
    .map((f) => ({
      value: f,
      label: (
        <>
          {f === "all" ? "All" : f === "on_hold" ? "On hold" : f[0]!.toUpperCase() + f.slice(1)}
          <span className="text-[11px] opacity-70">{counts[f] ?? 0}</span>
        </>
      ),
    }));

  return (
    <div>
      <PageHeader title="My Projects" subtitle="Every engagement Cocoma is running for you, with live progress." />

      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="cp-scroll-thin -mx-1 overflow-x-auto px-1 pb-1">
          <Segmented label="Filter projects" value={filter} onChange={setFilter} options={options} />
        </div>
        <label className="relative block md:w-72">
          <span className="sr-only">Search projects</span>
          <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects" className="cp-input pl-10" />
        </label>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-72" />
          ))}
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : shown.length === 0 ? (
        <EmptyState icon={<FiFolder />} title="No projects match">
          Try another filter or search term.
        </EmptyState>
      ) : (
        <div key={filter + q} className="cp-stagger grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((p) => (
            <ProjectCard key={p.id} p={p} />
          ))}
        </div>
      )}
    </div>
  );
}
