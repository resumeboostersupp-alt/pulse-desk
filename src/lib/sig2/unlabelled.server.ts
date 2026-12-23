// sig2 (register 2026-12-23-sig2-unlabelled-last-close-read): the last stored close of each unlabelled name on or
// before the horizon day and after the session (its pack, or closes_daily x adj_factor for a $1B+ scan stock), and SPY
// on those days. Store only; no outside host. Read once, when a session's outcome is written.
import type { Sql } from "../db.ts";
import { unlabelledLast, type UnlabelledLast } from "./unlabelled.ts";

export async function readUnlabelledLast(
  sql: Sql,
  names: ReadonlyArray<readonly [string, number]>,
  day: string,
  horizonDay: string,
  cost: (close: number) => number,
): Promise<UnlabelledLast[]> {
  if (!names.length) return [];
  const syms = names.map((n) => n[0]);
  const big = new Set((await import("../universe-data.ts")).universe.markets.map((m) => m.s));
  const last = new Map<string, [string, number]>();
  const scan = syms.filter((s) => big.has(s));
  const rest = syms.filter((s) => !big.has(s));
  if (rest.length) {
    const { readPacks } = await import("../screener-every.server.ts");
    const packs = await readPacks(sql, rest);
    for (const s of rest) {
      const p = packs.get(s)?.pack;
      if (!p) continue;
      for (let i = p.d.length - 1; i >= 0; i--) {
        if (p.d[i] > horizonDay) continue;
        if (p.d[i] > day && p.c[i] > 0) last.set(s, [p.d[i], p.c[i]]);
        break;
      }
    }
  }
  const base = new Map<string, number>();
  if (scan.length) {
    for (const r of await sql<{ symbol: string; c: number }>`select symbol, close * adj_factor as c from closes_daily where symbol = any(${scan}::text[]) and day = ${day}::date`) base.set(String(r.symbol), Number(r.c));
    const rows = await sql<{ symbol: string; day: string; c: number }>`
      select distinct on (symbol) symbol, day::text as day, close * adj_factor as c from closes_daily
      where symbol = any(${scan}::text[]) and day > ${day}::date and day <= ${horizonDay}::date and close > 0
      order by symbol, day desc`;
    for (const r of rows) last.set(String(r.symbol), [String(r.day).slice(0, 10), Number(r.c)]);
  }
  const days = [...new Set([day, ...[...last.values()].map((l) => l[0])])];
  const spyRows = await sql<{ day: string; c: number }>`select day::text as day, close * adj_factor as c from closes_daily where symbol = 'SPY' and day = any(${days}::date[])`;
  const spy = new Map(spyRows.map((r) => [String(r.day).slice(0, 10), Number(r.c)]));
  // A $1B+ scan stock is labelled on closes_daily x adj_factor at both ends (as its label is), so a split between
  // cannot mix bases; a name without that store's close on the session is not read.
  const based = names.flatMap(([s, c0]) => (big.has(s) ? (base.has(s) ? [[s, base.get(s)!, c0] as const] : []) : [[s, c0, c0] as const]));
  return unlabelledLast(based, last, spy, day, cost);
}
