/**
 * Mock task comments and support threads (fictional).
 *
 * Comments follow NorthStar `Comment`: one level of replies via `parentId`,
 * `authorKind` member|client, and `toClient` on member comments. Comments with
 * `toClient: false` are internal team chatter. The service drops them, so a
 * client never sees them.
 */

import { daysFromNow as d, hoursAgo as h } from "../lib/dates";
import type { SupportThread, TaskComment } from "../types";

export const comments: TaskComment[] = [
  /* Key art — waiting on Priya */
  { id: "cm1", taskId: "t_le_keyart", parentId: null, authorKind: "member", authorId: "e_tara", toClient: true, createdAt: h(52), body: "First round of the premiere poster is up in Documents (v1). We went with the train-corridor concept you liked in the moodboard." },
  { id: "cm2", taskId: "t_le_keyart", parentId: "cm1", authorKind: "client", authorId: "ct_priya", toClient: true, createdAt: h(40), body: "Love the corridor. Can we make the title treatment bigger and push the lead's face a little left so it survives the 1:1 crop?" },
  { id: "cm3", taskId: "t_le_keyart", parentId: "cm1", authorKind: "member", authorId: "e_tara", toClient: true, createdAt: h(5), body: "Done in v2: title is 30% larger and the 1:1 / 4:5 crops are attached. Please approve or tell us what to change." },
  { id: "cm4", taskId: "t_le_keyart", parentId: null, authorKind: "member", authorId: "e_ritika", toClient: false, createdAt: h(4), body: "INTERNAL: if no approval by tomorrow, paid setup slips a day." },

  /* Episode promos */
  { id: "cm5", taskId: "t_le_promos", parentId: null, authorKind: "member", authorId: "e_dev", toClient: true, createdAt: h(30), body: "Episode 1 promo is approved and scheduled. Episode 2 is with our internal reviewer; episodes 3 and 4 are in the edit." },
  { id: "cm6", taskId: "t_le_promos", parentId: "cm5", authorKind: "client", authorId: "ct_priya", toClient: true, createdAt: h(26), body: "Great. Please avoid the ep 3 twist in the promo, our showrunner is very particular about that." },
  { id: "cm7", taskId: "t_le_promos", parentId: "cm5", authorKind: "member", authorId: "e_dev", toClient: true, createdAt: h(3), body: "Noted. The ep 3 promo stays on the chase sequence only, no twist footage." },

  /* Shorts blocked */
  { id: "cm8", taskId: "t_ly_shorts2", parentId: null, authorKind: "member", authorId: "e_vikram", toClient: true, createdAt: h(50), body: "We're ready to cut batch 2 as soon as the October footage lands. Anything from the 'Originals Live' sessions would be ideal." },
  { id: "cm9", taskId: "t_ly_shorts2", parentId: null, authorKind: "member", authorId: "e_ritika", toClient: true, createdAt: h(26), body: "Gentle reminder on the footage. Each day of delay moves the batch by a day; we've marked the task as blocked for now." },

  /* Monthly report */
  { id: "cm10", taskId: "t_ly_report", parentId: null, authorKind: "member", authorId: "e_rohit", toClient: true, createdAt: h(10), body: "Draft is in internal review. Headline: Shorts views up 38% month on month." },

  /* Saffron lyric video */
  { id: "cm11", taskId: "t_ss_lyric", parentId: null, authorKind: "member", authorId: "e_imran", toClient: true, createdAt: h(28), body: "Lyric video v2 is ready for your review. Typography follows the cover art; the romanised lines sit below the Hindi." },
  { id: "cm12", taskId: "t_ss_lyric", parentId: "cm11", authorKind: "client", authorId: "ct_rahul", toClient: true, createdAt: h(20), body: "Looks beautiful. One fix: the second chorus line is 'phir se', not 'fir se'." },
  { id: "cm13", taskId: "t_ss_lyric", parentId: "cm11", authorKind: "member", authorId: "e_imran", toClient: true, createdAt: h(2), body: "Fixed in v3 and checked every chorus. Ready for your final approval." },

  /* Saffron reels */
  { id: "cm14", taskId: "t_ss_reels", parentId: null, authorKind: "member", authorId: "e_sana", toClient: true, createdAt: h(6), body: "Five of twelve cuts are done. The rest follow once the lyric video is locked, so the captions match." },

  /* Aura dialogue promos */
  { id: "cm15", taskId: "t_af_dialogue", parentId: null, authorKind: "member", authorId: "e_nisha", toClient: true, createdAt: h(44), body: "All five dialogue promos are ready. Promos 2 and 4 contain lines your legal team flagged earlier; we need their clearance before release." },
  { id: "cm16", taskId: "t_af_dialogue", parentId: null, authorKind: "member", authorId: "e_nisha", toClient: false, createdAt: h(40), body: "INTERNAL: keep a backup cut without those lines ready." },

  /* Aura song */
  { id: "cm17", taskId: "t_af_song", parentId: null, authorKind: "member", authorId: "e_imran", toClient: true, createdAt: h(4), body: "Lyric video is in our internal review. We'll share it with you tomorrow." },

  /* Vista */
  { id: "cm18", taskId: "t_vs_finale", parentId: null, authorKind: "member", authorId: "e_arjun", toClient: true, createdAt: h(18), body: "We're blocked on the broadcaster's final cut. As soon as it arrives we can turn the package around in 24 hours." },
  { id: "cm19", taskId: "t_vs_finale", parentId: "cm18", authorKind: "client", authorId: "ct_ananya", toClient: true, createdAt: h(16), body: "Chasing them today. Expect it by tomorrow evening." },
  { id: "cm20", taskId: "t_vs_recap", parentId: null, authorKind: "member", authorId: "e_sana", toClient: true, createdAt: h(9), body: "Season recap v1 is uploaded as an unlisted video; the link is in Documents. Please review the contestant order." },
];

