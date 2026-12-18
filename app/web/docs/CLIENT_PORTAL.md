# Client Portal (prototype)

A client-facing workspace at **`/client-portal`** where a Cocoma client signs in and sees, for their own brand only: projects, progress, every task and who owns it, milestones, deadlines, recent activity, files, notifications and a direct line to the team.

**Status: frontend prototype on dummy data.** No API, no database, nothing in NorthStar is read or written at runtime. All data is fictional.

---

## 1. Try it

```
npm run dev            # from the repo root, or: cd app/web && npm run dev
open http://localhost:3000/client-portal
```

| Login | Password | Sees |
|---|---|---|
| `priya@lumenstreaming.example` | `Lumen@2026` | Lumen Streaming (3 projects) |
| `rahul@saffronbeats.example` | `Saffron@2026` | Saffron Beats (2 projects, one on hold) |
| `ananya@aurapictures.example` | `Aura@2026` | Aura Pictures **and** Vista Reality. Switch brands from the top bar. |

The login screen lists these with one-click fill. Comments, approvals, messages and profile edits are saved in the browser's localStorage, per login. **My Profile → Reset demo data** clears them.

---

## 2. What NorthStar actually has (analysis, Dec 2026)

NorthStar (`d:\Projects\cocoma\NorthStar\northstar`, separate repo) was read, not modified. Findings that shaped the portal:

| Portal concept | In NorthStar? | Where / notes |
|---|---|---|
| Client / brand | Yes | `Client` model: account manager, assistant AM, time zone. No status field, only `archived`. |
| Client login | **Yes, already live** | `ClientContact` (one login → several brands via `clientIds`), `apps/api/src/routes/portal.ts` + `portalAuth.ts`, web at `apps/web/app/portal`. Temp password, must change on first sign-in; no self-service reset. |
| Project | **No** | Tasks hang directly off `Client` (`Task.clientId`). Nearest groupings: `ClientCampaign` (agreed vs delivered deliverables) and `Publication` (content pieces with stages). |
| Milestone | **No** | — |
| Task | Yes | `Task`: `status` `open \| inprogress \| approval \| done`; `priority` `urgent \| high \| normal \| low`; several `assigneeIds`; `dueAt`; one level of subtasks (`parentTaskId`); `atRisk`; `visibleToClient`; `clientDecision` `none \| approved \| changes`. |
| Task progress % | No | Only subtask counts. |
| Task dependencies | No | — |
| Comments | Yes | `Comment`: one level of replies, `authorKind` `member \| client`, `toClient` flag (team comments visible to the client only when true). No per-comment unread. |
| Activity log | Yes (internal) | `TaskEvent`: `assigned, status, done, due_changed, sent_for_review, decision_given …`. Not exposed to clients today. |
| Notifications | Yes (staff only) | `Notification` with `readAt`; none go to clients today. |
| Files | Yes (internal) | `TaskAttachment`, `ClientReport`. Not exposed to clients today. |
| Team on an account | Yes | `ClientMember` + `Client.accountManagerId` (+ `ExternalMember`, no login). People are `Profile` (`role`, `department`). |

**What today's NorthStar portal shows a client:** only tasks flagged `visibleToClient`, with title, status, priority, due date and decision. No assignees, notes or files. Clients can comment and approve or request changes while a task is in `approval`.

**This prototype goes further than that on purpose**, because the brief asks for full transparency. It shows assignees, team members, activity and files. Those are product decisions that need sign-off before any of it is wired to real data (see §6).

### Status mapping

The portal shows 7 statuses. NorthStar stores 4 plus separate signals. `fromNorthStar()` in `src/client-portal/lib/status.ts` is the mapping:

| NorthStar | Portal |
|---|---|
| `open` | Not Started |
| `inprogress` | In Progress |
| `open`/`inprogress` + `atRisk` | Blocked |
| `approval` + `clientDecision: none` | Client Feedback Required |
| `approval` + `clientDecision: approved` | Under Review (waiting on the internal closer) |
| `approval` + `clientDecision: changes` | In Progress (rework) |
| `done` | Completed |
| *(no field)* | On Hold: needs a new field, e.g. `Task.onHold` |

---

## 3. Where it lives

Everything is isolated in two folders. The only existing file touched is `src/app/layout.tsx`: one condition added so `/client-portal` skips the marketing header and footer, the same way `/studio` and `/caspian` already do.

