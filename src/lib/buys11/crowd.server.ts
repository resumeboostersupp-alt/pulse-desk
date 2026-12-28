// buys11 item 2 on the live list (register 2026-12-28-buys11-strict-buy-crowding): how many separate stocks the shown
// stock BUYs of one session have moved like over their last 60 daily moves. Store only, no outside host; reads the listed
// names' own closes and nothing else, and writes nothing. The closes are the ones the rule's 52-week high is read on.
import type { Sql } from "../db.ts";
import { CROWD, crowdOf, scaledReturns, topSector } from "./crowd.ts";

export type LiveCrowd = { day: string; names: number; read: number; r: number; bets: number; sector: { sector: string; n: number; share: number } | null };

/** symbol -> its newest 61 closes, the last one at `day`; a name whose closes end elsewhere, or with a split inside them on its own closes, is left out. */
async function closesOf(sql: Sql, symbols: readonly string[], day: string): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>(), need = CROWD.returns + 1, by = new Map<string, Array<[string, number]>>();
  for (const r of await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${[...symbols]}::text[]) and day > ${day}::date - 110 and day <= ${day}::date order by symbol, day`) {
    const s = String(r.symbol);
    by.set(s, [...(by.get(s) ?? []), [String(r.day).slice(0, 10), Number(r.c)]]);
  }
  for (const [s, v] of by) if (v[v.length - 1][0] === day && v.length >= need) out.set(s, v.slice(-need).map((x) => x[1]));
  const own = symbols.filter((s) => !out.has(s));
  if (own.length) {
    const { readPacks } = await import("../screener-every.server.ts");
    const { storedSplits } = await import("../sig2/pack-splits.server.ts");
    const from = new Date(Date.parse(`${day}T00:00:00Z`) - 110 * 86_400_000).toISOString().slice(0, 10);
    const packs = await readPacks(sql, own), split = await storedSplits(sql, own, from, day);
    for (const s of own) {
      const p = packs.get(s)?.pack, i = p ? p.d.indexOf(day) : -1;
      if (!p || i < need - 1 || (split.get(s) ?? []).some((e) => e.day > p.d[i - need + 1])) continue;
      out.set(s, p.c.slice(i - need + 1, i + 1));
    }
  }
  return out;
}

/** Null with fewer than five readable names. The sector is today's label on each name's own Screener row. */
export async function liveCrowd(sql: Sql, day: string, symbols: readonly string[]): Promise<LiveCrowd | null> {
  if (symbols.length < CROWD.minNames) return null;
  const closes = await closesOf(sql, symbols, day);
  const c = crowdOf(symbols.map((s) => { const x = closes.get(s); return x ? scaledReturns(x) : null; }));
  if (!c) return null;
  const labels = new Map((await sql<{ symbol: string; sector: string | null }>`select symbol, sector from screener_rows where symbol = any(${[...symbols]}::text[])`).map((r) => [String(r.symbol), r.sector]));
  return { day, names: symbols.length, read: c.n, r: c.r, bets: c.bets, sector: topSector(symbols.map((s) => labels.get(s))) };
}
