// Pure, client-side Link Analyzer logic — no React, no I/O.
// Kept separate from the component so the rules (normalization, dedupe,
// per-group counts, pairwise overlap, session-tagged buckets) can be
// tested on their own. The comment generator never touches this file.

import { hhmmToMin, type Group } from "./manageLogic";
import { isOwnLink } from "./authLogic";
import { sessionDefs, type Language } from "./i18n";

export type ParsedLink = { user: string; id: string; url: string };

export type AnalyzerBatch = {
  id: number;
  group: string;
  /** Which session these links belong to ("S1".."S4") — the batch was
      pasted AS that session's links, so they stay recorded under it.
      Old batches saved without a session are read back as "S1". */
  session: string;
  /** Session-day the batch was pasted on ("YYYY-MM-DD", Asia/Dhaka
      calendar date with the day boundary at 06:00 — an S4 batch pasted
      at 00:30 belongs to the previous day's session-day). Batches saved
      before this field existed are backfilled to the current
      session-day on load (see loadBatches) — they carry no date, so
      they cannot be separated from today's. */
  day?: string;
  /** Every occurrence, in pasted order — duplicates are kept here on
      purpose, so "×N" counts and raw totals stay honest. Dedupe happens
      only inside analyzeBatches. */
  links: ParsedLink[];
  /** Pasted lines that contained no valid X status link. */
  badLines: number;
};

export type LinkRow = {
  user: string;
  id: string;
  url: string;
  /** How many times this exact link appeared across ALL batches. */
  count: number;
  /** Distinct group names it came from, in first-appearance order. */
  groups: string[];
};

export type GroupStat = {
  group: string;
  pasted: number;
  unique: number;
  dup: number;
};

export type OverlapPair = { a: string; b: string; count: number };

export type SessionBucket = { name: string; time: string; links: ParsedLink[] };

export type Analysis = {
  /** Raw pasted link occurrences across all batches. */
  raw: number;
  /** Unique links across all batches (including the logged-in user's
      own links — those are removed from cleanLinks below). */
  unique: number;
  /** raw - unique: how many duplicate copies were dropped. */
  dupDropped: number;
  /** Unique links of the logged-in user removed from the clean list. */
  ownRemoved: number;
  /** Distinct group names. */
  groupCount: number;
  /** Pasted lines that were not valid X status links. */
  badLines: number;
  /** Unique links in first-occurrence order, no numbers attached — the
      logged-in user's own links are excluded. Day total. */
  cleanLinks: ParsedLink[];
  /** One row per unique link, most-duplicated first. */
  linkRows: LinkRow[];
  /** One row per group, in first-appearance order. */
  groupStats: GroupStat[];
  /** Pairs with at least one shared link, most-shared first. */
  overlaps: OverlapPair[];
  /** Clean links grouped by their ACTUAL session tag: S1 links stay in
      S1, S2 links in S2. A link pasted under two sessions appears in
      both buckets but counts once in the day total. */
  sessions: SessionBucket[];
};

/** Same identity rule as the comment tab's parseLinks: x.com or
    twitter.com, optional www, status id is the identity, query params
    ignored — but occurrences are NOT deduped here. */
const LINK_PATTERN =
  /(?:https?:\/\/)?(?:www\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/g;

export function parseOccurrences(text: string): { links: ParsedLink[]; badLines: number } {
  const links: ParsedLink[] = [];
  let badLines = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    let found = false;
    for (const m of line.matchAll(LINK_PATTERN)) {
      const user = m[1] ?? "";
      const id = m[2] ?? "";
      if (!id) continue;
      found = true;
      links.push({ user, id, url: `https://x.com/${user}/status/${id}` });
    }
    if (!found) badLines += 1;
  }
  return { links, badLines };
}

// Session names/times for the analyzer (start times only, Dhaka clock).
// S1 11:00, S2 15:00, S3 19:00, S4 23:00 — the fallback when a group has
// no schedule of its own (custom one-off groups). Labels come from the
// i18n dictionary so they follow the chosen language.
export const SESSION_DEFS: { name: string; time: string }[] = sessionDefs("bn");

export type SessionId = "S1" | "S2" | "S3" | "S4";

/** Minutes since midnight. A window [start, end) is start-inclusive,
    end-exclusive; end <= start means it spans midnight
    (e.g. 23:00–02:30 → start 1380, end 150). */
type SessionWindow = { session: SessionId; start: number; end: number };

/** A group's sessions as detector windows (S1..Sn in stored order). A
    group with fewer than 4 sessions simply has no later sessions. */
