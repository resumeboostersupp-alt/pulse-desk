// algo6 (the learning engine, round 6 of 175): buys7's five-session record beside algo5's seven, and the companies a stock
// record names whose stored figures cannot be right. Pure. Register 2026-12-28-algo6-stock-watch-two-read. It sees
// sessions, counts, symbols and filed company figures: never a return, a hit, a benchmark or a grade. A flag changes no list.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { sessionsBetween } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { settledSession, type StockRow } from "../algo5/stocks.ts";
import { stockWatch } from "../algo5/params.ts";
import { watchTwo as W } from "./params.ts";

export type ListLine = { kind: string; name: string; registerIds: readonly string[]; written: number; first: string | null; newest: string | null; nextDue: string; names: number | null; graded: number; look: string; flags: Array<"writer silent" | "gap" | "names jump"> };

/** The five-session record: a list is due on the fifth session after the last one, seen 30 hours after that close. */
export function watchList(rows: readonly StockRow[], now: number): ListLine {
  const L = W.list;
  const mine = rows.filter((r) => r.kind === L.kind).sort((a, b) => a.slot.localeCompare(b.slot));
  const [first, newest] = [mine[0]?.slot ?? null, mine.at(-1)?.slot ?? null];
  const nextDue = newest ? sessionAfter(newest, L.every) : L.from;
  const flags: ListLine["flags"] = [];
  if (settledSession(now) >= nextDue) flags.push("writer silent");
  if ((first != null && first > L.from) || mine.some((r, i) => i > 0 && sessionsBetween(mine[i - 1].slot, r.slot) > L.every)) flags.push("gap");
  const before = mine.slice(0, -1).slice(-stockWatch.medianOf).map((r) => r.names).filter((n): n is number => n != null).sort((a, b) => a - b);
  const names = mine.at(-1)?.names ?? null;
  const usual = before.length >= stockWatch.minBefore ? (before[(before.length - 1) >> 1] + before[before.length >> 1]) / 2 : null;
  if (names != null && usual != null && usual > 0 && (names > stockWatch.jumpTimes * usual || names < usual / stockWatch.jumpTimes)) flags.push("names jump");
  return { kind: L.kind, name: L.name, registerIds: L.registerIds, written: mine.length, first, newest, nextDue, names, graded: mine.filter((r) => r.graded).length, look: L.look, flags };
}

/** One stored quarter of a company's own filings. */
export type Quarter = { end: string; revenue: number | null; cash: number | null; profit: number | null };
export type Impossible = "earns more than it sells" | "revenue not above zero" | "part of revenue";

/** inputs-v1: why a company's stored figures cannot be right; [] when they can; null when under four quarters are stored. */
export function impossibleInputs(quarters: readonly Quarter[]): Impossible[] | null {
  const q = [...quarters].sort((a, b) => (a.end < b.end ? 1 : -1));
  if (q.length < W.quarters) return null;
  const out: Impossible[] = [];
  if (q.slice(0, W.quarters).every((x) => x.revenue != null && Math.max(x.cash ?? -Infinity, x.profit ?? -Infinity) > x.revenue)) out.push("earns more than it sells");
  const [now, before, year] = [q[0].revenue, q[1].revenue, q[4]?.revenue ?? null];
  if (now != null && year != null && year > 0) {
    if (now <= 0) out.push("revenue not above zero");
    else if (before != null && before > 0 && now < W.part * before && now < W.part * year) out.push("part of revenue");
  }
  return out;
}

export type InputsLine = { kind: string; name: string; slot: string | null; companies: number; checked: number; flagged: number; by: Partial<Record<Impossible, number>>; symbols: string[] };

export function checkInputs(record: { kind: string; name: string }, slot: string | null, symbols: readonly string[], figures: ReadonlyMap<string, readonly Quarter[]>): InputsLine {
  const by: InputsLine["by"] = {};
  const bad: string[] = [];
  let checked = 0;
  for (const s of symbols) {
    const why = impossibleInputs(figures.get(s) ?? []);
    if (why == null) continue;
    checked++;
    for (const w of why) by[w] = (by[w] ?? 0) + 1;
    if (why.length) bad.push(s);
  }
  return { kind: record.kind, name: record.name, slot, companies: symbols.length, checked, flagged: bad.length, by, symbols: bad.slice(0, W.named) };
}
