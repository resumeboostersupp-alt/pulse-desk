// Who is likely to be the best running back, wide receiver and tight end in a
// game. Pure arithmetic over box scores: the build script scores every variant
// week by week on games it had not yet seen, and the live page uses the same
// functions, so a projection means the same thing in both places.

export type Pos = "RB" | "WR" | "TE";
export const POSITIONS: Pos[] = ["RB", "WR", "TE"];

export type Line = {
  pid: string;
  name: string;
  team: string;
  /** rush attempts, rush yards, rush TDs, targets, catches, receiving yards, receiving TDs */
  ra: number;
  ry: number;
  rtd: number;
  tgt: number;
  rec: number;
  recy: number;
  rectd: number;
};

export type GameRec = {
  id: string;
  week: number;
  home: string;
  away: string;
  homePts: number;
  awayPts: number;
  /** Closing over/under and the home team's spread (negative when favored). null when no line was recorded. */
  total: number | null;
  homeSpread: number | null;
  indoor: boolean;
  lines: Line[];
};

/** One number for a skill player's day: a tenth of a point per yard, six per touchdown, half per catch. */
export const points = (l: Line) => (l.ry + l.recy) / 10 + 6 * (l.rtd + l.rectd) + 0.5 * l.rec;

/** Points a team is expected to score, from the over/under and its spread. */
export function impliedPoints(total: number | null, homeSpread: number | null, isHome: boolean): number | null {
  if (total == null || homeSpread == null) return null;
  return total / 2 - (isHome ? homeSpread : -homeSpread) / 2;
}

export type Variant = "season-average" | "recent-form" | "recent+defense" | "recent+game-total" | "recent+defense+game-total";
export const VARIANTS: Variant[] = ["season-average", "recent-form", "recent+defense", "recent+game-total", "recent+defense+game-total"];

type Played = { week: number; pts: number; tgt: number; ra: number };

export type Index = {
  played: Map<string, Played[]>;
  allowed: Map<string, { sum: number; n: number }>;
  leagueAllowed: Record<Pos, number>;
  scored: Map<string, { sum: number; n: number }>;
};

/** Everything known from games before `beforeWeek`. Nothing later is read. */
export function buildIndex(games: GameRec[], pos: Record<string, Pos>, beforeWeek: number): Index {
  const played = new Map<string, Played[]>();
  const allowed = new Map<string, { sum: number; n: number }>();
  const scored = new Map<string, { sum: number; n: number }>();
  const league: Record<Pos, { sum: number; n: number }> = { RB: { sum: 0, n: 0 }, WR: { sum: 0, n: 0 }, TE: { sum: 0, n: 0 } };
  const bump = (map: Map<string, { sum: number; n: number }>, key: string, value: number) => {
    const cell = map.get(key) ?? { sum: 0, n: 0 };
    cell.sum += value;
    cell.n += 1;
    map.set(key, cell);
  };
  for (const game of [...games].sort((a, b) => a.week - b.week)) {
    if (game.week >= beforeWeek) continue;
    bump(scored, game.home, game.homePts);
    bump(scored, game.away, game.awayPts);
    for (const [team, opp] of [[game.home, game.away], [game.away, game.home]]) {
      for (const p of POSITIONS) {
        // What `opp`'s defense gave up to this position in this game.
        const given = game.lines.filter((l) => l.team === team && pos[l.pid] === p).reduce((sum, l) => sum + points(l), 0);
        bump(allowed, `${opp}|${p}`, given);
        league[p].sum += given;
        league[p].n += 1;
      }
    }
    for (const l of game.lines) {
      const list = played.get(l.pid) ?? [];
      list.push({ week: game.week, pts: points(l), tgt: l.tgt, ra: l.ra });
      played.set(l.pid, list);
    }
  }
  return {
    played,
    allowed,
    scored,
    leagueAllowed: { RB: league.RB.n ? league.RB.sum / league.RB.n : 0, WR: league.WR.n ? league.WR.sum / league.WR.n : 0, TE: league.TE.n ? league.TE.sum / league.TE.n : 0 },
  };
}

export type Projection = {
  proj: number;
  /** The player's own average before any adjustment. */
  base: number;
  /** Multiplier for the opponent's defense against this position. 1 means average. */
  defense: number;
  /** Multiplier for how many points the betting line expects the team to score against its usual. */
  gameTotal: number;
  games: number;
  /** Targets plus carries per game over the same span: how much work the player gets. */
  touches: number;
};

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * A team's defense or a betting line is only believed in proportion to how
 * many games stand behind it, and no adjustment may move a projection far.
 */
