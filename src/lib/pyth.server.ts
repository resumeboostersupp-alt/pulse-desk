// Pyth Pro on the server: the owner's key (PYTH_DATA_KEY, set in Vercel) never leaves this file. Browsers get a token
// that lasts at most fifteen minutes (POST /auth/token, docs.pyth.network/pro/frontend-auth); one token is minted per
// server instance and handed out until two minutes before it expires, so visitors cannot make the site mint a token
// per request. The latest-price read is for the check route (prices side by side with Yahoo's, to confirm units).
// Nothing here logs or returns the key.

import { PYTH_CHANNEL, PYTH_LATEST_URL, PYTH_TOKEN_URL, readPythMessage, type PythTick } from "./pyth-feeds.ts";

export const PYTH_KEY_ENV = "PYTH_DATA_KEY";
/** Token lifetime asked for (the service caps it at fifteen minutes). */
export const TOKEN_TTL_S = 900;
/** A cached token is replaced this long before it expires, so a socket opened with it has time to sign in. */
export const TOKEN_MARGIN_MS = 2 * 60_000;

type Fetch = typeof fetch;
export type BrowserToken = { token: string; expiresAt: number };

let cached: BrowserToken | null = null;
let inflight: Promise<BrowserToken | null> | null = null;

const key = (): string | null => process.env[PYTH_KEY_ENV]?.trim() || null;

export function pythKeySet(): boolean {
  return key() != null;
}

/** For tests: forget the cached token. */
export function resetPythTokenCache(): void {
  cached = null;
  inflight = null;
  entitledCache = null;
}

/** Reads the token service's answer; null when it is not a token. */
export function readTokenAnswer(body: unknown, now: number): BrowserToken | null {
  const b = body as { access_token?: unknown; expires_at?: unknown } | null;
  if (typeof b?.access_token !== "string" || !b.access_token) return null;
  const at = typeof b.expires_at === "string" ? Date.parse(b.expires_at) : NaN;
  return { token: b.access_token, expiresAt: Number.isFinite(at) ? at : now + TOKEN_TTL_S * 1000 };
}

/**
 * weak3 (W4, 2026-12-23): one token shared by every server instance through kv, behind PYTH_SHARED_TOKEN_ON (false =
 * today's behaviour: one token per instance). Health counted 811 mints a day on api:pyth-token although one instance
 * needs at most about 110 (a 15-minute token replaced 2 minutes early); the rest are new instances each minting their
 * own. The shared copy is read and written ONLY inside the database window (src/lib/tick-window.ts, minutes :00-:09
 * and :30-:39), so the route never wakes the database outside it (the free compute quota ran out on 2026-12-05 when a
 * pinger kept it awake); outside the window an instance mints as today. The kv value is the same short-lived browser
 * token every visitor's page already receives; the key itself is never stored.
 */
// Owner 2026-12-24 ("Yes on everything"): on. Health counted 416 mints a day at 2026-12-24 05:00Z (871 on 12-23);
// the shared copy cuts the in-window share. Set false to return to one token per instance (the test keeps that path).
export const PYTH_SHARED_TOKEN_ON = true;
export const PYTH_SHARED_KEY = "pyth-browser-token";

export type SharedStore = { get: () => Promise<BrowserToken | null>; put: (t: BrowserToken) => Promise<void> };

/** The kv store of the shared token, or null outside the database window. Never throws: a failed read is a miss. */
export async function sharedTokenStore(now: number): Promise<SharedStore | null> {
  const { tickWindowOpen } = await import("./tick-window.ts");
  if (!tickWindowOpen(new Date(now))) return null;
  try {
    const { getSql } = await import("./db.ts");
    const sql = await getSql();
    return {
      get: async () => {
        try {
          const [row] = (await sql.query(`select value from kv where key = $1`, [PYTH_SHARED_KEY])) as unknown as Array<{ value: unknown }>;
          const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { token?: unknown; expiresAt?: unknown } | undefined;
          return typeof v?.token === "string" && v.token && typeof v.expiresAt === "number" ? { token: v.token, expiresAt: v.expiresAt } : null;
        } catch {
          return null;
        }
      },
      put: async (t) => {
        try {
          await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [PYTH_SHARED_KEY, JSON.stringify(t)]);
        } catch {
          // A failed write only means the next instance mints its own, as today.
        }
      },
    };
  } catch {
    return null;
  }
}

