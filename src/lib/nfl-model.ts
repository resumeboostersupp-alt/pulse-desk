// Who is likely to be the best running back, wide receiver and tight end in a
// game. Pure arithmetic over box scores and play-by-play: the build script
// scores every method week by week on games it had not yet seen, and the live
// page uses the same functions, so a projection means the same thing in both.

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
  /** Carries plus targets that started inside the opponent's 20, and touchdowns scored on them. */
  rz?: number;
  rztd?: number;
};

export type GameRec = {
  id: string;
  /** nflverse's game id ("2026_14_DEN_KC"); files built before 2026-12-20 (from ESPN) have none. */
  gameId?: string;
  /** Kickoff date in UTC, YYYY-MM-DD. */
  date?: string;
  /** Kickoff instant, UTC ISO (from nflverse's US Eastern gameday and gametime); absent before 2026-12-20. */
  kickoff?: string | null;
  week: number;
  home: string;
  away: string;
  homePts: number;
  awayPts: number;
  /** Closing over/under and the home team's spread (negative when favored). null when no line was recorded. */
  total: number | null;
  homeSpread: number | null;
  indoor: boolean;
  /** The quarterback who threw the most passes for each side. */
  /** Each side's quarterback: the main passer in play-by-play (register 2026-12-20-nfl2-qb-starter-from-play-by-play); gsis is nflverse's player id. */
  qb?: { home?: { pid: string; name: string; gsis?: string }; away?: { pid: string; name: string; gsis?: string } };
  lines: Line[];
};

/** One number for a skill player's day: a tenth of a point per yard, six per touchdown, half per catch. */
export const points = (l: Line) => (l.ry + l.recy) / 10 + 6 * (l.rtd + l.rectd) + 0.5 * l.rec;

/** Points a team is expected to score, from the over/under and its spread. */
export function impliedPoints(total: number | null, homeSpread: number | null, isHome: boolean): number | null {
  if (total == null || homeSpread == null) return null;
  return total / 2 - (isHome ? homeSpread : -homeSpread) / 2;
}

export const VARIANTS = [
  "season-average",
  "recent-form",
  "recent+defense",
  "recent+game-total",
  "recent+defense+game-total",
  "expected-touchdowns",
  "season+absences",
  "expected-touchdowns+absences",
] as const;
export type Variant = (typeof VARIANTS)[number];

type Played = { week: number; team: string; pts: number; plain: number; td: number; looks: number; rz: number; rztd: number };

export type Index = {
  pos: Record<string, Pos>;
  played: Map<string, Played[]>;
  allowed: Map<string, { sum: number; n: number }>;
  leagueAllowed: Record<Pos, number>;
  scored: Map<string, { sum: number; n: number }>;
  /** Weeks each team has played, oldest first. */
  teamWeeks: Map<string, number[]>;
  /** League touchdowns per red-zone look and per look anywhere else, by position. */
  tdRate: Record<Pos, { rz: number; other: number }>;
  /** Each team's usual quarterback: the one who led it in passes most often. */
  usualQb: Map<string, { pid: string; name: string }>;
};

/** Everything known from games before `beforeWeek`. Nothing later is read. */
export function buildIndex(games: GameRec[], pos: Record<string, Pos>, beforeWeek: number): Index {
  const played = new Map<string, Played[]>();
  const allowed = new Map<string, { sum: number; n: number }>();
  const scored = new Map<string, { sum: number; n: number }>();
  const teamWeeks = new Map<string, number[]>();
  const qbStarts = new Map<string, Map<string, { name: string; n: number }>>();
  const league: Record<Pos, { sum: number; n: number }> = { RB: { sum: 0, n: 0 }, WR: { sum: 0, n: 0 }, TE: { sum: 0, n: 0 } };
  const td: Record<Pos, { rz: number; rztd: number; other: number; othertd: number }> = {
    RB: { rz: 0, rztd: 0, other: 0, othertd: 0 },
    WR: { rz: 0, rztd: 0, other: 0, othertd: 0 },
    TE: { rz: 0, rztd: 0, other: 0, othertd: 0 },
  };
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
    for (const [team, opp, qb] of [[game.home, game.away, game.qb?.home], [game.away, game.home, game.qb?.away]] as const) {
      teamWeeks.set(team, [...(teamWeeks.get(team) ?? []), game.week]);
      if (qb) {
        const starts = qbStarts.get(team) ?? new Map<string, { name: string; n: number }>();
        const cell = starts.get(qb.pid) ?? { name: qb.name, n: 0 };
        cell.n += 1;
        starts.set(qb.pid, cell);
        qbStarts.set(team, starts);
      }
      for (const p of POSITIONS) {
        // What `opp`'s defense gave up to this position in this game.
        const given = game.lines.filter((l) => l.team === team && pos[l.pid] === p).reduce((sum, l) => sum + points(l), 0);
        bump(allowed, `${opp}|${p}`, given);
        league[p].sum += given;
        league[p].n += 1;
      }
    }
    for (const l of game.lines) {
      const tds = l.rtd + l.rectd;
      const looks = l.ra + l.tgt;
      const rz = Math.min(l.rz ?? 0, looks);
      const rztd = Math.min(l.rztd ?? 0, tds);
      const list = played.get(l.pid) ?? [];
      list.push({ week: game.week, team: l.team, pts: points(l), plain: points(l) - 6 * tds, td: tds, looks, rz, rztd });
      played.set(l.pid, list);
      const p = pos[l.pid];
      if (p) {
        td[p].rz += rz;
        td[p].rztd += rztd;
        td[p].other += looks - rz;
        td[p].othertd += tds - rztd;
      }
    }
  }
  const usualQb = new Map<string, { pid: string; name: string }>();
  for (const [team, starts] of qbStarts) {
    const top = [...starts.entries()].sort((a, b) => b[1].n - a[1].n)[0];
    if (top) usualQb.set(team, { pid: top[0], name: top[1].name });
  }
  const rate = (hits: number, n: number) => (n ? hits / n : 0);
  return {
    pos,
    played,
    allowed,
    scored,
    teamWeeks,
    usualQb,
    leagueAllowed: { RB: rate(league.RB.sum, league.RB.n), WR: rate(league.WR.sum, league.WR.n), TE: rate(league.TE.sum, league.TE.n) },
    tdRate: {
      RB: { rz: rate(td.RB.rztd, td.RB.rz), other: rate(td.RB.othertd, td.RB.other) },
      WR: { rz: rate(td.WR.rztd, td.WR.rz), other: rate(td.WR.othertd, td.WR.other) },
      TE: { rz: rate(td.TE.rztd, td.TE.rz), other: rate(td.TE.othertd, td.TE.other) },
    },
  };
}

