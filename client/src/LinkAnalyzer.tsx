// Link Analyzer tab — paste X links per farming group, then analyze:
// dedupe (status id is the identity), per-link ×N counts with source
// groups, per-group stats, group overlap, and session-tagged buckets (each
// batch stays recorded under the session it was pasted for). Pure client-side; nothing here
// calls the server, and nothing touches the comment generator's state.

import { useEffect, useMemo, useState } from "react";
import { sessionDefs, useLang, type Language } from "./i18n";
import {
  analyzeSession,
  computeEngagementStats,
  currentSessionId,
  daySessionSummary,
  detectSession,
  isSessionEnded,
  nextCopyBatch,
  parseOccurrences,
  sessionDay,
  todayBatches,
  type Analysis,
  type AnalyzerBatch,
  type EngagedEntry,
  type LastSend,
  type ParsedLink,
  type SessionBucket,
} from "./analyzerLogic";
import { resolveSelectedGroup, type Group } from "./manageLogic";
import { normalizeUsername } from "./authLogic";
import { SkippedLinksList } from "./SkippedLinksList";

const CUSTOM = "__custom__";

const LS_KEY = "xcb-analyzer";

export function loadBatches(): AnalyzerBatch[] {
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const today = sessionDay(new Date());
    let backfilled = false;
    const out: AnalyzerBatch[] = [];
    for (const b of parsed as unknown[]) {
      if (!b || typeof b !== "object") continue;
      const bb = b as Record<string, unknown>;
      if (typeof bb.group !== "string" || !Array.isArray(bb.links)) continue;
      const links: AnalyzerBatch["links"] = [];
      for (const l of bb.links as unknown[]) {
        if (l && typeof l === "object") {
          const ll = l as Record<string, unknown>;
          if (typeof ll.user === "string" && typeof ll.id === "string" && typeof ll.url === "string") {
            links.push({ user: ll.user, id: ll.id, url: ll.url });
          }
        }
      }
      // Batches saved before the day field existed carry no date, so
      // they cannot be separated from today's — they read as today and
      // are persisted back. Nothing is deleted; from tomorrow the view
      // is one-day-only.
      let day: string;
      if (typeof bb.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(bb.day)) {
        day = bb.day;
      } else {
        day = today;
        backfilled = true;
      }
      out.push({
        id: typeof bb.id === "number" ? bb.id : out.length + 1,
        group: bb.group,
        // Batches saved before sessions existed have no session tag —
        // they were all pasted as the current session's links, S1.
        session: typeof bb.session === "string" ? bb.session : "S1",
        day,
        links,
        badLines: typeof bb.badLines === "number" ? bb.badLines : 0,
      });
    }
    if (backfilled) persistBatches(out);
    return out;
  } catch {
    return [];
  }
}

function persistBatches(b: AnalyzerBatch[]) {
  try {
    window.localStorage.setItem(LS_KEY, JSON.stringify(b));
  } catch {
    /* storage unavailable — batches just won't persist */
  }
}

/* Copy tracking is PER SESSION (Copy 10/20/30): each session has its
   own pointer into its own clean list, so finishing S1 never carries a
   half-used pointer into S2 — the pointer resets with the session.
   Stored as { S1: [ids...], S2: [...] }. Old flat arrays (pre
   per-session) are read as the current session's pointer. Copy All
   never touches this map. Stale ids (no longer in the clean list) are
   ignored at render time. */
const COPY_LS = "xcb-copy-state";
type CopyStateMap = Record<string, string[]>;

function loadCopiedMap(): CopyStateMap {
  try {
    const raw = window.localStorage.getItem(COPY_LS);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const ids = parsed.filter((x): x is string => typeof x === "string");
      return ids.length ? { [currentSessionId(new Date())]: ids } : {};
    }
    if (parsed && typeof parsed === "object") {
      const out: CopyStateMap = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (Array.isArray(v)) {
          out[k] = v.filter((x): x is string => typeof x === "string");
        }
      }
      return out;
    }
    return {};
  } catch {
    return {};
  }
}

function persistCopiedMap(m: CopyStateMap) {
  try {
    window.localStorage.setItem(COPY_LS, JSON.stringify(m));
  } catch {
    /* storage unavailable — copy marks just won't persist */
  }
}

