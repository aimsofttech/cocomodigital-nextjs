/**
 * Client Portal service layer — the ONLY code that touches the mock data.
 *
 * Components never import mock/*. They call these functions, which:
 *   1. check the request is in scope (the contact owns the active brand, and
 *      the record belongs to that brand) — out-of-scope looks exactly like
 *      "not found", so guessing ids in the URL reveals nothing;
 *   2. drop internal records (tasks with visibleToClient=false, team comments
 *      with toClient=false) exactly as NorthStar's /portal routes do;
 *   3. project internal entities to client-safe shapes (PublicEmployee,
 *      PublicTask) so internal fields never reach React state.
 *
 * Replacing the mock: implement `ClientPortalApi` against NorthStar's
 * /portal endpoints (or a new BFF) and export that instead of `mockPortalApi`
 * at the bottom of this file. Screens don't change. The scope checks here are
 * a PROTOTYPE convenience only — real enforcement must happen on the server,
 * which must derive the client from the session, never from the request.
 */

import { daysUntil, isPast } from "../lib/dates";
import { fromNorthStar, ONGOING, PENDING, TASK_STATUSES } from "../lib/status";
import { comments as seedComments, supportThreads as seedThreads } from "../mock/conversation";
import { activities as seedActivities, documents as seedDocuments, notifications as seedNotifications } from "../mock/feed";
import { clients, contacts, employees } from "../mock/people";
import { milestones as seedMilestones, projects as seedProjects } from "../mock/projects";
import { tasks as seedTasks } from "../mock/tasks";
import type {
  Activity,
  ActivityView,
  ClientContact,
  ClientDecision,
  CommentThread,
  DashboardData,
  DeadlineItem,
  Employee,
  ID,
  Milestone,
  MilestoneState,
  PortalClient,
  PortalNotification,
  PortalUser,
  Project,
  ProjectDocument,
  ProjectSummary,
  PublicComment,
  PublicEmployee,
  PublicTask,
  SupportMessage,
  SupportThread,
  Task,
  TaskStatus,
} from "../types";
import { newId, readState, writeState, type ProfileOverrides } from "./store";

/* ================================================================== */
/* Public contract                                                    */
/* ================================================================== */

/** Who is asking. The real API derives this from the session token. */
export interface PortalContext {
  contactId: ID;
  clientId: ID;
}

export class PortalNotFoundError extends Error {
  constructor(what = "This item") {
    super(`${what} was not found, or you don't have access to it.`);
    this.name = "PortalNotFoundError";
  }
}

export interface TaskView extends PublicTask {
  projectName: string;
  assignees: PublicEmployee[];
  commentCount: number;
  unreadComments: number;
  lastCommentAt: string | null;
  isOverdue: boolean;
  subtaskCounts: { total: number; done: number };
}

export interface MilestoneView extends Milestone {
  state: MilestoneState;
  projectName: string;
  taskCounts: { total: number; done: number };
  progress: number;
}

export interface DocumentView extends ProjectDocument {
  uploaderName: string;
  projectName: string;
  taskTitle: string | null;
}

export interface NotificationView extends PortalNotification {
  read: boolean;
}

export interface ThreadView extends SupportThread {
  projectName: string | null;
  unread: number;
  lastMessageAt: string;
  messagesView: (SupportMessage & { authorName: string; authorRole: string; mine: boolean })[];
}

export interface TeamMemberView extends PublicEmployee {
  projects: { id: ID; name: string }[];
  tasks: TaskView[];
  activeTasks: number;
  completedTasks: number;
  isAccountLead: boolean;
}

export interface ProjectDetail {
  project: ProjectSummary;
  milestones: MilestoneView[];
  tasks: TaskView[];
  activity: ActivityView[];
  documents: DocumentView[];
}

export interface TaskDetail {
  task: TaskView;
  project: Project;
  milestone: Milestone | null;
  parent: TaskView | null;
  subtasks: TaskView[];
  dependencies: TaskView[];
  threads: CommentThread[];
  documents: DocumentView[];
  activity: ActivityView[];
}

