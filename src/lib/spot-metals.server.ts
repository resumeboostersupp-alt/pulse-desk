// Spot gold and silver when Pyth Pro sends none (sources3, 2026-12-20). The Live strip's "Gold, spot" tile and the
// basis line on gold and silver futures pages took spot metal from Pyth Pro's stream alone; Pyth has refused the
// site's key since 2026-12-14 (source watch), so both have shown "–". Gold-API (api.gold-api.com: keyless, "several
// requests a second", commercial use permitted; the collector already reads it hourly into feed:s4-gold-api) is the
// backup, labelled as such.
//
// Read on view, kept in this server's memory for five minutes, two requests a read, each counted against the site's
// own Gold-API allowance (ingest/quota.ts, shared with the collector's hourly reader). House rules: one request at a
// time per host and its holds (polite-fetch.ts); before asking, the collector's kept copy is read, and if that copy
// records a refusal within the last day nothing is asked; a refusal seen here stops this server asking for a day. On
// any failure, or with the allowance spent, the collector's kept copy (up to an hour old) is answered instead.
import { GOLD_HOST, goldUrl, parseGold, type SpotMetal } from "./sources4/parse.ts";
import { politeRequest } from "./polite-fetch.ts";
import { sharedAnswer } from "./shared-answer.ts";
import { gatedHost } from "./ingest/refused-hosts.ts";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
export const SPOT_SOURCE = "Gold-API (spot)";
export const SPOT_PAGE = "https://gold-api.com";
/** The site's spot ids and Gold-API's symbols. */
export const SPOT_IDS: Readonly<Record<string, "XAU" | "XAG">> = { "XAUUSD=X": "XAU", "XAGUSD=X": "XAG" };
export type SpotTick = { price: number; asOf: number; source: string };
export type SpotAnswer = { spots: Record<string, SpotTick>; note: string | null };

let refusedAt = 0;

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
type Deps = { sql?: Sql; fetch?: typeof fetch; now?: () => number; /** The allowance check (tests); default: takeQuota("gold-api"). */ allow?: (now: number) => Promise<boolean> };

/** The kept collector copy's metals and whether it records a refusal within a day. Pure. */
export function keptSpots(value: unknown, now: number): { spots: Record<string, SpotTick>; paused: boolean } {
  const v = (typeof value === "string" ? (() => { try { return JSON.parse(value); } catch { return null; } })() : value) as { data?: { rows?: SpotMetal[] }; pausedAt?: number } | null;
  const pausedAt = v?.pausedAt;
  const paused = typeof pausedAt === "number" && now - pausedAt < DAY;
  const spots: Record<string, SpotTick> = {};
  for (const [id, sym] of Object.entries(SPOT_IDS)) {
    const r = v?.data?.rows?.find((x) => x.symbol === sym);
    const at = r ? Date.parse(r.at) : NaN;
    if (r && Number.isFinite(r.usd) && Number.isFinite(at)) spots[id] = { price: r.usd, asOf: at, source: `${SPOT_SOURCE}, the collector's hourly copy` };
  }
  return { spots, paused };
}

export async function readSpots(deps: Deps = {}): Promise<SpotAnswer> {
  const clock = deps.now ?? Date.now;
  const now = clock();
  let kept: ReturnType<typeof keptSpots> = { spots: {}, paused: false };
  try {
    const sql = deps.sql ?? (await (await import("@/lib/db")).getSql());
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${"feed:s4-gold-api"}`;
    kept = keptSpots(row?.value ?? null, now);
  } catch {
    // No database: ask the host alone.
  }
  if (gatedHost(GOLD_HOST) || kept.paused || now - refusedAt < DAY) {
    return { spots: kept.spots, note: Object.keys(kept.spots).length ? "Gold-API is not being asked (a recent refusal); the collector's last copy is shown." : "Gold-API is not being asked (a recent refusal)." };
  }
  const fetchFn = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const spots: Record<string, SpotTick> = { ...kept.spots };
  let fresh = 0;
  for (const [id, sym] of Object.entries(SPOT_IDS)) {
    if (!(await allowed(deps, now))) break;
    const out = await politeRequest(fetchFn, goldUrl(sym), { headers: { "User-Agent": "PulseDesk/1.0 (personal research)", Accept: "application/json" }, timeoutMs: 4000, deadline: Date.now() + 9000 }, async (res) => res.json() as Promise<unknown>);
    if (out.kind === "refused") {
      refusedAt = now;
      break;
    }
    if (out.kind !== "ok") continue;
    const m = parseGold(out.value, sym, now);
    if (m) {
      spots[id] = { price: m.usd, asOf: Date.parse(m.at), source: SPOT_SOURCE };
      fresh++;
    }
  }
  return { spots, note: fresh ? null : Object.keys(spots).length ? "Gold-API did not answer just now; the collector's last copy is shown." : "Gold-API did not answer just now." };
}

async function allowed(deps: Deps, now: number): Promise<boolean> {
  if (deps.allow) return deps.allow(now);
  try {
    const [{ getSql }, q] = await Promise.all([import("@/lib/db"), import("./ingest/quota.server.ts")]);
    return (await q.takeQuota(deps.sql ?? (await getSql()), "gold-api", now)).ok;
  } catch {
    return false;
  }
}

const shared = sharedAnswer(() => readSpots(), 5 * MIN);
/** One answer per server each five minutes. */
export function loadSpots(): Promise<SpotAnswer> {
  return shared();
}

/** For tests. */
export function resetSpotRefusal(): void {
  refusedAt = 0;
}
