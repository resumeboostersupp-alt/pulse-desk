// kpm196: the second program for version 3's two ends, written from the words of the register entry and sharing nothing with range.ts,
// kpm156/newest.ts or outside-view.ts. One bet in, its low and high end out (null: no fresh chance). Pure.
import type { SourceB } from "../kpm156/newest-b.ts";

type Ends = { lo: number; hi: number };
/** In tenths of a per cent, whole numbers: what a market with a lowest and a highest price can mean. */
function market(p: number, least: number): Ends {
  const t = Math.round(p * 1e6), a = least * 1e6, b = 1e6 - a;
  if (t <= a) return { lo: 0, hi: least };
  if (t >= b) return { lo: 1 - least, hi: 1 };
  return { lo: p, hi: p };
}
function endsB(s: SourceB): Ends | null {
  if (s.is === "reference") return { lo: s.p, hi: s.p };
  if (s.is === "play") return market(s.p, 0.01);
  if (s.is === "exchange") return market(s.p, s.name === "polymarket" || s.p < 0.0099999 || s.p > 0.9900001 ? 0.001 : 0.01);
  const q = s.quotes[s.mine];
  if (!q || q.mid === null) return null;
  const mine = market(q.mid, 0.01);
  if (s.quotes.length === 1) return mine;
  const rest = s.quotes.filter((_, i) => i !== s.mine).map((x) => x.mid ?? x.last);
  if (rest.some((x) => x === null) || q.mid + (rest as number[]).reduce((a, x) => a + x, 0) < 0.85) return null;
  const all = (rest as number[]).map((x) => market(x, 0.01));
  const least = all.reduce((a, e) => a + e.lo, 0), most = all.reduce((a, e) => a + e.hi, 0);
  return { lo: mine.lo === 0 ? 0 : 1 / (1 + most / mine.lo), hi: 1 / (1 + least / mine.hi) };
}
const KIND = { exchange: 1, reference: 0.6, predictit: 0.7, play: 0.4 } as const;

export function endsJoinedB(priceAt: string | null, sources: readonly SourceB[], now: number): { lo: number; hi: number } | null {
  const best = new Map<string, { w: number; e: Ends }>();
  for (const s of sources) {
    const e = endsB(s), t = Date.parse(s.at ?? "");
    if (!e || !(Math.abs(t - Date.parse(priceAt ?? "")) <= 3_600_000)) continue;
    const h = Math.max(0, now - t) / 3_600_000, age = h <= 6 ? 1 : h <= 24 ? 0.75 : h <= 72 ? 0.4 : 0.15;
    const many = s.is === "play" && s.traders !== null ? Math.max(0.3, Math.min(1, Math.sqrt(s.traders / 100))) : 1;
    const w = Math.round((s.is === "reference" && s.passed ? 1 : KIND[s.is]) * age * many * 1000) / 1000, had = best.get(s.name);
    if (!had || w > had.w) best.set(s.name, { w, e });
  }
  const sum = [...best.values()].reduce((a, x) => a + x.w, 0);
  if (!(sum > 0)) return null;
  const join = (k: keyof Ends) => [...best.values()].reduce((a, x) => a + x.w * x.e[k], 0) / sum;
  return { lo: join("lo"), hi: join("hi") };
}
