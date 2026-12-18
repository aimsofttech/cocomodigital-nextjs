import type { BadgeTone } from "../components/ui";
import type {
  ClientDecision,
  MilestoneState,
  NorthStarTaskStatus,
  Priority,
  ProjectHealth,
  TaskStatus,
} from "../types";

/** Display order for boards and breakdowns. */
export const TASK_STATUSES: TaskStatus[] = [
  "not_started",
  "in_progress",
  "under_review",
  "client_feedback",
  "on_hold",
  "blocked",
  "completed",
];

export const TASK_STATUS_META: Record<TaskStatus, { label: string; tone: BadgeTone; hint: string }> = {
  not_started: { label: "Not Started", tone: "slate", hint: "Planned, work has not begun yet." },
  in_progress: { label: "In Progress", tone: "blue", hint: "The team is working on it now." },
  under_review: { label: "Under Review", tone: "violet", hint: "Done by the team, being checked internally." },
  client_feedback: {
    label: "Client Feedback Required",
    tone: "yellow",
    hint: "Waiting on you: please approve or request changes.",
  },
  on_hold: { label: "On Hold", tone: "orange", hint: "Paused. The reason is noted on the task." },
  completed: { label: "Completed", tone: "green", hint: "Finished and signed off." },
  blocked: { label: "Blocked", tone: "red", hint: "Cannot move until something outside the task is resolved." },
};

/** Statuses that count as "pending" (not yet started or waiting). */
export const PENDING: TaskStatus[] = ["not_started", "on_hold", "blocked", "client_feedback"];
/** Statuses that count as "ongoing". */
export const ONGOING: TaskStatus[] = ["in_progress", "under_review"];

/**
 * How NorthStar's stored fields become a portal status, so a real API
 * response can be mapped without guessing. NorthStar has four statuses and
 * keeps the rest as separate signals:
 *
 *   open                                  → not_started
 *   open        + atRisk                  → blocked
 *   inprogress                            → in_progress
 *   inprogress  + atRisk                  → blocked
 *   approval    + clientDecision none     → client_feedback   (visibleToClient task in Review)
 *   approval    + clientDecision changes  → in_progress       (team is reworking)
 *   approval    + clientDecision approved → under_review      (waiting on the internal closer)
 *   done                                  → completed
 *
 * "on_hold" has no NorthStar field. It would need one (e.g. Task.onHold) or
 * come from an archived-but-not-done task.
 */
export function fromNorthStar(input: {
  status: NorthStarTaskStatus;
  atRisk?: boolean;
  clientDecision?: ClientDecision;
  onHold?: boolean;
}): TaskStatus {
  if (input.status === "done") return "completed";
  if (input.onHold) return "on_hold";
  if (input.atRisk) return "blocked";
  if (input.status === "open") return "not_started";
  if (input.status === "inprogress") return "in_progress";
  // approval
  if (input.clientDecision === "changes") return "in_progress";
  if (input.clientDecision === "approved") return "under_review";
  return "client_feedback";
}

export const PRIORITY_META: Record<Priority, { label: string; tone: BadgeTone; rank: number }> = {
  urgent: { label: "Urgent", tone: "red", rank: 4 },
  high: { label: "High", tone: "orange", rank: 3 },
  normal: { label: "Normal", tone: "neutral", rank: 2 },
  low: { label: "Low", tone: "slate", rank: 1 },
};

export const PROJECT_HEALTH_META: Record<ProjectHealth, { label: string; tone: BadgeTone }> = {
  planning: { label: "Planning", tone: "slate" },
  active: { label: "Active", tone: "blue" },
  on_hold: { label: "On Hold", tone: "orange" },
  completed: { label: "Completed", tone: "green" },
  delayed: { label: "Delayed", tone: "red" },
};

export const MILESTONE_META: Record<MilestoneState, { label: string; tone: BadgeTone }> = {
  completed: { label: "Completed", tone: "green" },
  ongoing: { label: "In Progress", tone: "blue" },
  upcoming: { label: "Upcoming", tone: "slate" },
  overdue: { label: "Overdue", tone: "red" },
};
