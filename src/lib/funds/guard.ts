// fund2b (2027-01-02-fund2b-changes-read-right, "refuse"): looks at the finished lists once more and says why they must not be
// stored. The lists of 2027-01-01 passed two programs that agreed and were still wrong: this looks at what came out, not at how,
// and shares no rule with basis.ts or the second program. An empty answer is the only good one. Pure.
import type { Blob, Changes, ListName } from "./changes.ts";
import type { Quarter } from "./moves.ts";

export const REFUSE = { half: 0.5, against: 1.2, unchanged: 0.05, least: 10, price: 1.5, unclearValue: 0.01, unfit: 0.02 } as const;
const mid = (l: number[]): number => { const s = l.sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** a, b: the quarters as they came, before any split was taken out. blob: what would be stored. A stock fewer than `least` managers opened is too thin for the third look. */
export function refusals(a: Quarter | null, b: Quarter, c: Changes, blob: Pick<Blob, "lists" | "unfit">): string[] {
  const out: string[] = [], share = (n: number, q: Quarter) => n / Math.max(1, n + q.funds.size);
  for (const [q, n, when] of [[b, blob.unfit.now.length, "newest"], [a, blob.unfit.before.length, "earlier"]] as const) if (q && share(n, q) > REFUSE.unfit) out.push(`${n} first reports of the ${when} quarter are not fit, over 2 in 100`);
  if (!a) return out;
  const rows = (...k: ListName[]) => new Set([blob.lists.stocks, blob.lists.funds].flatMap((g) => k.flatMap((x) => (g[x] ?? []).map((r) => r.s)))), told = (s: number) => c.moves.length > 0 && !c.basis.unclear.has(s);
  // 1. one manager makes the row: added up anew from the changes, not taken from the lines
  const money = rows("mostBought", "mostSold"), sum = new Map<number, { net: number; up: number; down: number }>();
  for (const m of c.moves) if (money.has(m.s) && m.money != null && m.told !== "same" && m.told !== "not told") { const x = sum.get(m.s) ?? { net: 0, up: 0, down: 0 }; x.net += m.money; x.up = Math.max(x.up, m.money); x.down = Math.min(x.down, m.money); sum.set(m.s, x); }
  const alone = [...sum.values()].filter((x) => (x.net > 0 ? x.up : -x.down) >= REFUSE.half * Math.abs(x.net)).length;
  if (alone) out.push(`${alone} rows of the money lists rest on one manager`);
  // 2. shares and price moved against each other as in a split, and none was taken out
  const shown = rows("mostBought", "mostSold", "newPositions", "closedPositions"), ratio = new Map<number, number[]>();
  for (const [f, book] of a.funds) { const now = b.funds.get(f); if (now) for (const [s, p] of book) { const q = now.get(s); if (shown.has(s) && q && !p.odd && !q.odd) { const l = ratio.get(s); if (l) l.push(q.sh / p.sh); else ratio.set(s, [q.sh / p.sh]); } } }
  let missed = 0;
  for (const [s, l] of ratio) {
    const p = a.ref.get(s), q = b.ref.get(s);
    if (l.length < REFUSE.least || p == null || q == null || c.basis.factor.has(s) || !told(s)) continue;
    const still = l.filter((r) => Math.abs(r - 1) < 0.001).length / l.length, m = mid(l), fell = p / q;
    if (still < REFUSE.unchanged && ((m >= REFUSE.against && fell >= REFUSE.against) || (m <= 1 / REFUSE.against && fell <= 1 / REFUSE.against))) missed++;
  }
  if (missed) out.push(`${missed} stocks in the lists look split and no split was taken out`);
  // 3. those who opened one stock closed one and the same other at about the same worth: a new number, not a purchase
  const opened = rows("newPositions"), closedBy = new Map<string, number[]>(), closers = new Map<number, number>(), openers = new Map<number, string[]>();
  for (const m of c.moves) {
    if (m.told === "closed") { const l = closedBy.get(m.fund); if (l) l.push(m.s); else closedBy.set(m.fund, [m.s]); closers.set(m.s, (closers.get(m.s) ?? 0) + 1); }
    if (m.told === "new" && opened.has(m.s)) { const l = openers.get(m.s); if (l) l.push(m.fund); else openers.set(m.s, [m.fund]); }
  }
  let swapped = 0;
  for (const [t, who] of openers) {
    if (who.length < REFUSE.least) continue;
    const also = new Map<number, string[]>();
    for (const f of who) for (const s of closedBy.get(f) ?? []) { const l = also.get(s); if (l) l.push(f); else also.set(s, [f]); }
    for (const [s, l] of also) {
      const p = a.ref.get(s), q = b.ref.get(t);
      if (l.length < REFUSE.half * who.length || l.length < REFUSE.half * closers.get(s)! || p == null || q == null) continue;
      const worth = (q / p) * mid(l.map((f) => c.b.funds.get(f)!.get(t)!.sh / c.a!.funds.get(f)!.get(s)!.sh));
      if (worth >= 1 / REFUSE.price && worth <= REFUSE.price) { swapped++; break; }
    }
  }
  if (swapped) out.push(`${swapped} new positions look like another stock under a new number`);
  // 4. too much left unsettled
  for (const [q, when] of [[a, "earlier"], [b, "newest"]] as const) {
    let all = 0, part = 0;
    for (const book of q.funds.values()) for (const [s, p] of book) { const r = q.ref.get(s); if (r != null && !p.odd) { all += r * p.sh; if (c.basis.unclear.has(s)) part += r * p.sh; } }
    if (part > REFUSE.unclearValue * all) out.push(`stocks left unclear hold ${((100 * part) / all).toFixed(1)}% of the ${when} quarter's value, over 1%`);
  }
  return out;
}
