// sent4: how much of a reading is only the price move that came before it (register
// 2026-12-31-sent4-fear-and-positions-by-market, "count"). Pure. Run once by scripts/sent4-count.mjs on saved files.
import { mulberry32 } from "../breakout-stats.ts";
import { dayMs, moveBefore, stepOf, type DayValue, type Kind } from "./rule.ts";

export const COUNT = Object.freeze({ last: "2022-12-31", moves: [28, 91, 182] as const, minWeeks: 150, draws: 1000, block: 26, seed: 20261231 });
export type Week = { day: string; place: number; moves: [number, number, number] };

/** The weeks of the frame: a place and all three past moves. The closes handed in must end at the frame's last day. */
export function weeksOf(places: readonly DayValue[], closes: readonly DayValue[]): Week[] {
  if ((closes.at(-1)?.[0] ?? "") > COUNT.last) throw new Error("a price after the frame was handed in");
  return places.flatMap(([day, place]) => {
    if (day > COUNT.last) return [];
    const [a, b, c] = COUNT.moves.map((d) => moveBefore(closes, day, d));
    return a != null && b != null && c != null ? [{ day, place, moves: [a, b, c] as [number, number, number] }] : [];
  });
}
/** Ranks from 1, ties sharing their mean rank. */
export function ranks(xs: readonly number[]): number[] {
  const order = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length).fill(0);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
    for (let k = i; k <= j; k++) out[order[k]![1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}
const mean = (xs: readonly number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
export const sd = (xs: readonly number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)); };
function corr(a: readonly number[], b: readonly number[]): number {
  const ma = mean(a), mb = mean(b);
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < a.length; i++) { const x = a[i]! - ma, y = b[i]! - mb; sab += x * y; saa += x * x; sbb += y * y; }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
}
/** R-squared of y on three inputs with a constant, adjusted for the three; from their correlations. */
export function adjustedR2(y: readonly number[], x: readonly [readonly number[], readonly number[], readonly number[]]): number {
  const m = x.map((a) => [...x.map((b) => corr(a, b)), corr(a, y)]);
  for (let i = 0; i < 3; i++) {
    let p = i;
    for (let k = i + 1; k < 3; k++) if (Math.abs(m[k]![i]!) > Math.abs(m[p]![i]!)) p = k;
    [m[i], m[p]] = [m[p]!, m[i]!];
    if (Math.abs(m[i]![i]!) < 1e-9) return 0;
    for (let k = 0; k < 3; k++) if (k !== i) { const f = m[k]![i]! / m[i]![i]!; for (let c = i; c < 4; c++) m[k]![c]! -= f * m[i]![c]!; }
  }
  const r2 = x.reduce((a, xs, i) => a + (m[i]![3]! / m[i]![i]!) * corr(xs, y), 0);
  return 1 - ((1 - r2) * (y.length - 1)) / (y.length - 4);
}
export function shareOf(ws: readonly Week[]): number {
  const col = (k: 0 | 1 | 2) => ranks(ws.map((w) => w.moves[k]));
  return Math.max(0, 100 * adjustedR2(ws.map((w) => w.place), [col(0), col(1), col(2)]));
}
/** The middle 95 in 100 of the share over draws of whole blocks: 26 weeks, or what a series read less often asks for. */
export function shareRange(ws: readonly Week[], block: number = COUNT.block): [number, number] {
  const rnd = mulberry32(COUNT.seed), out: number[] = [];
  for (let d = 0; d < COUNT.draws; d++) {
    const pick: Week[] = [];
    while (pick.length < ws.length) { const s = Math.floor(rnd() * Math.max(1, ws.length - block + 1)); pick.push(...ws.slice(s, s + block)); }
    out.push(shareOf(pick.slice(0, ws.length)));
  }
  out.sort((a, b) => a - b);
  return [out[Math.floor(0.025 * COUNT.draws)]!, out[Math.ceil(0.975 * COUNT.draws) - 1]!];
}
/** Separate unusual spells: an unusual week less than 28 days after the last one of the same side belongs to it. */
export function spells(ws: readonly Week[]): number {
  let n = 0;
  const last: Record<string, number> = {};
  for (const w of ws) {
    const s = stepOf(w.place), t = dayMs(w.day);
    if (s === "usual") continue;
    if (last[s] == null || t - last[s]! >= 28 * 86_400_000) n++;
    last[s] = t;
  }
  return n;
}
export type Counted = { market: string; kind: Kind; weeks: number; first: string; last: string; share: number | null; low: number | null; high: number | null; earlier: number | null; later: number | null; corr28: number | null; unusual: number; unusualAfterMove: number; spellsYear: number; moveSd: number };
export function countMarket(market: string, kind: Kind, ws: readonly Week[], { min = COUNT.minWeeks, block = COUNT.block }: { min?: number; block?: number } = {}): Counted {
  const enough = ws.length >= min, half = Math.floor(ws.length / 2), r = (x: number) => Math.round(x * 10) / 10;
  const odd = ws.filter((w) => stepOf(w.place) !== "usual"), way = kind === "fear" ? -1 : 1;
  const [low, high] = enough ? shareRange(ws, block) : [null, null];
  const years = ws.length ? (dayMs(ws.at(-1)!.day) - dayMs(ws[0]!.day)) / (365.25 * 86_400_000) : 0;
  return {
    market, kind, weeks: ws.length, first: ws[0]?.day ?? "", last: ws.at(-1)?.day ?? "",
    share: enough ? r(shareOf(ws)) : null, low: low == null ? null : r(low), high: high == null ? null : r(high),
    earlier: enough ? r(shareOf(ws.slice(0, half))) : null, later: enough ? r(shareOf(ws.slice(half))) : null,
    corr28: enough ? Math.round(100 * corr(ranks(ws.map((w) => w.place)), ranks(ws.map((w) => w.moves[0])))) / 100 : null,
    unusual: odd.length, unusualAfterMove: odd.filter((w) => Math.sign(w.moves[0]) === way * (stepOf(w.place) === "more" ? 1 : -1)).length,
    spellsYear: years > 0 ? r(spells(ws) / years) : 0, moveSd: ws.length > 1 ? r(100 * sd(ws.map((w) => w.moves[0]))) : 0,
  };
}
/** The entry's rule on a forward test of one kind of reading. */
export function yearsNeeded(rows: readonly Counted[]): { needed: number; aYear: number; years: number; open: boolean } {
  const sds = rows.map((x) => x.moveSd).sort((a, b) => a - b), k = sds.length >> 1;
  const s = sds.length % 2 ? sds[k]! : (sds[k - 1]! + sds[k]!) / 2;
  const needed = Math.ceil(((2.8 * s) / 2) ** 2), aYear = rows.reduce((a, x) => a + x.spellsYear, 0);
  return { needed, aYear: Math.round(aYear * 10) / 10, years: Math.round((needed / aYear) * 10) / 10, open: aYear >= needed };
}
