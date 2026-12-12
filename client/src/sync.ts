// Free cloud sync — the same account on two devices shows the same work.
// The app's data already lives in localStorage; this module mirrors it
// into one Supabase row per localStorage key (public.user_data, see
// supabase/schema-sync.sql) and reads it back on login. The free
// Supabase tier is plenty: the data is tiny (a few kilobytes per user)
// and every query is scoped to the signed-in user's own rows (RLS).
//
// How it works:
// - A storage hook wraps localStorage.setItem/removeItem, so every
//   existing write site in the app automatically schedules a debounced
//   cloud write (~1s) for syncable keys. No call site had to change.
// - On login (and on boot when a session already exists) the cloud
//   rows load first, before the app renders, so every useState
//   initializer reads the synced values.
// - Merge rule is last-write-wins per key, decided by timestamps:
//   each local edit records its time; a cloud row wins when its
//   updated_at is newer, a local edit wins when it is newer (for
//   example written while offline). A key with no cloud row uploads
//   the local value (migration — current work is never lost). A key
//   with no local value takes the cloud value.
// - When Supabase is unconfigured, the table is missing, or the
//   network is down, everything keeps working local-only exactly as
//   before: the status pill shows Offline and no error screen appears.
// - No live push: work done on device B appears on device A after a
//   reload or next login, when the cloud rows are read again.

import type { SupabaseClient } from "@supabase/supabase-js";

export const SYNC_TABLE = "user_data";

/** Debounce for cloud writes after a local change. */
export const SYNC_DEBOUNCE_MS = 1000;

/** Delay before retrying pending keys after a failed cloud write. */
export const SYNC_RETRY_MS = 15000;

/** Every localStorage key whose value belongs to the signed-in user's
    app data and is synced to the cloud, one row per key. */
export const SYNC_KEYS: readonly string[] = [
  "xcb-groups-v1",
  "xcb-analyzer",
  "xcb-queue",
  "xcb-copy-state",
  "xcb-copied",
  "xcb-visited",
  "xcb-done",
  "xcb-link-copied",
  "xcb-engaged-history",
  "xcb-custom-providers-v1",
  "xcb-provider",
  "xcb-groq-key",
  "xcb-openai-key",
  "xcb-lang",
  "xcb-tab",
  "xcb-x-popup-seen",
  "engagement-schedule-v1",
  "engagement-plan-v1",
  "engagement-submitted-v1",
  "engagement-copied-v1",
  "engagement-page-v1",
  "engagement-dist-groups-v1",
  "engagement-dist-group-sessions-v1",
  "engagement-plan-small-v1",
  "engagement-submitted-small-v1",
  "engagement-copied-small-v1",
  "engagement-dist-groups-small-v1",
  "engagement-dist-group-sessions-small-v1",
  "xcb-last-send-v1",
  "xcb-leftover-v1",
  "xcb-group-done-v1",
  "xcb-cant-comment-v1",
];

/** Dynamic per-provider keys: xcb-key-custom-<provider id>. Each one
    holds that provider's API key, so the user does not re-enter keys
    on the second device. Like every other key, the row is isolated
    per user by RLS. */
export const CUSTOM_KEY_PREFIX = "xcb-key-custom-";

/** Device-local bookkeeping, never synced: last local edit time (ms)
    per key, used for last-write-wins. */
export const SYNC_META_KEY = "xcb-sync-meta";

export function isSyncableKey(key: string): boolean {
  return SYNC_KEYS.includes(key) || key.startsWith(CUSTOM_KEY_PREFIX);
}

/** localStorage values are strings; the cloud column is jsonb. Encode
    so the round-trip is exact: a value that parses as JSON is stored
    as that JSON value, anything else as a plain JSON string. */
