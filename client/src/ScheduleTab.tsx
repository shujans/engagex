// Engagement Schedule tab — React port of
// engagement-schedule-no-small-group/index.html (single-file vanilla JS
// app). Same behaviour, same localStorage keys/shapes, same look. The
// Small Group panel renders below the Big Group panel, exactly as in the
// original schedule app.

import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useLang } from "./i18n";
import {
  START_COLORS,
  WINDOWS,
  LINK_COLORS,
  LS_SCHEDULE,
  LS_PLAN,
  LS_SUB,
  LS_COP,
  LS_PAGE,
  LS_DIST_GROUPS,
  LS_DIST_GROUP_SESSIONS,
  LS_DIST_GROUP_SESSIONS_SMALL,
  LS_PLAN_SMALL,
  LS_SUB_SMALL,
  LS_COP_SMALL,
  LS_DIST_GROUPS_SMALL,
  activeSession,
  bigGroups,
  buildPlan,
  buildScheduleData,
  checkKey,
  dhakaKey,
  dhakaNow,
  dayStats,
  distGroupSessions,
  distSelectedGroups,
  ensurePlanLines,
  fmtDur,
  fmtEngDate,
  fmtTime,
  groupSessionNums,
  migrateCheckMap,
  planLineKey,
  planText,
  rowState,
  smallGroups,
  toMin,
  pad,
  emptyCheck,
  weekStats,
  type CheckEntry,
  type CheckMap,
  type Plan,
  type ScheduleData,
} from "./scheduleLogic";
import { DEFAULT_NEW_SESSIONS, groupIdFor, hhmmToMin, type Group } from "./manageLogic";

const COPY_SVG = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return (parsed as T) ?? fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — state just won't persist */
  }
}

/* Prune a per-day store to the last 7 day-keys (06:00 AM day boundary). */
function pruneDays<T>(store: Record<string, T>): Record<string, T> {
  const keep: Record<string, boolean> = {};
  for (let off = 0; off < 7; off++) keep[dhakaKey(off)] = true;
  const out: Record<string, T> = {};
  for (const k of Object.keys(store)) if (keep[k]) out[k] = store[k];
  return out;
}

function fallbackCopy(t: string) {
  const ta = document.createElement("textarea");
  ta.value = t;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
  } catch {
    /* clipboard unavailable */
  }
  document.body.removeChild(ta);
}

function copyPlain(t: string) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(t).catch(() => fallbackCopy(t));
  } else {
    fallbackCopy(t);
  }
}

function clockStr(d: { h: number; m: number; s: number }): string {
  let h12 = d.h % 12;
  if (h12 === 0) h12 = 12;
  return h12 + ":" + pad(d.m) + ":" + pad(d.s) + " " + (d.h >= 12 ? "PM" : "AM");
}

type UpItem = { name: string; sess: number; start: string; inMin: number };

type DistKind = "big" | "small";

/** Per-kind localStorage keys for the Distribution tracker — the Big
    panel keeps the original keys, the Small panel gets its own set,
    so the two panels never share a plan, a tick, or a selection. */
const DIST_KEYS: Record<
  DistKind,
  { plan: string; sub: string; cop: string; groups: string; groupSessions: string }
> = {
  big: {
    plan: LS_PLAN,
    sub: LS_SUB,
    cop: LS_COP,
    groups: LS_DIST_GROUPS,
    groupSessions: LS_DIST_GROUP_SESSIONS,
  },
  small: {
    plan: LS_PLAN_SMALL,
    sub: LS_SUB_SMALL,
    cop: LS_COP_SMALL,
    groups: LS_DIST_GROUPS_SMALL,
    groupSessions: LS_DIST_GROUP_SESSIONS_SMALL,
  },
};

type DistTracker = {
  plan: Plan | null;
  submittedToday: Record<string, boolean>;
  copiedToday: Record<string, boolean>;
  deselectedToday: string[];
  selectedGroups: Group[];
  groupSessions: (g: Group) => number[];
  toggleDistGroupSession: (groupId: string, s: number) => void;
  linkCount: number;
  fields: string[];
  hint: string;
  copiedUrl: string | null;
  copyAllDone: boolean;
  newGroupName: string;
  planLines: number;
  submittedCount: number;
  toggleDistGroup: (id: string) => void;
  handleAddDistGroup: () => void;
  setCount: (n: number) => void;
  clearSubmitted: () => void;
  handleDistribute: () => void;
  handleClearPlan: () => void;
  handleCopyAll: () => void;
  handleCopyOne: (url: string, key: string) => void;
  markSubmitted: (key: string) => void;
  setFields: Dispatch<SetStateAction<string[]>>;
  setNewGroupName: Dispatch<SetStateAction<string>>;
};

/** One Distribution tracker — all of its state (plan, ticks, copied
    marks, group selection, link count, fields) lives in the kind's
    own localStorage keys. The Big and Small panels are two instances
    of this hook, so they share the algorithm but never the state. */