export const supportThreads: SupportThread[] = [
  {
    id: "st_lumen_footage",
    clientId: "c_lumen",
    projectId: "p_lumen_yt",
    subject: "Upload link for October footage",
    status: "answered",
    createdAt: d(-3),
    messages: [
      { id: "sm1", authorKind: "client", authorId: "ct_priya", at: d(-3, 11), body: "Where should our post team upload the October session footage?" },
      { id: "sm2", authorKind: "member", authorId: "e_ritika", at: d(-3, 12, 15), body: "Here's the shared upload folder (dummy link): files.cocoma.example/lumen/oct. Anything up to 200 GB works. We'll start cutting the same day." },
    ],
  },
  {
    id: "st_lumen_invoice",
    clientId: "c_lumen",
    projectId: null,
    subject: "Can we add a second reviewer to the portal?",
    status: "open",
    createdAt: d(-1),
    messages: [
      { id: "sm3", authorKind: "client", authorId: "ct_priya", at: d(-1, 16), body: "Our content head would like her own login to approve creatives. Is that possible?" },
    ],
  },
  {
    id: "st_saffron_date",
    clientId: "c_saffron",
    projectId: "p_saffron_single",
    subject: "Release date confirmation",
    status: "answered",
    createdAt: d(-6),
    messages: [
      { id: "sm4", authorKind: "client", authorId: "ct_rahul", at: d(-6, 10), body: "Confirming the single releases on the 8th as planned." },
      { id: "sm5", authorKind: "member", authorId: "e_arjun", at: d(-6, 10, 40), body: "Confirmed, the whole plan is built around that date. The Reels kit lands two days before." },
    ],
  },
  {
    id: "st_aura_legal",
    clientId: "c_aura",
    projectId: "p_aura_film",
    subject: "Legal clearance contact",
    status: "open",
    createdAt: d(-2),
    messages: [
      { id: "sm6", authorKind: "member", authorId: "e_nisha", at: d(-2, 15), body: "Who in your legal team should we send the dialogue promos to directly?" },
    ],
  },
];
