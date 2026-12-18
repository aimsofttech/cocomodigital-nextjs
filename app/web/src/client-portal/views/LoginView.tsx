"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import {
  FiAlertCircle,
  FiArrowRight,
  FiCheckCircle,
  FiEye,
  FiEyeOff,
  FiLoader,
  FiLock,
  FiMail,
  FiMessageCircle,
  FiUsers,
} from "react-icons/fi";
import { DEMO_ACCOUNTS } from "../auth/mockAuth";
import { usePortalAuth } from "../auth/PortalAuthProvider";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Only allow redirects back into the portal, never to another site. */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/client-portal") || raw.startsWith("//") || raw.startsWith("/client-portal/login")) {
    return "/client-portal";
  }
  return raw;
}

export default function LoginView() {
  const { status, login } = usePortalAuth();
  const router = useRouter();
  const search = useSearchParams();
  const next = safeNext(search?.get("next") ?? null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [show, setShow] = useState(false);
  const [touched, setTouched] = useState({ email: false, password: false });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [help, setHelp] = useState(false);
  const emailId = useId();
  const passId = useId();

  useEffect(() => {
    if (status === "authenticated") router.replace(next);
  }, [status, router, next]);

  const emailError = !email.trim() ? "Enter your email address." : !EMAIL_RE.test(email.trim()) ? "That doesn't look like an email address." : null;
  const passError = !password ? "Enter your password." : password.length < 6 ? "Passwords are at least 6 characters." : null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched({ email: true, password: true });
    setError(null);
    if (emailError || passError) {
      setShakeKey((k) => k + 1);
      return;
    }
    setSubmitting(true);
    try {
      await login(email, password, remember);
      // The effect above redirects once the session is set.
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Please try again.");
      setShakeKey((k) => k + 1);
      setSubmitting(false);
    }
  }

  function fillDemo(i: number) {
    const a = DEMO_ACCOUNTS[i]!;
    setEmail(a.email);
    setPassword(a.password);
    setError(null);
    setTouched({ email: false, password: false });
  }

  return (
    <div className="cp-root grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden bg-black p-12 text-white lg:flex lg:flex-col">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-black bg-[#fff000] text-xl font-black text-black">c</span>
          <span className="leading-tight">
            <span className="block text-lg font-black">cocoma digital</span>
            <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-[#fff000]">Client Portal</span>
          </span>
        </div>

        <div className="my-auto max-w-lg">
          <h1 className="cp-rise text-5xl font-black leading-[1.05] tracking-tight">
            See every step of your project, <span className="bg-[linear-gradient(transparent_62%,#fff000_62%)] text-white">as it happens.</span>
          </h1>
          <p className="cp-rise mt-5 max-w-md text-lg text-white/70" style={{ animationDelay: "120ms" }}>
            Progress, deadlines, who&apos;s working on what, and a direct line to the team, all in one place.
          </p>

          <ul className="cp-stagger mt-10 space-y-3">
            {[
              { icon: <FiCheckCircle />, text: "Live task status across all your projects" },
              { icon: <FiUsers />, text: "Know exactly who is responsible for each task" },
              { icon: <FiMessageCircle />, text: "Discuss and approve work right on the task" },
            ].map((f) => (
              <li key={f.text} className="flex items-center gap-3 text-white/85">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#fff000] text-black">{f.icon}</span>
                {f.text}
              </li>
            ))}
          </ul>
        </div>

        {/* Floating preview stickers */}
        <div aria-hidden className="pointer-events-none absolute -right-10 top-24 hidden xl:block">
          <div className="cp-float w-64 rounded-xl border-2 border-white bg-white p-4 text-black shadow-[6px_6px_0_#fff000]">
            <div className="text-[10px] font-black uppercase tracking-wider text-neutral-500">Trailer cut</div>
            <div className="mt-1 font-black">Waiting for your approval</div>
            <div className="mt-3 h-2 overflow-hidden rounded-full border border-black bg-neutral-100">
              <div className="h-full w-[90%] bg-[#fff000]" />
            </div>
          </div>
        </div>
        <div aria-hidden className="pointer-events-none absolute bottom-20 right-16 hidden xl:block">
          <div className="cp-float w-56 rounded-xl border-2 border-white bg-[#fff000] p-4 text-black shadow-[6px_6px_0_#fff]" style={{ animationDelay: "1.5s" }}>
            <div className="text-[10px] font-black uppercase tracking-wider">Milestone</div>
            <div className="mt-1 font-black">Premiere week · 6 days</div>
          </div>
        </div>

        <p className="text-xs text-white/40">© {new Date().getFullYear()} Cocoma Digital</p>
      </section>

      {/* Form */}
      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg border-2 border-black bg-[#fff000] text-xl font-black">c</span>
            <span className="font-black">cocoma digital · Client Portal</span>
          </div>

          <h2 className="cp-rise text-3xl font-black tracking-tight text-black">Welcome back</h2>
          <p className="cp-rise mt-1 text-neutral-600" style={{ animationDelay: "60ms" }}>
            Sign in to follow your projects with the Cocoma team.
          </p>

          <form key={shakeKey} noValidate onSubmit={onSubmit} className={`mt-8 space-y-5 ${shakeKey ? "cp-shake" : ""}`}>
            {error && (
              <div role="alert" className="cp-pop flex items-start gap-2 rounded-lg border-2 border-red-500 bg-red-50 px-3 py-2.5 text-sm font-bold text-red-700">
                <FiAlertCircle className="mt-0.5 shrink-0" /> {error}
              </div>
            )}

            <div>
              <label htmlFor={emailId} className="mb-1.5 block text-sm font-bold text-black">
                Email
              </label>
              <div className="relative">
                <FiMail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
                <input
                  id={emailId}
                  type="email"
                  autoComplete="username"
                  inputMode="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => setTouched((t) => ({ ...t, email: true }))}
                  aria-invalid={touched.email && !!emailError}
                  aria-describedby={touched.email && emailError ? `${emailId}-err` : undefined}
                  className="cp-input pl-10"
                  placeholder="you@company.com"
                />
              </div>
              {touched.email && emailError && (
                <p id={`${emailId}-err`} className="mt-1 text-xs font-bold text-red-600">
                  {emailError}
                </p>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor={passId} className="block text-sm font-bold text-black">
                  Password
                </label>
                <button type="button" onClick={() => setHelp((h) => !h)} className="text-xs font-bold text-neutral-600 underline hover:text-black">
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <FiLock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
                <input
                  id={passId}
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                  aria-invalid={touched.password && !!passError}
                  aria-describedby={touched.password && passError ? `${passId}-err` : undefined}
                  className="cp-input pl-10 pr-11"
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-neutral-500 transition hover:bg-neutral-100 hover:text-black"
                  aria-label={show ? "Hide password" : "Show password"}
                  aria-pressed={show}
                >
                  {show ? <FiEyeOff /> : <FiEye />}
                </button>
              </div>
              {touched.password && passError && (
                <p id={`${passId}-err`} className="mt-1 text-xs font-bold text-red-600">
                  {passError}
                </p>
              )}
              {help && (
                <p className="cp-pop mt-2 rounded-lg bg-neutral-100 px-3 py-2 text-xs text-neutral-700">
                  Portal passwords are reset by your Cocoma account manager. Message them and they&apos;ll send you a temporary password.
                </p>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-700">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 accent-black" />
              Keep me signed in on this device
            </label>

            <button type="submit" disabled={submitting} className="cp-btn cp-btn-primary w-full py-3 text-base">
              {submitting ? (
                <>
                  <FiLoader className="animate-spin" /> Signing in…
                </>
              ) : (
                <>
                  Sign in <FiArrowRight />
                </>
              )}
            </button>
          </form>

          <div className="mt-8 rounded-xl border-2 border-dashed border-neutral-300 bg-white p-4">
            <p className="text-xs font-black uppercase tracking-wider text-neutral-500">Demo accounts · mock data only</p>
            <ul className="mt-2 space-y-1.5">
              {DEMO_ACCOUNTS.map((a, i) => (
                <li key={a.email}>
                  <button
                    type="button"
                    onClick={() => fillDemo(i)}
                    className="group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition hover:bg-[#fff9a8]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-bold text-black">
                        {a.name} · {a.company}
                        {a.brands > 1 && <span className="ml-1 text-xs font-bold text-neutral-500">({a.brands} brands)</span>}
                      </span>
                      <span className="block truncate font-mono text-xs text-neutral-500">
                        {a.email} / {a.password}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-bold opacity-0 transition group-hover:opacity-100">Use</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
