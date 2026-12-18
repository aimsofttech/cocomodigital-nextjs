"use client";

/**
 * The signed-in frame: sidebar, top bar, mobile drawer and bottom tab bar.
 * Redirects to the login screen when there is no session.
 */

import NextLink from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  FiBell,
  FiCalendar,
  FiCheckSquare,
  FiChevronDown,
  FiFileText,
  FiFlag,
  FiFolder,
  FiGrid,
  FiLogOut,
  FiMenu,
  FiMessageSquare,
  FiUser,
  FiUsers,
  FiX,
} from "react-icons/fi";
import { usePortalAuth } from "../auth/PortalAuthProvider";
import { usePortalQuery } from "../hooks/usePortalQuery";
import { timeAgo } from "../lib/dates";
import { portalApi } from "../services/portalApi";
import { Avatar, PageSkeleton } from "./ui";

type NavItem = { href: string; label: string; icon: ReactNode; badge?: "notifications" | "messages" | "comments"; total?: "team" };

const NAV: NavItem[] = [
  { href: "/client-portal", label: "Dashboard", icon: <FiGrid /> },
  { href: "/client-portal/projects", label: "My Projects", icon: <FiFolder /> },
  { href: "/client-portal/tasks", label: "Tasks", icon: <FiCheckSquare />, badge: "comments" },
  { href: "/client-portal/team", label: "Team Members", icon: <FiUsers />, total: "team" },
  { href: "/client-portal/timeline", label: "Project Timeline", icon: <FiCalendar /> },
  { href: "/client-portal/milestones", label: "Milestones", icon: <FiFlag /> },
  { href: "/client-portal/documents", label: "Documents", icon: <FiFileText /> },
  { href: "/client-portal/messages", label: "Messages", icon: <FiMessageSquare />, badge: "messages" },
  { href: "/client-portal/notifications", label: "Notifications", icon: <FiBell />, badge: "notifications" },
  { href: "/client-portal/profile", label: "My Profile", icon: <FiUser /> },
];

const MOBILE_TABS = [NAV[0]!, NAV[1]!, NAV[2]!, NAV[7]!, NAV[8]!];

function isActive(pathname: string, href: string) {
  return href === "/client-portal" ? pathname === href : pathname === href || pathname.startsWith(href + "/");
}

function useUnread() {
  const { data } = usePortalQuery((ctx) => portalApi.getUnreadCounts(ctx));
  return data ?? { notifications: 0, messages: 0, comments: 0 };
}

