// Pure logic for the Engagement Schedule tab — ported from
// engagement-schedule-no-small-group/index.html (single-file vanilla JS
// app). No React, no I/O, so the rules can be tested on their own.
// localStorage keys keep the exact names/shapes the original used, so
// existing saved days carry over untouched.

import {
  bigGroups,
  hhmmToMin,
  smallGroups,
  type Group,
} from "./manageLogic";

export type { Group } from "./manageLogic";

export const LS_SCHEDULE = "engagement-schedule-v1";
export const LS_PLAN = "engagement-plan-v1";
export const LS_SUB = "engagement-submitted-v1";
/** Per-line copied state for the Distribution plan: which lines were
    copied with the per-line copy button, per day (06:00 AM boundary,
    same day key as the submitted state). */
export const LS_COP = "engagement-copied-v1";
export const LS_PAGE = "engagement-page-v1";
/** Distribution group selection: deselected Big group ids, per day
    (06:00 AM boundary — same day key as the plan). No record for a
    day means all selected. */
export const LS_DIST_GROUPS = "engagement-dist-groups-v1";
/** Distribution per-group session selection: deselected session
    numbers (1..4) per group id, per day (06:00 AM boundary — same
    day key as the group selection). No record for a group means all
    of that group's own sessions selected. Separate keys per panel,
    like the group selection. (Replaces the removed global session
    picker keys engagement-dist-sessions-v1 /
    engagement-dist-sessions-small-v1.) */
export const LS_DIST_GROUP_SESSIONS = "engagement-dist-group-sessions-v1";
export const LS_DIST_GROUP_SESSIONS_SMALL = "engagement-dist-group-sessions-small-v1";
/** Small Group distribution — a fully separate tracker with its own
    per-day state (same shapes and 06:00 AM boundary as the Big one),
    so the two panels never share a plan, a tick, or a selection. */
export const LS_PLAN_SMALL = "engagement-plan-small-v1";
export const LS_SUB_SMALL = "engagement-submitted-small-v1";
export const LS_COP_SMALL = "engagement-copied-small-v1";
export const LS_DIST_GROUPS_SMALL = "engagement-dist-groups-small-v1";

export { bigGroups, smallGroups } from "./manageLogic";

/** The 4 session slots (S1..S4). These are the FIXED session windows of
    the day (11:00 / 15:00 / 19:00 / 23:00 starts) used for the session
    tab labels and the live banner — only each group's own windows are
    editable, the session slots themselves never change. */

export const START_COLORS: Record<string, string> = {
  "12:00 AM": "#22d3ee",
  "12:30 AM": "#4ade80",
  "11:00 AM": "#38bdf8",
  "11:30 AM": "#fbbf24",
  "01:00 PM": "#f472b6",
  "03:00 PM": "#2dd4bf",
  "03:30 PM": "#a78bfa",
  "04:00 PM": "#fb923c",
  "04:30 PM": "#f87171",
  "07:00 PM": "#818cf8",
  "07:30 PM": "#e879f9",
  "08:00 PM": "#facc15",
  "08:30 PM": "#34d399",
  "11:00 PM": "#fb7185",
  "11:30 PM": "#60a5fa",
};

export const WINDOWS: Record<number, string> = {
  1: "11:00 AM – 02:59 PM",
  2: "03:00 PM – 06:59 PM",
  3: "07:00 PM – 10:59 PM",
  4: "11:00 PM – 10:59 AM",
};

export const LINK_COLORS = ["#38bdf8", "#f472b6", "#facc15", "#4ade80"];

/** "11:00 AM" style display time for minutes since midnight. 1440 wraps
    to "12:00 AM" (midnight). */
export function fmtTime(mins: number): string {
  const m = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mm = String(m % 60).padStart(2, "0");
  const ap = h24 < 12 ? "AM" : "PM";
  return `${String(h12).padStart(2, "0")}:${mm} ${ap}`;
}

