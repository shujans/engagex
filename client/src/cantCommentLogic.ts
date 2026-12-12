// Pure logic for the "Can't Comment" tab — no React, no I/O.
// Some posts open but will not accept a comment yet (the comment
// option turns on later). Tapping "Can't comment" on a card stores
// the link here, grouped by the group it came from, so the user can
// come back and comment when the post allows it. Entries persist
// until the user removes them by hand; there is no session-end
// auto-remove, because the whole point is to retry later.

import {
  currentSessionId,
  todayBatches,
  type AnalyzerBatch,
} from "./analyzerLogic";

/** One stored link. group is the Analyzer group name it came from,
    or null when the link was pasted directly into the Comments box
    (no batch contains it) — the UI renders null as the translated
    "Direct paste" label, so the label follows the chosen language. */
export type CantCommentEntry = {
  url: string;
  group: string | null;
  /** Session label "S1".."S4" the link belongs to. */
  session: string;
  /** When it was stored (ms since epoch). */
  at: number;
};

export type CantCommentSection = {
  group: string | null;
  entries: CantCommentEntry[];
};

/** Validate a parsed localStorage / cloud value into entries.
    Anything malformed is dropped, never thrown on. */
export function parseCantCommentEntries(parsed: unknown): CantCommentEntry[] {
  if (!Array.isArray(parsed)) return [];
  const out: CantCommentEntry[] = [];
  const seen = new Set<string>();
  for (const r of parsed as unknown[]) {
    if (!r || typeof r !== "object") continue;
    const rr = r as Record<string, unknown>;
    if (typeof rr.url !== "string" || !rr.url) continue;
    if (seen.has(rr.url)) continue;
    seen.add(rr.url);
    out.push({
      url: rr.url,
      group: typeof rr.group === "string" && rr.group ? rr.group : null,
      session: typeof rr.session === "string" && rr.session ? rr.session : "S1",
      at: typeof rr.at === "number" && Number.isFinite(rr.at) ? rr.at : 0,
    });
  }
  return out;
}

/** Store an entry, deduped by URL: storing an already-stored URL
    changes nothing and reports added=false. */
export function addCantCommentEntry(
  entries: CantCommentEntry[],
  entry: CantCommentEntry,
): { next: CantCommentEntry[]; added: boolean } {
  if (entries.some((e) => e.url === entry.url)) {
    return { next: entries, added: false };
  }
  return { next: [...entries, entry], added: true };
}

/** Remove one stored entry by URL. */
export function removeCantCommentEntry(
  entries: CantCommentEntry[],
  url: string,
): CantCommentEntry[] {
  return entries.filter((e) => e.url !== url);
}

/** Which group + session a card's link belongs to, derived from the
    Analyzer batches the same way the group-complete note derives
    membership (a link's group is a batch group containing it).
    Current-session batches are searched first and the first match
    wins; other batches from today are searched next, so a leftover
    link from an ended session still keeps its real group and
    session instead of falling back. No batch at all (direct paste
    in Comments): group null, session = the current session by
    Dhaka time. Matching is by status id, falling back to URL. */
export function deriveCantCommentSource(
  link: { id: string; url: string },
  batches: AnalyzerBatch[],
  now = new Date(),
): { group: string | null; session: string } {
  const today = todayBatches(batches, now);
  const session = currentSessionId(now);
  const ordered = [
    ...today.filter((b) => b.session === session),
    ...today.filter((b) => b.session !== session),
  ];
  for (const b of ordered) {
    if (b.links.some((l) => l.id === link.id || l.url === link.url)) {
      return { group: b.group, session: b.session };
    }
  }
  return { group: null, session };
}

/** Group stored entries into one section per group. Sections keep
    the order in which groups first gained entries; entries keep
    their stored order inside a section. */
export function groupCantCommentEntries(
  entries: CantCommentEntry[],
): CantCommentSection[] {
  const sections: CantCommentSection[] = [];
  const byGroup = new Map<string | null, CantCommentSection>();
  for (const e of entries) {
    let s = byGroup.get(e.group);
    if (!s) {
      s = { group: e.group, entries: [] };
      byGroup.set(e.group, s);
      sections.push(s);
    }
    s.entries.push(e);
  }
  return sections;
}

/** Copy-all text: the URLs, one per line, in stored order. Works
    for one section's entries and for the whole list alike. */
export function cantCommentCopyText(entries: CantCommentEntry[]): string {
  return entries.map((e) => e.url).join("\n");
}