export interface ClientPortalApi {
  getDashboard(ctx: PortalContext): Promise<DashboardData>;
  listProjects(ctx: PortalContext): Promise<ProjectSummary[]>;
  getProject(ctx: PortalContext, projectId: ID): Promise<ProjectDetail>;
  listTasks(ctx: PortalContext): Promise<TaskView[]>;
  getTask(ctx: PortalContext, taskId: ID): Promise<TaskDetail>;
  addComment(ctx: PortalContext, taskId: ID, body: string, parentId: ID | null): Promise<PublicComment>;
  markTaskSeen(ctx: PortalContext, taskId: ID): Promise<void>;
  decide(ctx: PortalContext, taskId: ID, decision: Exclude<ClientDecision, "none">, note?: string): Promise<void>;
  listTeam(ctx: PortalContext): Promise<TeamMemberView[]>;
  listMilestones(ctx: PortalContext): Promise<MilestoneView[]>;
  listDocuments(ctx: PortalContext): Promise<DocumentView[]>;
  listActivity(ctx: PortalContext, limit?: number): Promise<ActivityView[]>;
  listNotifications(ctx: PortalContext): Promise<NotificationView[]>;
  markNotificationsRead(ctx: PortalContext, ids: ID[] | "all"): Promise<void>;
  listThreads(ctx: PortalContext): Promise<ThreadView[]>;
  createThread(ctx: PortalContext, subject: string, projectId: ID | null, body: string): Promise<ThreadView>;
  postThreadMessage(ctx: PortalContext, threadId: ID, body: string): Promise<void>;
  markThreadSeen(ctx: PortalContext, threadId: ID): Promise<void>;
  getUnreadCounts(ctx: PortalContext): Promise<{ notifications: number; messages: number; comments: number }>;
  updateProfile(ctx: PortalContext, patch: ProfileOverrides): Promise<PortalUser>;
}

/* ================================================================== */
/* Helpers                                                            */
/* ================================================================== */

/** Simulated network latency so loading states are real. */
const wait = (ms = 220 + Math.random() * 220) => new Promise((r) => setTimeout(r, ms));

const employeeById = new Map(employees.map((e) => [e.id, e]));
const contactById = new Map(contacts.map((c) => [c.id, c]));

/** Internal Profile → client-safe projection. Email, manager, access level never leave here. */
export function toPublicEmployee(e: Employee): PublicEmployee {
  return {
    id: e.id,
    name: e.name,
    designation: e.role,
    department: e.department,
    responsibilities: e.responsibilities,
  };
}

function publicEmployee(id: ID): PublicEmployee {
  const e = employeeById.get(id);
  return e
    ? toPublicEmployee(e)
    : { id, name: "Cocoma team", designation: "Cocoma Digital", department: "", responsibilities: [] };
}

function contactFor(ctx: PortalContext): ClientContact {
  const c = contactById.get(ctx.contactId);
  // Scope gate 1: the contact exists and owns the requested brand.
  if (!c || !c.clientIds.includes(ctx.clientId)) throw new PortalNotFoundError("This account");
  return c;
}

function authorName(kind: "member" | "client", id: ID, ctx: PortalContext): { name: string; role: string } {
  if (kind === "member") {
    const e = publicEmployee(id);
    return { name: e.name, role: e.designation };
  }
  const c = contactById.get(id);
  const overrides = id === ctx.contactId ? readState(id).profile : {};
  return {
    name: overrides.name ?? c?.name ?? "Client",
    role: overrides.designation ?? c?.designation ?? "Client",
  };
}

/** Seed seen-baseline: comments older than this count as already read. */
const SEEN_BASELINE_MS = 36 * 3_600_000;

/* ---------- scoped data access ---------- */

function clientProjects(ctx: PortalContext): Project[] {
  return seedProjects.filter((p) => p.clientId === ctx.clientId);
}

/** Visible tasks of the active brand, with this contact's approvals applied. */
function clientTasks(ctx: PortalContext): Task[] {
  const { decisions } = readState(ctx.contactId);
  return seedTasks
    .filter((t) => t.clientId === ctx.clientId && t.visibleToClient)
    .map((t) => {
      const d = decisions[t.id];
      if (!d || t.status !== "client_feedback") return t;
      // Mirrors NorthStar: a client decision on an `approval` task.
      return {
        ...t,
        clientDecision: d.decision,
        status: fromNorthStar({ status: "approval", clientDecision: d.decision }),
        updatedAt: d.at,
      };
    });
}