function Logo() {
  return (
    <NextLink href="/client-portal" className="flex items-center gap-2.5" aria-label="Cocoma Digital client portal home">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg border-2 border-black bg-[#fff000] text-lg font-black text-black shadow-[2px_2px_0_#111]">
        c
      </span>
      <span className="leading-tight">
        <span className="block text-[15px] font-black text-white">cocoma digital</span>
        <span className="block text-[10px] font-bold uppercase tracking-[0.18em] text-[#fff000]">Client Portal</span>
      </span>
    </NextLink>
  );
}

function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname() ?? "";
  const unread = useUnread();
  const { data: team } = usePortalQuery((ctx) => portalApi.listTeam(ctx));
  const totals = { team: team?.length };
  const { logout } = usePortalAuth();
  const router = useRouter();

  return (
    <nav aria-label="Client portal" className="flex h-full flex-col">
      <div className="px-5 pb-6 pt-5">
        <Logo />
      </div>
      <ul className="cp-scroll-thin flex-1 space-y-1 overflow-y-auto px-3">
        {NAV.map((item) => {
          const active = isActive(pathname, item.href);
          const count = item.badge ? unread[item.badge] : 0;
          return (
            <li key={item.href}>
              <NextLink
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={`group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold transition-all duration-200 ${
                  active ? "bg-[#fff000] !text-black shadow-[3px_3px_0_#fff]" : "!text-white/75 hover:bg-white/10 hover:!text-white"
                }`}
              >
                <span className={`text-lg transition-transform duration-200 ${active ? "" : "group-hover:scale-110"}`}>{item.icon}</span>
                <span className="flex-1">{item.label}</span>
                {count > 0 && (
                  <span
                    className={`min-w-[20px] rounded-full px-1.5 text-center text-[11px] font-black leading-5 ${
                      active ? "bg-black text-[#fff000]" : "bg-[#fff000] text-black"
                    }`}
                  >
                    {count > 99 ? "99+" : count}
                  </span>
                )}
                {item.total && totals[item.total] !== undefined && (
                  <span
                    aria-label={`${totals[item.total]} people`}
                    className={`min-w-[20px] rounded-full border px-1.5 text-center text-[11px] font-black leading-[18px] ${
                      active ? "border-black text-black" : "border-white/30 text-white/75"
                    }`}
                  >
                    {totals[item.total]}
                  </span>
                )}
              </NextLink>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-white/10 p-3">
        <button
          type="button"
          onClick={() => {
            logout();
            router.replace("/client-portal/login");
          }}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold text-white/75 transition hover:bg-red-500/15 hover:text-red-300"
        >
          <FiLogOut className="text-lg" /> Logout
        </button>
      </div>
    </nav>
  );
}

function BrandSwitcher() {
  const { clients, activeClient, switchClient } = usePortalAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false));
  if (!activeClient) return null;

  const tile = (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 border-black text-xs font-black text-black"
      style={{ background: activeClient.accent }}
    >
      {activeClient.name.slice(0, 2).toUpperCase()}
    </span>
  );

  if (clients.length < 2) {
    return (
      <div className="flex min-w-0 items-center gap-2.5">
        {tile}
        <div className="min-w-0 leading-tight">
          <div className="truncate text-sm font-black text-black">{activeClient.name}</div>
          <div className="truncate text-xs text-neutral-500">{activeClient.industry}</div>
        </div>
      </div>
    );
  }

  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-1 transition hover:bg-neutral-100"
      >
        {tile}
        <span className="min-w-0 text-left leading-tight">
          <span className="block truncate text-sm font-black text-black">{activeClient.name}</span>
          <span className="block truncate text-xs text-neutral-500">Switch brand · {clients.length} brands</span>
        </span>
        <FiChevronDown className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul role="listbox" className="cp-pop absolute left-0 top-full z-30 mt-2 w-64 overflow-hidden rounded-xl border-2 border-black bg-white p-1 shadow-[4px_4px_0_#fff000]">
          {clients.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                role="option"
                aria-selected={c.id === activeClient.id}
                onClick={() => {
                  switchClient(c.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition ${
                  c.id === activeClient.id ? "bg-[#fff9a8] font-black" : "hover:bg-neutral-100"
                }`}
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-md border-2 border-black text-[10px] font-black" style={{ background: c.accent }}>
                  {c.name.slice(0, 2).toUpperCase()}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-bold">{c.name}</span>
                  <span className="block truncate text-xs text-neutral-500">{c.industry}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function useClickOutside(ref: React.RefObject<HTMLElement | null>, onOut: () => void) {
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOut();
    };
    const k = (e: KeyboardEvent) => e.key === "Escape" && onOut();
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    return () => {
      document.removeEventListener("mousedown", h);
      document.removeEventListener("keydown", k);
    };
  }, [ref, onOut]);
}

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false));
  const { ctx } = usePortalAuth();
  const { data } = usePortalQuery((c) => portalApi.listNotifications(c));
  const unread = data?.filter((n) => !n.read) ?? [];
  const [ring, setRing] = useState(false);
  const prev = useRef<number | null>(null);
  const loaded = data !== null;

  // Wiggle the bell when a new notification arrives (not on first load).
  useEffect(() => {
    if (!loaded) return;
    const grew = prev.current !== null && unread.length > prev.current;
    prev.current = unread.length;
    if (!grew) return;
    setRing(true);
    const id = window.setTimeout(() => setRing(false), 900);
    return () => window.clearTimeout(id);
  }, [loaded, unread.length]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${unread.length ? `, ${unread.length} unread` : ""}`}
        aria-expanded={open}
        className={`relative rounded-full border-2 border-black bg-white p-2 transition hover:bg-[#fff000] ${ring ? "cp-shake" : ""}`}
      >
        <FiBell className="text-lg" />
        {unread.length > 0 && (
          <span className="cp-unread-dot absolute -right-1 -top-1 min-w-[18px] rounded-full border-2 border-white bg-red-500 px-1 text-center text-[10px] font-black leading-[14px] text-white">
            {unread.length}
          </span>
        )}
      </button>
      {open && (
        <div className="cp-pop absolute right-0 top-full z-30 mt-2 w-[min(360px,90vw)] overflow-hidden rounded-xl border-2 border-black bg-white shadow-[4px_4px_0_#fff000]">
          <div className="flex items-center justify-between border-b-2 border-black px-4 py-3">
            <span className="font-black">Notifications</span>
            {unread.length > 0 && ctx && (
              <button type="button" className="text-xs font-bold underline" onClick={() => portalApi.markNotificationsRead(ctx, "all")}>
                Mark all read
              </button>
            )}
          </div>
          <ul className="cp-scroll-thin max-h-96 overflow-y-auto">
            {(data ?? []).slice(0, 6).map((n) => (
              <li key={n.id}>
                <NextLink
                  href={n.href}
                  onClick={() => {
                    if (ctx) portalApi.markNotificationsRead(ctx, [n.id]);
                    setOpen(false);
                  }}
                  className={`flex gap-3 border-b border-neutral-100 px-4 py-3 transition hover:bg-neutral-50 ${n.read ? "" : "bg-[#fffde0]"}`}
                >
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-red-500"}`} />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-black">{n.title}</span>
                    <span className="block truncate text-xs text-neutral-600">{n.body}</span>
                    <span className="mt-0.5 block text-[11px] text-neutral-400">{timeAgo(n.at)}</span>
                  </span>
                </NextLink>
              </li>
            ))}
            {data && data.length === 0 && <li className="px-4 py-6 text-center text-sm text-neutral-500">You&apos;re all caught up.</li>}
          </ul>
          <NextLink href="/client-portal/notifications" onClick={() => setOpen(false)} className="block bg-black py-2.5 text-center text-sm font-bold !text-[#fff000]">
            View all notifications
          </NextLink>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { user, logout } = usePortalAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, () => setOpen(false));
  if (!user) return null;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2 rounded-full border-2 border-black bg-white py-0.5 pl-0.5 pr-2 transition hover:bg-neutral-100"
      >
        <Avatar name={user.name} size={32} />
        <span className="hidden text-sm font-bold text-black md:inline">{user.name.split(" ")[0]}</span>
        <FiChevronDown className="hidden md:inline" />
      </button>
      {open && (
        <div role="menu" className="cp-pop absolute right-0 top-full z-30 mt-2 w-60 overflow-hidden rounded-xl border-2 border-black bg-white shadow-[4px_4px_0_#fff000]">
          <div className="border-b border-neutral-200 px-4 py-3">
            <div className="truncate font-black">{user.name}</div>
            <div className="truncate text-xs text-neutral-500">{user.email}</div>
          </div>
          <NextLink role="menuitem" href="/client-portal/profile" onClick={() => setOpen(false)} className="flex items-center gap-2 px-4 py-2.5 text-sm font-bold hover:bg-neutral-100">
            <FiUser /> My Profile
          </NextLink>
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              logout();
              router.replace("/client-portal/login");
            }}
            className="flex w-full items-center gap-2 px-4 py-2.5 text-sm font-bold text-red-600 hover:bg-red-50"
          >
            <FiLogOut /> Logout
          </button>
        </div>
      )}
    </div>
  );
}

export default function PortalShell({ children }: { children: ReactNode }) {
  const { status } = usePortalAuth();
  const router = useRouter();
  const pathname = usePathname() ?? "/client-portal";
  const [drawer, setDrawer] = useState(false);
  const unread = useUnread();

  useEffect(() => {
    if (status === "anonymous") {
      router.replace(`/client-portal/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [status, router, pathname]);

  // Close the drawer on navigation and lock scrolling while it's open.
  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    if (!drawer) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawer]);

  if (status !== "authenticated") {
    return (
      <div className="cp-root flex items-center justify-center p-10">
        <div className="w-full max-w-5xl">
          <PageSkeleton />
        </div>
      </div>
    );
  }

  return (
    <div className="cp-root">
      <a href="#cp-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded focus:bg-[#fff000] focus:px-3 focus:py-2 focus:font-bold">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r-2 border-black bg-black lg:block">
        <SideNav />
      </aside>

      {/* Mobile drawer */}
      <div className={`fixed inset-0 z-50 lg:hidden ${drawer ? "" : "pointer-events-none"}`} aria-hidden={!drawer}>
        <div
          className={`absolute inset-0 bg-black/50 transition-opacity duration-300 ${drawer ? "opacity-100" : "opacity-0"}`}
          onClick={() => setDrawer(false)}
        />
        <aside
          className={`cp-drawer absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r-2 border-black bg-black ${drawer ? "translate-x-0" : "-translate-x-full"}`}
        >
          <button
            type="button"
            onClick={() => setDrawer(false)}
            className="absolute right-3 top-5 rounded-full p-2 text-white hover:bg-white/10"
            aria-label="Close menu"
          >
            <FiX />
          </button>
          <SideNav onNavigate={() => setDrawer(false)} />
        </aside>
      </div>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b-2 border-black bg-white/90 px-4 backdrop-blur sm:px-6">
          <button
            type="button"
            className="rounded-lg border-2 border-black p-2 lg:hidden"
            onClick={() => setDrawer(true)}
            aria-label="Open menu"
            aria-expanded={drawer}
          >
            <FiMenu />
          </button>
          <div className="min-w-0 flex-1">
            <BrandSwitcher />
          </div>
          <NotificationBell />
          <UserMenu />
        </header>

        <main id="cp-main" className="mx-auto w-full max-w-[1400px] px-4 pb-28 pt-6 sm:px-6 lg:pb-10">
          {/* Keyed on the path so each page plays its entrance animation. */}
          <div key={pathname} className="cp-page">
            {children}
          </div>
        </main>
      </div>

      {/* Mobile bottom tab bar */}
      <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t-2 border-black bg-white lg:hidden">
        {MOBILE_TABS.map((t) => {
          const active = isActive(pathname, t.href);
          const count = t.badge ? unread[t.badge] : 0;
          return (
            <NextLink
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex flex-col items-center gap-0.5 py-2 text-[10px] font-bold transition ${active ? "!text-black" : "!text-neutral-500"}`}
            >
              <span className={`rounded-full px-3 py-1 text-lg transition ${active ? "bg-[#fff000]" : ""}`}>{t.icon}</span>
              {t.label.replace("My ", "")}
              {count > 0 && <span className="absolute right-[22%] top-1 h-2 w-2 rounded-full bg-red-500" />}
            </NextLink>
          );
        })}
      </nav>
    </div>
  );
}