function groupWindows(group: Group): SessionWindow[] {
  return group.sessions.map((s, i) => ({
    session: ("S" + (i + 1)) as SessionId,
    start: hhmmToMin(s.start),
    end: hhmmToMin(s.end),
  }));
}

function dhakaParts(now: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === t)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
  };
}

function dhakaMinutes(now: Date): number {
  const p = dhakaParts(now);
  return p.hour * 60 + p.minute;
}

/** Session-day for a moment ("YYYY-MM-DD", Asia/Dhaka calendar date
    with the day boundary at 06:00 — matching the app's 06:00 day
    reset). Before 06:00 Dhaka the session-day is the previous calendar
    date, so an S4 batch pasted at 00:30 belongs to the previous day's
    session-day; at/after 06:00 it is the current calendar date. */
export function sessionDay(now = new Date()): string {
  const p = dhakaParts(now);
  let ms = Date.UTC(p.year, p.month - 1, p.day);
  if (p.hour < 6) ms -= 24 * 60 * 60 * 1000;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Only the batches belonging to the current session-day — the
    Analyzer's one-day view. Batches saved without a day (pre-migration)
    read as today's, matching the load-time backfill. */
export function todayBatches(batches: AnalyzerBatch[], now = new Date()): AnalyzerBatch[] {
  const day = sessionDay(now);
  return batches.filter((b) => (b.day ?? day) === day);
}

function windowMatches(w: SessionWindow, m: number): boolean {
  return w.start < w.end ? m >= w.start && m < w.end : m >= w.start || m < w.end;
}

/** Which session a pasted batch belongs to, from the group's own
    schedule (Asia/Dhaka) — the groups list is the one source of truth,
    so edited session times apply to new pastes immediately while old
    batches keep their recorded session tag. The session running right
    now wins, or the next one to start — wrapping to tomorrow's S1 when
    past the last session (e.g. Mindshare at 22:45 → S1, Degen at
    23:45 → S1). Unknown groups (the one-off "অন্য গ্রুপ…" name) fall
    back to the plain start-time rule:
    11:00–14:59 → S1, 15:00–18:59 → S2, 19:00–22:59 → S3,
    23:00–02:59 → S4, 03:00–10:59 → S1. New batches are tagged with
    this at paste time — the UI has no session picker anymore. */
export function detectSession(
  group: string,
  groups: readonly Group[],
  now = new Date(),
): SessionId {
  const m = dhakaMinutes(now);
  const found = groups.find((g) => g.name === group);
  const windows = found ? groupWindows(found) : null;
  if (!windows || windows.length === 0) {
    if (m >= 15 * 60 && m < 19 * 60) return "S2";
    if (m >= 19 * 60 && m < 23 * 60) return "S3";
    if (m >= 23 * 60 || m < 3 * 60) return "S4";
    return "S1";
  }
  for (const w of windows) {
    if (windowMatches(w, m)) return w.session;
  }
  // No session running — the next one to start wins. Minutes until each
  // window's next start (today, else tomorrow).
  let best: SessionId = "S1";
  let bestIn = Number.POSITIVE_INFINITY;
  for (const w of windows) {
    const wait = w.start > m ? w.start - m : w.start + 24 * 60 - m;
    if (wait < bestIn) {
      bestIn = wait;
      best = w.session;
    }
  }
  return best;
}

/** Session numbers in day order — S1 < S2 < S3 < S4. Unknown tags
    read back as S1, same as loadBatches does. */
export function sessionNum(session: string): number {
  const n = Number(session.replace(/^S/i, ""));
  return Number.isFinite(n) && n >= 1 && n <= 4 ? n : 1;
}

/** Which session is running right now (Asia/Dhaka, start-time rule):
    11:00–14:59 S1, 15:00–18:59 S2, 19:00–22:59 S3, 23:00–02:59 S4,
    03:00–10:59 S1 (after S4 ended, the next day's S1 is current). */
export function currentSessionId(now = new Date()): SessionId {
  const m = dhakaMinutes(now);
  if (m >= 15 * 60 && m < 19 * 60) return "S2";
  if (m >= 19 * 60 && m < 23 * 60) return "S3";
  if (m >= 23 * 60 || m < 3 * 60) return "S4";
  return "S1";
}

/** Standard session start times (Dhaka): S1 11:00, S2 15:00, S3 19:00,
    S4 23:00. */
export const SESSION_STARTS_MIN = [11 * 60, 15 * 60, 19 * 60, 23 * 60];

/** Minutes until the next standard session start, strictly after now
    (Asia/Dhaka). At 15:00 exactly the next start is 19:00 (240 min);
    after 23:00 it wraps to tomorrow's 11:00 (720 min at 23:00). Used
    by the session-end leftover prompt ("পরের সেশন {M} পরে শুরু হবে"). */
export function minutesUntilNextSession(now = new Date()): number {
  const m = dhakaMinutes(now);
  for (const s of SESSION_STARTS_MIN) {
    if (s > m) return s - m;
  }
  return SESSION_STARTS_MIN[0] + 24 * 60 - m;
}

/** Groups whose queued links are all engaged — for the group-complete
    note. Group membership comes from the analyzer batches (queue links
    carry no group): a link's groups are every batch group containing
    it. Engaged = in the queue's doneIds (Next 20) or the per-card Done
    map. A group counts only with >=1 link in the current queue; links
    pasted directly into the Comments box have no batch, so no group. */
export function completeGroups(
  queue: QueueState,
  doneMap: Readonly<Record<string, boolean>>,
  batches: AnalyzerBatch[],
): string[] {
  const member = new Map<string, Set<string>>();
  for (const b of batches) {
    for (const l of b.links) {
      let s = member.get(l.id);
      if (!s) {
        s = new Set<string>();
        member.set(l.id, s);
      }
      s.add(b.group);
    }
  }
  const doneIds = new Set(queue.doneIds);
  const byGroup = new Map<string, { total: number; done: number }>();
  for (const l of queue.links) {
    const gs = member.get(l.id);
    if (!gs) continue;
    const engaged = doneIds.has(l.id) || !!doneMap[l.id];
    for (const g of gs) {
      const e = byGroup.get(g) ?? { total: 0, done: 0 };
      e.total += 1;
      if (engaged) e.done += 1;
      byGroup.set(g, e);
    }
  }
  const out: string[] = [];
  for (const [g, e] of byGroup) {
    if (e.total > 0 && e.done === e.total) out.push(g);
  }
  return out;
}

/** Has a session ended yet? A session is ended when its number is
    below the current session's number. In the morning window
    (03:00–10:59) S4 has ended and the next day's S1 is current, so
    S2/S3/S4 batches can only be yesterday's — they are history, while
    S1 stays active (it may be pasted ahead for today's S1). */
export function isSessionEnded(session: string, now = new Date()): boolean {
  const m = dhakaMinutes(now);
  if (m >= 3 * 60 && m < 11 * 60) return sessionNum(session) !== 1;
  return sessionNum(session) < sessionNum(currentSessionId(now));
}

/** Analyze only one session's batches — the same counting rules as
    analyzeBatches, grouped by session instead of all-together. */
export function analyzeSession(
  batches: AnalyzerBatch[],
  session: string,
  excludeUsername = "",
  lang: Language = "bn",
): Analysis {
  return analyzeBatches(
    batches.filter((b) => b.session === session),
    excludeUsername,
    lang,
  );
}

/** Raw link counts per session for today, plus the day raw total.
    Per-session raws add up to the total. */
export function daySessionSummary(batches: AnalyzerBatch[]): {
  S1: number;
  S2: number;
  S3: number;
  S4: number;
  total: number;
} {
  const out = { S1: 0, S2: 0, S3: 0, S4: 0, total: 0 };
  for (const b of batches) {
    const n = b.links.length;
    out.total += n;
    if (b.session === "S2") out.S2 += n;
    else if (b.session === "S3") out.S3 += n;
    else if (b.session === "S4") out.S4 += n;
    else out.S1 += n;
  }
  return out;
}

/** Analyze saved batches. `excludeUsername` is the logged-in user's X
    username — their own links are kept out of the clean list (and the
    day total), but stay in linkRows/groupStats so the ×N accounting
    stays honest. Empty means exclude nobody. */
export function analyzeBatches(
  batches: AnalyzerBatch[],
  excludeUsername = "",
  lang: Language = "bn",
): Analysis {
  const raw = batches.reduce((s, b) => s + b.links.length, 0);
  const badLines = batches.reduce((s, b) => s + b.badLines, 0);

  // Unique links in first-occurrence order, with occurrence counts.
  type Seen = {
    user: string;
    id: string;
    url: string;
    count: number;
    groups: string[];
    firstIdx: number;
  };
  const byId = new Map<string, Seen>();
  let idx = 0;
  for (const b of batches) {
    for (const l of b.links) {
      const ex = byId.get(l.id);
      if (ex) {
        ex.count += 1;
        if (!ex.groups.includes(b.group)) ex.groups.push(b.group);
      } else {
        byId.set(l.id, {
          user: l.user,
          id: l.id,
          url: l.url,
          count: 1,
          groups: [b.group],
          firstIdx: idx,
        });
      }
      idx += 1;
    }
  }
  const ordered = [...byId.values()].sort((a, b) => a.firstIdx - b.firstIdx);
  const unique = ordered.length;
  // The user's own links are not engagement targets — they are kept out
  // of the clean list (and therefore out of the sessions and the day
  // total), but stay in linkRows/groupStats so the ×N accounting stays
  // honest.
  const cleanLinks: ParsedLink[] = ordered
    .filter((l) => !isOwnLink(l.user, excludeUsername))
    .map(({ user, id, url }) => ({ user, id, url }));
  const ownRemoved = unique - cleanLinks.length;
  // Stable sort: ties keep first-occurrence order.
  const linkRows: LinkRow[] = ordered
    .map(({ user, id, url, count, groups }) => ({ user, id, url, count, groups }))
    .sort((a, b) => b.count - a.count);

  // Per-group stats, groups in first-appearance order.
  const groupOrder: string[] = [];
  const groupMap = new Map<string, { pasted: number; ids: Set<string> }>();
  for (const b of batches) {
    let g = groupMap.get(b.group);
    if (!g) {
      g = { pasted: 0, ids: new Set<string>() };
      groupMap.set(b.group, g);
      groupOrder.push(b.group);
    }
    g.pasted += b.links.length;
    for (const l of b.links) g.ids.add(l.id);
  }
  const groupStats: GroupStat[] = groupOrder.map((group) => {
    const g = groupMap.get(group)!;
    return { group, pasted: g.pasted, unique: g.ids.size, dup: g.pasted - g.ids.size };
  });

  // Pairwise overlap: shared unique links between every two groups.
  const overlaps: OverlapPair[] = [];
  for (let i = 0; i < groupOrder.length; i++) {
    for (let j = i + 1; j < groupOrder.length; j++) {
      const a = groupOrder[i];
      const b = groupOrder[j];
      const setA = groupMap.get(a)!.ids;
      const setB = groupMap.get(b)!.ids;
      let count = 0;
      for (const id of setA) if (setB.has(id)) count += 1;
      if (count > 0) overlaps.push({ a, b, count });
    }
  }
  overlaps.sort((x, y) => y.count - x.count);

  // Sessions come from the batch tags, NOT from a split: every link
  // pasted as S1 stays in S1, S2 links stay in S2. A link pasted under
  // two different sessions appears in both buckets (deduped within each
  // bucket, first-occurrence order) but counts once in the day total.
  const cleanSet = new Set(cleanLinks.map((l) => l.id));
  const sessions: SessionBucket[] = sessionDefs(lang).map((d) => ({ ...d, links: [] as ParsedLink[] }));
  const sessionSeen = new Map<string, Set<string>>();
  for (const b of batches) {
    const bucket = sessions.find((s) => s.name === b.session) ?? sessions[0];
    let seen = sessionSeen.get(bucket.name);
    if (!seen) {
      seen = new Set<string>();
      sessionSeen.set(bucket.name, seen);
    }
    for (const l of b.links) {
      if (!cleanSet.has(l.id) || seen.has(l.id)) continue;
      seen.add(l.id);
      bucket.links.push(l);
    }
  }

  return {
    raw,
    unique,
    dupDropped: raw - unique,
    ownRemoved,
    groupCount: groupOrder.length,
    badLines,
    cleanLinks,
    linkRows,
    groupStats,
    overlaps,
    sessions,
  };
}

/* Bengali digits — same helper as App.tsx's bn(), duplicated here so this
   logic file stays dependency-free (App imports nothing from it).
   Language-aware: Bengali numerals for Bengali, Western digits otherwise. */
const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
export function bn(n: number | string, lang: Language = "bn"): string {
  if (lang === "bn") {
    return String(n).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)] ?? d);
  }
  return String(n);
}

