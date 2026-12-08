// USDA NASS Quick Stats (feeds round 2, 2026-12-08). Parsers in outside/nass-quickstats.ts; kept in kv under
// `nass-qs:<section>` with feed-store.server.ts's refresh, retry and refusal rules (polite-fetch: one request at a time
// to the host, one retry only after a network error or a 5xx, a refusal pauses the host for a day and is never worked
// around). Needs NASS_API_KEY (the owner's key; env-alias.ts copies it from Quickstats_DATA). Without it the step asks
// nothing and the panel says so. The key goes only into the request's `key` parameter: never logged, never stored,
// never in a note (feed-store's notes name the host and the status only).
//
// Cadence and request budget (quickstats.nass.usda.gov has this one reader):
//   prices  6 requests (one per commodity) every 24 hours; NASS publishes Agricultural Prices once a month.
//   stocks  3 requests every 72 hours; Grain Stocks is quarterly (Jan, Mar/Apr, Jun, Sep).
//   herds   2 requests every 24 hours; Cattle on Feed is monthly, Hogs and Pigs quarterly.
// About 9 requests a day on average, at most 11 in one run, each a few hundred rows (the cap is 50,000 a call). All
// made by the collector's "nass quick stats" step; a page view reads the kept copies only (loadNassQuickStats).

import { ensureEnvAliases } from "./outside/env-alias.ts";
import { HERD_SERIES, lineOf, NASS_HOST, nassRows, nassUrl, PRICE_SERIES, seriesOf, startYear, STOCK_SERIES, type NassLine, type NassSeriesDef } from "./outside/nass-quickstats.ts";
import { HostRefused, runSections, type FeedDeps, type Getter, type Section } from "./feed-store.server.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export const NASS_PREFIX = "nass-qs";
const HOUR = 3600_000;

export type NassGroup = { lines: NassLine[]; missing: string[] };

/** Reads each series of a group; one that fails or matches nothing is listed as missing (a refusal stops the group). */
async function readGroup(get: Getter, now: number, key: string, defs: NassSeriesDef[]): Promise<NassGroup | null> {
  const lines: NassLine[] = [];
  const missing: string[] = [];
  for (const d of defs) {
    try {
      const body = await get.json(nassUrl(key, { ...d.query, year__GE: String(startYear(now)) }));
      const line = lineOf(d.id, d.label, seriesOf(nassRows(body), d.names));
      if (line) lines.push(line);
      else missing.push(d.label);
    } catch (e) {
      if (e instanceof HostRefused) throw e;
      missing.push(d.label);
    }
  }
  return lines.length ? { lines, missing } : null;
}

export function nassSections(key: string) {
  return {
    prices: { id: "prices", host: NASS_HOST, freshMs: 24 * HOUR, read: (get: Getter, now: number) => readGroup(get, now, key, PRICE_SERIES) } satisfies Section<NassGroup>,
    stocks: { id: "stocks", host: NASS_HOST, freshMs: 72 * HOUR, read: (get: Getter, now: number) => readGroup(get, now, key, STOCK_SERIES) } satisfies Section<NassGroup>,
    herds: { id: "herds", host: NASS_HOST, freshMs: 24 * HOUR, read: (get: Getter, now: number) => readGroup(get, now, key, HERD_SERIES) } satisfies Section<NassGroup>,
  };
}
type Key = "prices" | "stocks" | "herds";
const KEYS: Key[] = ["prices", "stocks", "herds"];

/** The key, after the owner's alias is applied; null when unset. Never printed. */
export function nassKey(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): string | null {
  if (typeof process !== "undefined" && env === process.env) ensureEnvAliases();
  const k = env.NASS_API_KEY?.trim();
  return k ? k : null;
}

/** The collector's "nass quick stats" step: reads each section that is due, within the budget. Returns its note. */
export async function collectNassQuickStats(now: number = Date.now(), deps: FeedDeps & { key?: string | null } = {}): Promise<string> {
  const key = deps.key !== undefined ? deps.key : nassKey();
  if (!key) return "nass quick stats skipped: no NASS_API_KEY set";
  const s = await runSections(NASS_PREFIX, nassSections(key), now, { budgetMs: 25_000, ...deps });
  const parts = KEYS.map((k) => {
    const st = s[k];
    if (st.note) return /turned a request down/.test(st.note) ? `${k} paused after a refusal` : `${k} not read this time`;
    const fresh = st.readAt && Date.parse(st.readAt) >= now - 1000;
    const miss = fresh && st.data?.missing.length ? ` (${st.data.missing.length} series missing)` : "";
    return fresh ? `${k} read${miss}` : `${k} up to date`;
  });
  const short = KEYS.some((k) => s[k].note || (s[k].readAt && Date.parse(s[k].readAt!) >= now - 1000 && s[k].data?.missing.length));
  return `nass quick stats${short ? " partial" : ""}: ${parts.join("; ")}`;
}

export type NassMeta = { readAt: string | null; note: string | null };
export type NassView = { prices: NassGroup | null; stocks: NassGroup | null; herds: NassGroup | null; meta: Record<Key, NassMeta>; keySet: boolean };

const asJson = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

const FRESH: Record<Key, number> = { prices: 24 * HOUR, stocks: 72 * HOUR, herds: 24 * HOUR };

/** The kept copies only (no outside request): what a page view shows. A database failure is passed on. */
export async function loadNassQuickStats(deps: { sql?: Sql; now?: number; keySet?: boolean } = {}): Promise<NassView> {
  const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
  const now = deps.now ?? Date.now();
  const keySet = deps.keySet ?? nassKey() != null;
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key like ${NASS_PREFIX + ":%"}`;
  const store = new Map(rows.map((r) => [r.key, asJson(r.value) as { v?: number; at?: number; data?: unknown } | null]));
  const paused = store.get(`${NASS_PREFIX}:pause:${NASS_HOST}`) as { at?: number } | null | undefined;
  const meta = {} as Record<Key, NassMeta>;
  const data = {} as Record<Key, NassGroup | null>;
  for (const k of KEYS) {
    const kept = store.get(`${NASS_PREFIX}:${k}`);
    const ok = kept && kept.v === 1 && typeof kept.at === "number" && kept.at > 0 && kept.data != null;
    data[k] = ok ? (kept!.data as NassGroup) : null;
    let note: string | null = null;
    if (!keySet && !ok) note = "Not read: the site has no NASS key set.";
    else if (paused && typeof paused.at === "number" && now - paused.at < 24 * HOUR) note = `${NASS_HOST} turned a request down, so it is not being asked again for a day.`;
    else if (!ok) note = "Not read yet: the collector reads this source on its next run.";
    else if (now - kept!.at! > 2 * FRESH[k]) note = `Last read ${new Date(kept!.at!).toISOString().slice(0, 16).replace("T", " ")} UTC; the next collector run reads it again.`;
    meta[k] = { readAt: ok ? new Date(kept!.at!).toISOString() : null, note };
  }
  return { prices: data.prices, stocks: data.stocks, herds: data.herds, meta, keySet };
}
