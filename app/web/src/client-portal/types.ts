/**
 * Client Portal — data model.
 *
 * Shapes mirror NorthStar (d:\Projects\cocoma\NorthStar\northstar, models in
 * apps/api/src/models). Field names follow NorthStar where the concept exists
 * there, so swapping the mock layer for NorthStar's /portal API is a mapping
 * exercise, not a rewrite. Where NorthStar has NO equivalent, the type says so
 * with "NOT IN NORTHSTAR": those are additions this portal proposes.
 *
 *   NorthStar entity     → portal type
 *   ------------------------------------------------------------
 *   Client               → PortalClient
 *   ClientContact        → ClientContact          (portal login)
 *   Profile              → Employee / PublicEmployee
 *   Department           → Employee.department (name only)
 *   ClientCampaign       → Project.deliverables   (agreed vs delivered)
 *   (none)               → Project, Milestone      NOT IN NORTHSTAR
 *   Task                 → Task
 *   TaskAttachment       → ProjectDocument
 *   Comment              → TaskComment
 *   TaskEvent            → Activity
 *   Notification         → PortalNotification
 *   Channel/Message      → SupportThread / SupportMessage
 */

export type ID = string;
/** ISO-8601 timestamp. */
export type ISODate = string;

/* ------------------------------------------------------------------ */
/* Clients and logins                                                 */
/* ------------------------------------------------------------------ */

/** NorthStar `Client` (a customer / brand). NorthStar has no status enum, only `archived`. */
export interface PortalClient {
  id: ID;
  name: string;
  industry: string;
  /** NorthStar `Client.accountManagerId` — the one owner of the account. */
  accountManagerId: ID;
  assistantAccountManagerId: ID | null;
  timeZone: string;
  /** Brand colour used for the client's avatar tile. */
  accent: string;
}

/**
 * NorthStar `ClientContact`: a portal login. One login can cover several
 * brands (`clientIds`), exactly as in NorthStar.
 *
 * `password` exists ONLY in this mock. A real backend stores a hash and the
 * browser never sees it.
 */
export interface ClientContact {
  id: ID;
  name: string;
  email: string;
  password: string;
  clientIds: ID[];
  designation: string;
  phone: string;
  company: string;
  timeZone: string;
  lastLoginAt: ISODate | null;
}

/** What the browser keeps about the signed-in contact. Never includes the password. */
export interface PortalUser {
  id: ID;
  name: string;
  email: string;
  designation: string;
  phone: string;
  company: string;
  timeZone: string;
  clientIds: ID[];
}

/* ------------------------------------------------------------------ */
/* People                                                             */
/* ------------------------------------------------------------------ */

/** NorthStar `Profile.agencyRoles[].role` — a designation, not a permission. */
export type AgencyRole =
  | "group_account_manager"
  | "senior_account_manager"
  | "account_manager"
  | "assistant_account_manager"
  | "executive";

/**
 * Internal employee record (NorthStar `Profile`). Contains fields a client must
 * never see (email, manager, access level). It never leaves the service layer:
 * components only ever receive `PublicEmployee`.
 */
export interface Employee {
  id: ID;
  name: string;
  /** `Profile.role` — free-text job title. */
  role: string;
  department: string;
  agencyRole: AgencyRole | null;
  /** Client-facing summary of what this person does on accounts. */
  responsibilities: string[];
  /* ---- internal only: stripped by toPublicEmployee() ---- */
  email: string;
  managerId: ID | null;
  accessLevel: "super_admin" | "admin" | "manager" | "editor" | "reader";
  workLocation: "office" | "remote";
}

/** The client-safe projection of an employee. */
export interface PublicEmployee {
  id: ID;
  name: string;
  designation: string;
  department: string;
  responsibilities: string[];
}

/* ------------------------------------------------------------------ */
/* Projects and milestones (NOT IN NORTHSTAR)                         */
/* ------------------------------------------------------------------ */

/** Stored project status. "Delayed" is derived (past due, or tasks at risk), never stored. */
export type ProjectStatus = "planning" | "active" | "on_hold" | "completed";

/** Status as shown to the client, including the derived "delayed". */
export type ProjectHealth = ProjectStatus | "delayed";