/* ---- Copy tracking (Copy All / Copy 10 / 20 / 30) ---- */

/** Status ids already copied from the current clean list. */
export type CopyState = string[];

export function pendingLinks(
  cleanLinks: ParsedLink[],
  copiedIds: ReadonlySet<string>,
): ParsedLink[] {
  return cleanLinks.filter((l) => !copiedIds.has(l.id));
}

/** The next N pending links, in first-occurrence order. Copy All never
    calls this — it copies everything and moves no pointer. */
export function nextCopyBatch(
  cleanLinks: ParsedLink[],
  copiedIds: ReadonlySet<string>,
  n: number,
): { batch: ParsedLink[]; newCopiedIds: string[]; allCopied: boolean } {
  const pending = pendingLinks(cleanLinks, copiedIds);
  const batch = pending.slice(0, n);
  const newCopiedIds = [...copiedIds, ...batch.map((l) => l.id)];
  return { batch, newCopiedIds, allCopied: pending.length <= n };
}

/* ---- Comment queue (send clean links to the Comments tab) ---- */

export type QueueState = { links: ParsedLink[]; doneIds: string[] };

/** Last "Send to Comments" summary: how many links were sent vs
    skipped (already engaged). Shown as a short note in the Analyzer and
    the Comments tab until the next send. skippedUrls holds the exact
    URLs that were skipped, in send order, so the user can check them —
    its length always equals skipped. */
