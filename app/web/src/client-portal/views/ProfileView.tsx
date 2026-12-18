"use client";

import { useState, type FormEvent } from "react";
import { FiCheck, FiLoader, FiRotateCcw, FiShield } from "react-icons/fi";
import { usePortalAuth } from "../auth/PortalAuthProvider";
import { Avatar, Card, PageHeader, SectionTitle } from "../components/ui";
import { portalApi } from "../services/portalApi";
import { resetState } from "../services/store";

const ZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York", "America/Los_Angeles"];

export default function ProfileView() {
  const { user, ctx, clients, setUser } = usePortalAuth();
  const [form, setForm] = useState(() => ({
    name: user?.name ?? "",
    designation: user?.designation ?? "",
    phone: user?.phone ?? "",
    timeZone: user?.timeZone ?? "Asia/Kolkata",
  }));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user || !ctx) return null;

  const dirty =
    form.name !== user.name || form.designation !== user.designation || form.phone !== user.phone || form.timeZone !== user.timeZone;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!ctx) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const u = await portalApi.updateProfile(ctx, form);
      setUser(u);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  }

  const field = (key: keyof typeof form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`pf-${key}`} className="mb-1 block text-sm font-bold text-black">
        {label}
      </label>
      <input id={`pf-${key}`} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} className="cp-input" {...props} />
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="My Profile" subtitle="How the Cocoma team sees you in comments and messages." />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr]">
        <Card className="flex flex-col items-center p-6 text-center">
          <Avatar name={form.name || user.name} size={96} />
          <div className="mt-3 text-lg font-black">{form.name || user.name}</div>
          <div className="text-sm text-neutral-600">{form.designation}</div>
          <div className="text-sm text-neutral-500">{user.company}</div>
          <div className="mt-4 w-full border-t border-neutral-200 pt-4 text-left">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-neutral-500">Brands you can see</div>
            <ul className="space-y-1.5">
              {clients.map((c) => (
                <li key={c.id} className="flex items-center gap-2 text-sm font-bold">
                  <span className="h-3 w-3 rounded-sm border-2 border-black" style={{ background: c.accent }} /> {c.name}
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <div className="space-y-6">
          <Card className="p-5 sm:p-6">
            <SectionTitle>Personal details</SectionTitle>
            <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2" noValidate>
              {field("name", "Full name", { autoComplete: "name", required: true, minLength: 2 })}
              {field("designation", "Designation", { autoComplete: "organization-title" })}
              <div>
                <label htmlFor="pf-email" className="mb-1 block text-sm font-bold text-black">
                  Email
                </label>
                <input id="pf-email" value={user.email} disabled className="cp-input cursor-not-allowed bg-neutral-100 text-neutral-500" />
                <p className="mt-1 text-xs text-neutral-500">Your login. Ask your account manager to change it.</p>
              </div>
              {field("phone", "Phone", { autoComplete: "tel", inputMode: "tel" })}
              <div>
                <label htmlFor="pf-tz" className="mb-1 block text-sm font-bold text-black">
                  Time zone
                </label>
                <select id="pf-tz" value={form.timeZone} onChange={(e) => setForm((f) => ({ ...f, timeZone: e.target.value }))} className="cp-input">
                  {ZONES.map((z) => (
                    <option key={z} value={z}>
                      {z.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                <button type="submit" disabled={!dirty || saving} className="cp-btn cp-btn-primary">
                  {saving ? <FiLoader className="animate-spin" /> : saved ? <FiCheck /> : null}
                  {saved ? "Saved" : "Save changes"}
                </button>
                {error && (
                  <span role="alert" className="text-sm font-bold text-red-600">
                    {error}
                  </span>
                )}
              </div>
            </form>
          </Card>

          <Card className="p-5 sm:p-6">
            <SectionTitle>Security</SectionTitle>
            <p className="flex items-start gap-2 text-sm text-neutral-600">
              <FiShield className="mt-0.5 shrink-0" />
              Passwords are managed by your Cocoma account manager, who can issue a temporary password that you change at your next sign-in.
            </p>
          </Card>

          <Card className="p-5 sm:p-6">
            <SectionTitle>Demo data</SectionTitle>
            <p className="mb-3 text-sm text-neutral-600">
              This portal runs on sample data. Your comments, approvals and messages are saved in this browser only. Reset them to start the demo fresh.
            </p>
            <button
              type="button"
              className="cp-btn cp-btn-ghost text-sm"
              onClick={() => {
                if (window.confirm("Clear your comments, approvals, messages and profile edits in this browser?")) {
                  resetState(user.id);
                  window.location.reload();
                }
              }}
            >
              <FiRotateCcw /> Reset demo data
            </button>
          </Card>
        </div>
      </div>
    </div>
  );
}