/** NorthStar `Task.priority` values, exactly. */
export type Priority = "urgent" | "high" | "normal" | "low";

/** NorthStar `ClientCampaign.deliverables[]`: agreed vs delivered counts. */
export interface Deliverable {
  id: ID;
  item: string;
  agreed: number;
  delivered: number;
}

/**
 * NOT IN NORTHSTAR. NorthStar hangs tasks directly off a Client; the nearest
 * grouping is `ClientCampaign`. A Project here = one engagement for one client,
 * carrying that campaign's deliverables.
 */
export interface Project {
  id: ID;
  clientId: ID;
  name: string;
  description: string;
  category: string;
  status: ProjectStatus;
  priority: Priority;
  startDate: ISODate;
  dueDate: ISODate;
  completedAt: ISODate | null;
  /** Project manager — usually the client's account manager. */
  managerId: ID;
  memberIds: ID[];
  deliverables: Deliverable[];
  /** Why it's on hold / at risk, worded for the client. */
  statusNote?: string;
}

/** NOT IN NORTHSTAR. */
export interface Milestone {
  id: ID;
  projectId: ID;
  title: string;
  description: string;
  dueDate: ISODate;
  completedAt: ISODate | null;
}

export type MilestoneState = "completed" | "ongoing" | "upcoming" | "overdue";

/* ------------------------------------------------------------------ */
/* Tasks                                                              */
/* ------------------------------------------------------------------ */

/**
 * The seven statuses the portal shows.
 *
 * NorthStar stores only `open | inprogress | approval | done`, plus separate
 * signals (`atRisk`, `clientDecision`, `needsDecisionFrom`). The portal status
 * is how those combine, see NORTHSTAR_STATUS_MAP in lib/status.ts.
 */
export type TaskStatus =
  | "not_started"
  | "in_progress"
  | "under_review"
  | "client_feedback"
  | "on_hold"
  | "completed"
  | "blocked";

/** NorthStar `Task.status` values, exactly. */
export type NorthStarTaskStatus = "open" | "inprogress" | "approval" | "done";

/** NorthStar `Task.clientDecision`, exactly. */
export type ClientDecision = "none" | "approved" | "changes";

export interface Task {
  id: ID;
  clientId: ID;
  /** NOT IN NORTHSTAR (tasks hang off the client there). */
  projectId: ID;
  milestoneId: ID | null;
  /** NorthStar subtasks are one level only. */
  parentTaskId: ID | null;
  title: string;
  /** Client-facing description. NorthStar's `notes` is an internal brief and is never shown. */
  description: string;
  status: TaskStatus;
  priority: Priority;
  /** NorthStar `assigneeIds[]` — several assignees. */
  assigneeIds: ID[];
  createdAt: ISODate;
  startDate: ISODate | null;
  dueAt: ISODate | null;
  completedAt: ISODate | null;
  updatedAt: ISODate;
  /** NOT IN NORTHSTAR (it only has subtask counts). null = not tracked for this task. */
  progress: number | null;
  /** NOT IN NORTHSTAR — dependencies don't exist there. */
  dependsOn: ID[];
  clientDecision: ClientDecision;
  /** Worded for the client; why it is blocked or on hold. */
  blockedReason?: string;
  /* ---- internal only: stripped by the service ---- */
  /** NorthStar `Task.visibleToClient`. Tasks with false never reach the portal. */
  visibleToClient: boolean;
  /** NorthStar `Task.notes` — internal brief. */
  internalNotes?: string;
}

/** What components receive: internal fields removed. */
export type PublicTask = Omit<Task, "visibleToClient" | "internalNotes">;

/* ------------------------------------------------------------------ */
/* Conversation                                                       */
/* ------------------------------------------------------------------ */

/** NorthStar `Comment.authorKind`. */
export type AuthorKind = "member" | "client";

/**
 * NorthStar `Comment`. Replies are one level deep (`parentId`). A team comment
 * is visible to the client only when `toClient` is true, as in NorthStar.
 */
export interface TaskComment {
  id: ID;
  taskId: ID;
  parentId: ID | null;
  authorKind: AuthorKind;
  /** Employee id (member) or ClientContact id (client). */
  authorId: ID;
  body: string;
  createdAt: ISODate;
  /** Member comments only: true = shared with the client. Client comments are always shared. */
  toClient: boolean;
}