```
src/app/client-portal/            routes (thin; each renders a view)
  layout.tsx                      session provider, portal CSS, noindex
  login/page.tsx
  (workspace)/layout.tsx          sidebar shell + sign-in guard
  (workspace)/page.tsx            dashboard  → /client-portal
  (workspace)/projects/…          list + [projectId]
  (workspace)/tasks/…             board/list + [taskId]
  (workspace)/team, timeline, milestones, documents, messages, notifications, profile

src/client-portal/
  types.ts                        data model, annotated against NorthStar
  mock/                           ← the ONLY place dummy data lives
    people.ts                     clients, logins, employees
    projects.ts                   projects, milestones
    tasks.ts                      tasks (incl. 2 internal-only, to prove filtering)
    conversation.ts               task comments (incl. internal ones), support threads
    feed.ts                       activity, notifications, documents
  services/
    portalApi.ts                  service layer: scoping, filtering, projections
    store.ts                      per-login client-side state + change events
  auth/
    mockAuth.ts                   ← swap for real login
    PortalAuthProvider.tsx        session, brand switching, expiry
  hooks/usePortalQuery.ts         loading/error state, live refresh
  lib/status.ts, lib/dates.ts
  components/                     ui primitives, domain cards, shell, discussion
  views/                          one per screen
  portal.css                      scoped (.cp-*) keyframes, sticker card, reduced motion
docs/CLIENT_PORTAL.md             this file
```

No new dependencies. Icons come from `react-icons` (already installed). Animations are CSS keyframes plus a small count-up hook, all switched off under `prefers-reduced-motion`.

---

## 4. Data rules the service layer enforces

Components never import `mock/`. They call `portalApi.*(ctx, …)`, where `ctx = { contactId, clientId }`. Every call:

1. **Checks scope.** The contact must own the requested brand, and the record must belong to that brand. Anything out of scope returns the same *"not found, or you don't have access"* as a missing record, so guessing ids in the URL reveals nothing.
2. **Drops internal records.** Tasks with `visibleToClient: false`, team comments with `toClient: false`, and activity or files attached to internal tasks.
3. **Projects to client-safe shapes.** `Employee` (email, manager, access level, work location) becomes `PublicEmployee` (name, designation, department, responsibilities). `Task.internalNotes` and `visibleToClient` are removed before anything reaches React.

Verified by a script that calls the service as all three logins across all four brands: 288 checks, 0 failures. It covers own-data-only, forged brand, other clients' project and task ids, internal tasks by id, internal comments, and no staff fields anywhere in responses.

> **This is prototype-only protection.** Anything in the browser can be bypassed. Real enforcement must be on the server, which must take the client from the session token, never from the request.

---

## 5. Scope: this app only

The portal lives entirely in this Cocoma Digital web app. **NorthStar is not touched**: no code, no API calls, no data. It was read once, as a reference, so the dummy data has the same shape and names as the real business data.

Replacing the dummy data later is a change inside this app only:

1. **Auth.** Replace the bodies of `authenticate()` / `restore()` in `auth/mockAuth.ts` with a real login, wherever it ends up living. Keep the token in an httpOnly cookie, not localStorage.
2. **Data.** Write another implementation of `ClientPortalApi` (same interface as `mockPortalApi` in `services/portalApi.ts`) and export it as `portalApi`. Screens don't change. `fromNorthStar()` in `lib/status.ts` already maps NorthStar-style task fields to the portal's seven statuses, if the data comes from there.
3. **Live updates.** When a comment or status change is pushed, for example over a WebSocket, call `emitChange()` from `services/store.ts`. Every open screen refetches.

---

## 6. Open questions (for later, not blocking the prototype)

- **Assignee visibility.** NorthStar's own client view hides assignees. This prototype shows them, because the brief asked for it. Confirm with Anshu and the account team.
- **Overlap with NorthStar's `/portal`.** Clients can already sign in there. Decide which one clients should use before this goes live.
- **Projects and milestones.** These exist only in this portal's dummy data. Real data would need a source for them.
- **Which team comments, files and activity are client-visible by default.**

---

## 7. Known limits

- Dummy files: preview and download are disabled.
- The support auto-reply ("Automatic acknowledgement — demo") exists only to show live updates. Remove it with the real API.
- Unread state is per browser, not per account.
- Demo passwords are visible in the bundle by design. This is not access control.
