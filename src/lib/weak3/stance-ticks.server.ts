// weak3 (W2): the story markets' reads for the strategy step (src/lib/bets-strategy.server.ts) and the dry count served
// by /api/bets14?mode=stance-ticks&dry=1. Store reads only: no exchange or other host is asked, nothing is written.
import type { Sql } from "@/lib/db";
import { strictPairsSql } from "../bet-gap-sql.ts";
import { CLAIM_VERSION, MODEL } from "../bets14/stance-edge.ts";
import { fillFreePlaces, gaveUp, MISSES_KEY, placesNote, STANCE_MARKETS_COUNT_SQL, STANCE_MARKETS_SQL, STANCE_TICK_HOURS, STANCE_TICKS_ON, type MissStore, type StanceMarket } from "./stance-ticks.ts";

/** weak7: the strategy step's miss record (kv stance-ticks-misses), or null. */
export async function readMisses(sql: Sql): Promise<MissStore | null> {
  try {
    const [row] = (await sql.query(`select value from kv where key = $1`, [MISSES_KEY])) as unknown as Array<{ value: unknown }>;
    const v = typeof row?.value === "string" ? JSON.parse(row.value) : row?.value;
    return v && typeof v === "object" ? (v as MissStore) : null;
  } catch {
    return null;
  }
}

/** The story markets seen in the last STANCE_TICK_HOURS, per venue, newest story first. */
export async function readStanceMarkets(sql: Sql, now: number): Promise<{ kalshi: StanceMarket[]; polymarket: StanceMarket[] }> {
  const rows = (await sql.query(STANCE_MARKETS_SQL, [MODEL, CLAIM_VERSION, new Date(now - STANCE_TICK_HOURS * 3_600_000).toISOString()])) as unknown as Array<{ venue: string; id: string; known: number | string | null; ticked?: boolean | null; exit_quoted?: boolean | null; entry_ms?: number | string | null }>;
  const misses = await readMisses(sql);
  const out = { kalshi: [] as StanceMarket[], polymarket: [] as StanceMarket[] };
  for (const r of rows) {
    const known = Number(r.known);
    if (!Number.isFinite(known)) continue;
    const entry = r.entry_ms == null ? null : Number(r.entry_ms);
    if (r.venue === "kalshi" || r.venue === "polymarket") {
      const e = misses?.[r.venue]?.[String(r.id)];
      const miss = e?.[0];
      // weak8: the last miss's reason and whether the market gave its place up for good.
      const why = e?.[2] === "ended" || e?.[2] === "not open" || e?.[2] === "one-sided" || e?.[2] === "absent" ? e[2] : undefined;
      out[r.venue].push({ venue: r.venue, id: String(r.id), known, ticked: r.ticked === true, exitQuoted: r.exit_quoted === true, entryAt: entry != null && Number.isFinite(entry) ? entry : null, ...(typeof miss === "number" && miss > 0 ? { misses: miss } : {}), ...(why ? { missWhy: why } : {}), ...(gaveUp(e) ? { gaveUp: true } : {}) });
    }
  }
  return out;
}

/**
 * The dry count: how many places the next strategy run's two quote requests have free, and how many story markets would
 * fill them. Reads the strict pairs and the kept tracked list (kv strategy-tracked) without choosing a new one.
 */
export async function stanceTicksDry(sql: Sql, pairsPerRun: number, now = Date.now()): Promise<{ ok: true; dry: true; on: boolean; note: string }> {
  const { kIds, pIds } = await quotedIds(sql, pairsPerRun);
  const story = await readStanceMarkets(sql, now);
  const counted = (await sql.query(STANCE_MARKETS_COUNT_SQL, [MODEL, CLAIM_VERSION, new Date(now - STANCE_TICK_HOURS * 3_600_000).toISOString()])) as unknown as Array<{ venue: string; n: number | string }>;
  const total = (venue: string) => Number(counted.find((r) => r.venue === venue)?.n ?? 0);
  // As the step: only into a request that goes anyway.
  const kAdd = kIds.length ? fillFreePlaces(kIds, story.kalshi, now) : [];
  const pAdd = pIds.length ? fillFreePlaces(pIds, story.polymarket, now) : [];
  return { ok: true, dry: true, on: STANCE_TICKS_ON, note: `dry run: nothing asked or written; ${placesNote("kalshi", Math.min(kIds.length, 100), story.kalshi, kAdd, now, total("kalshi"))}; ${placesNote("polymarket", Math.min(pIds.length, 100), story.polymarket, pAdd, now, total("polymarket"))}; requests per run unchanged (one quote request per exchange)` };
}

/** The ids the next strategy run's two quote requests carry before any story market (strict pairs and the kept tracked list). */
export async function quotedIds(sql: Sql, pairsPerRun: number): Promise<{ kIds: string[]; pIds: string[] }> {
  const pairs = (await sql.query(strictPairsSql(pairsPerRun))) as unknown as Array<{ k: string; p: string }>;
  const [kept] = (await sql.query(`select value from kv where key = 'strategy-tracked'`)) as unknown as Array<{ value: unknown }>;
  const v = (typeof kept?.value === "string" ? JSON.parse(kept.value) : kept?.value) as { kalshi?: string[]; polymarket?: Array<{ id: string }> } | undefined;
  const ok = (id: string) => /^[A-Za-z0-9._-]{1,80}$/.test(id);
  const kIds = [...new Set([...pairs.map((p) => String(p.k)), ...(v?.kalshi ?? [])])].filter(ok);
  const pIds = [...new Set([...pairs.map((p) => String(p.p)), ...(v?.polymarket ?? []).map((t) => t.id)])].filter(ok);
  return { kIds, pIds };
}
