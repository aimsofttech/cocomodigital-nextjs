/**
 * Mock projects and milestones (fictional).
 *
 * NorthStar has no Project or Milestone model; tasks hang off a Client. These
 * are the grouping this portal proposes. Each project carries the
 * agreed-vs-delivered deliverables NorthStar keeps on `ClientCampaign`.
 */

import { daysFromNow as d } from "../lib/dates";
import type { Milestone, Project } from "../types";

export const projects: Project[] = [
  /* ---------------- Lumen Streaming ---------------- */
  {
    id: "p_lumen_launch",
    clientId: "c_lumen",
    name: "Midnight Express — Web-Series Launch",
    description:
      "End-to-end launch campaign for the eight-episode thriller: trailers, episode promos, key art, social rollout and paid promotion across YouTube and Instagram.",
    category: "Web-series promotion",
    status: "active",
    priority: "high",
    startDate: d(-42),
    dueDate: d(21),
    completedAt: null,
    managerId: "e_ritika",
    memberIds: ["e_ritika", "e_kabir", "e_dev", "e_sana", "e_tara", "e_imran", "e_meher", "e_aditya", "e_zoya"],
    deliverables: [
      { id: "dl1", item: "Trailer cuts", agreed: 3, delivered: 2 },
      { id: "dl2", item: "Episode promos", agreed: 16, delivered: 9 },
      { id: "dl3", item: "Thumbnails & key art", agreed: 24, delivered: 15 },
      { id: "dl4", item: "Social posts", agreed: 40, delivered: 22 },
    ],
  },
  {
    id: "p_lumen_yt",
    clientId: "c_lumen",
    name: "Lumen Originals — YouTube Channel Growth",
    description:
      "Monthly retainer to grow the Lumen Originals channel: SEO packaging, Shorts programme, upload schedule and performance reporting.",
    category: "Channel growth",
    status: "active",
    priority: "normal",
    startDate: d(-75),
    dueDate: d(45),
    completedAt: null,
    managerId: "e_ritika",
    memberIds: ["e_ritika", "e_vikram", "e_sana", "e_tara", "e_rohit"],
    deliverables: [
      { id: "dl1", item: "Shorts published", agreed: 30, delivered: 17 },
      { id: "dl2", item: "Long-form uploads packaged", agreed: 12, delivered: 8 },
      { id: "dl3", item: "Monthly reports", agreed: 4, delivered: 2 },
    ],
    statusNote: "The Shorts programme is behind schedule: raw footage for October has not arrived yet.",
  },
  {
    id: "p_lumen_s1",
    clientId: "c_lumen",
    name: "Kitchen Tales S1 — Promotion",
    description: "Promotion of the first season of the food docu-series, from teaser to finale.",
    category: "Web-series promotion",
    status: "completed",
    priority: "normal",
    startDate: d(-160),
    dueDate: d(-62),
    completedAt: d(-64),
    managerId: "e_ritika",
    memberIds: ["e_ritika", "e_dev", "e_tara", "e_meher"],
    deliverables: [
      { id: "dl1", item: "Episode promos", agreed: 10, delivered: 10 },
      { id: "dl2", item: "Thumbnails", agreed: 10, delivered: 10 },
      { id: "dl3", item: "Social posts", agreed: 30, delivered: 30 },
    ],
  },

  /* ---------------- Saffron Beats ---------------- */
  {
    id: "p_saffron_single",
    clientId: "c_saffron",
    name: "Monsoon Single — “Baarish Phir Se”",
    description:
      "Release campaign for the monsoon single: lyric video, visualiser, Reels kit, playlist pitching support and a seven-day paid push.",
    category: "Music promotion",
    status: "active",
    priority: "urgent",
    startDate: d(-18),
    dueDate: d(12),
    completedAt: null,
    managerId: "e_arjun",
    memberIds: ["e_arjun", "e_imran", "e_sana", "e_tara", "e_meher", "e_aditya", "e_zoya"],
    deliverables: [
      { id: "dl1", item: "Lyric video", agreed: 1, delivered: 0 },
      { id: "dl2", item: "Reels kit (9:16 cuts)", agreed: 12, delivered: 5 },
      { id: "dl3", item: "Cover art variants", agreed: 4, delivered: 4 },
    ],
  },
  {
    id: "p_saffron_catalog",
    clientId: "c_saffron",
    name: "Catalog Channel Revamp",
    description: "Re-packaging 120 back-catalogue tracks with new thumbnails, descriptions and playlists.",
    category: "Channel growth",
    status: "on_hold",
    priority: "low",
    startDate: d(-50),
    dueDate: d(60),
    completedAt: null,
    managerId: "e_arjun",
    memberIds: ["e_arjun", "e_vikram", "e_tara"],
    deliverables: [
      { id: "dl1", item: "Tracks re-packaged", agreed: 120, delivered: 34 },
      { id: "dl2", item: "Playlists built", agreed: 15, delivered: 4 },
    ],
    statusNote: "Paused at your request until the label's rights audit is complete.",
  },

  /* ---------------- Aura Pictures ---------------- */
  {
    id: "p_aura_film",
    clientId: "c_aura",
    name: "“The Last Ferry” — Film Marketing",
    description:
      "Digital marketing for the theatrical release: trailer launch, character posters, behind-the-scenes series and the release-week push.",
    category: "Film promotion",
    status: "active",
    priority: "urgent",
    startDate: d(-58),
    dueDate: d(30),
    completedAt: null,
    managerId: "e_nisha",
    memberIds: ["e_nisha", "e_kabir", "e_dev", "e_imran", "e_tara", "e_meher", "e_aditya", "e_zoya", "e_rohit"],
    deliverables: [
      { id: "dl1", item: "Trailers & teasers", agreed: 4, delivered: 3 },
      { id: "dl2", item: "Character posters", agreed: 6, delivered: 6 },
      { id: "dl3", item: "BTS episodes", agreed: 5, delivered: 2 },
    ],
  },
  {
    id: "p_aura_festival",
    clientId: "c_aura",
    name: "Festival Circuit Assets",
    description: "Press kit, festival trailer and one-sheet for the international festival submissions.",
    category: "Film promotion",
    status: "planning",
    priority: "normal",
    startDate: d(6),
    dueDate: d(62),
    completedAt: null,
    managerId: "e_nisha",
    memberIds: ["e_nisha", "e_dev", "e_tara", "e_zoya"],
    deliverables: [
      { id: "dl1", item: "Press kit", agreed: 1, delivered: 0 },
      { id: "dl2", item: "Festival trailer", agreed: 1, delivered: 0 },
    ],
  },

  /* ---------------- Vista Reality ---------------- */
  {
    id: "p_vista_show",
    clientId: "c_vista",
    name: "Dance Nation S2 — Digital Rollout",
    description:
      "Weekly episode highlights, contestant spotlights and voting pushes for the second season of the dance reality show.",
    category: "Reality show promotion",
    status: "active",
    priority: "high",
    startDate: d(-35),
    dueDate: d(-2),
    completedAt: null,
    managerId: "e_arjun",
    memberIds: ["e_arjun", "e_sana", "e_imran", "e_meher", "e_vikram"],
    deliverables: [
      { id: "dl1", item: "Episode highlights", agreed: 10, delivered: 8 },
      { id: "dl2", item: "Contestant spotlights", agreed: 12, delivered: 12 },
      { id: "dl3", item: "Voting push posts", agreed: 20, delivered: 14 },
    ],
    statusNote: "The finale edit is waiting for the broadcaster's final cut, which moved the end date.",
  },
];