/** Per-session, per-group [start, end] display windows (null = no
    session), derived from the groups list — the one source of truth for
    the user's schedule. Built fresh from the current groups whenever
    they change; nothing here is a module-level constant anymore. */
export type WindowStr = [string, string] | null;
export type ScheduleData = {
  [sess: number]: { big: WindowStr[]; small: WindowStr[] };
};
export function buildScheduleData(groups: readonly Group[]): ScheduleData {
  const data: ScheduleData = {
    1: { big: [], small: [] },
    2: { big: [], small: [] },
    3: { big: [], small: [] },
    4: { big: [], small: [] },
  };
  const lists: [Group[], "big" | "small"][] = [
    [bigGroups(groups), "big"],
    [smallGroups(groups), "small"],
  ];
  for (const [list, kind] of lists) {
    for (const g of list) {
      for (let s = 1; s <= 4; s++) {
        const w = g.sessions[s - 1];
        data[s][kind].push(
          w ? [fmtTime(hhmmToMin(w.start)), fmtTime(hhmmToMin(w.end))] : null,
        );
      }
    }
  }
  return data;
}

export function toMin(t: string): number {
  const m = t.match(/(\d+):(\d+)\s(AM|PM)/);
  if (!m) return 0;
  let h = parseInt(m[1], 10) % 12;
  if (m[3] === "PM") h += 12;
  return h * 60 + parseInt(m[2], 10);
}

export function fmtDur(mins: number): string {
  const mm = Math.max(0, Math.round(mins));
  const h = Math.floor(mm / 60);
  const m = mm % 60;
  if (h && m) return h + "h " + m + "m";
  if (h) return h + "h";
  return m + "m";
}

export function pad(x: number): string {
  return (x < 10 ? "0" : "") + x;
}

export type DhakaNow = { min: number; sec: number; label: string; h: number; m: number; s: number };

export function dhakaNow(now = new Date()): DhakaNow {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Dhaka",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).formatToParts(now);
  const o: Record<string, string> = {};
  parts.forEach((p) => {
    o[p.type] = p.value;
  });
  const h = parseInt(o.hour, 10) % 24;
  return {
    min: h * 60 + parseInt(o.minute, 10),
    sec: parseInt(o.second, 10),
    label: o.weekday + ", " + o.day + " " + o.month,
    h,
    m: parseInt(o.minute, 10),
    s: parseInt(o.second, 10),
  };
}

export function activeSession(min: number): number {
  if (min >= 660 && min < 900) return 1;
  if (min >= 900 && min < 1140) return 2;
  if (min >= 1140 && min < 1380) return 3;
  return 4;
}

export type RowStatus = { state: "live" | "upcoming" | "ended"; pct: number; left: number; inMin: number };

export function rowState(start: string, end: string, now: number): RowStatus {
  const s = toMin(start);
  let e = toMin(end);
  if (e <= s) e += 1440;
  let liveAt: number | null = null;
  if (now >= s && now < e) liveAt = now;
  else if (now + 1440 >= s && now + 1440 < e) liveAt = now + 1440;
  if (liveAt !== null)
    return { state: "live", pct: ((liveAt - s) / (e - s)) * 100, left: e - liveAt, inMin: 0 };
  const nextStart = now < s ? s - now : s + 1440 - now;
  const sinceEnd = now >= e ? now - e : now + 1440 - e;
  if (nextStart <= sinceEnd) return { state: "upcoming", pct: 0, left: 0, inMin: nextStart };
  return { state: "ended", pct: 100, left: 0, inMin: 0 };
}

/** Day key in Asia/Dhaka — the day resets at 06:00 AM, so before 06:00
    the key is yesterday's date. `offset` counts days back. */
export function dhakaKey(offset = 0, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const o: Record<string, string> = {};
  parts.forEach((p) => {
    o[p.type] = p.value;
  });
  const shift = (offset || 0) + ((parseInt(o.hour, 10) % 24) < 6 ? 1 : 0);
  const t =
    Date.UTC(parseInt(o.year, 10), parseInt(o.month, 10) - 1, parseInt(o.day, 10)) -
    shift * 86400000;
  const dt = new Date(t);
  return dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1) + "-" + pad(dt.getUTCDate());
}

