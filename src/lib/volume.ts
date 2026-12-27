// Heavy-volume days: a stock trades several times its usual number of shares
// and moves much more than usual. The question a visitor asks is whether the
// move will hold or fade. This file defines the day and its kinds; the scoring
// script and the nightly scan both read from it so they cannot drift apart.

export type VolBar = { c: number; h: number; l: number; v: number };

export type SpikeDay = {
  /** Today's shares traded against the average of the 20 sessions before. */
  volumeRatio: number;
  /** Today's return in units of the stock's usual daily move over those 20 sessions. */
  z: number;
  ret1: number;
  /** Where the close sits in the day's range: 0 at the low, 1 at the high. */
  closeAt: number;
};

/** Volume this many times the usual, and a move this many times the usual, make a spike. */
export const SPIKE_VOLUME = 3;
export const SPIKE_MOVE = 2;
/** Sessions ahead a spike is judged on. */
export const SPIKE_HORIZONS = [5, 20] as const;

/** What bar `i` looks like against the 20 sessions before it. null when history is short or a figure is missing. */
export function spikeAt(bars: VolBar[], i: number): SpikeDay | null {
  if (i < 21) return null;
  let volume = 0;
  let sum = 0;
  let sumSq = 0;
  for (let k = i - 20; k < i; k++) {
    if (!(bars[k].c > 0) || !(bars[k - 1].c > 0) || !(bars[k].v >= 0)) return null;
    volume += bars[k].v;
    const r = Math.log(bars[k].c / bars[k - 1].c);
    sum += r;
    sumSq += r * r;
  }
  const b = bars[i];
  const usual = volume / 20;
  const variance = sumSq / 20 - (sum / 20) ** 2;
  if (!(usual > 0) || !(variance > 0) || !(b.c > 0) || !(bars[i - 1].c > 0) || !(b.h >= b.l)) return null;
  return {
    volumeRatio: b.v / usual,
    z: Math.log(b.c / bars[i - 1].c) / Math.sqrt(variance),
    ret1: b.c / bars[i - 1].c - 1,
    closeAt: b.h > b.l ? (b.c - b.l) / (b.h - b.l) : 0.5,
  };
}

export type SpikeKind = {
  id: string;
  label: string;
  blurb: string;
  /** +1 for a kind defined by a rise, -1 for a fall, 0 when the day barely moved. */
  side: 1 | -1 | 0;
  is: (d: SpikeDay) => boolean;
};

const heavy = (d: SpikeDay) => d.volumeRatio >= SPIKE_VOLUME;
const up = (d: SpikeDay) => d.z >= SPIKE_MOVE;
const down = (d: SpikeDay) => d.z <= -SPIKE_MOVE;

export const SPIKE_KINDS: SpikeKind[] = [
  { id: "up", label: "Jump on heavy volume", blurb: "Rose at least twice its usual daily move on at least three times its usual volume.", side: 1, is: (d) => heavy(d) && up(d) },
  { id: "up-strong", label: "Jump that closed near the high", blurb: "The same, and it closed in the top quarter of the day's range: buyers were still there at the bell.", side: 1, is: (d) => heavy(d) && up(d) && d.closeAt >= 0.75 },
  { id: "up-faded", label: "Jump that faded by the close", blurb: "The same, but it closed in the lower half of the day's range: much of the jump was sold into.", side: 1, is: (d) => heavy(d) && up(d) && d.closeAt < 0.5 },
  { id: "up-quiet", label: "Jump on ordinary volume", blurb: "The same size of rise on less than one and a half times usual volume, for comparison.", side: 1, is: (d) => up(d) && d.volumeRatio < 1.5 },
  { id: "down", label: "Drop on heavy volume", blurb: "Fell at least twice its usual daily move on at least three times its usual volume.", side: -1, is: (d) => heavy(d) && down(d) },
  { id: "down-weak", label: "Drop that closed near the low", blurb: "The same, and it closed in the bottom quarter of the day's range: sellers were still there at the bell.", side: -1, is: (d) => heavy(d) && down(d) && d.closeAt <= 0.25 },
  { id: "down-recovered", label: "Drop that recovered by the close", blurb: "The same, but it closed in the upper half of the day's range: much of the drop was bought.", side: -1, is: (d) => heavy(d) && down(d) && d.closeAt > 0.5 },
  { id: "down-quiet", label: "Drop on ordinary volume", blurb: "The same size of fall on less than one and a half times usual volume, for comparison.", side: -1, is: (d) => down(d) && d.volumeRatio < 1.5 },
  { id: "churn", label: "Heavy volume, little movement", blurb: "At least three times usual volume while the price moved less than its usual daily amount.", side: 0, is: (d) => heavy(d) && Math.abs(d.z) < 1 },
];

export type SpikeStat = { n: number; mean: number; t: number; kept: number };
export type SpikeRow = {
  id: string;
  /** For each horizon: the average move after the day, less the same stocks' ordinary move, in each half of history. */
  horizons: Array<{ sessions: number; first: SpikeStat; second: SpikeStat; verdict: "carries on" | "gives back" | "no pattern" | "too few" }>;
};

/**
 * A spike "carries on" when the next move went the spike's way by two standard
 * errors in both halves, and "gives back" when it went against it by as much.
 * For a day with no direction, only a rise or fall afterwards is reported.
 */
export function spikeVerdict(side: number, first: SpikeStat, second: SpikeStat): SpikeRow["horizons"][number]["verdict"] {
  if (first.n < 50 || second.n < 50) return "too few";
  const way = side === 0 ? 1 : side;
  if (first.t * way >= 2 && second.t * way >= 2) return "carries on";
  if (first.t * way <= -2 && second.t * way <= -2) return "gives back";
  return "no pattern";
}

/** How many of the largest stocks the volume study (scripts/backtest-volume.mjs) scored. */
export const STUDY_SIZE = 400;

/** The market value of the STUDY_SIZE-th largest stock on a list: the smallest size the study's rates describe. null when the list is shorter. */
export function studyFloorOf(caps: number[]): number | null {
  const sorted = caps.filter((c) => Number.isFinite(c) && c > 0).sort((a, b) => b - a);
  return sorted.length >= STUDY_SIZE ? sorted[STUDY_SIZE - 1] : null;
}

/**
 * Which earlier spike list the "One session on" view shows. The kept "spikes-prev" copy is used when it holds rows from
 * an earlier session; otherwise the newest earlier session in the kept history that has rows. null when neither has one.
 * (The view was blank when "spikes-prev" held an empty list or was missing; owner 2026-12-27.)
 */
export function pickPreviousSpikeList(
  latestDay: string,
  prev: { day?: string; rows?: ReadonlyArray<{ symbol: string; kinds?: readonly string[] }> } | null | undefined,
  history: { days?: Record<string, ReadonlyArray<readonly [string, readonly string[]]>> } | null | undefined,
): { day: string; source: "prev" | "history"; symbols: string[] } | null {
  if (prev?.day && prev.day < latestDay && Array.isArray(prev.rows) && prev.rows.length > 0) {
    return { day: prev.day, source: "prev", symbols: prev.rows.map((r) => r.symbol) };
  }
  const days = Object.keys(history?.days ?? {}).filter((d) => d < latestDay && (history?.days?.[d]?.length ?? 0) > 0).sort();
  const day = days[days.length - 1];
  if (!day) return null;
  return { day, source: "history", symbols: (history?.days?.[day] ?? []).map(([s]) => s) };
}