export function encodeSyncValue(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function decodeSyncValue(data: unknown): string {
  return typeof data === "string" ? data : JSON.stringify(data);
}

type SyncMeta = Record<string, number>;

function readMeta(
  storage: Pick<Storage, "getItem">,
): SyncMeta {
  try {
    const raw = storage.getItem(SYNC_META_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: SyncMeta = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function writeMeta(
  storage: Pick<Storage, "setItem">,
  meta: SyncMeta,
): void {
  try {
    storage.setItem(SYNC_META_KEY, JSON.stringify(meta));
  } catch {
    /* storage unavailable — timestamps just won't persist */
  }
}

/** Record that a syncable key was edited locally, right now. Called by
    the storage hook for every local write, even while logged out, so a
    later login can tell the local edit is newer than the cloud row. */
export function recordLocalEdit(
  storage: Pick<Storage, "getItem" | "setItem">,
  key: string,
  now: number = Date.now(),
): void {
  if (!isSyncableKey(key)) return;
  const meta = readMeta(storage);
  meta[key] = now;
  writeMeta(storage, meta);
}

/* ---- storage hook: every existing localStorage write is captured ---- */

let hookInstalled = false;
let rawSetItem: Storage["setItem"] | null = null;
let rawRemoveItem: Storage["removeItem"] | null = null;

/** Wrap window.localStorage.setItem/removeItem once, so every write
    site in the app automatically feeds the sync engine. The hook only
    forwards syncable keys; Supabase's own auth-token keys and anything
    else pass through untouched. Safe to call more than once. */
export function installStorageHook(): void {
  if (hookInstalled || typeof window === "undefined") return;
  const ls = window.localStorage;
  rawSetItem = ls.setItem.bind(ls);
  rawRemoveItem = ls.removeItem.bind(ls);
  ls.setItem = (key: string, value: string) => {
    rawSetItem!(key, value);
    if (isSyncableKey(key)) {
      recordLocalEdit(ls, key);
      getSyncEngine()?.scheduleWrite(key);
    }
  };
  ls.removeItem = (key: string) => {
    rawRemoveItem!(key);
    if (isSyncableKey(key)) {
      recordLocalEdit(ls, key);
      getSyncEngine()?.scheduleWrite(key);
    }
  };
  hookInstalled = true;
}

/** Write without going through the hook (used when applying cloud
    values locally, so they are not immediately re-uploaded). Kept
    module-level so tests can check the bypass; the engine uses its
    own storage when the hook was never installed. */
export function setLocalDirect(
  storage: Pick<Storage, "setItem">,
  key: string,
  value: string,
): void {
  if (rawSetItem) rawSetItem(key, value);
  else storage.setItem(key, value);
}

export function removeLocalDirect(
  storage: Pick<Storage, "removeItem">,
  key: string,
): void {
  if (rawRemoveItem) rawRemoveItem(key);
  else storage.removeItem(key);
}

/* ---- minimal Supabase surface the engine needs (mockable) ---- */

export type CloudRow = {
  data_key: string;
  data: unknown;
  updated_at: string;
};

export type SyncDbSelect = {
  eq(
    column: string,
    value: string,
  ): PromiseLike<{
    data: CloudRow[] | null;
    error: { message: string } | null;
  }>;
};

export type SyncDbDelete = {
  eq(column: string, value: string): {
    eq(column: string, value: string): PromiseLike<{ error: unknown }>;
  };
};

export type SyncDbTable = {
  select(columns: string): SyncDbSelect;
  upsert(
    values: Record<string, unknown>,
    options?: { onConflict?: string },
  ): PromiseLike<{ error: unknown }>;
  delete(): SyncDbDelete;
};

export type SyncDb = {
  from(table: string): SyncDbTable;
};

export type SyncStatus = "synced" | "saving" | "offline";

export type SyncEngineOptions = {
  /** Debounce for cloud writes; default SYNC_DEBOUNCE_MS. Tests use a
      small value so they do not wait a second per write. */
  debounceMs?: number;
  /** Retry delay after a failed write; default SYNC_RETRY_MS. Tests
      use a small value so they do not wait 15 seconds per retry. */
  retryMs?: number;
};

type StorageLike = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "length" | "key"
>;

/** One user's sync session: debounced per-key writes to the cloud,
    plus the load-and-merge that runs on login. */
export class SyncEngine {
  readonly userId: string;
  private db: SyncDb;
  private storage: StorageLike;
  private onStatus: (s: SyncStatus) => void;
  private debounceMs: number;
  private retryMs: number;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private pending = new Set<string>();
  private stopped = false;
  private lastStatus: SyncStatus = "synced";
  private onlineHandler: (() => void) | null = null;

  constructor(
    db: SyncDb,
    userId: string,
    storage: StorageLike,
    onStatus: (s: SyncStatus) => void,
    options: SyncEngineOptions = {},
  ) {
    this.db = db;
    this.userId = userId;
    this.storage = storage;
    this.onStatus = onStatus;
    this.debounceMs = options.debounceMs ?? SYNC_DEBOUNCE_MS;
    this.retryMs = options.retryMs ?? SYNC_RETRY_MS;
    if (typeof window !== "undefined") {
      this.onlineHandler = () => void this.retryPending();
      window.addEventListener("online", this.onlineHandler);
    }
  }

  get status(): SyncStatus {
    return this.lastStatus;
  }

  setStatusListener(cb: (s: SyncStatus) => void): void {
    this.onStatus = cb;
  }

  private setStatus(s: SyncStatus): void {
    if (this.lastStatus === s) return;
    this.lastStatus = s;
    try {
      this.onStatus(s);
    } catch {
      /* listener must never break sync */
    }
  }

  stop(): void {
    this.stopped = true;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.clearRetry();
    if (typeof window !== "undefined" && this.onlineHandler) {
      window.removeEventListener("online", this.onlineHandler);
    }
    this.onlineHandler = null;
  }

  /** Queue a cloud write for one key, debounced. A later local change
      to the same key replaces the pending write, so fast typing only
      uploads once. */
  scheduleWrite(key: string): void {
    if (this.stopped || !isSyncableKey(key)) return;
    this.pending.add(key);
    this.setStatus("saving");
    const prev = this.timers.get(key);
    if (prev) clearTimeout(prev);
    this.timers.set(
      key,
      setTimeout(() => void this.flushKey(key), this.debounceMs),
    );
  }

  /** Write every pending key right now (used on logout, so the last
      edits are not left behind by the ~1s debounce). */
  async flushAll(): Promise<void> {
    const keys = [...this.pending];
    for (const key of keys) {
      const t = this.timers.get(key);
      if (t) clearTimeout(t);
      this.timers.delete(key);
      await this.flushKey(key);
    }
  }

  /** Retry keys whose last write failed (network came back). */
  async retryPending(): Promise<void> {
    if (this.stopped || this.pending.size === 0) return;
    await this.flushAll();
  }

  /** One delayed retry after a failed write, so a network hiccup does
      not leave the pill on Saving until the next edit or an 'online'
      event. A new failure resets the delay; success clears it. */
  private scheduleRetry(): void {
    if (this.stopped || this.pending.size === 0) return;
    this.clearRetry();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.retryPending();
    }, this.retryMs);
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private async pushKey(
    key: string,
    raw: string,
    now: number,
  ): Promise<boolean> {
    let error: unknown = null;
    try {
      const res = await this.db
        .from(SYNC_TABLE)
        .upsert(
          {
            user_id: this.userId,
            data_key: key,
            data: encodeSyncValue(raw),
            updated_at: new Date(now).toISOString(),
          },
          { onConflict: "user_id,data_key" },
        );
      error = res.error;
    } catch (e) {
      // A thrown error (network hiccup, abort) is the same failure as
      // a returned one. Without this catch it escaped, the key stayed
      // pending, and the pill showed Saving forever.
      error = e;
    }
    if (error) {
      this.pending.add(key);
      this.setStatus("offline");
      this.scheduleRetry();
      return false;
    }
    this.pending.delete(key);
    const meta = readMeta(this.storage);
    meta[key] = now;
    writeMeta(this.storage, meta);
    if (this.pending.size === 0) {
      this.clearRetry();
      this.setStatus("synced");
    }
    return true;
  }

  private async flushKey(key: string): Promise<void> {
    this.timers.delete(key);
    if (this.stopped) return;
    const raw = this.storage.getItem(key);
    if (raw === null) {
      let error: unknown = null;
      try {
        const res = await this.db
          .from(SYNC_TABLE)
          .delete()
          .eq("user_id", this.userId)
          .eq("data_key", key);
        error = res.error;
      } catch (e) {
        error = e;
      }
      if (error) {
        this.pending.add(key);
        this.setStatus("offline");
        this.scheduleRetry();
        return;
      }
      this.pending.delete(key);
      if (this.pending.size === 0) {
        this.clearRetry();
        this.setStatus("synced");
      }
      return;
    }
    await this.pushKey(key, raw, Date.now());
  }

  /** Load the user's cloud rows and merge them with local storage.
      Last-write-wins per key by timestamp; a key with no cloud row
      uploads the local value (migration); a key with no local value
      takes the cloud value. Returns whether any local value changed
      (the caller reloads so React state re-initializes from it) and
      whether the cloud was reachable at all. */
  async loadAndMerge(
    now: number = Date.now(),
  ): Promise<{ changedLocal: boolean; ok: boolean }> {
    let rows: CloudRow[] | null = null;
    try {
      const res = await this.db
        .from(SYNC_TABLE)
        .select("data_key, data, updated_at")
        .eq("user_id", this.userId);
      if (res.error || !res.data) {
        this.setStatus("offline");
        return { changedLocal: false, ok: false };
      }
      rows = res.data;
    } catch {
      this.setStatus("offline");
      return { changedLocal: false, ok: false };
    }
    const meta = readMeta(this.storage);
    const cloudByKey = new Map(rows.map((r) => [r.data_key, r]));
    let changedLocal = false;

    // Every key the app knows about, plus any dynamic custom-key rows
    // already sitting in this browser's storage.
    const localKeys = new Set<string>(SYNC_KEYS);
    for (let i = 0; i < this.storage.length; i++) {
      const k = this.storage.key(i);
      if (k && isSyncableKey(k)) localKeys.add(k);
    }

    for (const key of localKeys) {
      const localRaw = this.storage.getItem(key);
      const row = cloudByKey.get(key);
      if (!row) {
        // No cloud row: this browser's work is the truth. Upload it.
        if (localRaw !== null) await this.pushKey(key, localRaw, now);
        continue;
      }
      const cloudMs = Date.parse(row.updated_at) || 0;
      const localMs = meta[key] ?? 0;
      if (localRaw === null) {
        setLocalDirect(this.storage, key, decodeSyncValue(row.data));
        meta[key] = cloudMs;
        changedLocal = true;
      } else if (localMs > cloudMs) {
        // Edited here more recently (for example while offline):
        // the local value wins and is uploaded.
        await this.pushKey(key, localRaw, now);
      } else if (localRaw !== decodeSyncValue(row.data)) {
        // Cloud is newer (or a tie): cloud wins.
        setLocalDirect(this.storage, key, decodeSyncValue(row.data));
        meta[key] = cloudMs;
        changedLocal = true;
      } else {
        meta[key] = Math.max(localMs, cloudMs);
      }
    }
    // Cloud rows for keys this browser never had (for example a custom
    // provider key created on the other device): take them.
    for (const [key, row] of cloudByKey) {
      if (!isSyncableKey(key) || localKeys.has(key)) continue;
      setLocalDirect(this.storage, key, decodeSyncValue(row.data));
      meta[key] = Date.parse(row.updated_at) || 0;
      changedLocal = true;
    }
    writeMeta(this.storage, meta);
    if (this.pending.size === 0) this.setStatus("synced");
    return { changedLocal, ok: true };
  }
}

/* ---- one engine per page, shared by main.tsx and App.tsx ---- */

let engine: SyncEngine | null = null;
let ensurePromise: { userId: string; p: Promise<{ changedLocal: boolean; ok: boolean }> } | null = null;

export function getSyncEngine(): SyncEngine | null {
  return engine;
}

export function deactivateSync(): void {
  engine?.stop();
  engine = null;
  ensurePromise = null;
}

/** Make sure a sync engine is running for this user and the cloud has
    been merged into local storage. Safe to call more than once (and
    from both the boot path and the login path): concurrent calls share
    one merge, and a call for the already-active user is a no-op. */
export function ensureSyncForUser(
  client: SupabaseClient,
  userId: string,
  storage: StorageLike,
): Promise<{ changedLocal: boolean; ok: boolean }> {
  if (engine && engine.userId === userId) {
    return Promise.resolve({ changedLocal: false, ok: true });
  }
  if (ensurePromise && ensurePromise.userId === userId) {
    return ensurePromise.p;
  }
  const p = (async () => {
    deactivateSync();
    const next = new SyncEngine(
      client as unknown as SyncDb,
      userId,
      storage,
      () => {},
    );
    engine = next;
    try {
      return await next.loadAndMerge();
    } finally {
      if (ensurePromise?.p === p) ensurePromise = null;
    }
  })();
  ensurePromise = { userId, p };
  return p;
}

/** Point the active engine's status updates at a listener (for the
    navbar pill) and report the current status right away. No-op when
    no engine is running (logged out or unconfigured). */
export function bindSyncStatus(cb: (s: SyncStatus) => void): void {
  const e = getSyncEngine();
  if (!e) return;
  e.setStatusListener(cb);
  cb(e.status);
}