export function fmtEngDate(key: string): string {
  const p = key.split("-");
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(Date.UTC(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10))));
}

/* ---- Checklist state (engagement-schedule-v1) ---- */

export type CheckEntry = {
  link: "yes" | "no" | null;
  reason: "notime" | "closed" | null;
  eng: boolean;
  done: boolean;
};
export type CheckMap = Record<string, CheckEntry>;

export function emptyCheck(): CheckEntry {
  return { link: null, reason: null, eng: false, done: false };
}

export type DayStats = {
  done: number;
  eligible: number;
  closed: number;
  noTime: number;
  misses: number;
  missSess: Record<number, number>;
};

/** Check key for one group in one session: "session-kind-groupId".
    Keys are id-based (not index-based), so deleting a group never
    shifts another group's records: a deleted group's checks stay in
    storage but its rows hide, and re-adding the group with the same
    name (same id) restores them. */
export function checkKey(sess: number, kind: "big" | "small", groupId: string): string {
  return sess + "-" + kind + "-" + groupId;
}

/** Migrate a per-day check store from the old index-based keys
    ("session-kind-position") to id-based keys. Runs against the
    CURRENT group order, which on the first run after the change is
    still the original order, so every old key lands on the right
    group. Returns the migrated store and whether anything changed. */
export function migrateCheckMap(
  store: Record<string, CheckMap>,
  groups: readonly Group[],
): { store: Record<string, CheckMap>; changed: boolean } {
  const bigs = bigGroups(groups);
  const smalls = smallGroups(groups);
  let changed = false;
  const out: Record<string, CheckMap> = {};
  for (const [day, map] of Object.entries(store)) {
    const next: CheckMap = {};
    for (const [key, entry] of Object.entries(map)) {
      const m = key.match(/^(\d+)-(big|small)-(\d+)$/);
      if (m) {
        const sess = Number(m[1]);
        const kind = m[2] as "big" | "small";
        const idx = Number(m[3]);
        const g = (kind === "big" ? bigs : smalls)[idx];
        if (g) {
          next[checkKey(sess, kind, g.id)] = entry;
          changed = true;
        } else {
          changed = true; // index no longer maps to a group — drop it
        }
      } else {
        next[key] = entry;
      }
    }
    out[day] = next;
  }
  return { store: out, changed };
}

export function dayStats(map: CheckMap, data: ScheduleData, groups: readonly Group[]): DayStats {
  let done = 0;
  let eligible = 0;
  let closed = 0;
  let noTime = 0;
  let misses = 0;
  const missSess: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (let s = 1; s <= 4; s++) {
    for (const [kind, list] of [
      ["big", bigGroups(groups)],
      ["small", smallGroups(groups)],
    ] as const) {
      data[s][kind].forEach((slot, i) => {
        if (!slot) return;
        const g = list[i];
        if (!g) return;
        const c = map[checkKey(s, kind, g.id)];
        if (c && c.link === "no" && c.reason === "closed") {
          closed++;
          return;
        }
        eligible++;
        if (c && c.link === "yes" && c.eng && c.done) {
          done++;
        } else {
          misses++;
          missSess[s]++;
          if (c && c.link === "no" && c.reason === "notime") noTime++;
        }
      });
    }
  }
  return { done, eligible, closed, noTime, misses, missSess };
}

export function weekStats(
  store: Record<string, CheckMap>,
  data: ScheduleData,
  groups: readonly Group[],
): {
  done: number;
  eligible: number;
  days: number;
} {
  let done = 0;
  let eligible = 0;
  let days = 0;
  for (let off = 0; off < 7; off++) {
    const k = dhakaKey(off);
    const map = store[k] ?? {};
    if (off > 0 && Object.keys(map).length === 0) continue;
    const st = dayStats(map, data, groups);
    done += st.done;
    eligible += st.eligible;
    days++;
  }
  return { done, eligible, days };
}

