// algo5 (the learning engine, round 5 of 175): the stock BUY forward records in the engine's watch, pure. Register
// 2026-12-28-algo5-stock-records-watch-read. It sees a record's sessions, how many names each wrote and whether an
// outcome is stored (a count): never a return, a hit or a benchmark, and it never states a result.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { addDays, isSession, previousSession, sessionCloseMs } from "../nyse-calendar.ts";
import { stockRecords, stockWatch as W, type StockRecord } from "./params.ts";

/** One stored session (or month) of a record. */
export type StockRow = { kind: string; slot: string; names: number | null; graded: boolean };
export type StockLine = {
  kind: string; name: string; registerId: string; written: number; first: string | null; newest: string | null; missed: string[]; names: number | null; usual: number | null; empty: number;
  graded: number; look: string; status: "running" | "waiting by rule" | "no row yet" | "past its last look"; flags: Array<"writer silent" | "gap" | "names jump">;
};

/** The newest session whose close is at least `hours` old. */
export function settledSession(now: number, hours: number = W.silentAfterHours): string {
  let day = new Date(now).toISOString().slice(0, 10);
  while (!isSession(day) || (sessionCloseMs(day) ?? Infinity) + hours * 3600_000 > now) day = previousSession(day);
  return day;
}
const nextMonth = (m: string) => (m.endsWith("-12") ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 5)}${String(Number(m.slice(5)) + 1).padStart(2, "0")}`);
/** The last full month, once the next one is `monthGraceDays` old. */
const settledMonth = (now: number) => {
  const d = new Date(now - W.monthGraceDays * 86_400_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0)).toISOString().slice(0, 7);
};

function expectedSlots(every: StockRecord["every"], first: string, last: string): string[] {
  const out: string[] = [];
  if (every === "month") for (let m = first; m <= last; m = nextMonth(m)) out.push(m);
  else for (let d = first; d <= last; d = addDays(d, 1)) if (isSession(d)) out.push(d);
  return out;
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

export function watchStocks(rows: StockRow[], now: number, records: readonly StockRecord[] = stockRecords): StockLine[] {
  return records.map((r) => {
    const mine = rows.filter((x) => x.kind === r.kind).sort((a, b) => a.slot.localeCompare(b.slot));
    const last = r.every === "month" ? settledMonth(now) : settledSession(now);
    const [first, newest] = [mine[0]?.slot ?? null, mine.at(-1)?.slot ?? null];
    const have = new Set(mine.map((x) => x.slot));
    const waiting = !mine.length && r.waits != null && last < r.waits.until;
    const missed = first ? expectedSlots(r.every, first, last).filter((s) => !have.has(s)) : [];
    const names = mine.at(-1)?.names ?? null;
    const before = mine.slice(0, -1).slice(-W.medianOf).map((x) => x.names).filter((n): n is number => n != null);
    const usual = before.length >= W.minBefore ? median(before) : null;
    const flags: StockLine["flags"] = [];
    if (!waiting && !have.has(last) && (!first || first <= last)) flags.push("writer silent");
    if (missed.some((s) => s !== last)) flags.push("gap");
    if (names != null && usual != null && usual > 0 && (names > W.jumpTimes * usual || names < usual / W.jumpTimes)) flags.push("names jump");
    return {
      kind: r.kind, name: r.name, registerId: r.registerId, written: mine.length, first, newest, missed, names, usual, empty: mine.filter((x) => x.names === 0).length,
      graded: mine.filter((x) => x.graded).length, look: r.look, status: waiting ? "waiting by rule" : !mine.length ? "no row yet" : new Date(now).toISOString().slice(0, 10) > r.lookBy ? "past its last look" : "running", flags,
    };
  });
}
