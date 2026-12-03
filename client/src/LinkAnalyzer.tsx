// Link Analyzer tab — paste X links per farming group, then analyze:
// dedupe (status id is the identity), per-link ×N counts with source
// groups, per-group stats, group overlap, and session-tagged buckets (each
// batch stays recorded under the session it was pasted for). Pure client-side; nothing here
// calls the server, and nothing touches the comment generator's state.

import { useEffect, useMemo, useState } from "react";
import { sessionDefs, useLang, type Language } from "./i18n";
import {
  analyzeBatches,
  computeEngagementStats,
  detectSession,
  nextCopyBatch,
  parseOccurrences,
  type Analysis,
  type AnalyzerBatch,
  type EngagedEntry,
  type ParsedLink,
  type SessionBucket,
} from "./analyzerLogic";
import { resolveSelectedGroup, type Group } from "./manageLogic";
import { normalizeUsername } from "./authLogic";

const CUSTOM = "__custom__";

const LS_KEY = "xcb-analyzer";

function loadBatches(): AnalyzerBatch[] {
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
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
      out.push({
        id: typeof bb.id === "number" ? bb.id : out.length + 1,
        group: bb.group,
        // Batches saved before sessions existed have no session tag —
        // they were all pasted as the current session's links, S1.
        session: typeof bb.session === "string" ? bb.session : "S1",
        links,
        badLines: typeof bb.badLines === "number" ? bb.badLines : 0,
      });
    }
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

/* Copy tracking: status ids copied from the clean list (Copy 10/20/30).
   Copy All never touches this set. Stale ids (no longer in the clean
   list) are ignored at render time. */
const COPY_LS = "xcb-copy-state";

function loadCopiedIds(): string[] {
  try {
    const raw = window.localStorage.getItem(COPY_LS);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string");
  } catch {
    return [];
  }
}