/* ---- Link Tracker / Distribution (engagement-plan-v1) ---- */

export type PlanCell = { gi: number; sess: number };
/** One rendered plan line — frozen at creation time, so editing or
    deleting a group later never rewrites an already-generated plan. */
export type PlanLine = { sess: number; group: string; time: string; url: string };
export type Plan = {
  links: string[];
  /** Snapshot of the group names (in order) the plan was built
      from — indices in bySession/byLink refer to this list. */
  groups: string[];
  bySession: Record<number, Record<number, number>>;
  byLink: PlanCell[][];
  /** Frozen display lines, in session order. */
  lines: PlanLine[];
};

/** Storage key for one submitted plan line: session + group name, so a
    tick survives group edits (the plan itself is frozen). */
export function planLineKey(line: PlanLine): string {
  return "s" + line.sess + "-" + line.group;
}

/** Groups selected for today's distribution: every group in `list`
    except the deselected ids. A group added or renamed later is
    selected by default — its id is simply not in the deselected set —
    and a deleted group vanishes with its id. */
export function distSelectedGroups(
  list: readonly Group[],
  deselected: readonly string[],
): Group[] {
  const off = new Set(deselected);
  return list.filter((g) => !off.has(g.id));
}

/** The session numbers a group actually has: 1..sessions.length.
    A group with fewer than 4 simply has no later sessions — never
    hardcode "no S4" per group name. */
export function groupSessionNums(g: Group): number[] {
  return g.sessions.map((_, i) => i + 1);
}

/** Selected sessions for one group: its own sessions minus the
    deselected ones stored for today. A group with everything
    deselected (e.g. stale stored data) falls back to all of its own
    sessions, so a group can never end up with no session. */
export function distGroupSessions(g: Group, deselected: readonly number[]): number[] {
  const avail = groupSessionNums(g);
  const off = new Set(deselected);
  const sel = avail.filter((s) => !off.has(s));
  return sel.length ? sel : avail;
}