/** A comment as the client sees it: author resolved, internal ones already filtered out. */
export interface PublicComment {
  id: ID;
  taskId: ID;
  parentId: ID | null;
  authorKind: AuthorKind;
  authorId: ID;
  authorName: string;
  authorRole: string;
  body: string;
  createdAt: ISODate;
  /** The signed-in contact wrote it. */
  mine: boolean;
  unread: boolean;
}

export interface CommentThread {
  root: PublicComment;
  replies: PublicComment[];
}

/* ------------------------------------------------------------------ */
/* Activity, notifications, documents, support                        */
/* ------------------------------------------------------------------ */

/**
 * Activity kinds. The first group is NorthStar `TaskEvent.kind` values the
 * client may see; the rest are portal additions.
 */
export type ActivityKind =
  | "assigned"
  | "status"
  | "done"
  | "due_changed"
  | "sent_for_review"
  | "decision_given"
  // portal additions
  | "task_created"
  | "comment"
  | "milestone_completed"
  | "document_shared";

export interface Activity {
  id: ID;
  clientId: ID;
  projectId: ID;
  taskId: ID | null;
  kind: ActivityKind;
  actorKind: AuthorKind;
  actorId: ID;
  /** Employee assigned, for kind "assigned". */
  subjectId?: ID;
  from?: TaskStatus;
  to?: TaskStatus;
  text?: string;
  at: ISODate;
}

/** Subset of NorthStar `Notification.kind` that fits a client, plus "milestone". */
export type NotificationKind =
  | "task_update"
  | "task_comment"
  | "task_assigned"
  | "milestone"
  | "deadline"
  | "needs_decision";

export interface PortalNotification {
  id: ID;
  clientId: ID;
  kind: NotificationKind;
  title: string;
  body: string;
  at: ISODate;
  href: string;
  /** Mock seed state; real read state lives per contact in the store. */
  readAt: ISODate | null;
}

export type DocumentCategory = "brief" | "contract" | "report" | "creative" | "deliverable";

/** NorthStar `TaskAttachment` / `ClientReport` shape. */
export interface ProjectDocument {
  id: ID;
  clientId: ID;
  projectId: ID;
  taskId: ID | null;
  name: string;
  mime: string;
  sizeBytes: number;
  category: DocumentCategory;
  uploadedById: ID;
  uploadedByKind: AuthorKind;
  uploadedAt: ISODate;
  version: number;
}

export interface SupportMessage {
  id: ID;
  authorKind: AuthorKind;
  authorId: ID;
  body: string;
  at: ISODate;
}

export interface SupportThread {
  id: ID;
  clientId: ID;
  projectId: ID | null;
  subject: string;
  status: "open" | "answered" | "closed";
  createdAt: ISODate;
  messages: SupportMessage[];
}

/* ------------------------------------------------------------------ */
/* View models                                                        */
/* ------------------------------------------------------------------ */

export interface ProjectSummary extends Project {
  health: ProjectHealth;
  progress: number;
  taskCounts: Record<TaskStatus, number> & { total: number };
  overdueTasks: number;
  nextMilestone: Milestone | null;
  team: PublicEmployee[];
  manager: PublicEmployee;
}

export interface DashboardData {
  client: PortalClient;
  projects: ProjectSummary[];
  totals: {
    projects: number;
    active: number;
    completed: number;
    onHold: number;
    delayed: number;
    overallProgress: number;
    employees: number;
    ongoingTasks: number;
    completedTasks: number;
    pendingTasks: number;
    feedbackRequired: number;
    blocked: number;
    overdue: number;
  };
  statusBreakdown: Record<TaskStatus, number>;
  recentActivity: ActivityView[];
  upcoming: DeadlineItem[];
  overdue: DeadlineItem[];
  needsYou: (PublicTask & { projectName: string })[];
}

export interface ActivityView extends Activity {
  actorName: string;
  subjectName?: string;
  taskTitle?: string;
  projectName: string;
}

export interface DeadlineItem {
  kind: "task" | "milestone" | "project";
  id: ID;
  title: string;
  projectId: ID;
  projectName: string;
  dueAt: ISODate;
  href: string;
  status?: TaskStatus;
}
