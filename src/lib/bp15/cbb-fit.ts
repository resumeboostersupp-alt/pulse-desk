// algo13 (register 2026-12-28-algo13-college-elo-curve-fit-history): the home edge H and scale S that turn two Elo ratings
// into a chance, fitted once on games of 2025-26 before February and checked on the later ones against 65 and 400. Pure.
// A choice between two fixed pairs, not an edge: no price, no new day, nothing shown.
import { clustered } from "../bp2/scoreboard.ts";
import { easternDay } from "../sports-slate.ts";
import { ELO_SCALE, HOME_ELO } from "./cbb.ts";
import { agree, type Agree, type DryCopy, type KeptGame } from "./cbb-dry.ts";

export const fitParams = {
  registerId: "2026-12-28-algo13-college-elo-curve-fit-history",
  /** Two calls in all, once ever: each asks for tip-offs in [from, to). */
  calls: [["2025-11-01T00:00:00Z", "2026-01-08T00:00:00Z"], ["2026-01-08T00:00:00Z", "2026-04-15T00:00:00Z"]],
  checkFrom: "2026-02-01T00:00:00Z",
  minFit: 1500, minCheck: 800, home: [0, 250], scale: [100, 1500],
  /** The Elo before a game must be the live chance's own quantity: this share within one point, on at least so many sides. */
  sameShare: 0.95, sameSides: 20,
} as const;

export type Curve = { home: number; scale: number };
export const USUAL: Curve = { home: HOME_ELO, scale: ELO_SCALE };
export const curveChance = (c: Curve, gap: number, neutral: boolean): number => 1 / (1 + 10 ** (-(gap + (neutral ? 0 : c.home)) / c.scale));

const within = (a: Agree, sides: number) => a.compared >= sides && (a.same + a.withinOne) / a.compared >= fitParams.sameShare;

/** Before any call: was the Elo a dry read held for a coming game still there once it was over? A game counts by its newest copy from before it. */
export function filledAndStays(copies: readonly DryCopy[]): Agree & { emptyBefore: number; ok: boolean } {
  const reads = copies.filter((c) => c.list != null).sort((a, b) => a.at.localeCompare(b.at));
  const last = reads.at(-1);
  const pairs = (last?.list ?? []).filter((g) => g.stage === "finished").flatMap((g) => {
    const was = reads.slice(0, -1).reverse().flatMap((c) => c.list!.filter((o) => o.id === g.id && o.stage === "ahead"))[0];
    return was ? [[was.home.before, g.home.before], [was.away.before, g.away.before]] as const : [];
  });
  const both = pairs.flatMap(([a, b]) => (a != null && b != null ? [[a, b] as const] : []));
  const emptyBefore = pairs.filter(([a, b]) => a == null && b != null).length;
  const a = agree(both);
  // A side that was empty before the game counts against it: such an Elo could not have been an input.
  return { ...a, emptyBefore, ok: a.compared >= fitParams.sameSides && (a.same + a.withinOne) / (a.compared + emptyBefore) >= fitParams.sameShare };
}

export type FitGame = { start: number; gap: number; neutral: boolean; y: 0 | 1 };
export type LeftOut = "notFinal" | "noScore" | "noElo" | "notDivisionI" | "twice" | "outsideTheSeason";

/** `scores` holds the two scores by game id, read beside the kept games. Left out by the first reason that applies. */
export function fitGames(list: readonly KeptGame[], scores: ReadonlyMap<string, readonly [home: number | null, away: number | null]>, schools: ReadonlySet<string>): { games: FitGame[]; left: Record<LeftOut, number> } {
  const left: Record<LeftOut, number> = { notFinal: 0, noScore: 0, noElo: 0, notDivisionI: 0, twice: 0, outsideTheSeason: 0 };
  const seen = new Set<string>();
  const games = list.flatMap((g): FitGame[] => {
    const no = (why: LeftOut) => { left[why] += 1; return []; };
    if (g.stage !== "finished") return no("notFinal");
    const [h, a] = scores.get(g.id) ?? [null, null];
    if (h == null || a == null || h === a) return no("noScore");
    if (g.home.before == null || g.away.before == null) return no("noElo");
    if (g.home.id == null || g.away.id == null || !schools.has(g.home.id) || !schools.has(g.away.id)) return no("notDivisionI");
    if (seen.has(g.id)) return no("twice");
    if (g.start < Date.parse(fitParams.calls[0][0]) || g.start >= Date.parse(fitParams.calls[1][1])) return no("outsideTheSeason");
    seen.add(g.id);
    return [{ start: g.start, gap: g.home.before - g.away.before, neutral: g.neutral, y: h > a ? 1 : 0 }];
  });
  return { games, left };
}

/** Does each team's Elo before a game follow from the Elo after its game before? */
export function chainAgrees(list: readonly KeptGame[]): Agree {
  const byTeam = new Map<string, Array<{ start: number; before: number | null; after: number | null }>>();
  const once = new Map(list.filter((g) => g.stage === "finished").map((g) => [g.id, g]));
  for (const g of once.values()) for (const s of [g.home, g.away]) if (s.id != null) byTeam.set(s.id, [...(byTeam.get(s.id) ?? []), { start: g.start, before: s.before, after: s.after }]);
  return agree([...byTeam.values()].flatMap((xs) => {
    xs.sort((a, b) => a.start - b.start);
    return xs.slice(1).flatMap((x, i) => { const p = xs[i].after; return p != null && x.before != null ? [[p, x.before] as const] : []; });
  }));
}