function toPublicTask(t: Task): PublicTask {
  // Destructure the internal fields out so they cannot leak by accident.
  const { visibleToClient: _v, internalNotes: _n, ...rest } = t;
  return rest;
}

function visibleComments(ctx: PortalContext, taskId: ID) {
  const added = readState(ctx.contactId).comments;
  return [...seedComments, ...added]
    .filter((c) => c.taskId === taskId)
    // Internal team chatter never reaches the client (NorthStar `toClient`).
    .filter((c) => c.authorKind === "client" || c.toClient)
    // A client sees its own brand's client comments only — every contact on
    // a task's brand would see each other in a real multi-contact account.
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function seenAt(ctx: PortalContext, taskId: ID): number {
  const s = readState(ctx.contactId).taskSeenAt[taskId];
  return s ? new Date(s).getTime() : Date.now() - SEEN_BASELINE_MS;
}

function toTaskView(ctx: PortalContext, t: Task, all: Task[], projectsById: Map<ID, Project>): TaskView {
  const cs = visibleComments(ctx, t.id);
  const seen = seenAt(ctx, t.id);
  const subs = all.filter((s) => s.parentTaskId === t.id);
  return {
    ...toPublicTask(t),
    projectName: projectsById.get(t.projectId)?.name ?? "",
    assignees: t.assigneeIds.map(publicEmployee),
    commentCount: cs.length,
    unreadComments: cs.filter((c) => c.authorKind === "member" && new Date(c.createdAt).getTime() > seen).length,
    lastCommentAt: cs.length ? cs[cs.length - 1]!.createdAt : null,
    isOverdue: t.status !== "completed" && isPast(t.dueAt),
    subtaskCounts: { total: subs.length, done: subs.filter((s) => s.status === "completed").length },
  };
}

function taskViews(ctx: PortalContext): TaskView[] {
  const all = clientTasks(ctx);
  const byId = new Map(clientProjects(ctx).map((p) => [p.id, p]));
  return all.map((t) => toTaskView(ctx, t, all, byId));
}

function milestoneState(m: Milestone, tasksOfMilestone: Task[]): MilestoneState {
  if (m.completedAt) return "completed";
  if (isPast(m.dueDate)) return "overdue";
  const started = tasksOfMilestone.some((t) => t.status !== "not_started");
  return started ? "ongoing" : "upcoming";
}

function taskProgress(t: Task): number {
  if (t.status === "completed") return 100;
  return t.progress ?? (t.status === "not_started" ? 0 : 50);
}

function summarise(ctx: PortalContext, p: Project, all: Task[]): ProjectSummary {
  // Top-level tasks only: a parent's progress already reflects its subtasks.
  const ts = all.filter((t) => t.projectId === p.id && !t.parentTaskId);
  const counts = Object.fromEntries(TASK_STATUSES.map((s) => [s, 0])) as Record<TaskStatus, number>;
  ts.forEach((t) => (counts[t.status] += 1));
  const progress =
    p.status === "completed"
      ? 100
      : ts.length
        ? Math.round(ts.reduce((n, t) => n + taskProgress(t), 0) / ts.length)
        : 0;
  const overdueTasks = ts.filter((t) => t.status !== "completed" && isPast(t.dueAt)).length;
  const upcoming = seedMilestones
    .filter((m) => m.projectId === p.id && !m.completedAt)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  // "Delayed" is derived, never stored: past its end date, or holding overdue work.
  const delayed =
    (p.status === "active" || p.status === "planning") && (isPast(p.dueDate) || overdueTasks > 0);
  return {
    ...p,
    health: delayed ? "delayed" : p.status,
    progress,
    taskCounts: { ...counts, total: ts.length },
    overdueTasks,
    nextMilestone: upcoming[0] ?? null,
    team: p.memberIds.map(publicEmployee),
    manager: publicEmployee(p.managerId),
  };
}

function activityViews(ctx: PortalContext, filter?: (a: Activity) => boolean): ActivityView[] {
  const extra = readState(ctx.contactId).activities;
  const projectsById = new Map(clientProjects(ctx).map((p) => [p.id, p]));
  const visibleTaskIds = new Set(clientTasks(ctx).map((t) => t.id));
  const tasksById = new Map(seedTasks.map((t) => [t.id, t]));
  return [...seedActivities, ...extra]
    .filter((a) => a.clientId === ctx.clientId)
    // An event on an internal task is itself internal.
    .filter((a) => !a.taskId || visibleTaskIds.has(a.taskId))
    .filter((a) => (filter ? filter(a) : true))
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((a) => ({
      ...a,
      actorName: authorName(a.actorKind, a.actorId, ctx).name,
      subjectName: a.subjectId ? publicEmployee(a.subjectId).name : undefined,
      taskTitle: a.taskId ? tasksById.get(a.taskId)?.title : undefined,
      projectName: projectsById.get(a.projectId)?.name ?? "",
    }));
}

function documentViews(ctx: PortalContext): DocumentView[] {
  const projectsById = new Map(clientProjects(ctx).map((p) => [p.id, p]));
  const visible = new Map(clientTasks(ctx).map((t) => [t.id, t]));
  return seedDocuments
    .filter((d) => d.clientId === ctx.clientId)
    .filter((d) => !d.taskId || visible.has(d.taskId))
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))
    .map((d) => ({
      ...d,
      uploaderName: authorName(d.uploadedByKind, d.uploadedById, ctx).name,
      projectName: projectsById.get(d.projectId)?.name ?? "",
      taskTitle: d.taskId ? (visible.get(d.taskId)?.title ?? null) : null,
    }));
}