/** The token handed to browsers: the cached one while it has over two minutes left, else a new one. Null with no key. */
export async function browserToken(opts: { now?: number; fetch?: Fetch; shared?: boolean; store?: (now: number) => Promise<SharedStore | null> } = {}): Promise<BrowserToken | null> {
  const now = opts.now ?? Date.now();
  if (cached && cached.expiresAt - now > TOKEN_MARGIN_MS) return cached;
  const k = key();
  if (!k) return null;
  if (inflight) return inflight;
  const f = opts.fetch ?? fetch;
  const useShared = opts.shared ?? PYTH_SHARED_TOKEN_ON;
  inflight = (async () => {
    const store = useShared ? await (opts.store ?? sharedTokenStore)(now).catch(() => null) : null;
    try {
      if (store) {
        const kept = await store.get();
        if (kept && kept.expiresAt - now > TOKEN_MARGIN_MS) {
          cached = kept;
          return kept;
        }
      }
      const res = await f(PYTH_TOKEN_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${k}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl_seconds: TOKEN_TTL_S }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const t = readTokenAnswer(await res.json(), now);
      if (t) cached = t;
      if (t && store) await store.put(t);
      return t;
    } catch {
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** The latest prices of these Pyth symbols (e.g. "FX.EUR/USD"), read with the key. Status and ticks; never the key. */
export async function pythLatest(symbols: readonly string[], opts: { fetch?: Fetch } = {}): Promise<{ status: number | null; ticks: PythTick[]; error: string | null }> {
  const k = key();
  if (!k) return { status: null, ticks: [], error: `${PYTH_KEY_ENV} is not set` };
  const f = opts.fetch ?? fetch;
  try {
    const res = await f(PYTH_LATEST_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${k}`, "Content-Type": "application/json" },
      body: JSON.stringify({ channel: PYTH_CHANNEL, formats: [], parsed: true, jsonBinaryEncoding: "hex", symbols, properties: ["price", "exponent", "marketSession", "feedUpdateTimestamp"] }),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    if (!res.ok) return { status: res.status, ticks: [], error: text.slice(0, 300) };
    return { status: res.status, ticks: readPythMessage(text), error: null };
  } catch (e) {
    return { status: null, ticks: [], error: e instanceof Error ? e.message : "request failed" };
  }
}

/** The feeds this key may read (Pyth's own list, entitled_only), counted by asset type, with up to 40 symbols each. */
export async function pythEntitled(opts: { fetch?: Fetch } = {}): Promise<{ status: number | null; byType: Record<string, { count: number; symbols: string[] }>; error: string | null }> {
  const k = key();
  if (!k) return { status: null, byType: {}, error: `${PYTH_KEY_ENV} is not set` };
  const f = opts.fetch ?? fetch;
  try {
    const res = await f("https://pyth.dourolabs.app/v1/symbols?entitled_only=true", { headers: { Authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return { status: res.status, byType: {}, error: (await res.text()).slice(0, 300) };
    const list = (await res.json()) as Array<{ symbol?: string; asset_type?: string; state?: string }>;
    const byType: Record<string, { count: number; symbols: string[] }> = {};
    for (const x of Array.isArray(list) ? list : []) {
      if (x?.state !== "stable" || typeof x.symbol !== "string") continue;
      const t = (byType[x.asset_type ?? "?"] ??= { count: 0, symbols: [] });
      t.count++;
      if (t.symbols.length < 40) t.symbols.push(x.symbol);
    }
    return { status: res.status, byType, error: null };
  } catch (e) {
    return { status: null, byType: {}, error: e instanceof Error ? e.message : "request failed" };
  }
}

let entitledCache: { ids: number[]; at: number } | null = null;
/** How long the entitled feed list is kept: an upgraded plan shows within the hour. */
export const ENTITLED_KEEP_MS = 60 * 60_000;

// weak5 (W4, 2026-12-24): the entitled feed list shared the same way as the token. A fresh instance's first token
// answer asked Pyth twice, the token and this list (api:pyth-token counts both: 373 a day at 09:00Z 12-24). Inside the
// database window an instance now takes the list another instance kept within the hour, from kv, and asks Pyth only
// when none is kept; outside the window it asks as before. The list is feed numbers only (no key, no token).
export const PYTH_ENTITLED_KEY = "pyth-entitled-feeds";
export type EntitledStore = { get: () => Promise<{ ids: number[]; at: number } | null>; put: (v: { ids: number[]; at: number }) => Promise<void> };

/** The kv store of the shared entitled list, or null outside the database window. Never throws: a failed read is a miss. */
export async function sharedEntitledStore(now: number): Promise<EntitledStore | null> {
  const { tickWindowOpen } = await import("./tick-window.ts");
  if (!tickWindowOpen(new Date(now))) return null;
  try {
    const { getSql } = await import("./db.ts");
    const sql = await getSql();
    return {
      get: async () => {
        try {
          const [row] = (await sql.query(`select value from kv where key = $1`, [PYTH_ENTITLED_KEY])) as unknown as Array<{ value: unknown }>;
          const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { ids?: unknown; at?: unknown } | undefined;
          return Array.isArray(v?.ids) && v.ids.every((n) => typeof n === "number") && typeof v?.at === "number" ? { ids: v.ids as number[], at: v.at } : null;
        } catch {
          return null;
        }
      },
      put: async (v) => {
        try {
          await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [PYTH_ENTITLED_KEY, JSON.stringify(v)]);
        } catch {
          // A failed write only means the next instance asks Pyth itself, as before.
        }
      },
    };
  } catch {
    return null;
  }
}

/** The Pyth feed ids this key may read (stable ones), kept an hour; null when the list could not be read. */
export async function entitledFeedIds(opts: { now?: number; fetch?: Fetch; shared?: boolean; store?: (now: number) => Promise<EntitledStore | null> } = {}): Promise<number[] | null> {
  const now = opts.now ?? Date.now();
  if (entitledCache && now - entitledCache.at < ENTITLED_KEEP_MS) return entitledCache.ids;
  const k = key();
  if (!k) return null;
  const useShared = opts.shared ?? PYTH_SHARED_TOKEN_ON;
  const store = useShared ? await (opts.store ?? sharedEntitledStore)(now).catch(() => null) : null;
  if (store) {
    const kept = await store.get().catch(() => null);
    if (kept && now - kept.at >= 0 && now - kept.at < ENTITLED_KEEP_MS) {
      entitledCache = kept;
      return kept.ids;
    }
  }
  const f = opts.fetch ?? fetch;
  try {
    const res = await f("https://pyth.dourolabs.app/v1/symbols?entitled_only=true", { headers: { Authorization: `Bearer ${k}` }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return entitledCache?.ids ?? null;
    const list = (await res.json()) as Array<{ pyth_lazer_id?: unknown; state?: unknown }>;
    const ids = (Array.isArray(list) ? list : []).filter((x) => x?.state === "stable" && typeof x.pyth_lazer_id === "number").map((x) => x.pyth_lazer_id as number);
    entitledCache = { ids, at: now };
    if (store) await store.put(entitledCache);
    return ids;
  } catch {
    return entitledCache?.ids ?? null;
  }
}

/**
 * weak8 (W4, 2026-12-25): mint a browser token only when the key may read at least one feed. Behind
 * PYTH_MINT_ONLY_ENTITLED, false = today's behaviour (the token and the list asked together). Evidence for the owner:
 * 2026-12-19's check (scripts/health-alert-ack.json) found the key's entitled list empty and latest_price answering
 * 429; health at 04:00Z 12-25 says Pyth Pro has refused for 11 days (pyth-lazer-0, 6 of 6 refused in the day), while
 * pyth.dourolabs.app counted 383 requests in the day (token and list, caller api:pyth-token). A browser given an empty
 * list subscribes to nothing (stream-client.ts pythFeed: no allowed feed, the lane goes idle), so those tokens open no
 * stream. With the flag on and the list known to be empty, the route answers 204 (the page stays on Yahoo, as with no
 * key) and no token is minted; a list that is unknown (null) or has feeds mints as today. The list is still read (at
 * most once an hour an instance, shared through kv inside the window), so a renewed plan shows within the hour.
 */
export const PYTH_MINT_ONLY_ENTITLED = false;

/** The browser's sign-in: a token and the feeds it may read; token null when there is none to give. */
export async function browserSignIn(opts: { onlyEntitled?: boolean; token?: () => Promise<BrowserToken | null>; feeds?: () => Promise<number[] | null> } = {}): Promise<{ token: BrowserToken | null; feeds: number[] | null; held: boolean }> {
  const tok = opts.token ?? (() => browserToken());
  const list = opts.feeds ?? (() => entitledFeedIds());
  if (!(opts.onlyEntitled ?? PYTH_MINT_ONLY_ENTITLED)) {
    const [token, feeds] = await Promise.all([tok(), list()]);
    return { token, feeds, held: false };
  }
  const feeds = await list();
  if (Array.isArray(feeds) && feeds.length === 0) return { token: null, feeds, held: true };
  return { token: await tok(), feeds, held: false };
}
