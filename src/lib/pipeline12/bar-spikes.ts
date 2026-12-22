// pipeline12 (brief item 1): a stored close more than SPIKE times away from both of its neighbours, the same way (a
// one-session spike or dip that the next session undoes). MECPF's universe_bars close of 2026-12-17 (0.154 between
// closes near 0.005 to 0.007) is the case that set the bar. Pure; the store side is bar-spikes.server.ts.
export const SPIKE = 3;

export type Spike = { day: string; close: number; before: { day: string; close: number }; after: { day: string; close: number } | null; times: number };

const t = (a: number, b: number): number => Math.max(a / b, b / a);

/**
 * Interior bars more than SPIKE times above (or below) both neighbours. The newest bar has one neighbour only: it is
 * listed (after: null) when it is more than SPIKE times from the bar before, since nothing yet says whether it is undone.
 */
export function spikesOf(d: readonly string[], c: readonly number[]): Spike[] {
  const out: Spike[] = [];
  for (let i = 1; i < d.length; i++) {
    const x = c[i], a = c[i - 1];
    if (!(x > 0 && a > 0)) continue;
    if (i === d.length - 1) {
      // The bar after a spike is that spike's own undoing, not a second one.
      const aSpike = i >= 2 && c[i - 2] > 0 && t(a, c[i - 2]) > SPIKE;
      if (t(x, a) > SPIKE && !aSpike) out.push({ day: d[i], close: x, before: { day: d[i - 1], close: a }, after: null, times: round(t(x, a)) });
      continue;
    }
    const b = c[i + 1];
    if (!(b > 0)) continue;
    const up = x / a > SPIKE && x / b > SPIKE;
    const down = a / x > SPIKE && b / x > SPIKE;
    if (up || down) out.push({ day: d[i], close: x, before: { day: d[i - 1], close: a }, after: { day: d[i + 1], close: b }, times: round(Math.min(t(x, a), t(x, b))) });
  }
  return out;
}

const round = (x: number): number => Math.round(x * 10) / 10;

/**
 * What a second store says of the spike's own session: "bad bar" when its close of that day sits within SPIKE of both
 * neighbours (the spike is the Screener store's alone), "both" when it shows the spike too, "unchecked" when it holds
 * no close of that day.
 */
export function judgeSpike(s: Spike, other: number | null | undefined): "bad bar" | "both" | "unchecked" {
  if (!(other != null && other > 0)) return "unchecked";
  const nearBefore = t(other, s.before.close) <= SPIKE;
  const nearAfter = s.after == null || t(other, s.after.close) <= SPIKE;
  if (nearBefore && nearAfter) return "bad bar";
  return t(other, s.close) <= 1.5 ? "both" : "unchecked";
}

export type SpikeVerdict = "bad bar" | "another store shows it too" | "newest bar, not yet undone" | "no second store holds the day";
/** One spike's verdict from both other stores' closes of its day (formulas2: only "another store shows it too" is kept in the figures). */
export function spikeVerdict(s: Spike, other: { long?: number; ms?: number }): SpikeVerdict {
  const long = judgeSpike(s, other.long), ms = judgeSpike(s, other.ms);
  return long === "bad bar" || ms === "bad bar" ? "bad bar" : long === "both" || ms === "both" ? "another store shows it too" : s.after == null ? "newest bar, not yet undone" : "no second store holds the day";
}
