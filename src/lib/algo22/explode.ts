// algo22: the arithmetic of 2026-12-13-catalysts4-explode-next-forward. Which reports are read is register entry
// 2026-12-29-algo22-explode-next-rows: the shortest run in grade order with 400 graded reports and 80 of the top fifth.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { rd, type OnceCell } from "../algo11/cells.ts";
import { studentUpper } from "../algo1/scan.ts";

export const explodeRule = { needs: 400, top: 80, fewest: 200, endsOn: "2027-09-30", big: 0.25, mid: 0.1, times: 1.5, p: 0.05 } as const;
/** `ownTop`: in the top fifth of the same day's list by the stock's own past moves alone. */
export type Report = { subject: string; slot: string; gradedAt: number; day: string; reportDate: string; move: number; rank: number; listSize: number; topFifth: boolean; ownTop: boolean; bucket: string; lit: readonly string[] };

/** The first ceil(n / 5) of one day's list by OWN, highest first, equal values by symbol, as the list orders equal scores. */
export function ownTopFifth(list: ReadonlyArray<{ subject: string; own: number }>): Set<string> {
  return new Set([...list].sort((a, b) => b.own - a.own || a.subject.localeCompare(b.subject)).slice(0, Math.ceil(list.length / 5)).map((r) => r.subject));
}
/** The shortest run from the start that meets both counts, or null when none does. */
export function enoughAt(tops: readonly boolean[]): number | null {
  let top = 0;
  for (let i = 0; i < tops.length; i++) { if (tops[i]) top++; if (i + 1 >= explodeRule.needs && top >= explodeRule.top) return i + 1; }
  return null;
}
const share = (xs: readonly Report[], bar: number = explodeRule.big) => (xs.length ? xs.filter((x) => x.move >= bar).length / xs.length : null);
export function explodeRead(all: readonly Report[]) {
  const top = all.filter((r) => r.topFifth), rest = all.filter((r) => !r.topFifth), own = all.filter((r) => r.ownTop);
  const a = share(top), b = share(rest), pool = share(all), se = pool != null && top.length && rest.length ? Math.sqrt(pool * (1 - pool) * (1 / top.length + 1 / rest.length)) : 0;
  const z = a != null && b != null && se > 0 ? (a - b) / se : null, p = z == null ? null : studentUpper(z, 1e6);
  const dates = all.map((r) => r.reportDate).sort(), n = dates.length;
  // The median report date: with an even count the lower middle one, so "at or before it" holds at least half.
  const med = n ? dates[(n - 1) >> 1] : "";
  const halves = [all.filter((r) => r.reportDate <= med), all.filter((r) => r.reportDate > med)].map((h) => { const x = share(h.filter((r) => r.topFifth)), y = share(h.filter((r) => !r.topFifth)); return x == null || y == null ? null : x - y; });
  const ownShare = share(own);
  const passes = a != null && b != null && a >= explodeRule.times * b && p != null && p < explodeRule.p && halves.every((h) => h != null && h > 0) && ownShare != null && a >= ownShare;
  return { top: top.length, rest: rest.length, ownTop: own.length, shareTop: a, shareRest: b, shareOwnTop: ownShare, z, p, halves, word: all.length < explodeRule.fewest ? "TOO FEW TO TELL" : passes ? "PASSES" : "DID NOT PASS" };
}
export function explodeCell(all: readonly Report[]): OnceCell {
  const r = explodeRead(all);
  return {
    rows: all.length, dueDays: new Set(all.map((x) => x.reportDate)).size, meanD: rd(r.shareTop != null && r.shareRest != null ? r.shareTop - r.shareRest : null, 6), t: null, z: rd(r.z, 4), halves: r.halves.map((h) => rd(h, 6)), p: r.p,
    enough: all.length >= explodeRule.fewest, barsOk: r.word === "PASSES", own: { verdict: r.word },
  };
}
export function explodeAlso(all: readonly Report[]) {
  const line = (xs: readonly Report[]) => ({ reports: xs.length, moved25: rd(share(xs), 4), moved10: rd(share(xs, explodeRule.mid), 4) });
  const fifth = (r: Report) => { for (let k = 1; k < 5; k++) if (r.rank <= Math.ceil((k * r.listSize) / 5)) return k; return 5; };
  return {
    byFifth: Object.fromEntries([1, 2, 3, 4, 5].map((k) => [k, line(all.filter((r) => fifth(r) === k))])), topFifthByOwnMovesAlone: line(all.filter((r) => r.ownTop)),
    // Short interest and quiet trading are on or off, so they have no top fifth: the reports where each was on are shown instead.
    whereOn: Object.fromEntries([...new Set(all.flatMap((r) => r.lit))].sort().map((k) => [k, line(all.filter((r) => r.lit.includes(k)))])),
    byPrice: Object.fromEntries([...new Set(all.map((r) => r.bucket))].sort().map((k) => [k, line(all.filter((r) => r.bucket === k))])),
    note: "the short interest and quiet trading parts of the score had no history test",
  };
}