export type LastSend = {
  sent: number;
  skipped: number;
  at: number;
  skippedUrls: string[];
};

/** The session a timestamp falls in (Asia/Dhaka start-time rule) — the
    session a send was made in. LastSend stores no group, and one send
    can span groups, so the group-specific detectSession() cannot apply;
    the standard start-time rule is the same rule the rollover check,
    leftover prompt and group-done clearing use, and it covers every
    minute of the day, so a session is always determined. */
export function sessionOfTimestamp(at: number): SessionId {
  return currentSessionId(new Date(at));
}

/** Is a last-send record stale — its session has ended? The send's
    session instance is (session, session-day): the session must still
    be the running one and the session-day must still be today's. The
    day check matters at 06:00, where the session label stays S1 but
    the day turns over, and across midnight, where S4 spans two
    calendar dates but keeps one session-day. */
export function isLastSendStale(s: LastSend, now = new Date()): boolean {
  const at = new Date(s.at);
  return (
    currentSessionId(at) !== currentSessionId(now) ||
    sessionDay(at) !== sessionDay(now)
  );
}

export function pendingQueueLinks(q: QueueState): ParsedLink[] {
  const done = new Set(q.doneIds);
  return q.links.filter((l) => !done.has(l.id));
}

/** First `size` pending links — one generate batch (default 20). */
export function queueBatch(q: QueueState, size = 20): ParsedLink[] {
  return pendingQueueLinks(q).slice(0, size);
}

