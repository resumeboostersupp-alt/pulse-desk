// The two picks shown on each card of the Economy page: what the crowd's prices favour, and what this site would
// pick. The site's pick comes only from a named outside source that states a chance for the card's own outcomes
// (a central-bank nowcast, rate futures). Where no such source speaks, the site's pick IS the crowd's: no rule
// tested here has beaten the price on economic releases, and saying so is more honest than inventing a number.
// Pure arithmetic, kept apart from the fetching so it can be tested.
import { impliedMiddle } from "./odds.ts";

export type PickOutcome = { label: string; crowd: number; ticker: string; /** For a ladder of "above X" contracts. */ strike: number | null };
export type PickRead = { id: string; source: string; url: string; chance?: number; chanceFor?: string };

export type CrowdPick =
  | { kind: "middle"; value: number }
  | { kind: "favorite"; label: string; chance: number };

export type OurPick = {
  /** "source" when an outside source states chances for this card; "crowd" when none does and the pick is the price's. */
  basis: "source" | "crowd";
  kind: "middle" | "favorite";
  value: number | null;
  label: string | null;
  chance: number | null;
  source: string | null;
  url: string | null;
  /** True when the site's pick is the same outcome (or, for a ladder, the same side of every listed rung) as the crowd's. */
  agrees: boolean;
  /** For a ladder: the rung where the source and the crowd sit on opposite sides of even money, widest gap first. */
  split: { label: string; crowd: number; ours: number } | null;
  /** True when a source speaks on some lines but too few to name its own pick, so the pick shown is the crowd's. */
  partial: boolean;
  /** The source's chance for each outcome it speaks on, by ticker. */
  byTicker: Record<string, number>;
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function crowdPick(ladder: boolean, outcomes: PickOutcome[]): CrowdPick | null {
  if (!outcomes.length) return null;
  if (ladder) {
    const middle = impliedMiddle(outcomes.filter((o) => o.strike != null).map((o) => ({ strike: o.strike as number, p: o.crowd })));
    return middle == null ? null : { kind: "middle", value: middle };
  }
  const top = [...outcomes].sort((a, b) => b.crowd - a.crowd)[0];
  return { kind: "favorite", label: top.label, chance: top.crowd };
}

/** The outside source that speaks on the most of this card's outcomes, with its chance for each. */
function bestSource(outcomes: PickOutcome[], reads: PickRead[]): { read: PickRead; byTicker: Record<string, number> } | null {
  const bySource = new Map<string, { read: PickRead; byTicker: Record<string, number> }>();
  for (const r of reads) {
    if (typeof r.chance !== "number" || !(r.chance >= 0 && r.chance <= 1) || !r.chanceFor) continue;
    const hit = outcomes.find((o) => same(o.label, r.chanceFor as string));
    if (!hit) continue;
    const entry = bySource.get(r.id) ?? { read: r, byTicker: {} };
    if (!(hit.ticker in entry.byTicker)) entry.byTicker[hit.ticker] = r.chance;
    bySource.set(r.id, entry);
  }
  let best: { read: PickRead; byTicker: Record<string, number> } | null = null;
  for (const e of bySource.values()) if (!best || Object.keys(e.byTicker).length > Object.keys(best.byTicker).length) best = e;
  return best;
}

export function ourPick(ladder: boolean, outcomes: PickOutcome[], reads: PickRead[]): OurPick | null {
  const crowd = crowdPick(ladder, outcomes);
  if (!crowd) return null;
  const asCrowd: OurPick = {
    basis: "crowd",
    kind: crowd.kind,
    value: crowd.kind === "middle" ? crowd.value : null,
    label: crowd.kind === "favorite" ? crowd.label : null,
    chance: crowd.kind === "favorite" ? crowd.chance : null,
    source: null,
    url: null,
    agrees: true,
    split: null,
    partial: false,
    byTicker: {},
  };
  const best = bestSource(outcomes, reads);
  if (!best) return asCrowd;
  const { read, byTicker } = best;
  const spoken = outcomes.filter((o) => o.ticker in byTicker).map((o) => ({ ...o, ours: byTicker[o.ticker] }));
  const base = { basis: "source" as const, source: read.source, url: read.url, byTicker, partial: false };
  if (ladder) {
    const middle = impliedMiddle(spoken.filter((o) => o.strike != null).map((o) => ({ strike: o.strike as number, p: o.ours })));
    const splits = spoken.filter((o) => o.crowd >= 0.5 !== o.ours >= 0.5).sort((a, b) => Math.abs(b.ours - b.crowd) - Math.abs(a.ours - a.crowd));
    const split = splits[0] ? { label: splits[0].label, crowd: splits[0].crowd, ours: splits[0].ours } : null;
    // A source that speaks on rungs all on one side of even money gives no middle; it still says which side of each.
    if (middle == null && !split) return { ...asCrowd, ...base, partial: true };
    return { ...base, kind: "middle", value: middle, label: null, chance: null, agrees: !split, split };
  }
  const top = [...spoken].sort((a, b) => b.ours - a.ours)[0];
  const crowdLabel = crowd.kind === "favorite" ? crowd.label : "";
  const coversFavorite = spoken.some((o) => same(o.label, crowdLabel));
  // The source names a different outcome only when it has also weighed the crowd's favourite, or gives its own
  // choice better than even money: a chance for one long shot alone does not make that long shot the pick.
  if (!same(top.label, crowdLabel) && !coversFavorite && top.ours < 0.5) return { ...asCrowd, ...base, partial: true };
  return { ...base, kind: "favorite", value: null, label: top.label, chance: top.ours, agrees: same(top.label, crowdLabel), split: null };
}
