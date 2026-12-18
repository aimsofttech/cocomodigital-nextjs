"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { FiArrowLeft, FiLoader, FiMessageSquare, FiPlus, FiSend } from "react-icons/fi";
import { usePortalAuth } from "../auth/PortalAuthProvider";
import { ErrorState } from "../components/domain";
import { Avatar, Badge, EmptyState, Modal, PageHeader, Skeleton } from "../components/ui";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { formatDateTime, timeAgo } from "../lib/dates";
import { portalApi, type ThreadView } from "../services/portalApi";

/**
 * General conversations with the account team (not tied to one task).
 * Maps to NorthStar's Channel/Message model; a real build would give each
 * client a channel the account team is a member of.
 */
export default function MessagesView() {
  const { ctx } = usePortalAuth();
  const { data, error, loading, reload } = usePortalQuery((c) => portalApi.listThreads(c));
  const { data: projects } = usePortalQuery((c) => portalApi.listProjects(c));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);

  const active = data?.find((t) => t.id === activeId) ?? null;

  // Desktop: open the newest conversation by default.
  useEffect(() => {
    if (!activeId && data?.length && window.matchMedia("(min-width: 1024px)").matches) setActiveId(data[0]!.id);
  }, [data, activeId]);

  // Opening a conversation marks it read.
  useEffect(() => {
    if (ctx && active && active.unread > 0) portalApi.markThreadSeen(ctx, active.id);
  }, [ctx, active]);

  return (
    <div>
      <PageHeader
        title="Messages"
        subtitle="General questions for your account team. For feedback on a specific piece of work, comment on the task itself."
        actions={
          <button type="button" className="cp-btn cp-btn-primary" onClick={() => setComposeOpen(true)}>
            <FiPlus /> New conversation
          </button>
        }
      />

      {loading ? (
        <Skeleton className="h-[520px]" />
      ) : error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : !data?.length ? (
        <EmptyState icon={<FiMessageSquare />} title="No conversations yet">
          Start one and your account manager will reply here.
        </EmptyState>
      ) : (
        <div className="cp-card grid grid-cols-1 h-[calc(100vh-220px)] min-h-[480px] overflow-hidden lg:grid-cols-[340px_1fr]">
          {/* List */}
          <ul className={`cp-scroll-thin overflow-y-auto border-black lg:border-r-2 ${active ? "hidden lg:block" : ""}`}>
            {data.map((t) => {
              const last = t.messagesView[t.messagesView.length - 1];
              const on = t.id === activeId;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setActiveId(t.id)}
                    className={`flex w-full gap-3 border-b border-neutral-100 px-4 py-3.5 text-left transition ${on ? "bg-[#fff9a8]" : "hover:bg-neutral-50"}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className={`truncate text-sm ${t.unread ? "font-black" : "font-bold"} text-black`}>{t.subject}</span>
                        <span className="shrink-0 text-[11px] text-neutral-400">{timeAgo(t.lastMessageAt)}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-neutral-500">
                        {last?.mine ? "You: " : `${last?.authorName.split(" ")[0]}: `}
                        {last?.body}
                      </span>
                      <span className="mt-1.5 flex items-center gap-2">
                        <ThreadStatus t={t} />
                        {t.projectName && <span className="truncate text-[11px] text-neutral-400">{t.projectName}</span>}
                      </span>
                    </span>
                    {t.unread > 0 && <span className="cp-unread-dot mt-1 h-5 min-w-[20px] rounded-full bg-red-500 px-1 text-center text-[11px] font-black leading-5 text-white">{t.unread}</span>}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Conversation */}
          {active ? <Conversation key={active.id} t={active} onBack={() => setActiveId(null)} /> : (
            <div className="hidden items-center justify-center text-sm text-neutral-500 lg:flex">Select a conversation</div>
          )}
        </div>
      )}

      <NewConversation
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        projects={(projects ?? []).filter((p) => p.status !== "completed").map((p) => [p.id, p.name])}
        onCreated={(id) => {
          setComposeOpen(false);
          setActiveId(id);
        }}
      />
    </div>
  );
}

function ThreadStatus({ t }: { t: ThreadView }) {
  if (t.status === "closed") return <Badge tone="slate">Closed</Badge>;
  if (t.status === "answered") return <Badge tone="green">Answered</Badge>;
  return <Badge tone="yellow">Awaiting reply</Badge>;
}

function Conversation({ t, onBack }: { t: ThreadView; onBack: () => void }) {
  const { ctx } = usePortalAuth();
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [t.messagesView.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!ctx || !body.trim()) return;
    setSending(true);
    setError(null);
    try {
      await portalApi.postThreadMessage(ctx, t.id, body);
      setBody("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="cp-fade flex min-h-0 flex-col" aria-label={t.subject}>
      <header className="flex items-center gap-3 border-b-2 border-black px-4 py-3">
        <button type="button" onClick={onBack} className="rounded-lg border-2 border-black p-1.5 lg:hidden" aria-label="Back to conversations">
          <FiArrowLeft />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-black text-black">{t.subject}</h2>
          <p className="truncate text-xs text-neutral-500">{t.projectName ?? "General"}</p>
        </div>
        <ThreadStatus t={t} />
      </header>
      <ol className="cp-scroll-thin flex-1 space-y-4 overflow-y-auto bg-neutral-50 px-4 py-5">
        {t.messagesView.map((m) => (
          <li key={m.id} className={`cp-rise flex gap-2.5 ${m.mine ? "flex-row-reverse" : ""}`}>
            <Avatar name={m.authorName} size={32} />
            <div className={`flex max-w-[80%] flex-col ${m.mine ? "items-end" : ""}`}>
              <div className="mb-1 text-xs">
                <strong className="text-black">{m.mine ? "You" : m.authorName}</strong>{" "}
                <span className="text-neutral-400">
                  · {m.authorRole} · <time title={formatDateTime(m.at)}>{timeAgo(m.at)}</time>
                </span>
              </div>
              <div className={`whitespace-pre-wrap break-words rounded-2xl border-2 border-black px-3.5 py-2 text-sm ${m.mine ? "rounded-tr-sm bg-[#fff000]" : "rounded-tl-sm bg-white"}`}>{m.body}</div>
            </div>
          </li>
        ))}
        <div ref={endRef} />
      </ol>
      <form onSubmit={send} className="flex items-end gap-2 border-t-2 border-black bg-white p-3">
        <label htmlFor="cp-msg" className="sr-only">
          Message
        </label>
        <textarea
          id="cp-msg"
          rows={1}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              (e.currentTarget.form as HTMLFormElement).requestSubmit();
            }
          }}
          placeholder="Write a message… (Enter to send, Shift+Enter for a new line)"
          className="cp-input max-h-32 min-h-[44px] flex-1 resize-none"
        />
        <button type="submit" disabled={sending || !body.trim()} className="cp-btn cp-btn-primary h-11 px-4" aria-label="Send">
          {sending ? <FiLoader className="animate-spin" /> : <FiSend />}
        </button>
      </form>
      {error && <p className="px-4 pb-2 text-xs font-bold text-red-600">{error}</p>}
    </section>
  );
}

function NewConversation({
  open,
  onClose,
  projects,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  projects: [string, string][];
  onCreated: (id: string) => void;
}) {
  const { ctx } = usePortalAuth();
  const [subject, setSubject] = useState("");
  const [projectId, setProjectId] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ctx) return;
    if (!subject.trim() || !body.trim()) {
      setError("Add a subject and a message.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const t = await portalApi.createThread(ctx, subject, projectId || null, body);
      setSubject("");
      setBody("");
      setProjectId("");
      onCreated(t.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start the conversation.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="New conversation">
      <form onSubmit={submit} className="space-y-4 p-5" noValidate>
        <div>
          <label htmlFor="nc-subject" className="mb-1 block text-sm font-bold">
            Subject
          </label>
          <input id="nc-subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="cp-input" maxLength={120} placeholder="What's it about?" />
        </div>
        <div>
          <label htmlFor="nc-project" className="mb-1 block text-sm font-bold">
            Project <span className="font-normal text-neutral-500">(optional)</span>
          </label>
          <select id="nc-project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="cp-input">
            <option value="">General — not about one project</option>
            {projects.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="nc-body" className="mb-1 block text-sm font-bold">
            Message
          </label>
          <textarea id="nc-body" rows={5} value={body} onChange={(e) => setBody(e.target.value)} className="cp-input resize-y" />
        </div>
        {error && (
          <p role="alert" className="text-sm font-bold text-red-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="cp-btn cp-btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="cp-btn cp-btn-primary">
            {busy ? <FiLoader className="animate-spin" /> : <FiSend />} Send
          </button>
        </div>
      </form>
    </Modal>
  );
}