function milestoneViews(ctx: PortalContext): MilestoneView[] {
  const ps = clientProjects(ctx);
  const byId = new Map(ps.map((p) => [p.id, p]));
  const ts = clientTasks(ctx);
  return seedMilestones
    .filter((m) => byId.has(m.projectId))
    .map((m) => {
      const mt = ts.filter((t) => t.milestoneId === m.id && !t.parentTaskId);
      const done = mt.filter((t) => t.status === "completed").length;
      const progress = m.completedAt
        ? 100
        : mt.length
          ? Math.round(mt.reduce((n, t) => n + taskProgress(t), 0) / mt.length)
          : 0;
      return {
        ...m,
        state: milestoneState(m, mt),
        projectName: byId.get(m.projectId)!.name,
        taskCounts: { total: mt.length, done },
        progress,
      };
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

function threadViews(ctx: PortalContext): ThreadView[] {
  const st = readState(ctx.contactId);
  const projectsById = new Map(clientProjects(ctx).map((p) => [p.id, p]));
  return [...seedThreads, ...st.threads]
    .filter((t) => t.clientId === ctx.clientId)
    .map((t) => {
      const messages = [...t.messages, ...(st.threadMessages[t.id] ?? [])].sort((a, b) => a.at.localeCompare(b.at));
      const seenRaw = st.threadSeenAt[t.id];
      const seen = seenRaw ? new Date(seenRaw).getTime() : Date.now() - SEEN_BASELINE_MS;
      const last = messages[messages.length - 1];
      const status: SupportThread["status"] =
        t.status === "closed" ? "closed" : last?.authorKind === "member" ? "answered" : "open";
      return {
        ...t,
        status,
        messages,
        projectName: t.projectId ? (projectsById.get(t.projectId)?.name ?? null) : null,
        unread: messages.filter((m) => m.authorKind === "member" && new Date(m.at).getTime() > seen).length,
        lastMessageAt: last?.at ?? t.createdAt,
        messagesView: messages.map((m) => {
          const a = authorName(m.authorKind, m.authorId, ctx);
          return { ...m, authorName: a.name, authorRole: a.role, mine: m.authorKind === "client" && m.authorId === ctx.contactId };
        }),
      };
    })
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
}

function notificationViews(ctx: PortalContext): NotificationView[] {
  const read = readState(ctx.contactId).readNotifications;
  return seedNotifications
    .filter((n) => n.clientId === ctx.clientId)
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((n) => ({ ...n, read: !!read[n.id] }));
}

function toPublicComment(ctx: PortalContext, c: ReturnType<typeof visibleComments>[number]): PublicComment {
  const a = authorName(c.authorKind, c.authorId, ctx);
  return {
    id: c.id,
    taskId: c.taskId,
    parentId: c.parentId,
    authorKind: c.authorKind,
    authorId: c.authorId,
    authorName: a.name,
    authorRole: a.role,
    body: c.body,
    createdAt: c.createdAt,
    mine: c.authorKind === "client" && c.authorId === ctx.contactId,
    unread: c.authorKind === "member" && new Date(c.createdAt).getTime() > seenAt(ctx, c.taskId),
  };
}

export function userFromContact(c: ClientContact): PortalUser {
  const o = readState(c.id).profile;
  return {
    id: c.id,
    name: o.name ?? c.name,
    email: c.email,
    designation: o.designation ?? c.designation,
    phone: o.phone ?? c.phone,
    company: c.company,
    timeZone: o.timeZone ?? c.timeZone,
    clientIds: c.clientIds,
  };
}

export function clientsFor(clientIds: ID[]): PortalClient[] {
  return clients.filter((c) => clientIds.includes(c.id));
}

/* ================================================================== */
/* Mock implementation                                                */
/* ================================================================== */

export const mockPortalApi: ClientPortalApi = {
  async getDashboard(ctx) {
    await wait();
    contactFor(ctx);
    const client = clients.find((c) => c.id === ctx.clientId)!;
    const all = clientTasks(ctx);
    const projects = clientProjects(ctx).map((p) => summarise(ctx, p, all));
    const views = taskViews(ctx);
    const leaf = all.filter((t) => !all.some((s) => s.parentTaskId === t.id));

    const statusBreakdown = Object.fromEntries(TASK_STATUSES.map((s) => [s, 0])) as Record<TaskStatus, number>;
    leaf.forEach((t) => (statusBreakdown[t.status] += 1));

    const team = new Set(projects.flatMap((p) => p.memberIds));
    const open = projects.filter((p) => p.status !== "completed");
    const overallProgress = open.length
      ? Math.round(open.reduce((n, p) => n + p.progress, 0) / open.length)
      : 100;

    const deadlines: DeadlineItem[] = [
      ...views
        .filter((t) => t.status !== "completed" && t.dueAt)
        .map<DeadlineItem>((t) => ({
          kind: "task",
          id: t.id,
          title: t.title,
          projectId: t.projectId,
          projectName: t.projectName,
          dueAt: t.dueAt!,
          href: `/client-portal/tasks/${t.id}`,
          status: t.status,
        })),
      ...milestoneViews(ctx)
        .filter((m) => m.state !== "completed")
        .map<DeadlineItem>((m) => ({
          kind: "milestone",
          id: m.id,
          title: m.title,
          projectId: m.projectId,
          projectName: m.projectName,
          dueAt: m.dueDate,
          href: `/client-portal/projects/${m.projectId}`,
        })),
      ...projects
        .filter((p) => p.status !== "completed")
        .map<DeadlineItem>((p) => ({
          kind: "project",
          id: p.id,
          title: `${p.name} — expected delivery`,
          projectId: p.id,
          projectName: p.name,
          dueAt: p.dueDate,
          href: `/client-portal/projects/${p.id}`,
        })),
    ].sort((a, b) => a.dueAt.localeCompare(b.dueAt));

    return {
      client,
      projects,
      totals: {
        projects: projects.length,
        active: projects.filter((p) => p.status === "active").length,
        completed: projects.filter((p) => p.status === "completed").length,
        onHold: projects.filter((p) => p.status === "on_hold").length,
        delayed: projects.filter((p) => p.health === "delayed").length,
        overallProgress,
        employees: team.size,
        ongoingTasks: leaf.filter((t) => ONGOING.includes(t.status)).length,
        completedTasks: leaf.filter((t) => t.status === "completed").length,
        pendingTasks: leaf.filter((t) => PENDING.includes(t.status)).length,
        feedbackRequired: leaf.filter((t) => t.status === "client_feedback").length,
        blocked: leaf.filter((t) => t.status === "blocked").length,
        overdue: leaf.filter((t) => t.status !== "completed" && isPast(t.dueAt)).length,
      },
      statusBreakdown,
      recentActivity: activityViews(ctx).slice(0, 8),
      upcoming: deadlines.filter((x) => daysUntil(x.dueAt) >= 0 && daysUntil(x.dueAt) <= 21).slice(0, 8),
      overdue: deadlines.filter((x) => daysUntil(x.dueAt) < 0),
      needsYou: views.filter((t) => t.status === "client_feedback"),
    };
  },

  async listProjects(ctx) {
    await wait();
    contactFor(ctx);
    const all = clientTasks(ctx);
    return clientProjects(ctx).map((p) => summarise(ctx, p, all));
  },

  async getProject(ctx, projectId) {
    await wait();
    contactFor(ctx);
    // Scope gate 2: the project must belong to the active brand.
    const p = clientProjects(ctx).find((x) => x.id === projectId);
    if (!p) throw new PortalNotFoundError("This project");
    const all = clientTasks(ctx);
    return {
      project: summarise(ctx, p, all),
      milestones: milestoneViews(ctx).filter((m) => m.projectId === p.id),
      tasks: taskViews(ctx).filter((t) => t.projectId === p.id),
      activity: activityViews(ctx, (a) => a.projectId === p.id).slice(0, 12),
      documents: documentViews(ctx).filter((d) => d.projectId === p.id),
    };
  },

  async listTasks(ctx) {
    await wait();
    contactFor(ctx);
    return taskViews(ctx);
  },

  async getTask(ctx, taskId) {
    await wait();
    contactFor(ctx);
    const views = taskViews(ctx);
    // Scope gate 3: visible task of the active brand. Internal tasks 404 too.
    const task = views.find((t) => t.id === taskId);
    if (!task) throw new PortalNotFoundError("This task");
    const project = clientProjects(ctx).find((p) => p.id === task.projectId)!;
    const cs = visibleComments(ctx, taskId).map((c) => toPublicComment(ctx, c));
    const threads: CommentThread[] = cs
      .filter((c) => !c.parentId)
      .map((root) => ({ root, replies: cs.filter((r) => r.parentId === root.id) }));
    return {
      task,
      project,
      milestone: seedMilestones.find((m) => m.id === task.milestoneId) ?? null,
      parent: task.parentTaskId ? (views.find((t) => t.id === task.parentTaskId) ?? null) : null,
      subtasks: views.filter((t) => t.parentTaskId === task.id),
      // A dependency on an internal task is simply not shown.
      dependencies: task.dependsOn.map((id) => views.find((t) => t.id === id)).filter((t): t is TaskView => !!t),
      threads,
      documents: documentViews(ctx).filter((d) => d.taskId === task.id),
      activity: activityViews(ctx, (a) => a.taskId === task.id),
    };
  },

  async addComment(ctx, taskId, body, parentId) {
    await wait(260);
    contactFor(ctx);
    const task = clientTasks(ctx).find((t) => t.id === taskId);
    if (!task) throw new PortalNotFoundError("This task");
    const text = body.trim();
    if (!text) throw new Error("Write a comment first.");
    if (text.length > 4000) throw new Error("Comments are limited to 4,000 characters.");
    // Replies stay one level deep, as in NorthStar: replying to a reply
    // attaches to that reply's root.
    let root: ID | null = parentId;
    if (parentId) {
      const parent = visibleComments(ctx, taskId).find((c) => c.id === parentId);
      if (!parent) throw new PortalNotFoundError("That comment");
      root = parent.parentId ?? parent.id;
    }
    const now = new Date().toISOString();
    const comment = {
      id: newId("cm"),
      taskId,
      parentId: root,
      authorKind: "client" as const,
      authorId: ctx.contactId,
      body: text,
      createdAt: now,
      toClient: true,
    };
    writeState(ctx.contactId, (s) => ({
      ...s,
      comments: [...s.comments, comment],
      taskSeenAt: { ...s.taskSeenAt, [taskId]: now },
      activities: [
        ...s.activities,
        { id: newId("a"), clientId: ctx.clientId, projectId: task.projectId, taskId, kind: "comment", actorKind: "client", actorId: ctx.contactId, at: now },
      ],
    }));
    return toPublicComment(ctx, comment);
  },

  async markTaskSeen(ctx, taskId) {
    contactFor(ctx);
    if (!clientTasks(ctx).some((t) => t.id === taskId)) return;
    writeState(ctx.contactId, (s) => ({ ...s, taskSeenAt: { ...s.taskSeenAt, [taskId]: new Date().toISOString() } }));
  },

  async decide(ctx, taskId, decision, note) {
    await wait(320);
    contactFor(ctx);
    const task = clientTasks(ctx).find((t) => t.id === taskId);
    if (!task) throw new PortalNotFoundError("This task");
    // NorthStar only accepts a decision while the task is in approval.
    if (task.status !== "client_feedback") throw new Error("This task is not waiting for your feedback.");
    const now = new Date().toISOString();
    writeState(ctx.contactId, (s) => {
      const extraComments = note?.trim()
        ? [{ id: newId("cm"), taskId, parentId: null, authorKind: "client" as const, authorId: ctx.contactId, body: note.trim(), createdAt: now, toClient: true }]
        : [];
      return {
        ...s,
        decisions: { ...s.decisions, [taskId]: { decision, at: now } },
        comments: [...s.comments, ...extraComments],
        activities: [
          ...s.activities,
          {
            id: newId("a"),
            clientId: ctx.clientId,
            projectId: task.projectId,
            taskId,
            kind: "decision_given",
            actorKind: "client",
            actorId: ctx.contactId,
            text: decision === "approved" ? "Approved" : "Requested changes",
            at: now,
          },
        ],
      };
    });
  },

  async listTeam(ctx) {
    await wait();
    contactFor(ctx);
    const ps = clientProjects(ctx);
    const views = taskViews(ctx);
    const client = clients.find((c) => c.id === ctx.clientId)!;
    const leads = new Set([client.accountManagerId, client.assistantAccountManagerId].filter(Boolean) as ID[]);
    const ids = [...new Set([...leads, ...ps.flatMap((p) => p.memberIds)])];
    return ids
      .map((id) => {
        const e = publicEmployee(id);
        const mine = views.filter((t) => t.assigneeIds.includes(id));
        return {
          ...e,
          projects: ps.filter((p) => p.memberIds.includes(id) || p.managerId === id).map((p) => ({ id: p.id, name: p.name })),
          tasks: mine,
          activeTasks: mine.filter((t) => t.status !== "completed").length,
          completedTasks: mine.filter((t) => t.status === "completed").length,
          isAccountLead: leads.has(id),
        };
      })
      .sort((a, b) => Number(b.isAccountLead) - Number(a.isAccountLead) || b.activeTasks - a.activeTasks);
  },

  async listMilestones(ctx) {
    await wait();
    contactFor(ctx);
    return milestoneViews(ctx);
  },

  async listDocuments(ctx) {
    await wait();
    contactFor(ctx);
    return documentViews(ctx);
  },

  async listActivity(ctx, limit = 50) {
    await wait();
    contactFor(ctx);
    return activityViews(ctx).slice(0, limit);
  },

  async listNotifications(ctx) {
    await wait(180);
    contactFor(ctx);
    return notificationViews(ctx);
  },

  async markNotificationsRead(ctx, ids) {
    contactFor(ctx);
    const own = notificationViews(ctx).map((n) => n.id);
    const target = ids === "all" ? own : ids.filter((id) => own.includes(id));
    const now = new Date().toISOString();
    writeState(ctx.contactId, (s) => ({
      ...s,
      readNotifications: { ...s.readNotifications, ...Object.fromEntries(target.map((id) => [id, now])) },
    }));
  },

  async listThreads(ctx) {
    await wait();
    contactFor(ctx);
    return threadViews(ctx);
  },

  async createThread(ctx, subject, projectId, body) {
    await wait(300);
    contactFor(ctx);
    if (!subject.trim() || !body.trim()) throw new Error("Add a subject and a message.");
    if (projectId && !clientProjects(ctx).some((p) => p.id === projectId)) throw new PortalNotFoundError("This project");
    const now = new Date().toISOString();
    const thread: SupportThread = {
      id: newId("st"),
      clientId: ctx.clientId,
      projectId,
      subject: subject.trim(),
      status: "open",
      createdAt: now,
      messages: [{ id: newId("sm"), authorKind: "client", authorId: ctx.contactId, body: body.trim(), at: now }],
    };
    writeState(ctx.contactId, (s) => ({ ...s, threads: [...s.threads, thread], threadSeenAt: { ...s.threadSeenAt, [thread.id]: now } }));
    scheduleAutoAck(ctx, thread.id);
    return threadViews(ctx).find((t) => t.id === thread.id)!;
  },

  async postThreadMessage(ctx, threadId, body) {
    await wait(220);
    contactFor(ctx);
    if (!threadViews(ctx).some((t) => t.id === threadId)) throw new PortalNotFoundError("This conversation");
    const text = body.trim();
    if (!text) throw new Error("Write a message first.");
    const now = new Date().toISOString();
    writeState(ctx.contactId, (s) => ({
      ...s,
      threadMessages: {
        ...s.threadMessages,
        [threadId]: [...(s.threadMessages[threadId] ?? []), { id: newId("sm"), authorKind: "client", authorId: ctx.contactId, body: text, at: now }],
      },
      threadSeenAt: { ...s.threadSeenAt, [threadId]: now },
    }));
  },

  async markThreadSeen(ctx, threadId) {
    contactFor(ctx);
    writeState(ctx.contactId, (s) => ({ ...s, threadSeenAt: { ...s.threadSeenAt, [threadId]: new Date().toISOString() } }));
  },

  async getUnreadCounts(ctx) {
    contactFor(ctx);
    return {
      notifications: notificationViews(ctx).filter((n) => !n.read).length,
      messages: threadViews(ctx).reduce((n, t) => n + t.unread, 0),
      comments: taskViews(ctx).reduce((n, t) => n + t.unreadComments, 0),
    };
  },

  async updateProfile(ctx, patch) {
    await wait(300);
    const c = contactFor(ctx);
    const clean: ProfileOverrides = {};
    if (patch.name !== undefined) {
      const n = patch.name.trim();
      if (n.length < 2) throw new Error("Name must be at least 2 characters.");
      clean.name = n;
    }
    if (patch.designation !== undefined) clean.designation = patch.designation.trim();
    if (patch.phone !== undefined) {
      if (patch.phone && !/^[+\d][\d\s-]{6,}$/.test(patch.phone.trim())) throw new Error("Enter a valid phone number.");
      clean.phone = patch.phone.trim();
    }
    if (patch.timeZone !== undefined) clean.timeZone = patch.timeZone;
    writeState(ctx.contactId, (s) => ({ ...s, profile: { ...s.profile, ...clean } }));
    return userFromContact(c);
  },
};

/**
 * Demo only: the account manager acknowledges a new support conversation a
 * few seconds later, so the unread badge and live refresh can be seen working.
 * A real backend replaces this with a Socket.IO push of the team's reply.
 */
function scheduleAutoAck(ctx: PortalContext, threadId: ID) {
  const client = clients.find((c) => c.id === ctx.clientId);
  if (!client || typeof window === "undefined") return;
  window.setTimeout(() => {
    writeState(ctx.contactId, (s) => ({
      ...s,
      threadMessages: {
        ...s.threadMessages,
        [threadId]: [
          ...(s.threadMessages[threadId] ?? []),
          {
            id: newId("sm"),
            authorKind: "member",
            authorId: client.accountManagerId,
            body: "Thanks, we've got this. I'll come back to you within one working day. (Automatic acknowledgement — demo)",
            at: new Date().toISOString(),
          },
        ],
      },
    }));
  }, 4000);
}

/** The implementation the screens use. Swap for a NorthStar-backed one later. */
export const portalApi: ClientPortalApi = mockPortalApi;
