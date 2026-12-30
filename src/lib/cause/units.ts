// cause1: what is asked of the news feed, one piece at a time: the days drawn by lot (picks.ts, written by
// scripts/cause1-picks.mjs) and, only if switched on, whole days, newest first. Pure.
import { nyToUtc } from "../halts.ts";
import { HELD_BACK } from "../rise/rises.ts";

export const MOST_SYMBOLS = 20;
/** One drawn move: J a jump, F a fall; the session before and the day; two like stocks; two ordinary days of the stock as [session before, day]. */
export type Pick = { kind: "J" | "F"; s: string; from: string; to: string; like: string[]; ordinary: Array<[string, string]> };
export type Unit = { id: string; kind: "pick" | "day"; from: string; to: string; symbols: string[] };

const DAY = 86_400_000;
export const addDay = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const isClosed = (from: string, to: string): boolean => from <= HELD_BACK.to && to >= HELD_BACK.from;

/** "J ABC 2026-05-04 2026-05-05 XX,YY 2026-06-01:2026-06-02,2026-07-01:2026-07-02" */
export const pickLine = (p: Pick): string => [p.kind, p.s, p.from, p.to, p.like.join(",") || "-", p.ordinary.map((o) => o.join(":")).join(",") || "-"].join(" ");
export function readPicks(text: string): Pick[] {
  return text.trim().split("\n").filter(Boolean).map((l) => {
    const [kind, s, from, to, like, ord] = l.split(" ");
    if ((kind !== "J" && kind !== "F") || !ord) throw new Error(`not a drawn day: ${l.slice(0, 60)}`);
    return { kind, s, from, to, like: like === "-" ? [] : like.split(","), ordinary: ord === "-" ? [] : ord.split(",").map((o) => o.split(":") as [string, string]) };
  });
}

const midnight = (d: string): string => { const t = nyToUtc(d, "00:00:00"); if (!t) throw new Error(`not a day: ${d}`); return new Date(t).toISOString(); };
/** Midnight New York time at the start of the session before, to midnight at the end of the calendar day after the day. */
export const windowOf = (from: string, to: string): { from: string; to: string } => ({ from: midnight(from), to: new Date(Date.parse(midnight(addDay(to, 2))) - 1000).toISOString() });

/** The drawn days as requests: names that share a window are asked for together, in the order of the first draw that needs them. */
export function pickUnits(picks: readonly Pick[]): Unit[] {
  const by = new Map<string, { a: string; b: string; s: Set<string> }>();
  const put = (a: string, b: string, s: string) => { const k = `${a}|${b}`, x = by.get(k) ?? by.set(k, { a, b, s: new Set() }).get(k)!; x.s.add(s); };
  for (const p of picks) { for (const s of [p.s, ...p.like]) put(p.from, p.to, s); for (const [a, b] of p.ordinary) put(a, b, p.s); }
  return [...by.values()].flatMap(({ a, b, s }) => {
    if (isClosed(a, addDay(b, 1))) return [];
    const all = [...s].sort(), w = windowOf(a, b), out: Unit[] = [];
    for (let i = 0; i < all.length; i += MOST_SYMBOLS) out.push({ id: `p:${b}:${i / MOST_SYMBOLS}`, kind: "pick", ...w, symbols: all.slice(i, i + MOST_SYMBOLS) });
    return out;
  });
}

/** Whole UTC days, newest first, from the day before yesterday back to the first the feed holds; closed years left out. */
export function dayUnits(now: number, earliest: string): Unit[] {
  const out: Unit[] = [], stop = earliest.slice(0, 10);
  for (let d = new Date(now - 2 * DAY).toISOString().slice(0, 10); d >= stop; d = addDay(d, -1)) if (!isClosed(d, d)) out.push({ id: `d:${d}`, kind: "day", from: `${d}T00:00:00.000Z`, to: `${d}T23:59:59.000Z`, symbols: [] });
  return out;
}