export const milestones: Milestone[] = [
  // Midnight Express
  { id: "m_le_1", projectId: "p_lumen_launch", title: "Campaign strategy approved", description: "Positioning, calendar and budget split signed off.", dueDate: d(-38), completedAt: d(-39) },
  { id: "m_le_2", projectId: "p_lumen_launch", title: "Official trailer live", description: "Trailer published on YouTube and cut-downs on Instagram.", dueDate: d(-12), completedAt: d(-11) },
  { id: "m_le_3", projectId: "p_lumen_launch", title: "Premiere week rollout", description: "Episode promos, countdown posts and paid push for premiere week.", dueDate: d(6), completedAt: null },
  { id: "m_le_4", projectId: "p_lumen_launch", title: "Post-launch report", description: "Performance report and learnings for season two.", dueDate: d(21), completedAt: null },
  // Lumen YouTube
  { id: "m_ly_1", projectId: "p_lumen_yt", title: "Channel audit delivered", description: "Packaging, playlists and upload cadence audit.", dueDate: d(-68), completedAt: d(-67) },
  { id: "m_ly_2", projectId: "p_lumen_yt", title: "Shorts programme — batch 2", description: "Fifteen Shorts cut and scheduled.", dueDate: d(-4), completedAt: null },
  { id: "m_ly_3", projectId: "p_lumen_yt", title: "Quarter review", description: "Growth review against the quarter's targets.", dueDate: d(40), completedAt: null },
  // Kitchen Tales
  { id: "m_lk_1", projectId: "p_lumen_s1", title: "Teaser launch", description: "Season teaser across platforms.", dueDate: d(-140), completedAt: d(-141) },
  { id: "m_lk_2", projectId: "p_lumen_s1", title: "Finale & wrap report", description: "Finale promotion and season report.", dueDate: d(-62), completedAt: d(-64) },
  // Saffron single
  { id: "m_ss_1", projectId: "p_saffron_single", title: "Cover art locked", description: "Final cover art and variants approved.", dueDate: d(-10), completedAt: d(-11) },
  { id: "m_ss_2", projectId: "p_saffron_single", title: "Lyric video approved", description: "Lyric video signed off for release day.", dueDate: d(3), completedAt: null },
  { id: "m_ss_3", projectId: "p_saffron_single", title: "Release day", description: "Single goes live with the full Reels kit.", dueDate: d(8), completedAt: null },
  { id: "m_ss_4", projectId: "p_saffron_single", title: "Paid push wrap-up", description: "Seven-day paid push ends; results shared.", dueDate: d(12), completedAt: null },
  // Saffron catalog
  { id: "m_sc_1", projectId: "p_saffron_catalog", title: "First 30 tracks re-packaged", description: "Pilot batch live.", dueDate: d(-30), completedAt: d(-31) },
  { id: "m_sc_2", projectId: "p_saffron_catalog", title: "Remaining catalogue", description: "Resumes after the rights audit.", dueDate: d(55), completedAt: null },
  // Aura film
  { id: "m_af_1", projectId: "p_aura_film", title: "Teaser launch", description: "First-look teaser and poster.", dueDate: d(-50), completedAt: d(-50) },
  { id: "m_af_2", projectId: "p_aura_film", title: "Trailer launch", description: "Official trailer premiere.", dueDate: d(-16), completedAt: d(-17) },
  { id: "m_af_3", projectId: "p_aura_film", title: "Music launch", description: "Song releases and lyric videos.", dueDate: d(9), completedAt: null },
  { id: "m_af_4", projectId: "p_aura_film", title: "Release week", description: "Release-week campaign and ticketing push.", dueDate: d(30), completedAt: null },
  // Aura festival
  { id: "m_fe_1", projectId: "p_aura_festival", title: "Press kit draft", description: "First draft of the press kit.", dueDate: d(25), completedAt: null },
  { id: "m_fe_2", projectId: "p_aura_festival", title: "Submission package", description: "Trailer, one-sheet and press kit delivered.", dueDate: d(62), completedAt: null },
  // Vista
  { id: "m_vs_1", projectId: "p_vista_show", title: "Contestant spotlights complete", description: "All twelve spotlights published.", dueDate: d(-12), completedAt: d(-13) },
  { id: "m_vs_2", projectId: "p_vista_show", title: "Finale highlights", description: "Finale highlight package and voting wrap.", dueDate: d(-2), completedAt: null },
];
