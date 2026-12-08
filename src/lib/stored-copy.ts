/**
 * The last copy of a page's list, kept in this browser (stocks round 5, 2026-12-08; owner: a tab's body was blank
 * while it loaded). A page shows the copy it drew last time at once, marked with its time, while the fresh read is on
 * its way; the fresh read replaces it and is kept for next time. Nothing leaves the browser and no outside request is
 * made: the copy is the site's own answer as it was last shown.
 *
 * Copies are dropped when older than `maxAgeMs` (a day by default), when the site's copy format changes (VERSION), or
 * when one is too big to keep (`maxBytes`). At most MAX_COPIES pages are kept; the oldest goes first. Pure functions
 * over a Storage-like object, tested in node (stored-copy.test.ts).
 */

export const VERSION = 1;
export const PREFIX = "pulse-desk-copy:";
export const MAX_COPIES = 12;
export const DAY_MS = 24 * 3600_000;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
export type Stored<T> = { at: number; value: T };

type Envelope = { v: number; at: number; value: unknown };

/** The kept copy under `key`, or null when none, too old, or from another copy format. */
export function readCopy<T>(store: StorageLike | null | undefined, key: string, now: number, maxAgeMs = DAY_MS): Stored<T> | null {
  if (!store) return null;
  try {
    const raw = store.getItem(PREFIX + key);
    if (!raw) return null;
    const env = JSON.parse(raw) as Envelope;
    if (!env || env.v !== VERSION || typeof env.at !== "number" || !Number.isFinite(env.at)) return null;
    if (now - env.at > maxAgeMs || env.at > now + 60_000) return null;
    return { at: env.at, value: env.value as T };
  } catch {
    return null;
  }
}

/** Keep `value` under `key`; false when it was too big or the browser refused. Evicts the oldest copies past MAX_COPIES. */
export function writeCopy(store: StorageLike | null | undefined, key: string, value: unknown, now: number, maxBytes = 600_000): boolean {
  if (!store) return false;
  let text: string;
  try {
    text = JSON.stringify({ v: VERSION, at: now, value } satisfies Envelope);
  } catch {
    return false;
  }
  if (text.length > maxBytes) {
    try {
      store.removeItem(PREFIX + key);
    } catch {
      /* nothing kept */
    }
    return false;
  }
  try {
    store.setItem(PREFIX + key, text);
  } catch {
    // Full: drop every other copy and try once more.
    for (const k of copyKeys(store)) if (k !== PREFIX + key) store.removeItem(k);
    try {
      store.setItem(PREFIX + key, text);
    } catch {
      return false;
    }
  }
  evict(store, MAX_COPIES);
  return true;
}

function copyKeys(store: StorageLike): string[] {
  const out: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k && k.startsWith(PREFIX)) out.push(k);
  }
  return out;
}

/** Keep the newest `max` copies. */
export function evict(store: StorageLike, max: number): void {
  const keys = copyKeys(store);
  if (keys.length <= max) return;
  const dated = keys.map((k) => {
    try {
      return { k, at: (JSON.parse(store.getItem(k) ?? "{}") as Envelope).at ?? 0 };
    } catch {
      return { k, at: 0 };
    }
  });
  dated.sort((a, b) => b.at - a.at);
  for (const d of dated.slice(max)) store.removeItem(d.k);
}

/** "Showing the copy from 2:41 PM ET while the fresh read loads." */
export function copyNote(at: number): string {
  const when = new Date(at).toLocaleString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York", ...(Date.now() - at > 20 * 3600_000 ? { month: "short", day: "numeric" } : {}) });
  return `Showing this browser's copy from ${when} ET while the fresh read loads.`;
}

/** The browser's localStorage, or null on the server or in a window that refuses it. */
export function browserStore(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
