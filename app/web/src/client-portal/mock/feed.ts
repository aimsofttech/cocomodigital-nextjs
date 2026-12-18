/**
 * Mock activity log, notifications and documents (fictional).
 *
 * Activity follows NorthStar `TaskEvent` (kind, actor, from/to, at), with a
 * few portal additions. Notifications follow NorthStar `Notification`.
 * Documents follow `TaskAttachment` / `ClientReport`.
 */

import { daysFromNow as d, hoursAgo as h } from "../lib/dates";
import type { Activity, PortalNotification, ProjectDocument } from "../types";

export const activities: Activity[] = [
  // Lumen
  { id: "a1", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: "t_le_promos", kind: "comment", actorKind: "member", actorId: "e_dev", at: h(3) },
  { id: "a2", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: "t_le_keyart", kind: "status", actorKind: "member", actorId: "e_tara", from: "in_progress", to: "client_feedback", at: h(5) },
  { id: "a3", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: "t_le_promo_ep2", kind: "sent_for_review", actorKind: "member", actorId: "e_sana", at: h(8) },
  { id: "a4", clientId: "c_lumen", projectId: "p_lumen_yt", taskId: "t_ly_report", kind: "sent_for_review", actorKind: "member", actorId: "e_rohit", at: h(10) },
  { id: "a5", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: "t_le_social", kind: "assigned", actorKind: "member", actorId: "e_ritika", subjectId: "e_zoya", at: h(20) },
  { id: "a6", clientId: "c_lumen", projectId: "p_lumen_yt", taskId: "t_ly_shorts2", kind: "status", actorKind: "member", actorId: "e_ritika", from: "in_progress", to: "blocked", at: h(26) },
  { id: "a7", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: "t_le_promo_ep1", kind: "done", actorKind: "member", actorId: "e_dev", at: d(-3, 17) },
  { id: "a8", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: "t_le_paid", kind: "task_created", actorKind: "member", actorId: "e_ritika", at: d(-6, 11) },
  { id: "a9", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: null, kind: "milestone_completed", actorKind: "member", actorId: "e_ritika", text: "Official trailer live", at: d(-11, 18) },
  { id: "a10", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: "t_le_trailer", kind: "decision_given", actorKind: "client", actorId: "ct_priya", text: "Approved", at: d(-11, 15) },
  { id: "a11", clientId: "c_lumen", projectId: "p_lumen_yt", taskId: "t_ly_thumbs", kind: "document_shared", actorKind: "member", actorId: "e_tara", text: "Thumbnail variants — batch A.zip", at: h(30) },
  // Saffron
  { id: "a12", clientId: "c_saffron", projectId: "p_saffron_single", taskId: "t_ss_lyric", kind: "comment", actorKind: "member", actorId: "e_imran", at: h(2) },
  { id: "a13", clientId: "c_saffron", projectId: "p_saffron_single", taskId: "t_ss_reels", kind: "status", actorKind: "member", actorId: "e_sana", from: "not_started", to: "in_progress", at: d(-7, 10) },
  { id: "a14", clientId: "c_saffron", projectId: "p_saffron_single", taskId: "t_ss_calendar", kind: "sent_for_review", actorKind: "member", actorId: "e_meher", at: h(14) },
  { id: "a15", clientId: "c_saffron", projectId: "p_saffron_single", taskId: null, kind: "milestone_completed", actorKind: "member", actorId: "e_arjun", text: "Cover art locked", at: d(-11, 16) },
  { id: "a16", clientId: "c_saffron", projectId: "p_saffron_single", taskId: "t_ss_reels", kind: "assigned", actorKind: "member", actorId: "e_arjun", subjectId: "e_zoya", at: d(-5, 12) },
  { id: "a17", clientId: "c_saffron", projectId: "p_saffron_catalog", taskId: "t_sc_rest", kind: "status", actorKind: "member", actorId: "e_arjun", from: "in_progress", to: "on_hold", at: d(-20, 11) },
  // Aura
  { id: "a18", clientId: "c_aura", projectId: "p_aura_film", taskId: "t_af_song", kind: "sent_for_review", actorKind: "member", actorId: "e_imran", at: h(4) },
  { id: "a19", clientId: "c_aura", projectId: "p_aura_film", taskId: "t_af_bts", kind: "status", actorKind: "member", actorId: "e_dev", from: "not_started", to: "in_progress", at: d(-10, 11) },
  { id: "a20", clientId: "c_aura", projectId: "p_aura_film", taskId: "t_af_dialogue", kind: "status", actorKind: "member", actorId: "e_nisha", from: "under_review", to: "client_feedback", at: h(44) },
  { id: "a21", clientId: "c_aura", projectId: "p_aura_film", taskId: null, kind: "milestone_completed", actorKind: "member", actorId: "e_nisha", text: "Trailer launch", at: d(-17, 19) },
  { id: "a22", clientId: "c_aura", projectId: "p_aura_festival", taskId: "t_fe_presskit", kind: "task_created", actorKind: "member", actorId: "e_nisha", at: d(-3, 10) },
  { id: "a23", clientId: "c_aura", projectId: "p_aura_film", taskId: "t_af_release", kind: "assigned", actorKind: "member", actorId: "e_nisha", subjectId: "e_rohit", at: d(-5, 14) },
  // Vista
  { id: "a24", clientId: "c_vista", projectId: "p_vista_show", taskId: "t_vs_finale", kind: "status", actorKind: "member", actorId: "e_arjun", from: "in_progress", to: "blocked", at: h(18) },
  { id: "a25", clientId: "c_vista", projectId: "p_vista_show", taskId: "t_vs_recap", kind: "status", actorKind: "member", actorId: "e_sana", from: "in_progress", to: "client_feedback", at: h(9) },
  { id: "a26", clientId: "c_vista", projectId: "p_vista_show", taskId: "t_vs_finale", kind: "due_changed", actorKind: "member", actorId: "e_arjun", text: "Moved after the broadcaster's delay", at: h(17) },
  { id: "a27", clientId: "c_vista", projectId: "p_vista_show", taskId: null, kind: "milestone_completed", actorKind: "member", actorId: "e_arjun", text: "Contestant spotlights complete", at: d(-13, 18) },
];

