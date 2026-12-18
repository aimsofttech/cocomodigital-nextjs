"use client";

/**
 * Session context for the Client Portal.
 *
 * Holds who is signed in and which brand they are looking at. A contact with
 * several brands (NorthStar ClientContact.clientIds) switches between them;
 * every service call is scoped to the active one.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { clientsFor, type PortalContext } from "../services/portalApi";
import { emitChange } from "../services/store";
import type { PortalClient, PortalUser } from "../types";
import { authenticate, restore, type PortalSession } from "./mockAuth";

const STORAGE_KEY = "cocoma_client_portal_session";

type Status = "loading" | "authenticated" | "anonymous";

interface AuthValue {
  status: Status;
  user: PortalUser | null;
  clients: PortalClient[];
  activeClient: PortalClient | null;
  /** Pass to every portalApi call. Null when signed out. */
  ctx: PortalContext | null;
  login(email: string, password: string, remember: boolean): Promise<void>;
  logout(): void;
  switchClient(clientId: string): void;
  setUser(user: PortalUser): void;
}

const AuthContext = createContext<AuthValue | null>(null);

function persist(session: PortalSession | null, remember = true) {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!session) return;
    const store = remember ? window.localStorage : window.sessionStorage;
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({
        contactId: session.user.id,
        activeClientId: session.activeClientId,
        expiresAt: session.expiresAt,
        token: session.token,
      }),
    );
  } catch {
    /* storage blocked: session lasts for this page only */
  }
}

function readStored() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) ?? window.sessionStorage.getItem(STORAGE_KEY);
    return raw ? { data: JSON.parse(raw), remember: !!window.localStorage.getItem(STORAGE_KEY) } : null;
  } catch {
    return null;
  }
}

export function PortalAuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [session, setSession] = useState<PortalSession | null>(null);
  const [remember, setRemember] = useState(true);

  // Read storage after mount so server and first client render agree.
  useEffect(() => {
    const stored = readStored();
    const restored = stored ? restore(stored.data) : null;
    if (stored && !restored) persist(null);
    setSession(restored);
    setRemember(stored?.remember ?? true);
    setStatus(restored ? "authenticated" : "anonymous");
  }, []);

  // Sign out when the session expires while the tab is open.
  useEffect(() => {
    if (!session) return;
    const ms = session.expiresAt - Date.now();
    const id = window.setTimeout(() => {
      persist(null);
      setSession(null);
      setStatus("anonymous");
    }, Math.max(0, Math.min(ms, 2 ** 31 - 1)));
    return () => window.clearTimeout(id);
  }, [session]);

  const login = useCallback(async (email: string, password: string, rememberMe: boolean) => {
    const s = await authenticate(email, password);
    persist(s, rememberMe);
    setRemember(rememberMe);
    setSession(s);
    setStatus("authenticated");
  }, []);

  const logout = useCallback(() => {
    persist(null);
    setSession(null);
    setStatus("anonymous");
  }, []);

  const switchClient = useCallback(
    (clientId: string) => {
      setSession((s) => {
        if (!s || !s.user.clientIds.includes(clientId)) return s;
        const next = { ...s, activeClientId: clientId };
        persist(next, remember);
        return next;
      });
      emitChange();
    },
    [remember],
  );

  const setUser = useCallback((user: PortalUser) => {
    setSession((s) => (s ? { ...s, user } : s));
  }, []);

  const value = useMemo<AuthValue>(() => {
    const clients = session ? clientsFor(session.user.clientIds) : [];
    return {
      status,
      user: session?.user ?? null,
      clients,
      activeClient: clients.find((c) => c.id === session?.activeClientId) ?? null,
      ctx: session ? { contactId: session.user.id, clientId: session.activeClientId } : null,
      login,
      logout,
      switchClient,
      setUser,
    };
  }, [status, session, login, logout, switchClient, setUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function usePortalAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error("usePortalAuth must be used inside <PortalAuthProvider>");
  return v;
}
