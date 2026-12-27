// bp5: the Weather challenger nbm-centre-v1 (register 2026-12-26-bp5-weather-nbm-centre-forward). Our own range chances
// with the centre replaced by the National Blend of Models' own station median for the day (TXNP5 of the probabilistic
// station bulletin, kept by nbm-read.server.ts once a day), the same station spread and range rule as the stored chance
// (events.ts bucketChance). Inputs are only the kept copy read at the write; the exchange price is never read. Pure.
// Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { bucketChance } from "../events.ts";
import type { NbpStation } from "../sources4/parse.ts";
import { bp5Params } from "./params.ts";

const P = bp5Params.nbm;
const HOUR = 3600_000;

/** The kept copy as the ledger reads it: the stations' blocks and when the copy was read, or why there is none. */
export type NbmKept = { rows: NbpStation[]; readAt: string | null; off: string | null };
export type NbmCity = { station: string; kind: "high" | "low"; spread: number | null; readAt: string };
export type NbmDay = { day: string; rows: Array<{ ticker: string; strike?: { type: string | null; floor: number | null; cap: number | null } }> };
export type NbmRow = { oursNbm: number; centreNbm: number; nbmP10: number | null; nbmP90: number | null; nbmCycle: string; nbmReadAt: string };
export type NbmResult = { rows: Map<string, NbmRow>; why: string | null };

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
const obj = (v: unknown): Record<string, unknown> | null => {
  const o = typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
};

/** The kept kv value (loadFeed's shape: {at, data: {rows, fetchedAt}, off?}) as the challenger reads it. Pure. */
export function keptNbm(value: unknown): NbmKept {
  const v = obj(value);
  if (!v) return { rows: [], readAt: null, off: "no bulletin kept (the reader is off until mode=bp5-nbm-on)" };
  const data = obj(v.data);
  const rows = Array.isArray(data?.rows) ? (data!.rows as NbpStation[]).filter((r) => r && typeof r.id === "string" && typeof r.cycle === "string" && Array.isArray(r.temps)) : [];
  // Only a kept bulletin has a read time: the off marker's own time is not a read.
  if (!rows.length) return { rows: [], readAt: null, off: typeof v.off === "string" && v.off ? v.off : "no bulletin kept" };
  const fetched = Number(data?.fetchedAt ?? v.at);
  const readAt = Number.isFinite(fetched) && fetched > 0 ? new Date(fetched).toISOString() : null;
  return { rows, readAt, off: null };
}

/**
 * bp9: the kept copy with the switch's own word. While the switch is on and no bulletin is kept, the stored reason says
 * what is being waited for (the off marker's "off until..." words stayed on every row for a day after the 12-27 switch).
 * `mode` is the kv switch value, `tried` the attempt stamp's value. Pure; a kept bulletin is returned unchanged.
 */
export function keptWithSwitch(value: unknown, mode: unknown, tried: unknown): NbmKept {
  const kept = keptNbm(value);
  if (!kept.off || obj(mode)?.on !== true) return kept;
  const t = Number(obj(tried)?.at);
  const off = Number.isFinite(t) && t > 0
    ? `switched on; the last read (${new Date(t).toISOString().slice(0, 16)}Z) kept no bulletin`
    : "switched on; no bulletin read yet (read once a day from 14:30Z)";
  return { ...kept, off };
}

/** The challenger's chance per ticker for one board day, or why it does not speak. Nothing read after `writeAt` is used. */
export function nbmChallenger(city: NbmCity, day: NbmDay, kept: NbmKept, writeAt: number): NbmResult {
  const none = (why: string): NbmResult => ({ rows: new Map(), why });
  if (kept.off) return none(kept.off);
  if (city.spread == null || !(city.spread > 0)) return none("no station correction");
  if (!(Date.parse(city.readAt) <= writeAt)) return none("board read after the write");
  if (!kept.readAt || !(Date.parse(kept.readAt) <= writeAt)) return none("bulletin read after the write");
  const block = kept.rows.find((r) => r.id === city.station);
  if (!block) return none("no bulletin block for the station");
  const cycle = Date.parse(block.cycle);
  if (!(cycle <= writeAt)) return none("bulletin cycle after the write");
  if (writeAt - cycle > P.maxCycleAgeHours * HOUR) return none("bulletin cycle too old");
  const t = block.temps.find((x) => x.kind === city.kind && x.date === day.day);
  if (!t || t.p50 == null || !Number.isFinite(t.p50)) return none("no median for the day");
  const rows = new Map<string, NbmRow>();
  for (const row of day.rows) {
    if (!row.strike) continue;
    const p = bucketChance(row.strike, [t.p50], city.spread);
    if (p == null) continue;
    rows.set(row.ticker, { oursNbm: round(p, 6), centreNbm: t.p50, nbmP10: t.p10 ?? null, nbmP90: t.p90 ?? null, nbmCycle: block.cycle, nbmReadAt: kept.readAt });
  }
  return { rows, why: rows.size ? null : "no range" };
}

/** The fields one Weather ledger row stores: the chance and its parts, or null with the reason; always the version. */
export function nbmFields(res: NbmResult, ticker: string): Record<string, unknown> {
  const r = res.rows.get(ticker);
  return r ? { ...r, nbmV: P.version } : { oursNbm: null, oursNbmWhy: res.why ?? "no range", nbmV: P.version };
}

/**
 * The cycle hour the daily read should have, and whether the kept copy is due (pure): due once a UTC day, from
 * readFromMinuteUtc on, when the kept copy was not read since that minute today. Before that minute, the copy read
 * since yesterday's minute counts. So at most one read a UTC day, however often the warm step runs.
 */
export function nbmDue(keptReadAt: string | null, now: number): { due: boolean; since: number } {
  const d = new Date(now);
  const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const today = dayStart + P.readFromMinuteUtc * 60_000;
  const since = now >= today ? today : today - 24 * HOUR;
  const last = keptReadAt ? Date.parse(keptReadAt) : NaN;
  return { due: !(Number.isFinite(last) && last >= since), since };
}

/** loadFeed's refresh time that makes a copy read at `keptAt` stale exactly when nbmDue says so (at least a minute). Pure. */
export function nbmRefreshMs(keptReadAt: string | null, now: number): number {
  const { since } = nbmDue(keptReadAt, now);
  return Math.max(60_000, now - since);
}

/** Economy (bp5 brief item 3): why a written Economy row carries no own chance, from the card's own pick. Pure. */
export function econOursWhy(pick: { basis: "source" | "crowd"; partial: boolean; source: string | null; byTicker: Record<string, number> } | null | undefined, ticker: string, readCount: number, chanceReads: number): Record<string, unknown> {
  if (pick && pick.byTicker && ticker in pick.byTicker) return { pickBasis: pick.basis, pickSource: pick.source, pickPartial: pick.partial };
  const why = !pick
    ? "the card has no pick"
    : pick.basis === "crowd" && !chanceReads
      ? readCount ? "no outside source states a chance for this card's outcomes" : "no outside source answered for this card"
      : pick.basis === "crowd"
        ? "a source states a chance, but for no outcome named on this card"
        : "the source speaks on other outcomes of this card, not this one";
  return { pickBasis: pick?.basis ?? null, pickSource: pick?.source ?? null, pickPartial: pick?.partial ?? false, oursWhy: why, reads: readCount, chanceReads };
}
