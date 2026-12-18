"use client";

/**
 * Task-specific discussion.
 *
 * Mirrors NorthStar `Comment`: chronological, one level of replies, client vs
 * team authors. Posting goes through portalApi.addComment; every open screen
 * refreshes through the store's change event, which is where a WebSocket push
 * plugs in later.
 */

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { FiCornerDownRight, FiLoader, FiMessageCircle, FiSend, FiX } from "react-icons/fi";
import { usePortalAuth } from "../auth/PortalAuthProvider";
import { formatDateTime, timeAgo } from "../lib/dates";
import { portalApi } from "../services/portalApi";
import type { CommentThread, PublicComment } from "../types";
import { Avatar, EmptyState } from "./ui";

const MAX = 4000;

export default function Discussion({ taskId, threads }: { taskId: string; threads: CommentThread[] }) {
  const { ctx } = usePortalAuth();
  const [replyTo, setReplyTo] = useState<PublicComment | null>(null);
  const [justPosted, setJustPosted] = useState<string | null>(null);

  // Remember which comments were unread when the task opened, so the "New"
  // markers stay visible after the task is marked seen.
  const [unreadAtOpen] = useState(() => new Set(threads.flatMap((t) => [t.root, ...t.replies]).filter((c) => c.unread).map((c) => c.id)));

  useEffect(() => {
    if (!ctx) return;
    const id = window.setTimeout(() => portalApi.markTaskSeen(ctx, taskId), 1200);
    return () => window.clearTimeout(id);
  }, [ctx, taskId]);

  useEffect(() => {
    if (!justPosted) return;
    document.getElementById(`cm-${justPosted}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [justPosted, threads]);

  const all = threads.flatMap((t) => [t.root, ...t.replies]);
  const latest = all.reduce<PublicComment | null>((a, c) => (!a || c.createdAt > a.createdAt ? c : a), null);

  return (
    <section aria-labelledby="discussion-title">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="discussion-title" className="flex items-center gap-2 text-lg font-black text-black">
          <FiMessageCircle /> Discussion <span className="text-sm font-bold text-neutral-500">{all.length}</span>
        </h2>
        {latest && (
          <span className="text-xs text-neutral-500">
            Latest: <strong className="text-black">{latest.authorName}</strong>, {timeAgo(latest.createdAt)}
          </span>
        )}
      </div>

      {threads.length === 0 ? (
        <EmptyState icon={<FiMessageCircle />} title="No comments yet">
          Ask a question or share feedback. The team assigned to this task is notified.
        </EmptyState>
      ) : (
        <ol className="space-y-5">
          {threads.map((t) => (
            <li key={t.root.id} className="space-y-3">
              <Bubble c={t.root} isNew={unreadAtOpen.has(t.root.id)} fresh={justPosted === t.root.id} onReply={() => setReplyTo(t.root)} />
              {t.replies.length > 0 && (
                <ol className="ml-5 space-y-3 border-l-2 border-dashed border-neutral-300 pl-4 sm:ml-12">
                  {t.replies.map((r) => (
                    <li key={r.id}>
                      <Bubble c={r} isNew={unreadAtOpen.has(r.id)} fresh={justPosted === r.id} onReply={() => setReplyTo(t.root)} small />
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ol>
      )}

      <Composer
        taskId={taskId}
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
        onPosted={(id) => {
          setReplyTo(null);
          setJustPosted(id);
        }}
      />
    </section>
  );
}

function Bubble({ c, isNew, fresh, onReply, small }: { c: PublicComment; isNew: boolean; fresh: boolean; onReply: () => void; small?: boolean }) {
  const client = c.authorKind === "client";
  return (
    <article id={`cm-${c.id}`} className={`flex gap-3 ${client ? "flex-row-reverse" : ""} ${fresh ? "cp-pop" : ""}`}>
      <Avatar name={c.authorName} size={small ? 30 : 38} />
      <div className={`min-w-0 max-w-[min(640px,85%)] ${client ? "items-end text-right" : ""} flex flex-col`}>
        <div className={`mb-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs ${client ? "justify-end" : ""}`}>
          <span className="font-black text-black">{c.mine ? "You" : c.authorName}</span>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${
              client ? "bg-neutral-200 text-neutral-700" : "bg-black text-[#fff000]"
            }`}
          >
            {client ? "Client" : "Cocoma"} · {c.authorRole}
          </span>
          <time dateTime={c.createdAt} title={formatDateTime(c.createdAt)} className="text-neutral-400">
            {timeAgo(c.createdAt)}
          </time>
          {isNew && <span className="cp-unread-dot rounded-full bg-red-500 px-1.5 text-[10px] font-black leading-4 text-white">New</span>}
        </div>
        <div
          className={`whitespace-pre-wrap break-words rounded-2xl border-2 border-black px-4 py-2.5 text-left text-sm leading-relaxed text-black ${
            client ? "rounded-tr-sm bg-[#fff000]" : "rounded-tl-sm bg-white"
          } ${isNew ? "shadow-[3px_3px_0_#ef4444]" : ""}`}
        >
          {c.body}
        </div>
        <button type="button" onClick={onReply} className={`mt-1 inline-flex items-center gap-1 text-xs font-bold text-neutral-500 hover:text-black ${client ? "self-end" : "self-start"}`}>
          <FiCornerDownRight /> Reply
        </button>
      </div>
    </article>
  );
}

function Composer({
  taskId,
  replyTo,
  onCancelReply,
  onPosted,
}: {
  taskId: string;
  replyTo: PublicComment | null;
  onCancelReply: () => void;
  onPosted: (id: string) => void;
}) {
  const { ctx, user } = usePortalAuth();
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  useEffect(() => {
    if (replyTo) ref.current?.focus();
  }, [replyTo]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!ctx || sending) return;
    if (!body.trim()) {
      setError("Write a comment first.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const c = await portalApi.addComment(ctx, taskId, body, replyTo?.id ?? null);
      setBody("");
      onPosted(c.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send. Try again.");
    } finally {
      setSending(false);
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
  }

  return (
    <form onSubmit={submit} className="mt-6 rounded-xl border-2 border-black bg-white p-3 shadow-[4px_4px_0_#fff000]">
      {replyTo && (
        <div className="cp-fade mb-2 flex items-center justify-between gap-2 rounded-lg bg-neutral-100 px-3 py-1.5 text-xs">
          <span className="truncate">
            Replying to <strong>{replyTo.mine ? "your comment" : replyTo.authorName}</strong>: “{replyTo.body.slice(0, 70)}
            {replyTo.body.length > 70 ? "…" : ""}”
          </span>
          <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="rounded p-1 hover:bg-white">
            <FiX />
          </button>
        </div>
      )}
      <div className="flex gap-3">
        {user && <Avatar name={user.name} size={34} className="hidden sm:inline-flex" />}
        <div className="flex-1">
          <label htmlFor={id} className="sr-only">
            Add a comment
          </label>
          <textarea
            id={id}
            ref={ref}
            value={body}
            onChange={(e) => {
              setBody(e.target.value.slice(0, MAX));
              if (error) setError(null);
            }}
            onKeyDown={onKey}
            rows={3}
            placeholder="Ask a question, share feedback or request a change…"
            className="w-full resize-y rounded-lg border-0 bg-transparent p-1 text-sm text-black outline-none placeholder:text-neutral-400"
            aria-invalid={!!error}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-2">
            <span className={`text-xs ${error ? "font-bold text-red-600" : "text-neutral-400"}`} role={error ? "alert" : undefined}>
              {error ?? `Ctrl + Enter to send · ${body.length}/${MAX}`}
            </span>
            <button type="submit" disabled={sending || !body.trim()} className="cp-btn cp-btn-primary px-4 py-2 text-sm">
              {sending ? <FiLoader className="animate-spin" /> : <FiSend />} {replyTo ? "Reply" : "Comment"}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
