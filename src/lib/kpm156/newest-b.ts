// kpm156: the second program for version 2's chance, written from the words of the register entry and sharing nothing with
// newest.ts or outside-view.ts. One outcome in, its chance out (null: no fresh chance). Used by the tests and by the
// count route, which says how many of the listed chances the two programs agree on. Pure.
export type SourceB =
  | { is: "exchange"; name: string; p: number; at: string | null }
  | { is: "reference"; name: string; p: number; at: string | null; passed: boolean }
  | { is: "play"; name: string; p: number; at: string | null; traders: number | null }
  | { is: "predictit"; name: string; at: string; mine: number; quotes: Array<{ mid: number | null; last: number | null }> };

export function chanceB(priceAt: string | null, sources: readonly SourceB[], now: number): { chance: number; sources: number; weight: number } | null {
  const t0 = priceAt ? new Date(priceAt).getTime() : NaN;
  const best: Record<string, [weight: number, chance: number]> = {};
  for (const s of sources) {
    let p: number;
    if (s.is === "predictit") {
      const q = s.quotes[s.mine];
      if (!q || q.mid === null) continue;
      if (s.quotes.length > 1) {
        let total = 0, holes = 0;
        for (const x of s.quotes) { const v = x.mid ?? x.last; if (v === null) holes += 1; else total += v; }
        if (holes > 0 || total < 0.85) continue;
        p = q.mid / total;
      } else p = q.mid;
    } else p = s.p;
    const t = s.at ? new Date(s.at).getTime() : NaN;
    if (!(Math.abs(t - t0) <= 3_600_000)) continue;
    const old = Math.max(0, now - t) / 3_600_000;
    let w = s.is === "exchange" ? 1 : s.is === "reference" ? (s.passed ? 1 : 0.6) : s.is === "predictit" ? 0.7 : 0.4;
    w *= old <= 6 ? 1 : old <= 24 ? 0.75 : old <= 72 ? 0.4 : 0.15;
    if (s.is === "play" && s.traders !== null) w *= Math.min(1, Math.max(0.3, Math.sqrt(Math.max(0, s.traders)) / 10));
    w = Math.round(w * 1000) / 1000;
    if (!best[s.name] || w > best[s.name][0]) best[s.name] = [w, p];
  }
  const all = Object.values(best);
  if (!all.length) return null;
  let top = 0, bottom = 0;
  for (const [w, p] of all) { top += w * p; bottom += w; }
  return bottom > 0 ? { chance: Math.round((top / bottom) * 1e4) / 1e4, sources: all.length, weight: Math.round(bottom * 1000) / 1000 } : null;
}
