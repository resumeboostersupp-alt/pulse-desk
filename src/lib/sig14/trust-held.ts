// sig14 (G2): which names of a Best buys record written BEFORE the trust-band rule (register
// 2026-12-25-sig13-blank-check-trust-band) the rule would mark: a blank-check name (sig12's name rule, on the listing's
// stored name) AND the close the record itself holds for the session from $9.50 to $12.50. Those records are graded as
// written, so the names stay in the grade; this only says which. Pure.
import { blankCheckName, inTrustBand } from "../sig12/hand.ts";

export type HeldName = [symbol: string, name: string, close: number];
export type TrustHeld = { top: HeldName[]; pool: HeldName[]; inBandNotNamed: number; noName: string[] };

/** `top` rows [symbol, tier, score, close, ...] and `pool` rows [symbol, close] as written; `names` the stored listing names. */
export function trustHeld(detail: { top?: ReadonlyArray<readonly unknown[]>; pool?: ReadonlyArray<readonly unknown[]> }, names: ReadonlyMap<string, string>): TrustHeld {
  const out: TrustHeld = { top: [], pool: [], inBandNotNamed: 0, noName: [] };
  const seen = new Set<string>();
  const look = (s: string, c: unknown, into: HeldName[]) => {
    const close = typeof c === "number" ? c : Number(c);
    if (!inTrustBand(close)) return;
    const name = names.get(s);
    if (name == null) {
      if (!seen.has(s)) out.noName.push(s);
    } else if (blankCheckName(name)) into.push([s, name, close]);
    else if (!seen.has(s)) out.inBandNotNamed++;
    seen.add(s);
  };
  for (const t of detail.top ?? []) look(String(t[0]), t[3], out.top);
  for (const p of detail.pool ?? []) look(String(p[0]), p[1], out.pool);
  out.noName.sort();
  return out;
}