export const notifications: PortalNotification[] = [
  // Lumen
  { id: "n1", clientId: "c_lumen", kind: "needs_decision", title: "Your approval is needed", body: "Key art — premiere poster set is ready for your review.", at: h(5), href: "/client-portal/tasks/t_le_keyart", readAt: null },
  { id: "n2", clientId: "c_lumen", kind: "task_comment", title: "New comment from Dev Patel", body: "Noted. The ep 3 promo stays on the chase sequence only…", at: h(3), href: "/client-portal/tasks/t_le_promos", readAt: null },
  { id: "n3", clientId: "c_lumen", kind: "task_update", title: "Shorts batch 2 is blocked", body: "Waiting for the October raw footage from your team.", at: h(26), href: "/client-portal/tasks/t_ly_shorts2", readAt: null },
  { id: "n4", clientId: "c_lumen", kind: "task_assigned", title: "Zoya Khan joined a task", body: "Assigned to Premiere-week social calendar.", at: h(20), href: "/client-portal/tasks/t_le_social", readAt: h(18) },
  { id: "n5", clientId: "c_lumen", kind: "deadline", title: "Milestone in 6 days", body: "Premiere week rollout is due soon.", at: h(12), href: "/client-portal/milestones", readAt: null },
  { id: "n6", clientId: "c_lumen", kind: "milestone", title: "Milestone completed", body: "Official trailer live — Midnight Express.", at: d(-11, 18), href: "/client-portal/projects/p_lumen_launch", readAt: d(-11, 20) },
  // Saffron
  { id: "n7", clientId: "c_saffron", kind: "needs_decision", title: "Lyric video v3 is ready", body: "Please approve or request changes before release.", at: h(2), href: "/client-portal/tasks/t_ss_lyric", readAt: null },
  { id: "n8", clientId: "c_saffron", kind: "task_update", title: "Posting plan in review", body: "Release-week posting plan moved to Under Review.", at: h(14), href: "/client-portal/tasks/t_ss_calendar", readAt: null },
  { id: "n9", clientId: "c_saffron", kind: "deadline", title: "Release day in 8 days", body: "Monsoon single release milestone.", at: h(24), href: "/client-portal/milestones", readAt: h(20) },
  // Aura
  { id: "n10", clientId: "c_aura", kind: "needs_decision", title: "Legal clearance needed", body: "Dialogue promos 2 and 4 need your legal team's sign-off. Overdue.", at: h(44), href: "/client-portal/tasks/t_af_dialogue", readAt: null },
  { id: "n11", clientId: "c_aura", kind: "task_assigned", title: "Rohit Verma joined a task", body: "Assigned to Release-week media plan.", at: d(-5, 14), href: "/client-portal/tasks/t_af_release", readAt: d(-5, 16) },
  { id: "n12", clientId: "c_aura", kind: "milestone", title: "Milestone completed", body: "Trailer launch — The Last Ferry.", at: d(-17, 19), href: "/client-portal/projects/p_aura_film", readAt: d(-17, 20) },
  // Vista
  { id: "n13", clientId: "c_vista", kind: "needs_decision", title: "Season recap ready for review", body: "Please check the contestant order.", at: h(9), href: "/client-portal/tasks/t_vs_recap", readAt: null },
  { id: "n14", clientId: "c_vista", kind: "deadline", title: "Project past its end date", body: "Dance Nation S2 rollout is 2 days past due.", at: h(16), href: "/client-portal/projects/p_vista_show", readAt: null },
];

