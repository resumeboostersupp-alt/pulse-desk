// The rankings behind the Weather and Politics leads (tabs upgrade 2026-12-07). Pure arithmetic on what the page
// already read, so it can be tested without a network: no figure here is a forecast, only a difference between two
// stated chances.
import type { FieldMatch } from "./odds.ts";

type Row = { label: string; crowd: number; ours: number | null; loose?: boolean };
type Day = { day: string; settled: boolean; rows: Row[] };
type City = { place: string; kind: "high" | "low"; today: string; days: Day[] };

export type WeatherGap = { place: string; kind: "high" | "low"; day: string; crowdLabel: string; crowdChance: number; oursLabel: string; oursChance: number; gapPts: number };

/**
 * For each station, its next open day (not all but decided, not before the station's own today): the crowd's
 * favourite range (a firm quote only), our likeliest range, and how far apart the two chances are on the crowd's range.
 * Stations where the two favour the same range are left out. Largest gap first, then by place.
 */
export function weatherDisagreements(cities: readonly City[]): WeatherGap[] {
  const out: WeatherGap[] = [];
  for (const c of cities) {
    const day = (c.days ?? []).find((d) => !d.settled && d.day >= c.today && d.rows.some((r) => r.ours != null));
    if (!day) continue;
    const firm = day.rows.filter((r) => !r.loose && Number.isFinite(r.crowd));
    const crowdTop = [...firm].sort((a, b) => b.crowd - a.crowd)[0];
    // tabs7: a loosely quoted range priced above every firm one means the crowd has no firm favourite here (2026-12-14:
    // a 5% range was named the crowd's favourite while "58° or above" stood at 72% on a wide quote).
    if (crowdTop && day.rows.some((r) => r.loose && Number.isFinite(r.crowd) && r.crowd > crowdTop.crowd)) continue;
    const oursTop = [...day.rows].filter((r) => r.ours != null).sort((a, b) => (b.ours as number) - (a.ours as number))[0];
    if (!crowdTop || !oursTop || crowdTop.label === oursTop.label || crowdTop.ours == null) continue;
    out.push({ place: c.place, kind: c.kind, day: day.day, crowdLabel: crowdTop.label, crowdChance: crowdTop.crowd, oursLabel: oursTop.label, oursChance: oursTop.ours as number, gapPts: Math.round(Math.abs(crowdTop.crowd - crowdTop.ours) * 100) });
  }
  return out.sort((a, b) => b.gapPts - a.gapPts || a.place.localeCompare(b.place));
}

/**
 * tabs7: the crowd's top range for the station line: the highest-priced range, firm or not, with `wide` when its bid and
 * ask are far apart (its figure is a rough middle). Never a 5% range named the favourite because the real top was loose.
 */
export function crowdFavourite(rows: readonly Row[]): { label: string; crowd: number; wide: boolean } | null {
  const top = rows.filter((r) => Number.isFinite(r.crowd)).sort((a, b) => b.crowd - a.crowd || Number(!!a.loose) - Number(!!b.loose))[0];
  return top ? { label: top.label, crowd: top.crowd, wide: !!top.loose } : null;
}

export type PairGap = { title: string; name: string; kalshi: number; poly: number; gapPts: number };

/** Every name priced on both exchanges, widest gap first (as shown, in whole points); names under 2% on both are left out. */
export function biggestGaps(matches: readonly FieldMatch[]): PairGap[] {
  const out: PairGap[] = [];
  for (const m of matches) {
    for (const s of m.shared) {
      if (!Number.isFinite(s.kalshi) || !Number.isFinite(s.poly) || Math.max(s.kalshi, s.poly) < 0.02) continue;
      out.push({ title: m.kalshi.title, name: s.name, kalshi: s.kalshi, poly: s.poly, gapPts: Math.abs(Math.round(s.kalshi * 100) - Math.round(s.poly * 100)) });
    }
  }
  return out.sort((a, b) => b.gapPts - a.gapPts || a.name.localeCompare(b.name));
}
