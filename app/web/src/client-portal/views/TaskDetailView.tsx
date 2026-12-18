"use client";

import NextLink from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import {
  FiAlertTriangle,
  FiArrowLeft,
  FiCalendar,
  FiCheck,
  FiClock,
  FiEdit2,
  FiFlag,
  FiFolder,
  FiLink,
  FiLoader,
  FiRefreshCw,
} from "react-icons/fi";
import { usePortalAuth } from "../auth/PortalAuthProvider";
import Discussion from "../components/Discussion";
import { ActivityList, DueText, ErrorState, PriorityBadge, StatusBadge } from "../components/domain";
import { Avatar, Card, Modal, PageSkeleton, ProgressBar, SectionTitle } from "../components/ui";
import { DocumentTable } from "./DocumentsView";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { formatDate, formatDateTime, timeAgo } from "../lib/dates";
import { TASK_STATUS_META } from "../lib/status";
import { portalApi } from "../services/portalApi";

export default function TaskDetailView() {
  const params = useParams<{ taskId: string }>();
  const taskId = params?.taskId ?? "";
  const { data, error, loading, reload } = usePortalQuery((ctx) => portalApi.getTask(ctx, taskId), [taskId]);

  if (loading) return <PageSkeleton />;
  if (error || !data)
    return (
      <div className="space-y-4">
        <Back />
        <ErrorState error={error ?? new Error("Not found")} onRetry={reload} />
      </div>
    );

  const { task: t, project, milestone, parent, subtasks, dependencies, threads, documents, activity } = data;

  return (
    <div className="space-y-6">
      <Back projectId={project.id} projectName={project.name} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          <Card className="p-5 sm:p-6">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span key={t.status} className="cp-pop">
                <StatusBadge status={t.status} />
              </span>
              <PriorityBadge priority={t.priority} />
              <DueText iso={t.dueAt} done={t.status === "completed"} />
            </div>
            {parent && (
              <NextLink href={`/client-portal/tasks/${parent.id}`} className="mb-1 inline-block text-xs font-bold text-neutral-500 hover:underline">
                Subtask of: {parent.title}
              </NextLink>
            )}
            <h1 className="text-2xl font-black tracking-tight text-black">{t.title}</h1>
            <p className="mt-2 whitespace-pre-wrap text-neutral-700">{t.description}</p>
            <p className="mt-3 text-xs text-neutral-500">{TASK_STATUS_META[t.status].hint}</p>

            {t.blockedReason && (t.status === "blocked" || t.status === "on_hold") && (
              <div className={`mt-4 flex items-start gap-2 rounded-lg border-2 px-3 py-2.5 text-sm ${t.status === "blocked" ? "border-red-300 bg-red-50 text-red-800" : "border-orange-300 bg-orange-50 text-orange-900"}`}>
                <FiAlertTriangle className="mt-0.5 shrink-0" />
                <span>
                  <strong>{t.status === "blocked" ? "Why it's blocked: " : "Why it's on hold: "}</strong>
                  {t.blockedReason}
                </span>
              </div>
            )}

            {t.progress !== null && (
              <div className="mt-5">
                <ProgressBar value={t.progress} label="Completion" showValue size="lg" tone={t.status === "completed" ? "green" : "brand"} />
              </div>
            )}
          </Card>

          {t.status === "client_feedback" && <ApprovalPanel taskId={t.id} />}
          {t.clientDecision !== "none" && t.status !== "client_feedback" && (
            <div className="cp-pop flex items-center gap-2 rounded-xl border-2 border-black bg-emerald-50 px-4 py-3 text-sm">
              <FiCheck className="shrink-0 text-emerald-600" />
              {t.clientDecision === "approved" ? "You approved this work." : "You requested changes. The team is reworking it."}
            </div>
          )}

          {subtasks.length > 0 && (
            <Card className="p-5">
              <SectionTitle>
                Subtasks · {subtasks.filter((s) => s.status === "completed").length}/{subtasks.length}
              </SectionTitle>
              <ul className="divide-y divide-neutral-100">
                {subtasks.map((s) => (
                  <li key={s.id}>
                    <NextLink href={`/client-portal/tasks/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 hover:underline">
                      <span className="font-bold text-black">{s.title}</span>
                      <span className="flex items-center gap-2">
                        <span className="text-xs text-neutral-500">{s.assignees.map((a) => a.name).join(", ")}</span>
                        <StatusBadge status={s.status} />
                      </span>
                    </NextLink>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="p-5 sm:p-6">
            <Discussion key={t.id} taskId={t.id} threads={threads} />
          </Card>
        </div>

        {/* Side facts */}
        <aside className="space-y-6">
          <Card className="p-5">
            <SectionTitle>Assigned to</SectionTitle>
            <ul className="space-y-3">
              {t.assignees.map((a) => (
                <li key={a.id} className="flex items-center gap-3">
                  <Avatar name={a.name} size={38} />
                  <div className="min-w-0">
                    <div className="truncate font-bold text-black">{a.name}</div>
                    <div className="truncate text-xs text-neutral-500">{a.designation}</div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-5">
            <SectionTitle>Details</SectionTitle>
            <dl className="space-y-3 text-sm">
              <Row icon={<FiFolder />} label="Project">
                <NextLink href={`/client-portal/projects/${project.id}`} className="font-bold underline">
                  {project.name}
                </NextLink>
              </Row>
              {milestone && <Row icon={<FiFlag />} label="Milestone">{milestone.title}</Row>}
              <Row icon={<FiCalendar />} label="Created">{formatDate(t.createdAt)}</Row>
              <Row icon={<FiCalendar />} label="Start date">{formatDate(t.startDate)}</Row>
              <Row icon={<FiClock />} label="Deadline">{formatDate(t.dueAt)}</Row>
              {t.completedAt && <Row icon={<FiCheck />} label="Completed">{formatDate(t.completedAt)}</Row>}
              <Row icon={<FiRefreshCw />} label="Last updated">
                <span title={formatDateTime(t.updatedAt)}>{timeAgo(t.updatedAt)}</span>
              </Row>
            </dl>
          </Card>

          {dependencies.length > 0 && (
            <Card className="p-5">
              <SectionTitle>Depends on</SectionTitle>
              <ul className="space-y-2">
                {dependencies.map((d) => (
                  <li key={d.id}>
                    <NextLink href={`/client-portal/tasks/${d.id}`} className="flex items-center justify-between gap-2 text-sm hover:underline">
                      <span className="flex min-w-0 items-center gap-1.5 truncate">
                        <FiLink className="shrink-0" /> {d.title}
                      </span>
                      <StatusBadge status={d.status} />
                    </NextLink>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {documents.length > 0 && (
            <div>
              <SectionTitle>Files</SectionTitle>
              <DocumentTable docs={documents} compact />
            </div>
          )}

          <Card className="p-5">
            <SectionTitle>History</SectionTitle>
            <ActivityList items={activity} showProject={false} />
          </Card>
        </aside>
      </div>
    </div>
  );
}

function ApprovalPanel({ taskId }: { taskId: string }) {
  const { ctx } = usePortalAuth();
  const [busy, setBusy] = useState<"approved" | "changes" | null>(null);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: "approved" | "changes") {
    if (!ctx) return;
    if (decision === "changes" && !note.trim()) {
      setError("Tell the team what to change.");
      return;
    }
    setBusy(decision);
    setError(null);
    try {
      await portalApi.decide(ctx, taskId, decision, decision === "changes" ? note : undefined);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="cp-pop rounded-xl border-2 border-black bg-[#fff000] p-5 shadow-[4px_4px_0_#111]">
      <h2 className="font-black text-black">Your feedback is needed</h2>
      <p className="mt-1 text-sm text-black/75">Review the latest version (see Files and the discussion), then approve it or tell the team what to change.</p>
      {error && !open && <p className="mt-2 text-sm font-bold text-red-700">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={() => decide("approved")} disabled={!!busy} className="cp-btn bg-black !text-[#fff000] shadow-none">
          {busy === "approved" ? <FiLoader className="animate-spin" /> : <FiCheck />} Approve
        </button>
        <button type="button" onClick={() => setOpen(true)} disabled={!!busy} className="cp-btn cp-btn-ghost">
          <FiEdit2 /> Request changes
        </button>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Request changes">
        <div className="space-y-3 p-5">
          <label htmlFor="cp-changes" className="block text-sm font-bold">
            What should the team change?
          </label>
          <textarea
            id="cp-changes"
            rows={5}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setError(null);
            }}
            className="cp-input resize-y"
            placeholder="Be as specific as you can: timestamps, wording, colours…"
            aria-invalid={!!error}
          />
          {error && <p className="text-sm font-bold text-red-600">{error}</p>}
          <p className="text-xs text-neutral-500">Your note is added to the task discussion so the whole team sees it.</p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="cp-btn cp-btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="button" className="cp-btn cp-btn-primary" disabled={!!busy} onClick={() => decide("changes")}>
              {busy === "changes" && <FiLoader className="animate-spin" />} Send request
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function Row({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="flex shrink-0 items-center gap-1.5 text-neutral-500">
        {icon} {label}
      </dt>
      <dd className="min-w-0 text-right text-black">{children}</dd>
    </div>
  );
}

function Back({ projectId, projectName }: { projectId?: string; projectName?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-neutral-600">
      <NextLink href="/client-portal/tasks" className="inline-flex items-center gap-1.5 hover:text-black">
        <FiArrowLeft /> Tasks
      </NextLink>
      {projectId && (
        <>
          <span>/</span>
          <NextLink href={`/client-portal/projects/${projectId}`} className="truncate hover:text-black">
            {projectName}
          </NextLink>
        </>
      )}
    </div>
  );
}