function useDistTracker(
  kind: DistKind,
  kindGroups: Group[],
  groups: Group[],
  onGroupsChange: (g: Group[]) => void,
  toast: (msg: string) => void,
  scheduleData: ScheduleData,
  todayKey: string,
): DistTracker {
  const { t } = useLang();
  const keys = DIST_KEYS[kind];
  const [planStore, setPlanStore] = useState<Record<string, Plan>>(() => {
    const raw = loadJson<Record<string, Plan>>(keys.plan, {});
    const out: Record<string, Plan> = {};
    for (const [k, p] of Object.entries(raw)) {
      if (p) out[k] = ensurePlanLines(p, kindGroups, scheduleData, kind);
    }
    return out;
  });
  useEffect(() => {
    const raw = loadJson<Record<string, Plan>>(keys.plan, {});
    let changed = false;
    const out: Record<string, Plan> = {};
    for (const [k, p] of Object.entries(raw)) {
      if (!p) continue;
      const migrated = ensurePlanLines(p, kindGroups, scheduleData, kind);
      if (migrated !== p) changed = true;
      out[k] = migrated;
    }
    if (changed) saveJson(keys.plan, out);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [subStore, setSubStore] = useState<Record<string, Record<string, boolean>>>(() =>
    loadJson(keys.sub, {}),
  );
  /* Per-line copied state for the Distribution plan — same shape and
     day key as the submitted state, so a copied line stays red until
     the 06:00 AM rollover or a new Distribute/Clear. */
  const [copiedStore, setCopiedStore] = useState<Record<string, Record<string, boolean>>>(() =>
    loadJson(keys.cop, {}),
  );
  /* Distribution group selection — deselected group ids, per day
     (06:00 AM boundary, same day key as the plan). No record for
     today means all selected; a group added or renamed later is
     selected by default. */
  const [distGroupsStore, setDistGroupsStore] = useState<Record<string, string[]>>(() =>
    loadJson(keys.groups, {}),
  );
  const deselectedToday: string[] = distGroupsStore[todayKey] ?? [];
  const selectedGroups = useMemo(
    () => distSelectedGroups(kindGroups, deselectedToday),
    [kindGroups, deselectedToday],
  );
  const toggleDistGroup = (id: string) => {
    const off = deselectedToday.includes(id)
      ? deselectedToday.filter((x) => x !== id)
      : [...deselectedToday, id];
    const next = pruneDays({ ...distGroupsStore, [todayKey]: off });
    setDistGroupsStore(next);
    saveJson(keys.groups, next);
  };
  /* Distribution per-group session selection — deselected session
     numbers per group id, per day (06:00 AM boundary, same day key
     as the group selection). No record for a group means all of that
     group's own sessions selected, so a new group or a group that
     gained a session defaults to all sessions. At least one session
     must stay selected per group. */
  const [distGroupSessionsStore, setDistGroupSessionsStore] = useState<
    Record<string, Record<string, number[]>>
  >(() => loadJson(keys.groupSessions, {}));
  /* One-time cleanup of the removed global session picker keys, so
     no stale key lingers in this browser. */
  useEffect(() => {
    try {
      localStorage.removeItem("engagement-dist-sessions-v1");
      localStorage.removeItem("engagement-dist-sessions-small-v1");
    } catch {
      /* storage unavailable — nothing to clean */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const groupSessionsToday: Record<string, number[]> =
    distGroupSessionsStore[todayKey] ?? {};
  const groupSessions = (g: Group): number[] =>
    distGroupSessions(g, groupSessionsToday[g.id] ?? []);
  const toggleDistGroupSession = (groupId: string, s: number) => {
    const g = kindGroups.find((x) => x.id === groupId);
    if (!g) return;
    const cur = groupSessions(g);
    if (cur.includes(s)) {
      if (cur.length <= 1) {
        setHint(t("sch.distOneSession"));
        return;
      }
      const next = {
        ...groupSessionsToday,
        [groupId]: [...(groupSessionsToday[groupId] ?? []), s],
      };
      const store = pruneDays({ ...distGroupSessionsStore, [todayKey]: next });
      setDistGroupSessionsStore(store);
      saveJson(keys.groupSessions, store);
    } else {
      const off = (groupSessionsToday[groupId] ?? []).filter((x) => x !== s);
      const next = { ...groupSessionsToday };
      if (off.length) next[groupId] = off;
      else delete next[groupId];
      const store = pruneDays({ ...distGroupSessionsStore, [todayKey]: next });
      setDistGroupSessionsStore(store);
      saveJson(keys.groupSessions, store);
    }
  };
  /* Manual group add in Step 2 — same rules as the Manage tab's add:
     the panel's kind with the standard default sessions; empty or
     duplicate name is ignored with a short toast. The new group is
     selected for today by default (the store keeps deselected ids
     only), and it shows up in the Manage tab for later editing. */
  const [newGroupName, setNewGroupName] = useState("");
  const handleAddDistGroup = () => {
    const name = newGroupName.trim();
    if (!name) {
      toast(t("common.groupName"));
      return;
    }
    if (groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
      toast(t("m.toastDupGroup"));
      return;
    }
    const g: Group = {
      id: groupIdFor(name, groups),
      name,
      kind,
      sessions: DEFAULT_NEW_SESSIONS.map((s) => ({ ...s })),
    };
    onGroupsChange([...groups, g]);
    setNewGroupName("");
    toast(t("m.toastGroupAdded", { name }));
  };

  /* Tracker state — restored from today's saved plan on load. */
  const [linkCount, setLinkCountState] = useState(() => {
    const p = loadJson<Record<string, Plan>>(keys.plan, {})[dhakaKey(0)];
    return p ? Math.min(4, Math.max(1, p.links.length)) : 2;
  });
  const [fields, setFields] = useState<string[]>(() => {
    const p = loadJson<Record<string, Plan>>(keys.plan, {})[dhakaKey(0)];
    const n = p ? p.links.length : 2;
    return Array.from({ length: n }, (_, i) => p?.links[i] ?? "");
  });
  const [hint, setHint] = useState("");
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [copyAllDone, setCopyAllDone] = useState(false);

  const plan: Plan | null = planStore[todayKey] ?? null;
  const submittedToday: Record<string, boolean> = subStore[todayKey] ?? {};
  const copiedToday: Record<string, boolean> = copiedStore[todayKey] ?? {};

  /* Day rollover (06:00 AM): swap in the new day's plan. */
  const [seenDay, setSeenDay] = useState(todayKey);
  useEffect(() => {
    if (todayKey === seenDay) return;
    setSeenDay(todayKey);
    const p = planStore[todayKey] ?? null;
    const n = p ? p.links.length : 2;
    setLinkCountState(n);
    setFields(Array.from({ length: n }, (_, i) => p?.links[i] ?? ""));
  }, [todayKey, seenDay, planStore]);

  const savePlan = (next: Plan | null) => {
    const nextStore = { ...planStore, [todayKey]: next };
    setPlanStore(nextStore);
    saveJson(keys.plan, nextStore);
  };
  const clearSubmitted = () => {
    const next = { ...subStore };
    delete next[todayKey];
    setSubStore(next);
    saveJson(keys.sub, next);
  };
  const markSubmitted = (key: string) => {
    const next = {
      ...subStore,
      [todayKey]: { ...(subStore[todayKey] ?? {}), [key]: true },
    };
    const pruned = pruneDays(next);
    setSubStore(pruned);
    saveJson(keys.sub, pruned);
  };
  const clearCopied = () => {
    const next = { ...copiedStore };
    delete next[todayKey];
    setCopiedStore(next);
    saveJson(keys.cop, next);
  };
  const markCopied = (key: string) => {
    const next = {
      ...copiedStore,
      [todayKey]: { ...(copiedStore[todayKey] ?? {}), [key]: true },
    };
    const pruned = pruneDays(next);
    setCopiedStore(pruned);
    saveJson(keys.cop, pruned);
  };

  const setCount = (n: number) => {
    const c = Math.min(4, Math.max(1, n));
    setLinkCountState(c);
    setFields((prev) => Array.from({ length: c }, (_, i) => prev[i] ?? ""));
  };

  const handleDistribute = () => {
    const links = fields.map((f) => f.trim()).filter(Boolean);
    if (!links.length) {
      setHint("Add the links first.");
      return;
    }
    if (!kindGroups.length) {
      setHint(t(kind === "big" ? "sch.noBig" : "sch.noSmall"));
      return;
    }
    if (!selectedGroups.length) {
      setHint(t("sch.distSelectOne"));
      return;
    }
    /* The plan is built from the SELECTED groups only — a muted
       group stays out of today's plan — and each group only in its
       OWN selected sessions. The plan is a frozen snapshot, so
       changing the selection later never rewrites it. */
    const sessionsByGroup: Record<string, number[]> = {};
    for (const g of selectedGroups) sessionsByGroup[g.id] = groupSessions(g);
    savePlan(buildPlan(links, selectedGroups, sessionsByGroup));
    clearSubmitted();
    clearCopied();
    setHint("Distribution done. See below which link goes to which group and when.");
  };
  const handleClearPlan = () => {
    savePlan(null);
    clearSubmitted();
    clearCopied();
    setHint("Cleared. Add new links.");
  };
  const handleCopyAll = () => {
    if (!plan) return;
    copyPlain(planText(plan));
    setCopyAllDone(true);
    setTimeout(() => setCopyAllDone(false), 1200);
  };
  const handleCopyOne = (url: string, key: string) => {
    copyPlain(url);
    /* Persistent red row: the line stays red until it is ticked
       (green) or a new Distribute/Clear resets the day. */
    markCopied(key);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl((cur) => (cur === url ? null : cur)), 1200);
  };

  /* Submitted count for the Distribution tab badge. */
  let planLines = 0;
  let submittedCount = 0;
  if (plan) {
    for (const line of plan.lines) {
      planLines += 1;
      if (submittedToday[planLineKey(line)]) submittedCount += 1;
    }
  }

  return {
    plan,
    submittedToday,
    copiedToday,
    deselectedToday,
    selectedGroups,
    groupSessions,
    toggleDistGroupSession,
    linkCount,
    fields,
    hint,
    copiedUrl,
    copyAllDone,
    newGroupName,
    planLines,
    submittedCount,
    toggleDistGroup,
    handleAddDistGroup,
    setCount,
    clearSubmitted,
    handleDistribute,
    handleClearPlan,
    handleCopyAll,
    handleCopyOne,
    markSubmitted,
    setFields,
    setNewGroupName,
  };
}

export function ScheduleTab({
  groups,
  onGoManage,
  onGroupsChange,
  toast,
}: {
  /** The dynamic group list — the checklist, Up next and the
      Distribution tracker all read from here. */
  groups: Group[];
  onGoManage: (section: "groups" | "providers") => void;
  /** Adds a group to the shared dynamic list (same store the Manage
      tab edits) — used by the Step 2 manual add. */
  onGroupsChange: (g: Group[]) => void;
  toast: (msg: string) => void;
}) {
  const { t } = useLang();
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const now = useMemo(() => dhakaNow(new Date(nowMs)), [nowMs]);
  const todayKey = useMemo(() => dhakaKey(0, new Date(nowMs)), [nowMs]);

  /* The per-group schedule table, rebuilt from the current groups
     whenever they change (edited times, added or deleted groups). */
  const scheduleData: ScheduleData = useMemo(() => buildScheduleData(groups), [groups]);
  const bigs = useMemo(() => bigGroups(groups), [groups]);
  const smalls = useMemo(() => smallGroups(groups), [groups]);

  /* Check records: migrate old index-based keys ("session-kind-position")
     to id-based keys once, so a deleted group never shifts another
     group's records. */
  const [store, setStore] = useState<Record<string, CheckMap>>(() => {
    const raw = loadJson<Record<string, CheckMap>>(LS_SCHEDULE, {});
    return migrateCheckMap(raw, groups).store;
  });
  useEffect(() => {
    const raw = loadJson<Record<string, CheckMap>>(LS_SCHEDULE, {});
    const { store: migrated, changed } = migrateCheckMap(raw, groups);
    if (changed) saveJson(LS_SCHEDULE, pruneDays(migrated));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* Big/Small distribution toggle — default Big, so the existing view
     is unchanged. Each panel is its own tracker instance with its own
     localStorage keys, so switching panels never mixes state. */
  const [distKind, setDistKind] = useState<DistKind>("big");
  const bigDist = useDistTracker(
    "big",
    bigs,
    groups,
    onGroupsChange,
    toast,
    scheduleData,
    todayKey,
  );
  const smallDist = useDistTracker(
    "small",
    smalls,
    groups,
    onGroupsChange,
    toast,
    scheduleData,
    todayKey,
  );
  const dist = distKind === "big" ? bigDist : smallDist;
  const {
    plan: distPlan,
    submittedToday,
    copiedToday,
    deselectedToday,
    selectedGroups,
    groupSessions,
    toggleDistGroupSession,
    linkCount,
    fields,
    hint,
    copiedUrl,
    copyAllDone,
    newGroupName,
    toggleDistGroup,
    handleAddDistGroup,
    setCount,
    clearSubmitted,
    handleDistribute,
    handleClearPlan,
    handleCopyAll,
    handleCopyOne,
    markSubmitted,
    setFields,
    setNewGroupName,
  } = dist;
  const distGroups = distKind === "big" ? bigs : smalls;
  const [page, setPageState] = useState<"schedule" | "dist">(() => {
    const v = loadJson<string>(LS_PAGE, "schedule");
    return v === "dist" ? "dist" : "schedule";
  });
  const [selected, setSelected] = useState<number | null>(null);
  const [manual, setManual] = useState(false);

  const checks: CheckMap = store[todayKey] ?? {};
  /* The Schedule page's "→ Link N" hint reads the Big plan only. */
  const plan: Plan | null = bigDist.plan;

  const showPage = (p: "schedule" | "dist") => {
    setPageState(p);
    saveJson(LS_PAGE, p);
  };

  const saveStore = (next: Record<string, CheckMap>) => {
    const pruned = pruneDays(next);
    setStore(pruned);
    saveJson(LS_SCHEDULE, pruned);
  };
  const updateCheck = (key: string, patch: Partial<CheckEntry>) => {
    const cur = checks[key] ?? emptyCheck();
    saveStore({ ...store, [todayKey]: { ...checks, [key]: { ...cur, ...patch } } });
  };
  const handleYn = (key: string, val: "yes" | "no") => {
    const cur = checks[key] ?? emptyCheck();
    if (cur.link === val) return;
    if (val === "no") updateCheck(key, { link: "no", eng: false, done: false });
    else updateCheck(key, { link: "yes", reason: null });
  };
  const handleRsn = (key: string, val: "notime" | "closed") => {
    const cur = checks[key] ?? emptyCheck();
    if (cur.link !== "no") return;
    updateCheck(key, { reason: val });
  };
  const handleChk = (key: string, i: 1 | 2) => {
    const cur = checks[key] ?? emptyCheck();
    if (cur.link !== "yes") return;
    updateCheck(key, i === 1 ? { eng: !cur.eng } : { done: !cur.done });
  };

  /* ---- derived schedule state (recomputed every tick) ---- */
  const act = activeSession(now.min);
  const sel = manual && selected !== null ? selected : act;
  const data = scheduleData[sel];
  /* dayStats needs the whole day's table (it iterates sessions 1..4),
     not the selected session's {big, small} slice — passing `data`
     made data[1] undefined and threw on the first Schedule render,
     unmounting the whole app. */
  const tst = dayStats(checks, scheduleData, groups);
  const tpct = tst.eligible ? Math.round((tst.done / tst.eligible) * 100) : 100;
  const wst = weekStats(store, scheduleData, groups);
  const wpct = wst.eligible ? Math.round((wst.done / wst.eligible) * 100) : 100;
  const nowFrac = now.min + now.sec / 60;
  const resetIn = nowFrac < 360 ? 360 - nowFrac : 1440 - nowFrac + 360;
  const rs = Math.floor(resetIn * 60);
  const rh = Math.floor(rs / 3600);
  const rm = Math.floor((rs % 3600) / 60);
  const rsec = rs % 60;
  const dayInfo =
    fmtEngDate(todayKey) +
    " · Reset in " +
    (rh ? rh + "h " : "") +
    pad(rm) +
    "m " +
    pad(rsec) +
    "s";

  const ups: UpItem[] = useMemo(() => {
    const list: UpItem[] = [];
    for (let s2 = 1; s2 <= 4; s2++) {
      for (const [kind, names] of [
        ["big", bigs],
        ["small", smalls],
      ] as const) {
        scheduleData[s2][kind].forEach((slot, i) => {
          if (!slot) return;
          let diff = toMin(slot[0]) - nowFrac;
          if (diff <= 0) diff += 1440;
          list.push({ name: names[i].name, sess: s2, start: slot[0], inMin: diff });
        });
      }
    }
    list.sort((a, b) => a.inMin - b.inMin);
    return list;
  }, [nowFrac, bigs, smalls, scheduleData]);
  const soon = ups.filter((u) => u.inMin <= 5);
  const nextList = ups.slice(0, 6);

  /* Submitted count for the Distribution tab badge — combined across
     both panels, so the badge reflects all of today's distribution. */
  const planLines = bigDist.planLines + smallDist.planLines;
  const submittedCount = bigDist.submittedCount + smallDist.submittedCount;

  const onSelectSession = (n: number) => {
    setManual(n !== act);
    setSelected(n);
  };

  return (
    <div className="sch" data-page={page}>
      <div className="sch-wrap">
        <div className="head">
          <h1 className="title">
            Engagement <span className="grad">Schedule</span>
          </h1>
          <div className="clockbar">
            <div className="clock">
              <span>{clockStr(now)}</span>
              <small>Dhaka Time</small>
            </div>
            <div className="live-banner">
              <span className="dot" />
              <span>
                Session {act} LIVE · {WINDOWS[act]}
              </span>
            </div>
            <button
              type="button"
              className="btn small ghost sched-edit-btn"
              onClick={() => onGoManage("groups")}
            >
              {t("sch.editSchedule")}
            </button>
          </div>
        </div>

        <nav className="pagetabs" aria-label="Pages">
          <button
            type="button"
            className="pagetab"
            aria-selected={page === "schedule" ? "true" : "false"}
            onClick={() => showPage("schedule")}
          >
            Schedule
          </button>
          <button
            type="button"
            className="pagetab"
            aria-selected={page === "dist" ? "true" : "false"}
            onClick={() => showPage("dist")}
          >
            Distribution
            {planLines > 0 && (
              <span className="dist-badge">
                {submittedCount}/{planLines} submitted
              </span>
            )}
          </button>
        </nav>

        {page === "schedule" && (
          <>
            <section className="pcard" aria-label="Progress">
              <div className="p-group">
                <span className="p-label">Today</span>
                <div className="p-track">
                  <i style={{ width: tpct + "%" }} />
                </div>
                <span className="p-pct">
                  {tpct}% · {tst.done}/{tst.eligible}
                </span>
              </div>
              <div className="p-group">
                <span className="p-label">Week</span>
                <div className="p-track">
                  <i style={{ width: wpct + "%" }} />
                </div>
                <span className="p-pct">
                  {wpct}% · {wst.done}/{wst.eligible}
                </span>
              </div>
              <div className="p-meta">
                <p className="p-note">{dayInfo}</p>
                <p className="p-note week">
                  {wst.days < 7 ? wst.days + " of 7 days" : "Last 7 days"}
                </p>
              </div>
            </section>

            <nav className="tabs" role="tablist" aria-label="Sessions">
              {[1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={"tab" + (n === act ? " is-live" : "")}
                  role="tab"
                  aria-selected={n === sel ? "true" : "false"}
                  onClick={() => onSelectSession(n)}
                >
                  <span className="live-tag">● LIVE</span>
                  <span className="t-name">Session {n}</span>
                  <span className="t-win">{WINDOWS[n]}</span>
                </button>
              ))}
            </nav>
            {manual && (
              <p className="view-note">
                <button
                  id="backLive"
                  type="button"
                  onClick={() => {
                    setManual(false);
                    setSelected(act);
                  }}
                >
                  Back to live
                </button>
              </p>
            )}

            <div className="layout">
              <main className="panels">
                <SchedulePanel
                  kind="big"
                  title="Big Group"
                  names={bigs.map((g) => g.name)}
                  ids={bigs.map((g) => g.id)}
                  slots={data.big}
                  sessNum={sel}
                  nowMin={now.min}
                  checks={checks}
                  plan={plan}
                  onYn={handleYn}
                  onChk={handleChk}
                  onRsn={handleRsn}
                />
                <SchedulePanel
                  kind="small"
                  title="Small Group"
                  names={smalls.map((g) => g.name)}
                  ids={smalls.map((g) => g.id)}
                  slots={data.small}
                  sessNum={sel}
                  nowMin={now.min}
                  checks={checks}
                  plan={plan}
                  onYn={handleYn}
                  onChk={handleChk}
                  onRsn={handleRsn}
                />
              </main>
              <aside className="side" aria-label="Up next">
                <h2 className="side-head">
                  Up <span>next</span>
                </h2>
                {soon.length > 0 && (
                  <>
                    <p className="side-sub soon">● Starting in ≤ 5 min</p>
                    <div className="side-body">
                      {soon.map((u, i) => (
                        <SideItem key={"soon-" + i} u={u} isSoon />
                      ))}
                    </div>
                    <div className="side-divider" />
                  </>
                )}
                <p className="side-sub">Next up</p>
                <div className="side-body">
                  {(() => {
                    const rest = nextList.filter((u) => u.inMin > 5);
                    const show =
                      rest.length > 0
                        ? rest.slice(0, soon.length ? 4 : 6)
                        : nextList;
                    if (show.length > 0)
                      return show.map((u, i) => <SideItem key={"next-" + i} u={u} isSoon={false} />);
                    if (soon.length > 0)
                      return <span className="side-empty">More coming after these.</span>;
                    return <span className="side-empty">No upcoming sessions.</span>;
                  })()}
                </div>
              </aside>
            </div>

            <footer>All times Dhaka (Asia/Dhaka) · Resets 06:00 AM · Repeats daily</footer>
          </>
        )}

        {page === "dist" && (
          <>
            <section className="tracker" aria-label="Link Tracker">
              <div className="tr-head">
                <span className="tr-title">Link Tracker</span>
                <span className="tr-sub">Today's Link Distribution</span>
                <button type="button" className="tr-clear" onClick={handleClearPlan}>
                  Clear today
                </button>
              </div>
              <div className="tr-kind" role="group" aria-label="Distribution groups">
                <button
                  type="button"
                  className={"tr-count-btn" + (distKind === "big" ? " sel" : "")}
                  onClick={() => setDistKind("big")}
                >
                  {t("sch.distBig")}
                </button>
                <button
                  type="button"
                  className={"tr-count-btn" + (distKind === "small" ? " sel" : "")}
                  onClick={() => setDistKind("small")}
                >
                  {t("sch.distSmall")}
                </button>
              </div>
              <div className="tr-count">
                <span className="tr-step">Step 1 · How many links today?</span>
                <span className="tr-count-btns">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={"tr-count-btn" + (linkCount === n ? " sel" : "")}
                      onClick={() => {
                        setCount(n);
                        clearSubmitted();
                      }}
                    >
                      {n} link{n > 1 ? "s" : ""}
                    </button>
                  ))}
                </span>
              </div>
              <div className="tr-step2">{t("sch.distGroups")}</div>
              <div className="tr-group-rows">
                {distGroups.map((g) => {
                  const on = !deselectedToday.includes(g.id);
                  const sess = groupSessions(g);
                  return (
                    <div key={g.id} className="tr-group-row">
                      <label className={"tr-group-pick" + (on ? " sel" : "")}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggleDistGroup(g.id)}
                        />
                        {g.name}
                      </label>
                      {on && (
                        <span className="tr-sess-picks">
                          {groupSessionNums(g).map((s) => {
                            const sOn = sess.includes(s);
                            const start = fmtTime(hhmmToMin(g.sessions[s - 1].start));
                            return (
                              <label
                                key={s}
                                className={"tr-sess-pick" + (sOn ? " sel" : "")}
                                title={"S" + s + " · " + start}
                              >
                                <input
                                  type="checkbox"
                                  checked={sOn}
                                  onChange={() => toggleDistGroupSession(g.id, s)}
                                />
                                S{s}
                              </label>
                            );
                          })}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="tr-addgroup">
                <input
                  type="text"
                  placeholder={t("sch.distAddGroupPh")}
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleAddDistGroup();
                  }}
                />
                <button type="button" className="tr-addgroup-btn" onClick={handleAddDistGroup}>
                  {t("sch.distAddGroupBtn")}
                </button>
              </div>
              <div className="tr-step2">{t("sch.distPaste")}</div>
              <div className="tr-fields">
                {fields.map((v, i) => (
                  <div className="tr-field" key={i}>
                    <span className="tr-dot" style={{ background: LINK_COLORS[i] }} />
                    <input
                      type="text"
                      placeholder="Paste X link"
                      value={v}
                      onChange={(e) =>
                        setFields((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))
                      }
                    />
                  </div>
                ))}
              </div>
              <div className="tr-actions">
                <button
                  type="button"
                  className="tr-assign"
                  onClick={handleDistribute}
                  disabled={selectedGroups.length === 0}
                >
                  Distribute
                </button>
                <span className="tr-hint">
                  {distGroups.length === 0
                    ? t(distKind === "big" ? "sch.noBig" : "sch.noSmall")
                    : selectedGroups.length === 0
                      ? t("sch.distSelectOne")
                      : hint}
                </span>
              </div>
              {distPlan && distPlan.links.length > 0 && (
                <div className="tr-plan">
                  <div className="tr-plan-head">
                    <b>Today's Distribution</b>
                    <button type="button" className="tr-copy-all" onClick={handleCopyAll}>
                      {copyAllDone ? "Copied ✓" : "Copy Full Plan"}
                    </button>
                  </div>
                  {[1, 2, 3, 4].map((s) => {
                    /* The plan text is frozen at distribution time: the
                       lines carry their own group and time, so editing
                       or deleting a group never rewrites an old plan. */
                    const rows = distPlan.lines.filter((l) => l.sess === s);
                    if (!rows.length) return null;
                    return (
                      <div className="tr-link-block" key={s}>
                        {rows.map((line) => {
                          const key = planLineKey(line);
                          const done = !!submittedToday[key];
                          const copied = !!copiedToday[key];
                          return (
                            <div
                              key={key}
                              className={
                                "tr-plan-line" + (done ? " submitted" : copied ? " copied" : "")
                              }
                            >
                              <span className="tr-line-text">
                                <b>{line.group}</b> == {line.time} ==&gt; {line.url}
                              </span>
                              <button
                                type="button"
                                className={"tr-copy-one" + (copiedUrl === line.url ? " copied" : "")}
                                title="Copy link"
                                disabled={done}
                                onClick={() => handleCopyOne(line.url, key)}
                              >
                                {COPY_SVG}
                              </button>
                              <button
                                type="button"
                                className={"tr-tick" + (done ? " done" : "")}
                                disabled={done}
                                onClick={() => markSubmitted(key)}
                              >
                                {done ? "✓ Submitted" : "✓"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <footer>All times Dhaka (Asia/Dhaka) · Resets 06:00 AM · Repeats daily</footer>
          </>
        )}
      </div>
    </div>
  );
}

function SideItem({ u, isSoon }: { u: UpItem; isSoon: boolean }) {
  const cdLabel = () => {
    if (u.inMin < 1) return "● Starting now";
    const totalSec = Math.max(0, Math.round((u.inMin - Math.floor(u.inMin)) * 60));
    const mm = Math.floor(u.inMin);
    return "in " + mm + ":" + pad(totalSec) + " min";
  };
  return (
    <div className={"side-item" + (isSoon ? " is-soon" : "")}>
      <b>{u.name}</b>
      <span className="meta">
        <span>
          S{u.sess} · {u.start}
        </span>
        <span className={"cd" + (isSoon ? "" : " wait")}>
          {isSoon ? cdLabel() : "in " + fmtDur(u.inMin)}
        </span>
      </span>
    </div>
  );
}

function SchedulePanel({
  kind,
  title,
  names,
  ids,
  slots,
  sessNum,
  nowMin,
  checks,
  plan,
  onYn,
  onChk,
  onRsn,
}: {
  kind: "big" | "small";
  title: string;
  names: string[];
  /** Group ids, parallel to names — check records are keyed by id, so
      deleting a group never shifts another group's records. */
  ids: string[];
  slots: ([string, string] | null)[];
  sessNum: number;
  nowMin: number;
  checks: CheckMap;
  plan: Plan | null;
  onYn: (key: string, val: "yes" | "no") => void;
  onChk: (key: string, i: 1 | 2) => void;
  onRsn: (key: string, val: "notime" | "closed") => void;
}) {
  let liveCount = 0;
  let total = 0;
  slots.forEach((sl) => {
    if (sl) {
      total++;
      if (rowState(sl[0], sl[1], nowMin).state === "live") liveCount++;
    }
  });
  return (
    <section className={"panel " + kind}>
      <div className="panel-top">
        <span className="panel-head">{title}</span>
        <span className="panel-count">
          <b>{liveCount}</b> of {total} live
        </span>
      </div>
      <div className="rows">
        {names.map((nm, i) => (
          <ScheduleRow
            key={ids[i] ?? nm}
            name={nm}
            slot={slots[i]}
            sessNum={sessNum}
            nowMin={nowMin}
            kind={kind}
            groupId={ids[i] ?? nm}
            check={checks[checkKey(sessNum, kind, ids[i] ?? nm)]}
            plan={plan}
            onYn={onYn}
            onChk={onChk}
            onRsn={onRsn}
          />
        ))}
      </div>
    </section>
  );
}

function ScheduleRow({
  name,
  slot,
  sessNum,
  nowMin,
  kind,
  groupId,
  check,
  plan,
  onYn,
  onChk,
  onRsn,
}: {
  name: string;
  slot: [string, string] | null;
  sessNum: number;
  nowMin: number;
  kind: "big" | "small";
  groupId: string;
  check: CheckEntry | undefined;
  plan: Plan | null;
  onYn: (key: string, val: "yes" | "no") => void;
  onChk: (key: string, i: 1 | 2) => void;
  onRsn: (key: string, val: "notime" | "closed") => void;
}) {
  const key = checkKey(sessNum, kind, groupId);
  const c: CheckEntry = check ?? emptyCheck();
  const isComplete = c.link === "yes" && c.eng && c.done;
  const isMissed = c.link === "no" && (c.reason === "notime" || c.reason === "closed");
  const skipCls = isComplete ? " complete" : isMissed ? " missed" : c.link === "no" ? " skipped" : "";
  /* The "→ Link N" hint comes from the frozen plan lines, so it never
     changes when groups are edited or deleted after distributing. */
  const hint =
    kind === "big" && plan
      ? (() => {
          const line = plan.lines.find((l) => l.sess === sessNum && l.group === name);
          return line ? "→ Link " + (plan.links.indexOf(line.url) + 1) : "";
        })()
      : "";

  const checksJsx = (
    <div className="checks">
      <span className="yn">
        <span className="yn-label">Link submitted?</span>
        <button
          type="button"
          className={"yn-btn yes" + (c.link === "yes" ? " sel" : "")}
          onClick={() => onYn(key, "yes")}
        >
          Yes
        </button>
        <button
          type="button"
          className={"yn-btn no" + (c.link === "no" ? " sel" : "")}
          onClick={() => onYn(key, "no")}
        >
          No
        </button>
      </span>
      <button
        type="button"
        className={"chk" + (c.eng ? " on" : "")}
        disabled={c.link !== "yes"}
        onClick={() => onChk(key, 1)}
      >
        <span className="box">{c.eng ? "✓" : ""}</span>Engaged all?
      </button>
      <button
        type="button"
        className={"chk" + (c.done ? " on" : "")}
        disabled={c.link !== "yes"}
        onClick={() => onChk(key, 2)}
      >
        <span className="box">{c.done ? "✓" : ""}</span>Done posted?
      </button>
      {c.link === "no" && (
        <span className="why">
          <span className="why-label">Why?</span>
          <button
            type="button"
            className={"rsn-btn r-notime" + (c.reason === "notime" ? " sel" : "")}
            onClick={() => onRsn(key, "notime")}
          >
            No time
          </button>
          <button
            type="button"
            className={"rsn-btn r-closed" + (c.reason === "closed" ? " sel" : "")}
            onClick={() => onRsn(key, "closed")}
          >
            Group closed
          </button>
        </span>
      )}
    </div>
  );

  if (!slot) {
    return (
      <div className={"row none-row" + skipCls}>
        <div className="main">
          <div className="gname">{name}</div>
          <div className="status">
            <span className="sdot" />
            <span className="stxt">No session</span>
          </div>
        </div>
        {checksJsx}
        <div className="pill none">No Session {sessNum}</div>
      </div>
    );
  }

  const st = rowState(slot[0], slot[1], nowMin);
  const statusText =
    st.state === "live"
      ? "LIVE · " + fmtDur(st.left) + " left"
      : st.state === "upcoming"
        ? "In " + fmtDur(st.inMin)
        : "Ended";
  return (
    <div className={"row " + st.state + skipCls}>
      <div className="main">
        <div className="gname">{name}</div>
        <div className="status">
          <span className="sdot" />
          <span className="stxt">{statusText}</span>
        </div>
        {hint && <span className="tr-row-hint">{hint}</span>}
      </div>
      {checksJsx}
      <div className="pill" style={{ background: START_COLORS[slot[0]] ?? "#818cf8" }}>
        <span className="sess">S{sessNum}</span>
        {slot[0]} → {slot[1]}
      </div>
      <div className="bar">
        <i style={{ width: st.pct.toFixed(1) + "%" }} />
      </div>
    </div>
  );
}
