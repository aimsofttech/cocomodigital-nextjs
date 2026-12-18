/**
 * Client-side mutable state for the mock portal.
 *
 * The seed data in mock/ is read-only. Everything the client changes —
 * comments, approvals, read receipts, support messages, profile edits — is
 * kept here, per signed-in contact, in localStorage, so it survives a reload
 * and different demo accounts don't see each other's changes.
 *
 * `subscribe` is the seam for real-time: today the mock API emits after each
 * write (and other tabs emit through the `storage` event); later a WebSocket /
 * Socket.IO handler (NorthStar already runs Socket.IO) calls `emitChange()`
 * when the server pushes a new comment, and every open screen refreshes.
 */

import type {
  Activity,
  ClientDecision,
  SupportMessage,
  SupportThread,
  TaskComment,
} from "../types";

export interface ProfileOverrides {
  name?: string;
  designation?: string;
  phone?: string;
  timeZone?: string;
}

export interface PortalState {
  comments: TaskComment[];
  threads: SupportThread[];
  threadMessages: Record<string, SupportMessage[]>;
  readNotifications: Record<string, string>;
  /** Last time the contact opened a task's discussion. Drives unread counts. */
  taskSeenAt: Record<string, string>;
  /** Last time the contact opened a support thread. */
  threadSeenAt: Record<string, string>;
  decisions: Record<string, { decision: ClientDecision; at: string }>;
  activities: Activity[];
  profile: ProfileOverrides;
}

const KEY_PREFIX = "cocoma_client_portal_state:";
const EVENT = "cocoma-client-portal-change";

const empty = (): PortalState => ({
  comments: [],
  threads: [],
  threadMessages: {},
  readNotifications: {},
  taskSeenAt: {},
  threadSeenAt: {},
  decisions: {},
  activities: [],
  profile: {},
});

const cache = new Map<string, PortalState>();

export function readState(contactId: string): PortalState {
  const hit = cache.get(contactId);
  if (hit) return hit;
  let state = empty();
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(KEY_PREFIX + contactId);
      if (raw) state = { ...empty(), ...(JSON.parse(raw) as Partial<PortalState>) };
    } catch {
      /* corrupt or blocked storage: start clean */
    }
  }
  cache.set(contactId, state);
  return state;
}

export function writeState(contactId: string, update: (s: PortalState) => PortalState): PortalState {
  const next = update(readState(contactId));
  cache.set(contactId, next);
  try {
    window.localStorage.setItem(KEY_PREFIX + contactId, JSON.stringify(next));
  } catch {
    /* storage full or blocked: the in-memory copy still works this session */
  }
  emitChange();
  return next;
}

/** Wipe one contact's local changes (used by "Reset demo data" on the profile page). */
export function resetState(contactId: string): void {
  cache.delete(contactId);
  try {
    window.localStorage.removeItem(KEY_PREFIX + contactId);
  } catch {
    /* nothing to clear */
  }
  emitChange();
}

export function emitChange(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EVENT));
}

/** Calls `fn` whenever portal data may have changed (this tab or another). */
export function subscribe(fn: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key && e.key.startsWith(KEY_PREFIX)) {
      cache.clear();
      fn();
    }
  };
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, fn);
    window.removeEventListener("storage", onStorage);
  };
}

let seq = 0;
export function newId(prefix: string): string {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}${seq.toString(36)}`;
}