function sessionLabel(name: string, lang: Language): string {
  const d = sessionDefs(lang).find((s) => s.name === name);
  return d ? `${d.name} · ${d.time}` : name;
}

export function LinkAnalyzer({
  copyText,
  toast,
  onSendToComments,
  lastSend,
  engagedHistory,
  groups,
  onGoManage,
  excludeUsername = "",
}: {
  copyText: (text: string, okMsg?: string) => Promise<void>;
  toast: (msg: string) => void;
  onSendToComments: (links: ParsedLink[]) => void;
  /** Last "Send to Comments" summary — shown as a short note under the
      send button when some links were skipped (already engaged). */
  lastSend: LastSend | null;
  engagedHistory: EngagedEntry[];
  /** The dynamic group list — the chips come from here, never from a
      hardcoded list. Deleting a group removes its chip; saved batches
      keep their group name in the records. */
  groups: Group[];
  onGoManage: (section: "groups" | "providers") => void;
  /** The logged-in user's X username — their own links are excluded
      from the clean list. Empty means exclude nobody. */
  excludeUsername?: string;
}) {
  const { t, lang, fmt } = useLang();
  const [batches, setBatches] = useState<AnalyzerBatch[]>(loadBatches);
  const [nextId, setNextId] = useState(
    () => loadBatches().reduce((m, b) => Math.max(m, b.id), 0) + 1,
  );
  const [groupSel, setGroupSel] = useState(groups[0]?.name ?? CUSTOM);
  const [customGroup, setCustomGroup] = useState("");
  const [paste, setPaste] = useState("");
  const [copiedMap, setCopiedMapState] = useState<CopyStateMap>(loadCopiedMap);

  /* The selected group was deleted in the Manage tab — fall back to the
     first remaining group instead of pointing at a missing entry. */
  useEffect(() => {
    if (groupSel === CUSTOM) return;
    const resolved = resolveSelectedGroup(groups, groupSel);
    if (resolved !== groupSel) setGroupSel(resolved);
  }, [groups, groupSel]);
  // Restored batches re-analyze automatically on load; any batch change
  // invalidates the snapshot until "{t("a.analyze")}" is pressed again.
  // The results block below renders only the CURRENT session's analysis
  // (derived from these batches) — finished sessions live in history.
  const [analyzedBatches, setAnalyzedBatches] = useState<AnalyzerBatch[] | null>(() => {
    const b = loadBatches();
    return b.length ? b : null;
  });

  // Re-render once a minute so the current session — and the
  // active/history split — stays correct while the tab is open.
  const [nowTick, setNowTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setNowTick((x) => x + 1), 60000);
    return () => window.clearInterval(id);
  }, []);

  // The current session (Asia/Dhaka) — everything in the results block
  // below is this session only: finished sessions live in history.
  const now = new Date();
  const currentSession = currentSessionId(now);
  // This session's copy pointer, from the per-session map.
  const copiedIds = copiedMap[currentSession] ?? [];

  // One-day view: only this session-day's batches feed the Analyzer —
  // yesterday's batches stay saved (and still feed the group-complete
  // note in App.tsx) but never merge into today's history or day
  // summary. These memos sit above the handlers that read
  // currentAnalysis during render (TDZ otherwise).
  const todaysBatches = useMemo(
    () => todayBatches(batches, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [batches, nowTick],
  );
  const activeBatches = useMemo(
    () => todaysBatches.filter((b) => !isSessionEnded(b.session, now)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todaysBatches, nowTick],
  );
  const historyBatches = useMemo(
    () => todaysBatches.filter((b) => isSessionEnded(b.session, now)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todaysBatches, nowTick],
  );
  const currentAnalysis = useMemo(
    () =>
      analyzedBatches
        ? analyzeSession(todayBatches(analyzedBatches, now), currentSession, excludeUsername, lang)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [analyzedBatches, currentSession, excludeUsername, lang, nowTick],
  );
  const historyAnalyses = useMemo(() => {
    const out = new Map<string, Analysis>();
    for (const s of ["S1", "S2", "S3", "S4"] as const) {
      if (historyBatches.some((b) => b.session === s)) {
        out.set(s, analyzeSession(todaysBatches, s, excludeUsername, lang));
      }
    }
    return out;
  }, [todaysBatches, historyBatches, excludeUsername, lang]);
  const daySummary = useMemo(() => daySessionSummary(todaysBatches), [todaysBatches]);

  const liveCount = parseOccurrences(paste).links.length;

  const updateBatches = (next: AnalyzerBatch[]) => {
    setBatches(next);
    persistBatches(next);
    setAnalyzedBatches(null);
  };

  const handleAddBatch = () => {
    const group = groupSel === CUSTOM ? customGroup.trim() : groupSel;
    if (!group) {
      toast(t("common.groupName"));
      return;
    }
    const { links, badLines } = parseOccurrences(paste);
    if (links.length === 0) {
      toast(t("a.toastNoLinks"));
      return;
    }
    // No session picker in the UI — the batch is tagged with the session
    // the group's own schedule says it is (Asia/Dhaka, current time),
    // and stamped with today's session-day (06:00 boundary). Edited
    // session times apply to new pastes; old batches keep theirs.
    const session = detectSession(group, groups);
    const batch: AnalyzerBatch = {
      id: nextId,
      group,
      session,
      day: sessionDay(new Date()),
      links,
      badLines,
    };
    setNextId(nextId + 1);
    updateBatches([...batches, batch]);
    setPaste("");
    toast(
      t("a.toastAdded", {
        n: fmt(links.length),
        group,
        session: sessionLabel(session, lang),
      }) + (badLines > 0 ? t("a.toastAddedBad", { n: fmt(badLines) }) : ""),
    );
  };

  const handleRemoveBatch = (id: number) => {
    updateBatches(batches.filter((b) => b.id !== id));
  };

  const handleClearAll = () => {
    updateBatches([]);
    toast(t("a.toastCleared"));
  };

  const handleAnalyze = () => {
    if (!batches.length) return;
    setAnalyzedBatches([...batches]);
    const ca = analyzeSession(todayBatches(batches, now), currentSession, excludeUsername, lang);
    toast(t("a.toastAnalyzed", { n: fmt(ca.unique) }));
  };

  const copyClean = () => {
    if (!currentAnalysis) return;
    void copyText(
      currentAnalysis.cleanLinks.map((l) => l.url).join("\n"),
      t("a.toastCleanCopied", { n: fmt(currentAnalysis.cleanLinks.length) }),
    );
  };

  /* Copy 10/20/30: copies the NEXT pending clean links in
     first-occurrence order and advances the shared pointer — Copy 10
     then Copy 20 means the next copy starts at link 31. Copy All never
     moves the pointer. */
  const copiedSet = new Set(copiedIds);
  const copiedCount = currentAnalysis
    ? currentAnalysis.cleanLinks.filter((l) => copiedSet.has(l.id)).length
    : 0;

  const saveCopiedIds = (ids: string[]) => {
    setCopiedMapState((prev) => {
      const next = { ...prev, [currentSession]: ids };
      persistCopiedMap(next);
      return next;
    });
  };

  const copyNext = async (n: number) => {
    if (!currentAnalysis) return;
    const { batch, newCopiedIds, allCopied } = nextCopyBatch(
      currentAnalysis.cleanLinks,
      copiedSet,
      n,
    );
    if (batch.length === 0) {
      toast(t("a.toastAllCopied"));
      return;
    }
    await copyText(
      batch.map((l) => l.url).join("\n"),
      allCopied
        ? t("a.toastAllDone", { n: fmt(currentAnalysis.cleanLinks.length) })
        : t("a.toastBatchCopied", { n: fmt(batch.length) }),
    );
    saveCopiedIds(newCopiedIds);
  };

  const resetCopy = () => {
    saveCopiedIds([]);
    toast(t("a.toastCopyReset"));
  };

  const handleSendToComments = () => {
    if (!currentAnalysis || currentAnalysis.cleanLinks.length === 0) return;
    onSendToComments(currentAnalysis.cleanLinks);
  };

  const maxPasted = currentAnalysis
    ? Math.max(...currentAnalysis.groupStats.map((g) => g.pasted), 1)
    : 1;
  const maxOverlap = currentAnalysis
    ? Math.max(...currentAnalysis.overlaps.map((o) => o.count), 1)
    : 1;

  // Engagement history — today / last 7 days / this calendar month.
  const engStats = computeEngagementStats(engagedHistory);
  const sessTimes = useMemo(
    () => new Map(sessionDefs(lang).map((d) => [d.name, d.time])),
    [lang],
  );

  return (
    <>
      <section className="card" aria-labelledby="h-analyzer">
        <h2 id="h-analyzer">{t("nav.analyzer")}</h2>

        <div className="row grow">
          <div>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <label className="flabel" htmlFor="an-group" style={{ marginTop: 0 }}>
                {t("a.groupLabel")}
              </label>
              <button
                className="btn small ghost"
                type="button"
                onClick={() => onGoManage("groups")}
              >
                {t("a.manageGroups")}
              </button>
            </div>
            <select id="an-group" value={groupSel} onChange={(e) => setGroupSel(e.target.value)}>
              {groups.map((g) => (
                <option key={g.id} value={g.name}>
                  {g.name}
                </option>
              ))}
              <option value={CUSTOM}>{t("a.otherGroup")}</option>
            </select>
            {groupSel === CUSTOM && (
              <input
                type="text"
                placeholder={t("common.groupName")}
                value={customGroup}
                onChange={(e) => setCustomGroup(e.target.value)}
                style={{ marginTop: 8 }}
              />
            )}
          </div>
        </div>

        <label className="flabel" htmlFor="an-paste">
          {t("a.pasteLabel")}
        </label>
        <textarea
          id="an-paste"
          className="mono"
          placeholder={"https://x.com/username/status/1234567890\nhttps://x.com/username/status/0987654321"}
          spellCheck={false}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
        />
        <div className="row" style={{ marginTop: 8, justifyContent: "space-between" }}>
          <span className="linkcount">{t("common.linksCaught", { n: fmt(liveCount) })}</span>
          <button className="btn small ghost" type="button" onClick={() => setPaste("")}>
            {t("common.clearLinks")}
          </button>
        </div>

        <button className="btn primary" type="button" onClick={handleAddBatch} style={{ marginTop: 12 }}>
          {t("a.addBatch")}
        </button>

        {batches.length > 0 && (
          <>
            {activeBatches.length > 0 && (
              <div className="an-batches">
                {activeBatches.map((b) => (
                  <span className="an-batch" key={b.id}>
                    <b>{b.group}</b> · {sessionLabel(b.session, lang)} · {t("a.sessionLinks", { n: fmt(b.links.length) })}
                    {b.badLines > 0 ? t("a.batchBad", { n: fmt(b.badLines) }) : ""}
                    <button type="button" aria-label={t("a.removeBatchAria")} onClick={() => handleRemoveBatch(b.id)}>
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="row" style={{ marginTop: 14, alignItems: "stretch" }}>
              <button className="btn primary" type="button" onClick={handleAnalyze} style={{ flex: 1, marginTop: 0 }}>
                {t("a.analyze")}
              </button>
              <button className="btn small ghost" type="button" onClick={handleClearAll}>
                {t("common.clearAll")}
              </button>
            </div>
          </>
        )}
      </section>

      {historyBatches.length > 0 && (
        <section className="card" aria-labelledby="h-history">
          <h2 id="h-history">{t("a.historyTitle")}</h2>
          {(["S1", "S2", "S3", "S4"] as const).map((s) => {
            const sa = historyAnalyses.get(s);
            if (!sa) return null;
            const sb = historyBatches.filter((b) => b.session === s);
            return (
              <div key={s} style={{ marginBottom: 16 }}>
                <div className="an-head">
                  <h3>{sessionLabel(s, lang)}</h3>
                </div>
                <p className="sub" style={{ margin: "4px 0 10px" }}>
                  {t("a.historyStatLine", {
                    a: fmt(sa.raw),
                    b: fmt(sa.unique),
                    c: fmt(sa.dupDropped),
                    d: fmt(sa.groupCount),
                  })}
                </p>
                <div className="an-batches" style={{ marginTop: 0 }}>
                  {sb.map((b) => (
                    <span className="an-batch" key={b.id}>
                      <b>{b.group}</b> · {sessionLabel(b.session, lang)} · {t("a.sessionLinks", { n: fmt(b.links.length) })}
                      {b.badLines > 0 ? t("a.batchBad", { n: fmt(b.badLines) }) : ""}
                      <button type="button" aria-label={t("a.removeBatchAria")} onClick={() => handleRemoveBatch(b.id)}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
          <div className="an-day-summary">
            <b>{t("a.daySummary")}</b>
            <span>
              {t("a.daySummaryLine", {
                s1: fmt(daySummary.S1),
                s2: fmt(daySummary.S2),
                s3: fmt(daySummary.S3),
                s4: fmt(daySummary.S4),
                total: fmt(daySummary.total),
              })}
            </span>
          </div>
        </section>
      )}

      <section className="card" aria-labelledby="h-engaged">
        <h2 id="h-engaged">{t("a.engagedTitle")}</h2>
        <div className="stats">
          <div className="stat">
            <b>{fmt(engStats.today)}</b>
            <span>{t("a.today")}</span>
          </div>
          <div className="stat">
            <b>{fmt(engStats.week)}</b>
            <span>{t("a.week")}</span>
          </div>
          <div className="stat">
            <b>{fmt(engStats.month)}</b>
            <span>{t("a.month")}</span>
          </div>
        </div>
      </section>

      {currentAnalysis && (
        <>
          <p className="sub" style={{ marginBottom: 10 }}>
            {t("a.currentSession")}: <b>{sessionLabel(currentSession, lang)}</b>
          </p>
          <div className="stats big" aria-label={t("a.statsAria")}>
            <div className="stat">
              <b>{fmt(currentAnalysis.raw)}</b>
              <span>{t("c.statTotal")}</span>
            </div>
            <div className="stat">
              <b>{fmt(currentAnalysis.unique)}</b>
              <span>{t("a.statUnique")}</span>
            </div>
            <div className="stat">
              <b>{fmt(currentAnalysis.dupDropped)}</b>
              <span>{t("a.statDup")}</span>
            </div>
            <div className="stat">
              <b>{fmt(currentAnalysis.groupCount)}</b>
              <span>{t("a.statGroups")}</span>
            </div>
            <div className="stat">
              <b>{fmt(currentAnalysis.cleanLinks.length)}</b>
              <span>{t("a.sessionTotal")}</span>
            </div>
            <div className="stat">
              <b>{fmt(currentAnalysis.badLines)}</b>
              <span>{t("a.statBadLines")}</span>
            </div>
          </div>

          <div className="an-layout">
            <div className="an-main">
              <section className="card" aria-labelledby="h-clean">
                <div className="an-head">
                  <h2 id="h-clean">{t("a.cleanTitle", { n: fmt(currentAnalysis.cleanLinks.length) })}</h2>
                  <button className="btn small" type="button" onClick={copyClean}>
                    {t("a.copyClean")}
                  </button>
                </div>
                {currentAnalysis.ownRemoved > 0 && excludeUsername && (
                  <p className="sub">
                    {t("a.ownRemoved", {
                      user: normalizeUsername(excludeUsername),
                      n: fmt(currentAnalysis.ownRemoved),
                    })}
                  </p>
                )}
                <div className="an-copy-row">
                  <button className="btn small" type="button" onClick={copyClean}>
                    Copy All
                  </button>
                  <button className="btn small" type="button" onClick={() => void copyNext(10)}>
                    Copy 10
                  </button>
                  <button className="btn small" type="button" onClick={() => void copyNext(20)}>
                    Copy 20
                  </button>
                  <button className="btn small" type="button" onClick={() => void copyNext(30)}>
                    Copy 30
                  </button>
                  <button className="btn small ghost" type="button" onClick={resetCopy}>
                    {t("a.copyReset")}
                  </button>
                </div>
                <div className="an-copy-progress">
                  <span>
                    {t("a.copyProgress", {
                      a: fmt(copiedCount),
                      b: fmt(currentAnalysis.cleanLinks.length),
                      c: fmt(currentAnalysis.cleanLinks.length - copiedCount),
                    })}
                  </span>
                  <span>
                    {fmt(
                      currentAnalysis.cleanLinks.length > 0
                        ? Math.round((copiedCount / currentAnalysis.cleanLinks.length) * 100)
                        : 0,
                    )}
                    %
                  </span>
                </div>
                <div className="bar">
                  <i
                    style={{
                      width:
                        (currentAnalysis.cleanLinks.length > 0
                          ? (copiedCount / currentAnalysis.cleanLinks.length) * 100
                          : 0) + "%",
                    }}
                  />
                </div>
                <div className="an-clean-list">
                  {currentAnalysis.cleanLinks.map((l) => (
                    <div className="an-clean-row" key={l.id}>
                      <span className="mono">{l.url}</span>
                      {copiedSet.has(l.id) && (
                        <span className="an-copied-mark">{t("common.copiedMark")}</span>
                      )}
                    </div>
                  ))}
                </div>
                <button
                  className="btn primary an-send"
                  type="button"
                  onClick={handleSendToComments}
                >
                  {t("a.sendToComments")}
                </button>
                {lastSend && lastSend.skipped > 0 && (
                  <p className="hint">
                    {t("common.skippedEngaged", { n: fmt(lastSend.skipped) })}
                  </p>
                )}
                <SkippedLinksList lastSend={lastSend} copyText={copyText} />
              </section>

              <section className="card" aria-labelledby="h-groups">
                <h2 id="h-groups">{t("a.groupsTitle")}</h2>
                {currentAnalysis.groupStats.map((g) => (
                  <div className="an-grow" key={g.group}>
                    <div className="an-grow-top">
                      <b>{g.group}</b>
                      <span>
                        {t("a.groupStatLine", { a: fmt(g.pasted), b: fmt(g.unique), c: fmt(g.dup) })}
                      </span>
                    </div>
                    <div className="bar">
                      <i style={{ width: (g.pasted / maxPasted) * 100 + "%" }} />
                    </div>
                  </div>
                ))}
              </section>

              <section className="card" aria-labelledby="h-overlap">
                <h2 id="h-overlap">{t("a.overlapTitle")}</h2>
                {currentAnalysis.overlaps.length === 0 ? (
                  <p className="sub" style={{ marginBottom: 0 }}>
                    {t("a.noOverlap")}
                  </p>
                ) : (
                  currentAnalysis.overlaps.map((o) => (
                    <div className="an-grow" key={o.a + " × " + o.b}>
                      <div className="an-grow-top">
                        <b>
                          {o.a} × {o.b}
                        </b>
                        <span>{t("a.commonLinks", { n: fmt(o.count) })}</span>
                      </div>
                      <div className="bar">
                        <i style={{ width: (o.count / maxOverlap) * 100 + "%" }} />
                      </div>
                    </div>
                  ))
                )}
              </section>

              <section aria-labelledby="h-sessions">
                <h2 className="an-sec-title" id="h-sessions">
                  {t("a.daySchedule")}
                </h2>
                <div className="an-sessions">
                  {currentAnalysis.sessions.map((s) => (
                    <div className="card an-session" key={s.name}>
                      <div className="an-head">
                        <h3>
                          {s.name} · {sessTimes.get(s.name) ?? s.time}
                        </h3>
                        <span className="badge ready">{t("a.sessionLinks", { n: fmt(s.links.length) })}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <aside className="card an-side" aria-labelledby="h-side">
              <div className="an-head">
                <h2 id="h-side">{t("a.linkRowsTitle")}</h2>
                <button className="btn small" type="button" onClick={copyClean}>
                  {t("a.copyClean")}
                </button>
              </div>
              <div className="an-rows">
                {currentAnalysis.linkRows.map((r) => (
                  <div className={"an-row" + (r.count > 1 ? " dup" : "")} key={r.id} title={r.url}>
                    <span className="an-row-label">
                      @{r.user} · …{r.id.slice(-6)}
                    </span>
                    <span className={"an-count" + (r.count > 1 ? " dup" : "")}>×{fmt(r.count)}</span>
                    <span className="an-row-groups">
                      {r.groups.join(" · ")}
                      {copiedSet.has(r.id) && (
                        <span className="an-copied-mark"> · {t("common.copiedMark")}</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
