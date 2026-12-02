// Dynamic management data — groups and custom AI providers.
// Pure logic + thin localStorage loaders (same pattern as the rest of the
// app: data lives in the browser only, never on the server). Groups are
// the ONE source of truth for the analyzer session detector, the Schedule
// tab and the Distribution tracker — nothing keeps a second copy.
//
// Group identity: id is a slug of the name, so re-adding a group with the
// same name restores its old schedule-check records (check keys are
// "session-kind-id"). Renaming a group gives it a new id, so old checks
// stay stored but hidden — renaming affects future use only, exactly like
// past analyzer batches keep the old name in their records.

export type GroupKind = "big" | "small";

/** One session window, 24h "HH:MM" strings. End <= start means the
    window spans midnight (e.g. 23:00–02:30). */
export type GroupSession = { start: string; end: string };

export type Group = {
  id: string;
  name: string;
  kind: GroupKind;
  /** 1–4 sessions, in order (S1..Sn). A group with fewer than 4 simply
      has no later sessions — never hardcode "no S4" per group name. */
  sessions: GroupSession[];
};

export type CustomProvider = {
  id: string;
  name: string;
  /** OpenAI-compatible base URL, e.g. https://api.openai.com/v1 */
  baseUrl: string;
  model: string;
};

export const LS_GROUPS = "xcb-groups-v1";
export const LS_CUSTOM_PROVIDERS = "xcb-custom-providers-v1";

/** The key that holds one custom provider's API key — browser-only, same
    privacy as the Groq/OpenAI keys: sent only during the API call, never
    stored on the server. */
export function customKeyLs(id: string): string {
  return `xcb-key-custom-${id}`;
}

/** Default sessions for a newly added group (editable right after
    adding): the generic 4-session day. */
export const DEFAULT_NEW_SESSIONS: GroupSession[] = [
  { start: "11:00", end: "14:59" },
  { start: "15:00", end: "18:59" },
  { start: "19:00", end: "22:59" },
  { start: "23:00", end: "02:59" },
];

export function slugify(name: string): string {
  const s = name
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return s || "group";
}