/** Mark a generated batch as engaged; the links leave the pending queue. */
export function markQueueBatchDone(q: QueueState, batchIds: string[]): QueueState {
  const done = new Set(q.doneIds);
  for (const id of batchIds) done.add(id);
  return { links: q.links, doneIds: [...done] };
}

/** Append new links, skipping ids already queued or already engaged. */
export function appendToQueue(
  q: QueueState,
  links: ParsedLink[],
): { next: QueueState; added: number } {
  const seen = new Set([...q.links.map((l) => l.id), ...q.doneIds]);
  const fresh = links.filter((l) => !seen.has(l.id));
  return { next: { links: [...q.links, ...fresh], doneIds: q.doneIds }, added: fresh.length };
}

/** The links this send actually skips because they are already
    ENGAGED (doneIds — Next 20, or the per-card Done switch, which
    keeps doneIds in sync). Links merely already queued are NOT
    skipped: they are already in the queue and stay there, so they
    must never appear in the skipped note/list. appendToQueue still
    dedupes against the whole queue (its `seen` set is wider on
    purpose) — the two functions now deliberately disagree about
    merely-queued links, because "already in the queue" is not
    "already engaged". */
export function skippedQueueLinks(q: QueueState, links: ParsedLink[]): ParsedLink[] {
  const done = new Set(q.doneIds);
  return links.filter((l) => done.has(l.id));
}

/** Keep the queue's engagement record in sync with the per-card Done
    switch: a Done-toggled link is engaged, so it joins doneIds and
    leaves the pending queue (and counts as skipped on a later
    re-send). Un-toggling removes it again — unless Next 20 already
    engaged it (its id is in engagedIds), in which case it stays done. */
export function toggleDoneIds(
  doneIds: string[],
  id: string,
  turnOn: boolean,
  engagedIds: ReadonlySet<string>,
): string[] {
  const set = new Set(doneIds);
  if (turnOn) set.add(id);
  else if (!engagedIds.has(id)) set.delete(id);
  return [...set];
}

/* ---- Engagement history ---- */

export type EngagedEntry = { id: string; at: number };

/** today = current calendar day, week = last 7×24h, month = current
    calendar month — all in the browser's local time (Asia/Dhaka). */
export function computeEngagementStats(
  history: EngagedEntry[],
  now = new Date(),
): { today: number; week: number; month: number } {
  const weekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  let today = 0;
  let week = 0;
  let month = 0;
  for (const h of history) {
    const d = new Date(h.at);
    if (h.at > weekAgo && h.at <= now.getTime()) week += 1;
    if (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    ) {
      today += 1;
    }
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
      month += 1;
    }
  }
  return { today, week, month };
}