const avg = (list: Played[], pick: (g: Played) => number) => (list.length ? list.reduce((sum, g) => sum + pick(g), 0) / list.length : 0);

/**
 * Players who have been a real part of a team's offense lately: on the team in
 * their last game, in at least two of its last three, with three looks a game.
 */
export function regulars(index: Index, team: string): string[] {
  const last3 = new Set((index.teamWeeks.get(team) ?? []).slice(-3));
  const out: string[] = [];
  for (const [pid, games] of index.played) {
    if (!index.pos[pid] || games[games.length - 1].team !== team) continue;
    if (games.filter((g) => g.team === team && last3.has(g.week)).length < 2) continue;
    if (avg(games, (g) => g.looks) >= 3) out.push(pid);
  }
  return out;
}

export type Projection = {
  proj: number;
  /** The player's own average before any adjustment. */
  base: number;
  /** Multiplier for the opponent's defense against this position. 1 means average. */
  defense: number;
  /** Multiplier for how many points the betting line expects the team to score against its usual. */
  gameTotal: number;
  /** Points added because same-position teammates are missing. */
  absence: number;
  games: number;
  /** Carries plus targets per game, and how many of them start inside the 20. */
  looks: number;
  redZone: number;
  /** His share of the carries and targets that go to his position on his team. */
  share: number | null;
  /** Touchdowns a game his looks would be expected to produce at league rates. */
  expectedTd: number;
};

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * A defense, a betting line or a red-zone role is only believed in proportion
 * to how many games stand behind it, and no adjustment may move a projection far.
 * `absent` lists teammates who will not play.
 */
export function project(index: Index, variant: Variant, pid: string, position: Pos, team: string, opp: string, implied: number | null, absent: string[] = []): Projection | null {
  const all = index.played.get(pid) ?? [];
  if (all.length < 2) return null;
  const recent = all.slice(-6);
  const looks = avg(all, (g) => g.looks);
  const redZone = avg(all, (g) => g.rz);
  const rates = index.tdRate[position];
  const expectedTd = redZone * rates.rz + (looks - redZone) * rates.other;

  let base: number;
  if (variant.startsWith("recent")) {
    let weight = 0;
    let total = 0;
    recent.forEach((g, i) => {
      const w = 0.8 ** (recent.length - 1 - i);
      weight += w;
      total += w * g.pts;
    });
    base = total / weight;
  } else if (variant.startsWith("expected-touchdowns")) {
    // Touchdowns are rare and lumpy. Until a player has many games, lean on
    // what his red-zone role would be expected to produce instead.
    const blended = (all.length * avg(all, (g) => g.td) + 8 * expectedTd) / (all.length + 8);
    base = avg(all, (g) => g.plain) + 6 * blended;
  } else {
    base = avg(all, (g) => g.pts);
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

  const mates = regulars(index, team).filter((id) => index.pos[id] === position);
  const looksOf = (id: string) => avg(index.played.get(id) ?? [], (g) => g.looks);
  const gone = mates.filter((id) => id !== pid && absent.includes(id));
  const here = [...new Set([...mates.filter((id) => !absent.includes(id)), pid])];
  const pool = here.reduce((sum, id) => sum + looksOf(id), 0);
  const roomTotal = [...new Set([...mates, pid])].reduce((sum, id) => sum + looksOf(id), 0);
  let absence = 0;
  if (variant.includes("absences") && gone.length && pool > 0 && looks > 0) {
    // Half of a missing teammate's work is assumed to stay at the position,
    // shared out by how much each remaining player already gets.
    const extra = 0.5 * gone.reduce((sum, id) => sum + looksOf(id), 0) * (looks / pool);
    absence = Math.min(0.5 * base, extra * (base / looks));
  }

  return {
    proj: base * defense * gameTotal + absence,
    base,
    defense,
    gameTotal,
    absence,
    games: all.length,
    looks,
    redZone,
    share: roomTotal > 0 ? looks / roomTotal : null,
    expectedTd,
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
      const present = new Set(game.lines.map((l) => l.pid));
      // A regular with no line in the box score did not play. Inactives are
      // announced before kickoff, so this was knowable at the time.
      const absent = [game.home, game.away].flatMap((team) => regulars(index, team).filter((id) => !present.has(id)));
      for (const p of POSITIONS) {
        const field = game.lines.filter((l) => pos[l.pid] === p);
        scores.forEach((score, v) => {
          const rows = field
            .map((l) => {
              const isHome = l.team === game.home;
              const made = project(index, score.variant, l.pid, p, l.team, isHome ? game.away : game.home, impliedPoints(game.total, game.homeSpread, isHome), absent);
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
