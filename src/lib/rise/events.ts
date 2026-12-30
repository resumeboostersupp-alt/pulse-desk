// rise2 item c (2026-12-30-rise2-events-at-rises-first-look): which stored events fell on the days around the start of a
// big rise, and on the same days for the like stocks. Question A only: an event "happened with" a rise. Pure.

/** Kinds that can be news of the company itself; the rest are routine papers. "results-calendar" is the kept Nasdaq calendar, a second source of results. */
export const NEWS = ["results", "results-calendar", "agreement", "agreement-ended", "deal-closed", "bankruptcy", "listing-notice", "chiefs", "other-news", "activist", "insider-buy", "small-deal", "financing"] as const;
export const ROUTINE = ["share-sale", "charter", "offering", "passive-stake", "insider-forms", "split", "halt"] as const;
export type Kind = (typeof NEWS)[number] | (typeof ROUTINE)[number];
/** The export's own words for a filing, in this study's. */
export const FROM_EXPORT: Readonly<Record<string, Kind>> = {
  earnings: "results", agreement: "agreement", "agreement-ended": "agreement-ended", "acquisition-done": "deal-closed", bankruptcy: "bankruptcy", "listing-notice": "listing-notice", "unregistered-sale": "share-sale", "exec-change": "chiefs", charter: "charter", "other-events": "other-news",
  offering: "offering", activist: "activist", "passive-stake": "passive-stake", "insider-buy": "insider-buy", "deal-strategic": "small-deal", "deal-financing": "financing", halt: "halt",
};
const news: ReadonlySet<string> = new Set(NEWS);

/** Sessions with three or more insider forms in the ten ending there, the first of each run. */
export function insiderRuns(forms: readonly number[]): number[] {
  const s = [...forms].sort((a, b) => a - b), out: number[] = [];
  for (let i = 2; i < s.length; i++) if (s[i] - s[i - 2] < 10 && (!out.length || s[i] - out[out.length - 1] >= 10)) out.push(s[i]);
  return out;
}

export type Spots = { peak: number; low: number; days: number[] };
/** The days a rise from a to t is looked at on. `g` gives the stock's one-day gain over SPY, `c` its closes. */
export function spots(c: Float64Array, spy: ArrayLike<number>, a: number, t: number): Spots {
  if (t - a === 1) return { peak: t, low: a, days: [a, t] };
  let peak = t, best = Number.NEGATIVE_INFINITY, low = a, prev = a;
  for (let i = a; i <= t; i++) {
    if (!(c[i] > 0)) continue;
    if (c[i] < c[low]) low = i;
    if (i > a) { const x = Math.log(c[i] / c[prev]) - Math.log(spy[i] / spy[prev]); if (x > best) { best = x; peak = i; } prev = i; }
  }
  const days = new Set([peak - 1, peak]);
  for (let i = low - 1; i <= low + 5; i++) days.add(i);
  return { peak, low, days: [...days].filter((x) => x >= 0).sort((p, q) => p - q) };
}

export type Had = "with news" | "only routine papers" | "no event found";
export const kindsOn = (events: ReadonlyMap<Kind, readonly number[]> | undefined, days: readonly number[]): Kind[] => {
  if (!events) return [];
  const d = new Set(days);
  return [...events].filter(([, s]) => s.some((x) => d.has(x))).map(([k]) => k);
};
export const had = (kinds: readonly Kind[]): Had => (kinds.some((k) => news.has(k)) ? "with news" : kinds.length ? "only routine papers" : "no event found");

/** Part of the log gain over SPY from a to t made on the sessions of news and the one after each. */
export function gainOnNews(c: Float64Array, spy: ArrayLike<number>, a: number, t: number, events: ReadonlyMap<Kind, readonly number[]> | undefined): { on: number; all: number; sessions: number } {
  const days = new Set<number>();
  if (events) for (const [k, s] of events) if (news.has(k)) for (const x of s) { days.add(x); days.add(x + 1); }
  let on = 0, all = 0, sessions = 0, prev = a;
  for (let i = a + 1; i <= t; i++) {
    if (!(c[i] > 0)) continue;
    const x = Math.log(c[i] / c[prev]) - Math.log(spy[i] / spy[prev]);
    all += x;
    if (days.has(i)) { on += x; sessions++; }
    prev = i;
  }
  return { on, all, sessions };
}

/** Range of a difference of shares: whole months drawn again. Each case: its month, 0 or 1, and its like stocks' mean. */
export function monthRange(cases: ReadonlyArray<{ month: string; x: number; y: number }>, times = 2000, seed = 20261230): { x: number; y: number; diff: number; from: number; to: number } {
  const m = new Map<string, [number, number, number]>();
  for (const c of cases) { const z = m.get(c.month) ?? [0, 0, 0]; z[0]++; z[1] += c.x; z[2] += c.y; m.set(c.month, z); }
  const g = [...m.values()], sum = (a: Array<[number, number, number]>) => a.reduce((p, z) => [p[0] + z[0], p[1] + z[1], p[2] + z[2]], [0, 0, 0]), [n, x, y] = sum(g), out: number[] = [];
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let r = Math.imul(s ^ (s >>> 15), 1 | s); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  for (let k = 0; k < times; k++) { const [a, b, c] = sum(g.map(() => g[Math.floor(rnd() * g.length)])); out.push((b - c) / a); }
  out.sort((p, q) => p - q);
  return { x: x / n, y: y / n, diff: (x - y) / n, from: out[Math.floor(times * 0.025)], to: out[Math.floor(times * 0.975)] };
}