export function project(index: Index, variant: Variant, pid: string, position: Pos, team: string, opp: string, implied: number | null): Projection | null {
  const all = index.played.get(pid) ?? [];
  if (all.length < 2) return null;
  const recent = all.slice(-6);
  let base: number;
  if (variant === "season-average") {
    base = all.reduce((sum, g) => sum + g.pts, 0) / all.length;
  } else {
    let weight = 0;
    let total = 0;
    recent.forEach((g, i) => {
      const w = 0.8 ** (recent.length - 1 - i);
      weight += w;
      total += w * g.pts;
    });
    base = total / weight;
  }
  let defense = 1;
  if (variant.includes("defense")) {
    const cell = index.allowed.get(`${opp}|${position}`);
    const league = index.leagueAllowed[position];
    if (cell && cell.n && league > 0) {
      const trust = cell.n / (cell.n + 6);
      defense = clamp(1 + trust * (cell.sum / cell.n / league - 1), 0.75, 1.3);
    }
  }
  let gameTotal = 1;
  if (variant.includes("game-total") && implied != null) {
    const cell = index.scored.get(team);
    if (cell && cell.n && cell.sum > 0) {
      const trust = cell.n / (cell.n + 6);
      gameTotal = clamp(1 + trust * (implied / (cell.sum / cell.n) - 1), 0.8, 1.25);
    }
  }
  const span = variant === "season-average" ? all : recent;
  return {
    proj: base * defense * gameTotal,
    base,
    defense,
    gameTotal,
    games: all.length,
    touches: span.reduce((sum, g) => sum + g.tgt + g.ra, 0) / span.length,
  };
}

export type Tally = { hits: number; n: number };
export type VariantScore = {
  variant: Variant;
  /** Average miss, in points, over every player-game projected. */
  miss: number;
  cases: number;
  /** How often the projected best player at a position in a game really was the best. */
  top1: Record<Pos, Tally>;
  /** How often he finished in the top two. */
  top2: Record<Pos, Tally>;
};

export type NflScores = {
  fromWeek: number;
  toWeek: number;
  variants: VariantScore[];
  /** What picking one of the candidates at random would hit, for comparison. */
  random1: Record<Pos, number>;
  random2: Record<Pos, number>;
  best: Variant;
};

/** Walks the season forward: each week is projected from earlier weeks only, then compared with what happened. */
export function scoreSeason(games: GameRec[], pos: Record<string, Pos>, fromWeek = 5): NflScores | null {
  const lastWeek = Math.max(0, ...games.map((g) => g.week));
  if (lastWeek < fromWeek) return null;
  const blank = (): Record<Pos, Tally> => ({ RB: { hits: 0, n: 0 }, WR: { hits: 0, n: 0 }, TE: { hits: 0, n: 0 } });
  const scores = VARIANTS.map((variant) => ({ variant, missSum: 0, cases: 0, top1: blank(), top2: blank() }));
  const random1 = { RB: 0, WR: 0, TE: 0 };
  const random2 = { RB: 0, WR: 0, TE: 0 };
  const randomN = { RB: 0, WR: 0, TE: 0 };
  for (let week = fromWeek; week <= lastWeek; week++) {
    const index = buildIndex(games, pos, week);
    for (const game of games.filter((g) => g.week === week)) {
      for (const p of POSITIONS) {
        const field = game.lines.filter((l) => pos[l.pid] === p);
        scores.forEach((score, v) => {
          const rows = field
            .map((l) => {
              const isHome = l.team === game.home;
              const made = project(index, score.variant, l.pid, p, l.team, isHome ? game.away : game.home, impliedPoints(game.total, game.homeSpread, isHome));
              return made ? { proj: made.proj, actual: points(l) } : null;
            })
            .filter((row): row is { proj: number; actual: number } => row != null);
          if (rows.length < 3) return;
          for (const row of rows) {
            score.missSum += Math.abs(row.proj - row.actual);
            score.cases += 1;
          }
          const pick = [...rows].sort((a, b) => b.proj - a.proj)[0];
          const order = [...rows].sort((a, b) => b.actual - a.actual);
          score.top1[p].n += 1;
          score.top2[p].n += 1;
          if (order[0] === pick) score.top1[p].hits += 1;
          if (order[0] === pick || order[1] === pick) score.top2[p].hits += 1;
          if (v === 0) {
            random1[p] += 1 / rows.length;
            random2[p] += Math.min(1, 2 / rows.length);
            randomN[p] += 1;
          }
        });
      }
    }
  }
  const variants: VariantScore[] = scores.map((s) => ({ variant: s.variant, miss: s.cases ? s.missSum / s.cases : Infinity, cases: s.cases, top1: s.top1, top2: s.top2 }));
  if (!variants.some((v) => v.cases > 0)) return null;
  const share = (sum: number, n: number) => (n ? sum / n : 0);
  return {
    fromWeek,
    toWeek: lastWeek,
    variants,
    random1: { RB: share(random1.RB, randomN.RB), WR: share(random1.WR, randomN.WR), TE: share(random1.TE, randomN.TE) },
    random2: { RB: share(random2.RB, randomN.RB), WR: share(random2.WR, randomN.WR), TE: share(random2.TE, randomN.TE) },
    best: [...variants].sort((a, b) => a.miss - b.miss)[0].variant,
  };
}