function uniqueSlug(name: string, taken: ReadonlySet<string>): string {
  const base = slugify(name);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

export function groupIdFor(name: string, existing: readonly Group[]): string {
  const taken = new Set(existing.map((g) => g.id));
  return uniqueSlug(name, taken);
}

export function providerIdFor(name: string, existing: readonly CustomProvider[]): string {
  const taken = new Set(existing.map((p) => p.id));
  return uniqueSlug(name, taken);
}

/** The 9 groups and their exact schedules, as used before this became
    editable. Canonical display names match the analyzer's group chips
    (Milon keeps its 𝕏, which is also the name recorded in saved
    batches). */
export function defaultGroups(): Group[] {
  const defs: [string, GroupKind, [string, string][]][] = [
    ["Mindshare Hub", "big", [["11:00", "14:30"], ["15:00", "18:30"], ["19:00", "22:30"]]],
    ["Milon 𝕏 InfoFI Squad", "big", [["11:00", "14:30"], ["15:00", "19:30"], ["20:00", "23:30"], ["00:00", "03:30"]]],
    ["Baki Engagement Group", "big", [["11:00", "14:30"], ["15:30", "19:00"], ["19:30", "23:30"], ["00:00", "04:00"]]],
    ["HIGH POTENTIAL", "big", [["11:00", "14:30"], ["15:00", "18:30"], ["19:00", "23:30"], ["00:00", "03:30"]]],
    ["ENGAGE PRO", "small", [["11:00", "14:30"], ["15:00", "18:30"], ["19:00", "22:30"], ["23:00", "02:30"]]],
    ["X Growth Squad", "small", [["11:00", "14:30"], ["15:00", "18:30"], ["19:00", "22:30"], ["23:30", "03:00"]]],
    ["Engage-Orbit", "small", [["11:30", "15:00"], ["16:30", "19:30"], ["20:30", "00:00"], ["00:30", "03:30"]]],
    ["SPARK CIRCLE", "small", [["11:00", "15:00"], ["16:30", "19:00"], ["19:30", "23:30"], ["00:00", "03:00"]]],
    ["Degen creators", "small", [["13:00", "15:50"], ["16:00", "19:50"], ["20:00", "23:30"]]],
  ];
  return defs.map(([name, kind, sessions]) => ({
    id: slugify(name),
    name,
    kind,
    sessions: sessions.map(([start, end]) => ({ start, end })),
  }));
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidSession(s: unknown): s is GroupSession {
  if (!s || typeof s !== "object") return false;
  const o = s as Record<string, unknown>;
  return (
    typeof o.start === "string" &&
    typeof o.end === "string" &&
    HHMM.test(o.start) &&
    HHMM.test(o.end)
  );
}

/** Validate stored groups. Returns null when the data is missing or
    corrupt — the caller falls back to defaultGroups(). */
export function validateGroups(parsed: unknown): Group[] | null {
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const out: Group[] = [];
  for (const g of parsed as unknown[]) {
    if (!g || typeof g !== "object") return null;
    const o = g as Record<string, unknown>;
    if (
      typeof o.id !== "string" ||
      !o.id ||
      typeof o.name !== "string" ||
      !o.name.trim() ||
      (o.kind !== "big" && o.kind !== "small") ||
      !Array.isArray(o.sessions) ||
      o.sessions.length < 1 ||
      o.sessions.length > 4 ||
      !o.sessions.every(isValidSession)
    ) {
      return null;
    }
    const nameKey = (o.name as string).trim().toLowerCase();
    if (seenIds.has(o.id as string) || seenNames.has(nameKey)) return null;
    seenIds.add(o.id as string);
    seenNames.add(nameKey);
    out.push({
      id: o.id as string,
      name: (o.name as string).trim(),
      kind: o.kind as GroupKind,
      sessions: (o.sessions as GroupSession[]).map((s) => ({ start: s.start, end: s.end })),
    });
  }
  return out;
}

export function validateCustomProviders(parsed: unknown): CustomProvider[] | null {
  if (!Array.isArray(parsed)) return null;
  const seenIds = new Set<string>();
  const out: CustomProvider[] = [];
  for (const p of parsed as unknown[]) {
    if (!p || typeof p !== "object") return null;
    const o = p as Record<string, unknown>;
    if (
      typeof o.id !== "string" ||
      !o.id ||
      typeof o.name !== "string" ||
      !o.name.trim() ||
      typeof o.baseUrl !== "string" ||
      !/^https?:\/\/.+/.test(o.baseUrl.trim()) ||
      typeof o.model !== "string" ||
      !o.model.trim()
    ) {
      return null;
    }
    if (seenIds.has(o.id as string)) return null;
    seenIds.add(o.id as string);
    out.push({
      id: o.id as string,
      name: (o.name as string).trim(),
      baseUrl: (o.baseUrl as string).trim().replace(/\/+$/, ""),
      model: (o.model as string).trim(),
    });
  }
  return out;
}

export type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** Load groups from storage; missing/corrupt data seeds the defaults
    (and writes them back so the key exists from the first run). In a
    non-browser environment (tests) pass null to get the defaults. */
export function loadGroups(storage?: StorageLike | null): Group[] {
  if (!storage) return defaultGroups();
  try {
    const raw = storage.getItem(LS_GROUPS);
    if (!raw) {
      const defs = defaultGroups();
      try {
        storage.setItem(LS_GROUPS, JSON.stringify(defs));
      } catch {
        /* storage unavailable — defaults still apply in memory */
      }
      return defs;
    }
    const valid = validateGroups(JSON.parse(raw));
    if (valid) return valid;
    const defs = defaultGroups();
    try {
      storage.setItem(LS_GROUPS, JSON.stringify(defs));
    } catch {
      /* storage unavailable */
    }
    return defs;
  } catch {
    return defaultGroups();
  }
}

export function saveGroups(storage: StorageLike | null, groups: Group[]): void {
  if (!storage) return;
  try {
    storage.setItem(LS_GROUPS, JSON.stringify(groups));
  } catch {
    /* storage unavailable — groups just won't persist */
  }
}

export function loadCustomProviders(storage?: StorageLike | null): CustomProvider[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(LS_CUSTOM_PROVIDERS);
    if (!raw) return [];
    return validateCustomProviders(JSON.parse(raw)) ?? [];
  } catch {
    return [];
  }
}

export function saveCustomProviders(
  storage: StorageLike | null,
  providers: CustomProvider[],
): void {
  if (!storage) return;
  try {
    storage.setItem(LS_CUSTOM_PROVIDERS, JSON.stringify(providers));
  } catch {
    /* storage unavailable — providers just won't persist */
  }
}

/* ---- time helpers (24h "HH:MM") ---- */

export function hhmmToMin(t: string): number {
  const m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 0;
  return (parseInt(m[1], 10) % 24) * 60 + parseInt(m[2], 10);
}

export function minToHHMM(mins: number): string {
  const m = ((mins % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}

export function bigGroups(groups: readonly Group[]): Group[] {
  return groups.filter((g) => g.kind === "big");
}

export function smallGroups(groups: readonly Group[]): Group[] {
  return groups.filter((g) => g.kind === "small");
}

export function findGroup(groups: readonly Group[], name: string): Group | undefined {
  return groups.find((g) => g.name === name);
}

/* ---- deletion safety (pure helpers, used by the UI and the tests) ---- */

/** A group may only be deleted while another group remains. */
export function canDeleteGroup(groups: readonly Group[]): boolean {
  return groups.length > 1;
}

/** The analyzer's selected group after a deletion: keep the selection
    when the group still exists, otherwise fall back to the first
    remaining group ("" when none remain, which cannot happen through
    the UI because the last group cannot be deleted). */
export function resolveSelectedGroup(
  groups: readonly Group[],
  selectedName: string,
): string {
  if (groups.some((g) => g.name === selectedName)) return selectedName;
  return groups[0]?.name ?? "";
}

/** Built-in provider ids — these can never be deleted. */
export const BUILTIN_PROVIDERS = ["groq", "openai", "builtin"] as const;
export type BuiltinProvider = (typeof BUILTIN_PROVIDERS)[number];

/** A provider id is "custom:<id>" for custom providers. */
export function customProviderId(id: string): string {
  return `custom:${id}`;
}

export function isCustomProviderId(provider: string): boolean {
  return provider.startsWith("custom:");
}

export function customIdOf(provider: string): string {
  return provider.slice("custom:".length);
}

/** Resolve the provider actually used for a generation: a deleted custom
    provider falls back to Groq; anything unknown falls back to Groq. */
export function resolveProviderId(
  provider: string,
  customProviders: readonly CustomProvider[],
): string {
  if (
    provider === "groq" ||
    provider === "openai" ||
    provider === "builtin"
  ) {
    return provider;
  }
  if (isCustomProviderId(provider)) {
    const id = customIdOf(provider);
    if (customProviders.some((p) => p.id === id)) return provider;
  }
  return "groq";
}