/** Maximum likelihood by Newton's method on a = ln10/S and b = H ln10/S (no constant). Null when the games do not settle both. */
export function fitCurve(games: readonly FitGame[]): Curve | null {
  // Gaps in hundreds of points, so the two slopes are of one size.
  let [a, b] = [0, 0];
  for (let step = 0; step < 100; step++) {
    let [ga, gb, haa, hab, hbb] = [0, 0, 0, 0, 0];
    for (const g of games) {
      const [x, h] = [g.gap / 100, g.neutral ? 0 : 1];
      const p = 1 / (1 + Math.exp(-(a * x + b * h)));
      const [r, w] = [g.y - p, p * (1 - p)];
      ga += r * x; gb += r * h; haa += w * x * x; hab += w * x * h; hbb += w * h * h;
    }
    const det = haa * hbb - hab * hab;
    if (!(det > 1e-9)) return null;
    const [da, db] = [(hbb * ga - hab * gb) / det, (haa * gb - hab * ga) / det];
    a += da; b += db;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (Math.abs(da) + Math.abs(db) < 1e-10) return a > 0 ? { home: Math.round((100 * b) / a), scale: Math.round((100 * Math.LN10) / a) } : null;
  }
  return null;
}

const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const r5 = (x: number | null): number | null => (x == null ? null : Math.round(x * 1e5) / 1e5);
type Said = (g: FitGame) => number;
const brier = (gs: readonly FitGame[], said: Said) => r5(mean(gs.map((g) => (said(g) - g.y) ** 2)));
const logLoss = (gs: readonly FitGame[], said: Said) => r5(mean(gs.map((g) => -Math.log(Math.max(1e-12, g.y ? said(g) : 1 - said(g))))));
const bands = (gs: readonly FitGame[], said: Said) => Array.from({ length: 10 }, (_, i) => gs.filter((g) => Math.min(9, Math.floor(said(g) * 10)) === i)).map((xs, i) => ({ from: i / 10, games: xs.length, said: r5(mean(xs.map(said))), won: r5(mean(xs.map((g) => g.y))) }));

/** The registered decision and what is printed beside it. */
export function judgeFit(games: readonly FitGame[], chain: Agree) {
  const cut = Date.parse(fitParams.checkFrom);
  const [early, late] = [games.filter((g) => g.start < cut), games.filter((g) => g.start >= cut)];
  const fitted = fitCurve(early);
  const by = (c: Curve): Said => (g) => curveChance(c, g.gap, g.neutral);
  const homeRate = mean(early.filter((g) => !g.neutral).map((g) => g.y)) ?? 0.5;
  const flat: Said = (g) => (g.neutral ? 0.5 : homeRate);
  const scores = (gs: readonly FitGame[], said: Said) => ({ brier: brier(gs, said), logLoss: logLoss(gs, said) });
  const usual = scores(late, by(USUAL));
  const mine = fitted ? scores(late, by(fitted)) : null;
  const byDay = new Map<string, number[]>();
  if (fitted) for (const g of late) { const d = easternDay(g.start); byDay.set(d, [...(byDay.get(d) ?? []), (by(USUAL)(g) - g.y) ** 2 - (by(fitted)(g) - g.y) ** 2]); }
  const t = byDay.size > 2 ? clustered(byDay)?.t ?? null : null;
  const inside = (x: number, [lo, hi]: readonly [number, number]) => x >= lo && x <= hi;
  const bars = {
    lowerBrierOnTheCheckPart: mine?.brier != null && usual.brier != null && mine.brier < usual.brier,
    enoughGames: early.length >= fitParams.minFit && late.length >= fitParams.minCheck,
    numbersInRange: fitted != null && inside(fitted.home, fitParams.home) && inside(fitted.scale, fitParams.scale),
    eloFollowsTheGameBefore: within(chain, 1),
  };
  const useFitted = Object.values(bars).every(Boolean);
  const floors = (gs: readonly FitGame[]) => ({ games: gs.length, neutral: gs.filter((g) => g.neutral).length });
  return {
    use: useFitted && fitted ? fitted : USUAL, useFitted, fitted, bars, chain,
    parts: { fit: floors(early), check: floors(late) },
    check: { fitted: mine, usual, flatHomeRate: scores(late, flat), gainOverUsual: mine?.brier != null && usual.brier != null ? r5(usual.brier - mine.brier) : null, t: t == null ? null : Math.round(t * 100) / 100, gameDays: byDay.size, bandsFitted: fitted ? bands(late, by(fitted)) : null, bandsUsual: bands(late, by(USUAL)) },
    fitPart: { fitted: fitted ? scores(early, by(fitted)) : null, usual: scores(early, by(USUAL)) },
  };
}

/** The UTC days of [from, to) with no game among the starts: where an answer was cut, it shows. */
export function daysWithout(starts: readonly number[], from: string, to: string): string[] {
  const has = new Set(starts.map((s) => new Date(s).toISOString().slice(0, 10)));
  const out: string[] = [];
  for (let d = Date.parse(from); d < Date.parse(to); d += 86_400_000) { const day = new Date(d).toISOString().slice(0, 10); if (!has.has(day)) out.push(day); }
  return out;
}