function persistCopiedIds(ids: string[]) {
  try {
    window.localStorage.setItem(COPY_LS, JSON.stringify(ids));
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
  engagedHistory,
  groups,
  onGoManage,
  excludeUsername = "",
}: {
  copyText: (text: string, okMsg?: string) => Promise<void>;
  toast: (msg: string) => void;
  onSendToComments: (links: ParsedLink[]) => void;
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
  const [copiedIds, setCopiedIdsState] = useState<string[]>(loadCopiedIds);

  /* The selected group was deleted in the Manage tab — fall back to the
     first remaining group instead of pointing at a missing entry. */
  useEffect(() => {
    if (groupSel === CUSTOM) return;
    const resolved = resolveSelectedGroup(groups, groupSel);
    if (resolved !== groupSel) setGroupSel(resolved);
  }, [groups, groupSel]);
  // Restored batches re-analyze automatically on load; any batch change
  // invalidates the snapshot until "{t("a.analyze")}" is pressed again.
  const [analysis, setAnalysis] = useState<Analysis | null>(() => {
    const b = loadBatches();
    return b.length ? analyzeBatches(b, excludeUsername, lang) : null;
  });

  const liveCount = parseOccurrences(paste).links.length;

  const updateBatches = (next: AnalyzerBatch[]) => {
    setBatches(next);
    persistBatches(next);
    setAnalysis(null);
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
    // the group's own schedule says it is (Asia/Dhaka, current time).
    // Edited session times apply to new pastes; old batches keep theirs.
    const session = detectSession(group, groups);
    const batch: AnalyzerBatch = { id: nextId, group, session, links, badLines };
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
    const a = analyzeBatches(batches, excludeUsername, lang);
    setAnalysis(a);
    toast(t("a.toastAnalyzed", { n: fmt(a.unique) }));
  };

  const copyClean = () => {
    if (!analysis) return;
    void copyText(
      analysis.cleanLinks.map((l) => l.url).join("\n"),
      t("a.toastCleanCopied", { n: fmt(analysis.cleanLinks.length) }),
    );
  };

  /* Copy 10/20/30: copies the NEXT pending clean links in
     first-occurrence order and advances the shared pointer — Copy 10
     then Copy 20 means the next copy starts at link 31. Copy All never
     moves the pointer. */
  const copiedSet = new Set(copiedIds);
  const copiedCount = analysis
    ? analysis.cleanLinks.filter((l) => copiedSet.has(l.id)).length
    : 0;

  const saveCopiedIds = (ids: string[]) => {
    setCopiedIdsState(ids);
    persistCopiedIds(ids);
  };

  const copyNext = async (n: number) => {
    if (!analysis) return;
    const { batch, newCopiedIds, allCopied } = nextCopyBatch(
      analysis.cleanLinks,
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
        ? t("a.toastAllDone", { n: fmt(analysis.cleanLinks.length) })
        : t("a.toastBatchCopied", { n: fmt(batch.length) }),
    );
    saveCopiedIds(newCopiedIds);
  };

  const resetCopy = () => {
    saveCopiedIds([]);
    toast(t("a.toastCopyReset"));
  };

  const handleSendToComments = () => {
    if (!analysis || analysis.cleanLinks.length === 0) return;
    onSendToComments(analysis.cleanLinks);
  };

  const maxPasted = analysis
    ? Math.max(...analysis.groupStats.map((g) => g.pasted), 1)
    : 1;
  const maxOverlap = analysis
    ? Math.max(...analysis.overlaps.map((o) => o.count), 1)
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
            <div className="an-batches">
              {batches.map((b) => (
                <span className="an-batch" key={b.id}>
                  <b>{b.group}</b> · {sessionLabel(b.session, lang)} · {t("a.sessionLinks", { n: fmt(b.links.length) })}
                  {b.badLines > 0 ? t("a.batchBad", { n: fmt(b.badLines) }) : ""}
                  <button type="button" aria-label={t("a.removeBatchAria")} onClick={() => handleRemoveBatch(b.id)}>
                    ×
                  </button>
                </span>
              ))}
            </div>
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

      {analysis && (
        <>
          <div className="stats big" aria-label={t("a.statsAria")}>
            <div className="stat">
              <b>{fmt(analysis.raw)}</b>
              <span>{t("c.statTotal")}</span>
            </div>
            <div className="stat">
              <b>{fmt(analysis.unique)}</b>
              <span>{t("a.statUnique")}</span>
            </div>
            <div className="stat">
              <b>{fmt(analysis.dupDropped)}</b>
              <span>{t("a.statDup")}</span>
            </div>
            <div className="stat">
              <b>{fmt(analysis.groupCount)}</b>
              <span>{t("a.statGroups")}</span>
            </div>
            <div className="stat">
              <b>{fmt(analysis.cleanLinks.length)}</b>
              <span>{t("a.statDayTotal")}</span>
            </div>
            <div className="stat">
              <b>{fmt(analysis.badLines)}</b>
              <span>{t("a.statBadLines")}</span>
            </div>
          </div>

          <div className="an-layout">
            <div className="an-main">
              <section className="card" aria-labelledby="h-clean">
                <div className="an-head">
                  <h2 id="h-clean">{t("a.cleanTitle", { n: fmt(analysis.cleanLinks.length) })}</h2>
                  <button className="btn small" type="button" onClick={copyClean}>
                    {t("a.copyClean")}
                  </button>
                </div>
                {analysis.ownRemoved > 0 && excludeUsername && (
                  <p className="sub">
                    {t("a.ownRemoved", {
                      user: normalizeUsername(excludeUsername),
                      n: fmt(analysis.ownRemoved),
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
                      b: fmt(analysis.cleanLinks.length),
                      c: fmt(analysis.cleanLinks.length - copiedCount),
                    })}
                  </span>
                  <span>
                    {fmt(
                      analysis.cleanLinks.length > 0
                        ? Math.round((copiedCount / analysis.cleanLinks.length) * 100)
                        : 0,
                    )}
                    %
                  </span>
                </div>
                <div className="bar">
                  <i
                    style={{
                      width:
                        (analysis.cleanLinks.length > 0
                          ? (copiedCount / analysis.cleanLinks.length) * 100
                          : 0) + "%",
                    }}
                  />
                </div>
                <div className="an-clean-list">
                  {analysis.cleanLinks.map((l) => (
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
              </section>

              <section className="card" aria-labelledby="h-groups">
                <h2 id="h-groups">{t("a.groupsTitle")}</h2>
                {analysis.groupStats.map((g) => (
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
                {analysis.overlaps.length === 0 ? (
                  <p className="sub" style={{ marginBottom: 0 }}>
                    {t("a.noOverlap")}
                  </p>
                ) : (
                  analysis.overlaps.map((o) => (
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
                  {analysis.sessions.map((s) => (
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
                {analysis.linkRows.map((r) => (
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