function shuffle<T>(a: T[]): T[] {
  const arr = a.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

/** Random Latin-rectangle plan over each group's OWN selected
    sessions. `sessionsByGroup` maps group id → that group's chosen
    session numbers (1..4); a group with no entry uses all of its own
    sessions. Rules, per group: the group appears ONLY in its chosen
    sessions, at most one link per session, and each link visits each
    group at most once per day — so a group with k chosen sessions
    gets min(k, n) links, placed in its earliest chosen sessions in
    time order (when a group has fewer chosen sessions than links it
    simply gets fewer links that day; when it has more, only its
    earliest n are used). Links are dealt round-robin from a shuffled
    order across the cells (session first, then group order), skipping
    links the group already has — so every link is placed whenever
    the plan has at least n cells in total. The first group stays
    first in the column order, as before. */
export function buildPlan(
  links: string[],
  list: readonly Group[],
  sessionsByGroup?: Record<string, readonly number[]>,
): Plan {
  const n = links.length;
  const G = list.length;
  const sym = shuffle(links.map((_, i) => i)); // sym[position] = link index
  const cols = G > 0 ? [0].concat(shuffle(Array.from({ length: G - 1 }, (_, i) => i + 1))) : []; // group order, first group stays first
  const bySession: Record<number, Record<number, number>> = {};
  for (let s = 1; s <= 4; s++) bySession[s] = {};
  const byLink: PlanCell[][] = [];
  for (let li = 0; li < n; li++) byLink.push([]);
  const lines: PlanLine[] = [];
  // Per group: its chosen sessions, in time order, capped at n so a
  // link never visits the same group twice in one day.
  const useSessions: Record<number, number[]> = {};
  for (let c = 0; c < G; c++) {
    const gi = cols[c];
    const g = list[gi];
    if (!g) continue;
    const chosen = sessionsByGroup?.[g.id];
    const avail = chosen?.length
      ? [...new Set(chosen.filter((s) => s >= 1 && s <= g.sessions.length))].sort(
          (a, b) => a - b,
        )
      : groupSessionNums(g);
    useSessions[gi] = avail.slice(0, n);
  }
  // Deal links round-robin over the cells, session first then group
  // order, skipping links the group already has that day.
  const usedByGroup = new Map<number, Set<number>>();
  let p = 0;
  for (let s = 1; s <= 4; s++) {
    for (let c = 0; c < G; c++) {
      const gi = cols[c];
      const g = list[gi];
      if (!g || !useSessions[gi]?.includes(s)) continue;
      const used = usedByGroup.get(gi) ?? new Set<number>();
      let li: number | null = null;
      for (let k = 0; k < n; k++) {
        const cand = sym[(p + k) % n];
        if (!used.has(cand)) {
          li = cand;
          p = (p + k + 1) % n;
          break;
        }
      }
      if (li === null) continue; // group already has every link — cannot place without a repeat
      used.add(li);
      usedByGroup.set(gi, used);
      bySession[s][gi] = li;
      byLink[li].push({ gi, sess: s });
      lines.push({
        sess: s,
        group: g.name,
        time: fmtTime(hhmmToMin(g.sessions[s - 1].start)),
        url: links[li],
      });
    }
  }
  byLink.forEach((arr) => arr.sort((a, b) => a.sess - b.sess));
  // Display order: session first, then the group order.
  const order = new Map(list.map((g, i) => [g.name, i]));
  lines.sort(
    (a, b) => a.sess - b.sess || (order.get(a.group) ?? 0) - (order.get(b.group) ?? 0),
  );
  return { links, groups: list.map((g) => g.name), bySession, byLink, lines };
}

/** Fill in the frozen lines (and the groups snapshot) for a plan saved
    before lines existed, from its bySession cells and the CURRENT
    groups of `kind`. On the first run after the change the groups are
    still the original list, so every old cell lands on the right
    group. */
export function ensurePlanLines(
  plan: Plan,
  list: readonly Group[],
  data: ScheduleData,
  kind: "big" | "small" = "big",
): Plan {
  const groups = plan.groups?.length ? plan.groups : list.map((g) => g.name);
  if (plan.lines?.length) {
    // Lines already frozen — only fill the groups snapshot when missing.
    return plan.groups?.length ? plan : { ...plan, groups };
  }
  const lines: PlanLine[] = [];
  for (let s = 1; s <= 4; s++) {
    const cells = plan.bySession[s] ?? {};
    for (const giStr of Object.keys(cells)) {
      const gi = Number(giStr);
      const li = cells[gi];
      const name = groups[gi];
      if (name == null || li == null) continue;
      const time = data[s]?.[kind][gi]?.[0] ?? "";
      lines.push({ sess: s, group: name, time, url: plan.links[li] ?? "" });
    }
  }
  const order = new Map(groups.map((g, i) => [g, i]));
  lines.sort(
    (a, b) => a.sess - b.sess || (order.get(a.group) ?? 0) - (order.get(b.group) ?? 0),
  );
  return { ...plan, groups, lines };
}

/** The Big group's session start time, for the plan lines. */
export function sessTime(sess: number, gi: number, data: ScheduleData): string {
  return data[sess]?.big[gi]?.[0] ?? "";
}

/** Plain-text plan, grouped BY SESSION (each session block lists the
    groups in order): "Group == Time ==> URL". The lines are frozen
    at creation, so the text never changes when groups are edited or
    deleted later. */
export function planText(plan: Plan | null): string {
  if (!plan || !plan.lines?.length) return "";
  const blocks: string[] = [];
  for (let s = 1; s <= 4; s++) {
    const rows: string[] = [];
    for (const line of plan.lines) {
      if (line.sess !== s) continue;
      rows.push(line.group + " == " + line.time + " ==> " + line.url);
    }
    if (rows.length) blocks.push(rows.join("\n"));
  }
  return blocks.join("\n\n");
}