const MB = 1024 * 1024;

export const documents: ProjectDocument[] = [
  { id: "doc1", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: "t_le_strategy", name: "Midnight Express — launch strategy.pdf", mime: "application/pdf", sizeBytes: 4.2 * MB, category: "brief", uploadedById: "e_ritika", uploadedByKind: "member", uploadedAt: d(-39), version: 2 },
  { id: "doc2", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: null, name: "Statement of work — Midnight Express.pdf", mime: "application/pdf", sizeBytes: 1.1 * MB, category: "contract", uploadedById: "e_ritika", uploadedByKind: "member", uploadedAt: d(-42), version: 1 },
  { id: "doc3", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: "t_le_trailer", name: "Official trailer — final master.mp4", mime: "video/mp4", sizeBytes: 1.8 * 1024 * MB, category: "deliverable", uploadedById: "e_dev", uploadedByKind: "member", uploadedAt: d(-11), version: 3 },
  { id: "doc4", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: "t_le_keyart", name: "Premiere poster set — v2.zip", mime: "application/zip", sizeBytes: 86 * MB, category: "creative", uploadedById: "e_tara", uploadedByKind: "member", uploadedAt: h(5), version: 2 },
  { id: "doc5", clientId: "c_lumen", projectId: "p_lumen_launch", taskId: null, name: "Show bible & character notes.docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", sizeBytes: 2.4 * MB, category: "brief", uploadedById: "ct_priya", uploadedByKind: "client", uploadedAt: d(-41), version: 1 },
  { id: "doc6", clientId: "c_lumen", projectId: "p_lumen_yt", taskId: "t_ly_audit", name: "Channel audit & packaging guide.pdf", mime: "application/pdf", sizeBytes: 6.8 * MB, category: "report", uploadedById: "e_vikram", uploadedByKind: "member", uploadedAt: d(-67), version: 1 },
  { id: "doc7", clientId: "c_lumen", projectId: "p_lumen_yt", taskId: "t_ly_thumbs", name: "Thumbnail variants — batch A.zip", mime: "application/zip", sizeBytes: 42 * MB, category: "creative", uploadedById: "e_tara", uploadedByKind: "member", uploadedAt: h(30), version: 1 },
  { id: "doc8", clientId: "c_lumen", projectId: "p_lumen_yt", taskId: null, name: "October performance report.pdf", mime: "application/pdf", sizeBytes: 3.1 * MB, category: "report", uploadedById: "e_rohit", uploadedByKind: "member", uploadedAt: d(-28), version: 1 },
  { id: "doc9", clientId: "c_lumen", projectId: "p_lumen_s1", taskId: "t_lk_wrap", name: "Kitchen Tales S1 — wrap report.pdf", mime: "application/pdf", sizeBytes: 5.5 * MB, category: "report", uploadedById: "e_ritika", uploadedByKind: "member", uploadedAt: d(-64), version: 1 },
  { id: "doc10", clientId: "c_saffron", projectId: "p_saffron_single", taskId: "t_ss_cover", name: "Baarish Phir Se — cover art pack.zip", mime: "application/zip", sizeBytes: 24 * MB, category: "creative", uploadedById: "e_tara", uploadedByKind: "member", uploadedAt: d(-11), version: 2 },
  { id: "doc11", clientId: "c_saffron", projectId: "p_saffron_single", taskId: "t_ss_lyric", name: "Lyric video — v3.mp4", mime: "video/mp4", sizeBytes: 640 * MB, category: "deliverable", uploadedById: "e_imran", uploadedByKind: "member", uploadedAt: h(2), version: 3 },
  { id: "doc12", clientId: "c_saffron", projectId: "p_saffron_single", taskId: null, name: "Lyrics sheet (final).pdf", mime: "application/pdf", sizeBytes: 0.2 * MB, category: "brief", uploadedById: "ct_rahul", uploadedByKind: "client", uploadedAt: d(-16), version: 1 },
  { id: "doc13", clientId: "c_saffron", projectId: "p_saffron_catalog", taskId: "t_sc_pilot", name: "Catalog pilot — results.pdf", mime: "application/pdf", sizeBytes: 2.2 * MB, category: "report", uploadedById: "e_vikram", uploadedByKind: "member", uploadedAt: d(-31), version: 1 },
  { id: "doc14", clientId: "c_aura", projectId: "p_aura_film", taskId: "t_af_posters", name: "Character posters — final.zip", mime: "application/zip", sizeBytes: 210 * MB, category: "creative", uploadedById: "e_tara", uploadedByKind: "member", uploadedAt: d(-26), version: 2 },
  { id: "doc15", clientId: "c_aura", projectId: "p_aura_film", taskId: "t_af_dialogue", name: "Dialogue promos 1–5.zip", mime: "application/zip", sizeBytes: 380 * MB, category: "deliverable", uploadedById: "e_dev", uploadedByKind: "member", uploadedAt: h(44), version: 1 },
  { id: "doc16", clientId: "c_aura", projectId: "p_aura_film", taskId: null, name: "Marketing agreement — The Last Ferry.pdf", mime: "application/pdf", sizeBytes: 0.9 * MB, category: "contract", uploadedById: "e_nisha", uploadedByKind: "member", uploadedAt: d(-58), version: 1 },
  { id: "doc17", clientId: "c_vista", projectId: "p_vista_show", taskId: "t_vs_recap", name: "Season recap — v1 (unlisted link).pdf", mime: "application/pdf", sizeBytes: 0.1 * MB, category: "deliverable", uploadedById: "e_sana", uploadedByKind: "member", uploadedAt: h(9), version: 1 },
  { id: "doc18", clientId: "c_vista", projectId: "p_vista_show", taskId: null, name: "Season 2 rollout plan.pdf", mime: "application/pdf", sizeBytes: 1.7 * MB, category: "brief", uploadedById: "e_arjun", uploadedByKind: "member", uploadedAt: d(-35), version: 1 },
];
