"use client";

import { useMemo, useState } from "react";
import { FiDownload, FiEye, FiFile, FiFileText, FiFilm, FiImage, FiPackage, FiSearch } from "react-icons/fi";
import { ErrorState } from "../components/domain";
import { Badge, EmptyState, Modal, PageHeader, Segmented, Skeleton, type BadgeTone } from "../components/ui";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { formatBytes, formatDate, timeAgo } from "../lib/dates";
import { portalApi, type DocumentView } from "../services/portalApi";
import type { DocumentCategory } from "../types";

const CATEGORY: Record<DocumentCategory, { label: string; tone: BadgeTone }> = {
  brief: { label: "Brief", tone: "blue" },
  contract: { label: "Contract", tone: "slate" },
  report: { label: "Report", tone: "violet" },
  creative: { label: "Creative", tone: "yellow" },
  deliverable: { label: "Deliverable", tone: "green" },
};

function FileIcon({ mime }: { mime: string }) {
  const cls = "text-xl";
  if (mime.startsWith("video/")) return <FiFilm className={cls} />;
  if (mime.startsWith("image/")) return <FiImage className={cls} />;
  if (mime.includes("zip")) return <FiPackage className={cls} />;
  if (mime.includes("pdf") || mime.includes("word")) return <FiFileText className={cls} />;
  return <FiFile className={cls} />;
}

/** File list used here, on project pages and on task pages. */
export function DocumentTable({ docs, showProject = true, compact = false }: { docs: DocumentView[]; showProject?: boolean; compact?: boolean }) {
  const [preview, setPreview] = useState<DocumentView | null>(null);
  if (!docs.length) return <EmptyState icon={<FiFile />} title="No files shared yet" />;
  return (
    <>
      <ul className="cp-stagger space-y-2">
        {docs.map((d) => (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => setPreview(d)}
              className="flex w-full items-center gap-3 rounded-xl border-2 border-black bg-white p-3 text-left transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#fff000]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border-2 border-black bg-neutral-50">
                <FileIcon mime={d.mime} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-black">{d.name}</span>
                <span className="block truncate text-xs text-neutral-500">
                  {formatBytes(d.sizeBytes)} · v{d.version} · {d.uploaderName} · {timeAgo(d.uploadedAt)}
                  {!compact && showProject && ` · ${d.projectName}`}
                </span>
              </span>
              {!compact && (
                <span className="hidden sm:block">
                  <Badge tone={CATEGORY[d.category].tone} dot={false}>
                    {CATEGORY[d.category].label}
                  </Badge>
                </span>
              )}
              <FiEye className="shrink-0 text-neutral-400" aria-hidden />
            </button>
          </li>
        ))}
      </ul>

      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.name ?? ""}>
        {preview && (
          <div className="space-y-4 p-5">
            <div className="flex h-44 items-center justify-center rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50 text-neutral-400">
              <div className="text-center">
                <div className="flex justify-center text-4xl">
                  <FileIcon mime={preview.mime} />
                </div>
                <p className="mt-2 text-xs font-bold">Preview not available in the demo</p>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Meta label="Category">{CATEGORY[preview.category].label}</Meta>
              <Meta label="Version">v{preview.version}</Meta>
              <Meta label="Size">{formatBytes(preview.sizeBytes)}</Meta>
              <Meta label="Shared">{formatDate(preview.uploadedAt)}</Meta>
              <Meta label="Shared by">{preview.uploaderName}</Meta>
              <Meta label="Project">{preview.projectName}</Meta>
              {preview.taskTitle && <Meta label="Task">{preview.taskTitle}</Meta>}
            </dl>
            <button type="button" disabled className="cp-btn cp-btn-primary w-full" title="Dummy file — downloads are disabled in this demo">
              <FiDownload /> Download (disabled in demo)
            </button>
          </div>
        )}
      </Modal>
    </>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">{label}</dt>
      <dd className="font-bold text-black">{children}</dd>
    </div>
  );
}

export default function DocumentsView() {
  const { data, error, loading, reload } = usePortalQuery((ctx) => portalApi.listDocuments(ctx));
  const [cat, setCat] = useState<"all" | DocumentCategory>("all");
  const [q, setQ] = useState("");

  const shown = useMemo(
    () =>
      (data ?? [])
        .filter((d) => cat === "all" || d.category === cat)
        .filter((d) => !q.trim() || `${d.name} ${d.projectName}`.toLowerCase().includes(q.trim().toLowerCase())),
    [data, cat, q],
  );

  return (
    <div>
      <PageHeader title="Documents" subtitle="Briefs, contracts, reports and deliverables shared on your projects." />
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="cp-scroll-thin -mx-1 overflow-x-auto px-1 pb-1">
          <Segmented
            label="File type"
            value={cat}
            onChange={setCat}
            options={[{ value: "all" as const, label: "All" }, ...(Object.keys(CATEGORY) as DocumentCategory[]).map((c) => ({ value: c, label: CATEGORY[c].label }))]}
          />
        </div>
        <label className="relative block md:w-72">
          <span className="sr-only">Search files</span>
          <FiSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files" className="cp-input pl-10" />
        </label>
      </div>
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (
        <DocumentTable key={cat + q} docs={shown} />
      )}
    </div>
  );
}
