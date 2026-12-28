// NFL injury news and who gains from each injury (owner 2026-12-08; register entry 2026-12-08-nfl-injury-benefit-forward,
// version inj-v1). Pure: the injury report's words, the practice trail, the starters, the teammates who absorb a
// missing starter's role and the estimate of their share with him out, and the forward test's grading and tally. The
// loaders and the collector step are in nfl-injury.server.ts.
//
// What the estimate is. For each listed starter (a back, receiver, tight end or quarterback), each named teammate's
// expected share of the team's snaps, targets and carries with the starter out: from this season's games the starter
// missed or left early when there are any, else last season's, else a stated rule on the depth chart. It is an
// opportunity estimate (who is on the field and who gets the ball), never a points or betting forecast, and it is
// being tested going forward before it is called better than reading the depth chart.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { clusteredT, mulberry32, nameKey } from "./nfl-role-news.ts";
import type { Injury } from "./nfl-data.ts";
import type { Pos } from "./outside/nflverse-usage.ts";
import type { GameLine, TeamHistory, TeamWeek, UsageHistory } from "./outside/nflverse-history.ts";

export const INJ_VERSION = "inj-v1";
export const INJ_REGISTER_ID = "2026-12-08-nfl-injury-benefit-forward";
/** The estimates table's kind for this record. */
export const INJ_KIND = "nfl-injury-benefit";
/** No game kicking off before this is written (week 14 of 2026 starts on 2026-12-10). */
export const INJ_FROM = Date.parse("2026-12-09T00:00:00Z");
/** Judged at this many graded cases for arm (a), or at the first grading after 2027-02-15. */
export const INJ_NEED = 60;
export const INJ_DEADLINE = Date.parse("2027-02-16T00:00:00Z");
export const INJ_MIN = 30;

// ---------------------------------------------------------------- the report's words

export type Status = "Out" | "Doubtful" | "Questionable" | "";
/** Reserve lists from the weekly roster file (nflverse status_description_abbr). */
export const RESERVE_WORDS: Record<string, string> = { R01: "IR", R48: "IR, designated to return", R04: "PUP", R05: "NFI", R27: "Non-football illness" };
export const isReserveCode = (code: string) => code in RESERVE_WORDS;
const RESERVE_STATUS = new Set(Object.values(RESERVE_WORDS));
/** Hours before kickoff from which a case may be written from an earlier week's report (none for the game week arrived). */
export const REPORT_WAIT_HOURS = 24;

export function statusOf(s: string | null | undefined): Status {
  const t = String(s ?? "").trim();
  if (/^out/i.test(t)) return "Out";
  if (/^doubt/i.test(t)) return "Doubtful";
  if (/^question/i.test(t)) return "Questionable";
  return "";
}

export type Practice = "DNP" | "Limited" | "Full" | "";
/** "Did Not Participate In Practice" -> DNP, "Limited Participation in Practice" -> Limited, "Full Participation..." -> Full. */
export function practiceOf(s: string | null | undefined): Practice {
  const t = String(s ?? "").toLowerCase();
  if (/did not|^dnp/.test(t)) return "DNP";
  if (/limited/.test(t)) return "Limited";
  if (/full/.test(t)) return "Full";
  return "";
}

// ---------------------------------------------------------------- the practice trail

/** One read of the report for one player: the New York day the site read it, the practice word and the game status. */
export type TrailStep = { d: string; p: Practice; s: Status };
/** By `${week}|${team}|${player key}`. */
export type Trail = Record<string, TrailStep[]>;

const nyDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export const playerKeyOf = (r: Pick<Injury, "id" | "name">) => (r.id ? r.id : `n:${nameKey(r.name)}`);
export const trailKey = (week: number, team: string, key: string) => `${week}|${team}|${key}`;

/**
 * Adds one read of the report to the trail: a new step when the day or the words changed, the same day's step
 * rewritten otherwise. Weeks more than one behind the newest are dropped. Returns whether anything changed.
 */
export function mergeTrail(trail: Trail, rows: Injury[], readAt: number): boolean {
  let changed = false;
  const day = nyDay(readAt);
  for (const r of rows) {
    const k = trailKey(r.week, r.team, playerKeyOf(r));
    const step: TrailStep = { d: day, p: practiceOf(r.practice), s: statusOf(r.status) };
    const list = (trail[k] ??= []);
    const last = list[list.length - 1];
    if (last && last.d === day) {
      if (last.p !== step.p || last.s !== step.s) {
        list[list.length - 1] = step;
        changed = true;
      }
    } else {
      // One step a day: a day with the same words as the last still shows the player was on the report that day.
      list.push(step);
      changed = true;
    }
  }
  const weeks = Object.keys(trail).map((k) => Number(k.split("|")[0])).filter(Number.isFinite);
  const newest = weeks.length ? Math.max(...weeks) : 0;
  for (const k of Object.keys(trail)) {
    if (Number(k.split("|")[0]) < newest - 1) {
      delete trail[k];
      changed = true;
    }
  }
  return changed;
}

/**
 * When the site first read the player's current status (nfl2, 2026-12-20): the New York day of the earliest step in
 * the unbroken run of steps at the end of his trail that carry that status. nflverse's injury file has no report date
 * of its own, so this is the day the status reached the site (its read runs every 6 hours; nflverse posts the report
 * overnight). Null when the trail has no step with that status (the site has not read it this week yet).
 */
export function statusSince(trail: TrailStep[], status: Status): string | null {
  if (!status) return null;
  let since: string | null = null;
  for (let i = trail.length - 1; i >= 0; i--) {
    if (trail[i].s !== status) break;
    since = trail[i].d;
  }
  return since;
}

/** Where a row's status comes from, in words: the official report's week, or the weekly roster's reserve list. */
export function statusSource(row: { status: Status; reserve: string | null }, reportWeek: number | null, reserveWeek: number | null): string {
  if (row.reserve) return `reserve list, nflverse weekly roster${reserveWeek != null ? ` week ${reserveWeek}` : ""}`;
  if (!row.status) return "on the report, no game status yet";
  return `NFL injury report${reportWeek != null ? ` week ${reportWeek}` : ""}, via nflverse`;
}

// ---------------------------------------------------------------- shares

export type Metric = "snap" | "opp" | "tgt" | "car";
export const METRICS: Metric[] = ["snap", "opp", "tgt", "car"];
/** Shares of the team's offensive snaps, targets plus carries ("opportunities"), targets and carries; 0 to 1. */
export type Shares = Record<Metric, number | null>;
const zero = (): Shares => ({ snap: 0, opp: 0, tgt: 0, car: 0 });

/** Whether a player played the team game: more than 0 offensive snaps; where the snap file has not reached the game, a statistics row. */
export function playedIn(tw: TeamWeek, key: string): boolean {
  const line = tw.p[key];
  if (!line) return false;
  return tw.s ? (line[0] ?? 0) > 0 : true;
}

/** His shares in one team game (0 where he did not play; snap share null where the snap file has not reached the game). */
export function sharesIn(tw: TeamWeek, key: string): Shares {
  const line: GameLine = tw.p[key] ?? [null, 0, 0];
  const den = tw.tgt + tw.car;
  return {
    snap: tw.s ? line[0] ?? 0 : null,
    opp: den > 0 ? (line[1] + line[2]) / den : null,
    tgt: tw.tgt > 0 ? line[1] / tw.tgt : null,
    car: tw.car > 0 ? line[2] / tw.car : null,
  };
}

/** The mean of each share over the given games (nulls skipped; null when no game has the figure). */
export function meanShares(list: Shares[]): Shares {
  const out = {} as Shares;
  for (const m of METRICS) {
    const xs = list.map((s) => s[m]).filter((x): x is number => x != null && Number.isFinite(x));
    out[m] = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  }
  return out;
}

export type Profile = { games: number; snapGames: number; first: number | null; mean: Shares };

/** A player's season so far for one team: games played, the first of them, and his mean shares in them. */
export function profileOf(h: TeamHistory | undefined, key: string): Profile {
  const weeks = (h?.weeks ?? []).filter((tw) => playedIn(tw, key));
  return { games: weeks.length, snapGames: weeks.filter((tw) => tw.s).length, first: weeks.length ? weeks[0].w : null, mean: weeks.length ? meanShares(weeks.map((tw) => sharesIn(tw, key))) : { snap: null, opp: null, tgt: null, car: null } };
}

/** A player key in a team's table: the league id where the table has it, else his name. */
export function keyIn(h: TeamHistory | undefined, id: string, name: string): string | null {
  if (!h) return null;
  if (id && h.players[id]) return id;
  const nk = nameKey(name);
  for (const [k, p] of Object.entries(h.players)) if (nameKey(p.name) === nk) return k;
  return null;
}

// ---------------------------------------------------------------- starters and candidates (inj-v1)

export type Chart = Partial<Record<"QB" | "RB" | "WR" | "TE", Array<{ id: string; name: string }>>>;
const SKILL: Pos[] = ["QB", "RB", "WR", "TE"];
export const isSkill = (pos: string): pos is Pos => (SKILL as string[]).includes(pos === "HB" || pos === "FB" ? "RB" : pos);
export const skillOf = (pos: string): Pos | null => (pos === "HB" || pos === "FB" ? "RB" : (SKILL as string[]).includes(pos) ? (pos as Pos) : null);

/**
 * inj-v1 STARTER: mean snap share at least 0.50 over at least 2 games he played this season; with no snap record, the
 * depth chart's first QB, RB or TE or first two WRs.
 */
export function isStarter(p: Profile, pos: Pos, chart: Chart | undefined, id: string, name: string): boolean {
  if (p.snapGames >= 2 && p.mean.snap != null) return p.mean.snap >= 0.5;
  if (p.snapGames > 0) return false;
  const order = chart?.[pos] ?? [];
  const at = order.findIndex((x) => (id && x.id ? x.id === id : nameKey(x.name) === nameKey(name)));
  return at >= 0 && at < (pos === "WR" ? 2 : 1);
}

/** The absorbing group by position (inj-v1). */
export const ABSORB: Record<Pos, Pos[]> = { WR: ["WR", "TE"], TE: ["TE", "WR"], RB: ["RB", "TE"], QB: ["WR", "TE", "RB"] };

export type Candidate = { key: string; id: string; name: string; pos: Pos; fromDepth: boolean };

/**
 * inj-v1 CANDIDATES (at most 6, never a player himself Out, Doubtful or on reserve): the next three names after him on
 * the depth chart at his position (QB out: the next one), then the absorbing group's players by season opportunity
 * share (QB out: by target share) until six. A group player counts as on the team when he is on its depth chart or
 * played one of its last three games (a player traded or released keeps his rows in the table).
 */
export function candidatesFor(args: { pos: Pos; id: string; name: string; chart: Chart | undefined; h: TeamHistory | undefined; hurt: (id: string, name: string) => boolean }): Candidate[] {
  const { pos, chart, h, hurt } = args;
  const out: Candidate[] = [];
  const same = (a: { id: string; name: string }, id: string, name: string) => (a.id && id ? a.id === id : nameKey(a.name) === nameKey(name));
  const has = (id: string, name: string) => same({ id: args.id, name: args.name }, id, name) || out.some((c) => same(c, id, name));
  const order = chart?.[pos] ?? [];
  const at = order.findIndex((x) => same(x, args.id, args.name));
  const after = order.slice(at + 1).filter((x) => !hurt(x.id, x.name));
  for (const x of after.slice(0, pos === "QB" ? 1 : 3)) {
    if (has(x.id, x.name)) continue;
    out.push({ key: keyIn(h, x.id, x.name) ?? (x.id || `n:${nameKey(x.name)}`), id: x.id, name: x.name, pos, fromDepth: true });
  }
  if (!h) return out;
  const recent = new Set(h.weeks.slice(-3).flatMap((tw) => Object.keys(tw.p).filter((k) => playedIn(tw, k))));
  const onChart = (k: string, name: string) => SKILL.some((p) => (chart?.[p] ?? []).some((x) => x.id === k || nameKey(x.name) === nameKey(name)));
  const by: Metric = pos === "QB" ? "tgt" : "opp";
  const group = Object.entries(h.players)
    .filter(([k, p]) => ABSORB[pos].includes(p.pos) && (recent.has(k) || onChart(k, p.name)))
    .map(([k, p]) => ({ k, p, v: profileOf(h, k).mean[by] ?? 0 }))
    .sort((a, b) => b.v - a.v || a.p.name.localeCompare(b.p.name));
  for (const g of group) {
    if (out.length >= 6) break;
    const id = g.k.startsWith("n:") ? "" : g.k;
    if (has(id, g.p.name) || hurt(id, g.p.name)) continue;
    out.push({ key: g.k, id, name: g.p.name, pos: g.p.pos, fromDepth: false });
  }
  return out;
}

// ---------------------------------------------------------------- the estimate (inj-v1)

export type Basis = "this season" | "last season" | "depth chart only";

export type Estimate = Candidate & {
  before: Shares;
  after: Shares;
  /** AFTER - BEFORE in opportunity share (snap share for a QB when a QB is out). */
  gain: number | null;
  basis: Basis;
  /** Games without the starter the estimate leans on, and how many of them he left early. */
  n: number;
  leftEarly: number;
};

/** inj-v1 shrinkage: the without-games mean is pulled toward the depth-chart rule as if the rule were worth 2 games. */
export const PRIOR_GAMES = 2;

/** The games of one season without the starter (missed, or left early) in which the candidate played. */
export function withoutGames(h: TeamHistory | undefined, starter: string, cand: string): { weeks: TeamWeek[]; leftEarly: number } {
  if (!h) return { weeks: [], leftEarly: 0 };
  const sp = profileOf(h, starter);
  if (sp.first == null) return { weeks: [], leftEarly: 0 };
  const half = sp.mean.snap != null ? sp.mean.snap / 2 : null;
  let leftEarly = 0;
  const weeks = h.weeks.filter((tw) => {
    if (tw.w <= sp.first! || !playedIn(tw, cand)) return false;
    if (!playedIn(tw, starter)) return true;
    const snap = tw.p[starter]?.[0];
    if (tw.s && half != null && snap != null && snap < half) {
      leftEarly += 1;
      return true;
    }
    return false;
  });
  return { weeks, leftEarly };
}

/** BEFORE: his mean over this season's games in which both he and the starter played, else over games he played (0 when none). */
export function beforeOf(h: TeamHistory | undefined, starter: string, cand: string): Shares {
  const both = (h?.weeks ?? []).filter((tw) => playedIn(tw, cand) && playedIn(tw, starter));
  if (both.length) return meanShares(both.map((tw) => sharesIn(tw, cand)));
  const own = (h?.weeks ?? []).filter((tw) => playedIn(tw, cand));
  return own.length ? meanShares(own.map((tw) => sharesIn(tw, cand))) : zero();
}

/**
 * inj-v1 GENERIC RULE (depth chart only): the starter's mean share S moves 50% to the depth chart's next man at his
 * position and 30% to the other candidates in proportion to their BEFORE share (20% is left unassigned: other
 * players, or plays the offense no longer calls); snap share: the next man gains 0.6 x the starter's, capped at 0.95,
 * the others none. QB out: the next QB takes the starter's snap share and adds his shares; pass-catchers unchanged.
 */
export function genericAfter(pos: Pos, S: Shares, cands: Array<Candidate & { before: Shares }>): Shares[] {
  const next = cands.findIndex((c) => c.fromDepth && c.pos === pos);
  if (pos === "QB") {
    return cands.map((c, i) => {
      if (i !== next) return { ...c.before };
      return { snap: S.snap ?? c.before.snap, opp: add(c.before.opp, S.opp), tgt: add(c.before.tgt, S.tgt), car: add(c.before.car, S.car) };
    });
  }
  const rest: Record<Metric, number> = { snap: 0, opp: 0, tgt: 0, car: 0 };
  for (const m of METRICS) rest[m] = cands.reduce((a, c, i) => a + (i === next ? 0 : c.before[m] ?? 0), 0);
  const others = cands.length - (next >= 0 ? 1 : 0);
  return cands.map((c, i) => {
    const out = { ...c.before };
    for (const m of ["opp", "tgt", "car"] as const) {
      if (S[m] == null) continue;
      if (i === next) out[m] = (c.before[m] ?? 0) + 0.5 * S[m]!;
      else out[m] = (c.before[m] ?? 0) + 0.3 * S[m]! * (rest[m] > 0 ? (c.before[m] ?? 0) / rest[m] : others > 0 ? 1 / others : 0);
    }
    if (i === next && S.snap != null) out.snap = Math.min(0.95, (c.before.snap ?? 0) + 0.6 * S.snap);
    return out;
  });
}
const add = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));

/** (n x mean in the without-games + 2 x generic) / (n + 2), share by share (the generic alone where the games lack the figure). */
export function blend(n: number, without: Shares, generic: Shares): Shares {
  const out = {} as Shares;
  for (const m of METRICS) {
    const w = without[m];
    const g = generic[m];
    out[m] = w == null || n === 0 ? g : g == null ? w : (n * w + PRIOR_GAMES * g) / (n + PRIOR_GAMES);
  }
  return out;
}

/**
 * Each candidate's estimate with the starter out, ranked by expected gain (inj-v1). `last` is last season's table for
 * the same team; it is used only when this season has no game without him in which the candidate played.
 */
export function estimate(args: { pos: Pos; starter: string; cands: Candidate[]; h: TeamHistory | undefined; last: TeamHistory | undefined }): { list: Estimate[]; top: string | null; depthNext: string | null; S: Shares } {
  const { pos, starter, h, last } = args;
  const S = profileOf(h, starter).mean;
  const withBefore = args.cands.map((c) => ({ ...c, before: beforeOf(h, starter, c.key) }));
  const generic = genericAfter(pos, S, withBefore);
  const lastStarter = last ? keyIn(last, starter.startsWith("n:") ? "" : starter, h?.players[starter]?.name ?? "") : null;
  const list: Estimate[] = withBefore.map((c, i) => {
    const now = withoutGames(h, starter, c.key);
    if (now.weeks.length) {
      return finish(c, blend(now.weeks.length, meanShares(now.weeks.map((tw) => sharesIn(tw, c.key))), generic[i]), "this season", now.weeks.length, now.leftEarly, pos);
    }
    const lastCand = last && lastStarter ? keyIn(last, c.id, c.name) : null;
    const before = lastCand && lastStarter ? withoutGames(last, lastStarter, lastCand) : { weeks: [], leftEarly: 0 };
    if (before.weeks.length) {
      return finish(c, blend(before.weeks.length, meanShares(before.weeks.map((tw) => sharesIn(tw, lastCand!))), generic[i]), "last season", before.weeks.length, before.leftEarly, pos);
    }
    return finish(c, generic[i], "depth chart only", 0, 0, pos);
  });
  const depthIndex = (e: Estimate) => (e.fromDepth ? withBefore.findIndex((c) => c.key === e.key) : 99 + withBefore.findIndex((c) => c.key === e.key));
  const ranked = [...list].sort((a, b) => (b.gain ?? -Infinity) - (a.gain ?? -Infinity) || depthIndex(a) - depthIndex(b));
  const top = ranked.find((e) => e.gain != null)?.key ?? null;
  const depthNext = list.find((e) => e.fromDepth && e.pos === pos)?.key ?? null;
  return { list: ranked, top, depthNext, S };
}

function finish(c: Candidate & { before: Shares }, after: Shares, basis: Basis, n: number, leftEarly: number, pos: Pos): Estimate {
  const m: Metric = pos === "QB" && c.pos === "QB" ? "snap" : "opp";
  const gain = after[m] != null && c.before[m] != null ? after[m]! - c.before[m]! : null;
  return { ...c, after: round(after), before: round(c.before), gain: gain == null ? null : r4(gain), basis, n, leftEarly };
}
const r4 = (x: number) => Math.round(x * 10000) / 10000;
const round = (s: Shares): Shares => ({ snap: s.snap == null ? null : r4(s.snap), opp: s.opp == null ? null : r4(s.opp), tgt: s.tgt == null ? null : r4(s.tgt), car: s.car == null ? null : r4(s.car) });

// ---------------------------------------------------------------- the board

export type Reserve = { id: string; name: string; team: string; pos: string; code: string };
export type Headline = { title: string; url: string; outlet: string; published: string };

export type InjuryRow = {
  key: string;
  id: string;
  name: string;
  pos: string;
  status: Status;
  /** "IR", "PUP" … when on the weekly roster's reserve list. */
  reserve: string | null;
  injury: string;
  practice: Practice;
  trail: TrailStep[];
  /** His season so far for this team (skill players); for a lineman or defender, `snap` is his larger snap share. */
  games: number;
  snap: number | null;
  opp: number | null;
  tgt: number | null;
  car: number | null;
  starter: boolean;
  headline: Headline | null;
};

export type BenefitCase = {
  team: string;
  starter: { key: string; id: string; name: string; pos: Pos; status: string; injury: string };
  /** The starter's own mean shares this season, in games he played. */
  own: Shares;
  games: number;
  /** Questionable: the estimate is "if he sits". */
  ifSits: boolean;
  list: Estimate[];
  top: string | null;
  depthNext: string | null;
};

export type TeamInjuries = {
  team: string;
  opp: string | null;
  gameId: string | null;
  kickoff: number | null;
  reportWeek: number | null;
  rows: InjuryRow[];
  cases: BenefitCase[];
  context: string[];
};

export type BoardInputs = {
  season: number;
  week: number;
  games: Array<{ id: string; home: string; away: string; kickoff: number | null; played: boolean }>;
  report: Injury[];
  reserve: Reserve[];
  chart: Record<string, Chart> | undefined;
  history: UsageHistory | null;
  last: UsageHistory | null;
  trail: Trail;
  headlines: Array<Headline & { key: string | null; team: string | null }>;
};

const DB = new Set(["CB", "S", "FS", "SS", "DB", "NB"]);
const OL = new Set(["T", "G", "C", "OT", "OG", "OL", "LT", "RT", "LG", "RG"]);
const LISTED = (r: { status: Status; reserve: string | null }) => r.status === "Out" || r.status === "Doubtful" || r.reserve != null;
const pctWord = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)}%`);

/**
 * The section's figures for each team with a game this week (not yet played): every report row sorted by the player's
 * own share so far, and a case per listed starter with each candidate's estimate.
 */
export function buildBoard(x: BoardInputs): TeamInjuries[] {
  const histSeason = x.history && x.history.season === x.season ? x.history : null;
  const lastSeason = x.last && x.last.season === x.season - 1 ? x.last : null;
  const teams = new Map<string, { opp: string; gameId: string; kickoff: number | null }>();
  for (const g of x.games) {
    if (g.played) continue;
    teams.set(g.home, { opp: g.away, gameId: g.id, kickoff: g.kickoff });
    teams.set(g.away, { opp: g.home, gameId: g.id, kickoff: g.kickoff });
  }
  const boards = new Map<string, TeamInjuries>();
  for (const [team, g] of [...teams.entries()].sort((a, b) => (a[1].kickoff ?? 0) - (b[1].kickoff ?? 0) || a[0].localeCompare(b[0]))) {
    const h = histSeason?.teams[team];
    const last = lastSeason?.teams[team];
    const chart = x.chart?.[team];
    const report = x.report.filter((r) => r.team === team);
    const reportWeek = report.length ? Math.max(...report.map((r) => r.week)) : null;
    const reserve = x.reserve.filter((r) => r.team === team && isReserveCode(r.code));
    const rows: InjuryRow[] = [];
    const seen = new Set<string>();
    const others = histSeason?.others[team] ?? {};
    const rowFor = (id: string, name: string, pos: string): Omit<InjuryRow, "status" | "reserve" | "injury" | "practice" | "trail" | "headline"> => {
      const sp = skillOf(pos);
      const k = sp ? keyIn(h, id, name) : null;
      if (sp && k) {
        const p = profileOf(h, k);
        return { key: k, id, name, pos: sp, games: p.games, snap: p.mean.snap, opp: p.mean.opp, tgt: p.mean.tgt, car: p.mean.car, starter: isStarter(p, sp, chart, id, name) };
      }
      const o = others[nameKey(name)];
      const empty: Profile = { games: 0, snapGames: 0, first: null, mean: { snap: null, opp: null, tgt: null, car: null } };
      return { key: id || `n:${nameKey(name)}`, id, name, pos, games: o?.g ?? 0, snap: o?.share ?? null, opp: null, tgt: null, car: null, starter: sp ? isStarter(empty, sp, chart, id, name) : (o?.share ?? 0) >= 0.5 && (o?.g ?? 0) >= 2 };
    };
    const headlineFor = (name: string): Headline | null => {
      const nk = nameKey(name);
      const hit = x.headlines.filter((hl) => hl.key === nk && (!hl.team || hl.team === team)).sort((a, b) => b.published.localeCompare(a.published))[0];
      return hit ? { title: hit.title, url: hit.url, outlet: hit.outlet, published: hit.published } : null;
    };
    for (const r of report) {
      const base = rowFor(r.id, r.name, r.pos);
      const res = reserve.find((v) => (v.id && r.id ? v.id === r.id : nameKey(v.name) === nameKey(r.name)));
      seen.add(r.id || nameKey(r.name));
      rows.push({ ...base, status: statusOf(r.status), reserve: res ? RESERVE_WORDS[res.code] : null, injury: r.injury, practice: practiceOf(r.practice), trail: x.trail[trailKey(r.week, team, playerKeyOf(r))] ?? [], headline: headlineFor(r.name) });
    }
    for (const v of reserve) {
      if (seen.has(v.id || nameKey(v.name))) continue;
      const base = rowFor(v.id, v.name, v.pos);
      // A reserve player shows only where he mattered: a skill player with games this season, or a lineman or defender who started.
      if (!(base.games > 0)) continue;
      rows.push({ ...base, status: "", reserve: RESERVE_WORDS[v.code], injury: "", practice: "", trail: [], headline: headlineFor(v.name) });
    }
    rows.sort((a, b) => Number(LISTED(b)) - Number(LISTED(a)) || (b.snap ?? -1) - (a.snap ?? -1) || (b.opp ?? -1) - (a.opp ?? -1) || a.name.localeCompare(b.name));

    const hurt = (id: string, name: string) => rows.some((r) => LISTED(r) && (id && r.id ? r.id === id : nameKey(r.name) === nameKey(name)));
    const cases: BenefitCase[] = [];
    for (const r of rows) {
      const pos = skillOf(r.pos);
      if (!pos || !r.starter) continue;
      // Listed (Out, Doubtful, reserve) or Questionable; mid-week, before the game statuses, a starter who missed
    // practice is shown "if he sits" too, but only a listed or Questionable starter's case is written to the record.
    if (!(LISTED(r) || r.status === "Questionable" || (r.status === "" && (r.practice === "DNP" || r.practice === "Limited")))) continue;
      const key = keyIn(h, r.id, r.name) ?? r.key;
      const cands = candidatesFor({ pos, id: r.id, name: r.name, chart, h, hurt });
      if (!cands.length) continue;
      const e = estimate({ pos, starter: key, cands, h, last });
      cases.push({ team, starter: { key, id: r.id, name: r.name, pos, status: r.reserve ?? r.status, injury: r.injury }, own: e.S, games: r.games, ifSits: !LISTED(r), list: e.list, top: e.top, depthNext: e.depthNext });
    }
    boards.set(team, { team, opp: g.opp, gameId: g.gameId, kickoff: g.kickoff, reportWeek, rows, cases, context: [] });
  }
  // Context only (no estimate): a starting defensive back or lineman out, and what it touches on the other side.
  for (const b of boards.values()) {
    const oppH = b.opp ? histSeason?.teams[b.opp] : undefined;
    const ownH = histSeason?.teams[b.team];
    for (const r of b.rows) {
      if (!LISTED(r) || !r.starter) continue;
      const word = r.reserve ?? r.status.toLowerCase();
      if (DB.has(r.pos) && b.opp) {
        const wr1 = leader(oppH, ["WR", "TE"], "tgt");
        b.context.push(`${r.name} (${r.pos}, ${pctWord(r.snap)} of snaps) is ${word}: ${b.opp}'s leading target${wr1 ? `, ${wr1.name} (${pctWord(wr1.v)} of targets),` : ""} faces a thinner secondary. Context only, no estimate.`);
      } else if (OL.has(r.pos)) {
        const qb = leader(ownH, ["QB"], "snap");
        b.context.push(`${r.name} (${r.pos}, ${pctWord(r.snap)} of snaps) is ${word}: thinner protection${qb ? ` for ${qb.name}` : ""}${b.opp ? ` against ${b.opp}` : ""}. Context only, no estimate.`);
      }
    }
  }
  return [...boards.values()];
}

function leader(h: TeamHistory | undefined, pos: Pos[], m: Metric): { name: string; v: number } | null {
  if (!h) return null;
  const recent = new Set(h.weeks.slice(-3).flatMap((tw) => Object.keys(tw.p).filter((k) => playedIn(tw, k))));
  const best = Object.entries(h.players)
    .filter(([k, p]) => pos.includes(p.pos) && recent.has(k))
    .map(([k, p]) => ({ name: p.name, v: profileOf(h, k).mean[m] ?? 0 }))
    .sort((a, b) => b.v - a.v)[0];
  return best ?? null;
}

// ---------------------------------------------------------------- the forward record (estimates table rows)

export type CaseDetail = {
  registerId: string;
  version: string;
  season: number;
  week: number;
  team: string;
  gameId: string;
  kickoff: string;
  starter: BenefitCase["starter"];
  own: Shares;
  ifSits: boolean;
  list: Estimate[];
  top: string | null;
  depthNext: string | null;
  basis: Basis | null;
  historyThrough: number | null;
  readAt: string;
  /** The other team of the game, and the injury-report week the status was read from (rows written from 2026-12-09). */
  opp?: string | null;
  reportWeek?: number | null;
  /** Which read of the injury report the row was written from (2026-12-25-models2-injury-report-pre-kickoff-read). */
  reportRead?: { kind: "core" | "pre-kickoff"; at: string } | null;
};

export type CaseRow = { subject: string; dueAt: string; detail: CaseDetail };

/** The rows one collector turn writes: every case of every team whose game kicks off 1 hour to 7 days from now, from INJ_FROM. */
export function caseRows(board: TeamInjuries[], season: number, week: number, historyThrough: number | null, now: number): CaseRow[] {
  const out: CaseRow[] = [];
  for (const t of board) {
    if (t.kickoff == null || !t.gameId || t.kickoff < INJ_FROM) continue;
    const hours = (t.kickoff - now) / 3600_000;
    if (hours < 1 || hours > 7 * 24) continue;
    for (const c of t.cases) {
      if (!c.starter.status) continue;
      // A week's row waits for that week's injury report (graderfix 2026-12-09). Early in week N the newest report on
      // file is still week N-1's, and a row written from it carried last week's status into this week's record; if the
      // player then came off the report, nothing rewrote the row and it stayed. Such a case is now written only once
      // the team's report is the game week's. If no report for the week has arrived by REPORT_WAIT_HOURS before
      // kickoff, the newest report on file is used, as the registered rule says ("the team's newest injury-report
      // week"); the row's detail says which week's report it was read from. A reserve-list case does not depend on
      // the report and is written as before.
      if (!RESERVE_STATUS.has(c.starter.status) && t.reportWeek !== week && hours > REPORT_WAIT_HOURS) continue;
      const top = c.list.find((e) => e.key === c.top);
      out.push({
        subject: `${season}|${week}|${t.team}|${c.starter.key}`,
        dueAt: new Date(t.kickoff + 36 * 3600_000).toISOString(),
        detail: {
          registerId: INJ_REGISTER_ID, version: INJ_VERSION, season, week, team: t.team, gameId: t.gameId, kickoff: new Date(t.kickoff).toISOString(),
          starter: c.starter, own: c.own, ifSits: c.ifSits, list: c.list, top: c.top, depthNext: c.depthNext, basis: top?.basis ?? null,
          historyThrough, readAt: new Date(now).toISOString(), opp: t.opp, reportWeek: t.reportWeek,
        },
      });
    }
  }
  return out;
}

/** The other team of an nflverse game id ("2026_14_DEN_KC": away then home); null when the id is not of that form. */
export function oppFromGameId(gameId: string, team: string): string | null {
  const parts = String(gameId ?? "").split("_");
  if (parts.length !== 4) return null;
  const [away, home] = [parts[2], parts[3]];
  return team === home ? away : team === away ? home : null;
}

export type Graded =
  | { kind: "case"; d: number | null; e: number | null; actual: Record<string, Shares>; dSnap: number | null; eSnap: number | null }
  | { kind: "qb"; actual: Record<string, Shares> }
  | { kind: "not a case"; why: "he played" | "not a new absence" | "team did not play" }
  | { kind: "ungraded"; why: string };

/**
 * Grades one written row from the stored table (inj-v1 test). Null while the week is not in the table yet (or the
 * snap file has not reached the game). A CASE: his team played, he played its previous game and not this one.
 */
export function gradeCase(d: CaseDetail, hist: UsageHistory | null, now: number, dueAt: number): Graded | null {
  const h = hist && hist.season === d.season ? hist.teams[d.team] : undefined;
  const reached = !!hist && hist.season === d.season && hist.throughWeek >= d.week && (hist.snapWeek ?? 0) >= d.week;
  if (!reached || !h) return now - dueAt > 21 * 86400_000 ? { kind: "ungraded", why: "the week was not in nflverse's files 21 days after the game" } : null;
  // THE WEEK MUST BE THERE FOR BOTH TEAMS OF THE GAME (graderfix 2026-12-09). throughWeek and snapWeek are league-wide
  // maxima: once Thursday's game is in nflverse's files they say "week N reached" while Sunday's teams have no week N
  // row yet, and such a row was graded "team did not play" for good. A row now waits until its own team's week and
  // its opponent's are both in the table with snap counts; only 21 days after it came due is a missing team week
  // read as "did not play" (a postponed or cancelled game), and a missing opponent no longer holds the grade.
  const late = now - dueAt > 21 * 86400_000;
  const tw = h.weeks.find((w) => w.w === d.week);
  if (!tw) return late ? { kind: "not a case", why: "team did not play" } : null;
  if (!tw.s) return late ? { kind: "ungraded", why: "no snap counts for the game 21 days after it" } : null;
  const opp = d.opp ?? oppFromGameId(d.gameId, d.team);
  if (opp && !late) {
    const ow = hist!.teams[opp]?.weeks.find((w) => w.w === d.week);
    if (!ow || !ow.s) return null;
  }
  const s = d.starter.key;
  if (playedIn(tw, s)) return { kind: "not a case", why: "he played" };
  const prev = [...h.weeks].filter((w) => w.w < d.week).pop();
  if (!prev || !playedIn(prev, s)) return { kind: "not a case", why: "not a new absence" };
  const actual: Record<string, Shares> = {};
  for (const c of d.list) actual[c.key] = playedIn(tw, c.key) ? sharesIn(tw, c.key) : zero();
  if (d.starter.pos === "QB") return { kind: "qb", actual };
  const delta = (k: string | null, m: Metric) => {
    const c = d.list.find((e) => e.key === k);
    const a = k ? actual[k]?.[m] : null;
    return c && a != null && c.before[m] != null ? a - c.before[m]! : null;
  };
  const dOf = (m: Metric) => {
    if (!d.top || !d.depthNext || d.top === d.depthNext) return null;
    const a = delta(d.top, m);
    const b = delta(d.depthNext, m);
    return a == null || b == null ? null : a - b;
  };
  const eOf = (m: Metric) => {
    const xs = d.list.filter((c) => actual[c.key]?.[m] != null && c.after[m] != null && c.before[m] != null);
    if (!xs.length) return null;
    const mae = (pick: (c: Estimate) => number) => xs.reduce((a, c) => a + Math.abs(pick(c) - actual[c.key][m]!), 0) / xs.length;
    return mae((c) => c.after[m]!) - mae((c) => c.before[m]!);
  };
  return { kind: "case", d: dOf("opp"), e: eOf("opp"), actual, dSnap: dOf("snap"), eSnap: eOf("snap") };
}

// ---------------------------------------------------------------- the tally and the judgement

export type GradedRow = { week: number; status: string; pos: string; basis: Basis | null; graded: Graded | null };

export type InjuryTally = {
  written: number;
  byStatus: Record<string, number>;
  cases: number;
  qb: number;
  notCases: Record<string, number>;
  ungraded: number;
  open: number;
  /** (a): cases where top-ranked and depth-next differ, and agree. */
  a: { n: number; agree: number; mean: number | null; t: number | null; permP: number | null };
  /** (b): all graded cases. */
  b: { n: number; mean: number | null; t: number | null };
  verdict: { a: "running" | "passed" | "did not pass" | "too few to tell" | "void"; b: "running" | "passed" | "did not pass" | "too few to tell" };
  need: number;
};

/** One-sided sign-flip permutation p by whole week (seed 20261208): the share of flips with t at least the observed. */
export function signFlipP(values: number[], weeks: Array<string | number>, draws = 1000, seed = 20261208): number | null {
  const obs = clusteredT(values, weeks).t;
  if (obs == null) return null;
  const rnd = mulberry32(seed);
  const groups = [...new Set(weeks)];
  let hits = 0;
  for (let i = 0; i < draws; i++) {
    const flip = new Map(groups.map((g) => [g, rnd() < 0.5 ? -1 : 1]));
    const t = clusteredT(values.map((v, j) => v * flip.get(weeks[j])!), weeks).t;
    if (t != null && t >= obs) hits++;
  }
  return hits / draws;
}

/** Holm over the two arms at a family-wise 0.05 (two-sided): the larger t needs 2.24, then the other 1.96. */
export function holm(tA: number | null, tB: number | null): { a: boolean; b: boolean } {
  const ta = tA ?? -Infinity;
  const tb = tB ?? -Infinity;
  const [first, second] = ta >= tb ? (["a", "b"] as const) : (["b", "a"] as const);
  const big = Math.max(ta, tb);
  const small = Math.min(ta, tb);
  const firstPass = big >= 2.24;
  const secondPass = firstPass && small >= 1.96;
  return { [first]: firstPass, [second]: secondPass } as { a: boolean; b: boolean };
}

/** `min` and `due`: algo11, for models2's own cell (at least 20 cases, judged when inj-v1 is). */
export function tally(rows: GradedRow[], now: number, opts: { min?: number; due?: boolean } = {}): InjuryTally {
  const byStatus: Record<string, number> = {};
  const notCases: Record<string, number> = {};
  let ungraded = 0;
  let open = 0;
  let qb = 0;
  const aVals: number[] = [];
  const aWeeks: number[] = [];
  const bVals: number[] = [];
  const bWeeks: number[] = [];
  let cases = 0;
  let agree = 0;
  for (const r of rows) {
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    const g = r.graded;
    if (!g) open++;
    else if (g.kind === "ungraded") ungraded++;
    else if (g.kind === "not a case") notCases[g.why] = (notCases[g.why] ?? 0) + 1;
    else if (g.kind === "qb") qb++;
    else {
      cases++;
      if (g.d == null) agree++;
      else {
        aVals.push(g.d);
        aWeeks.push(r.week);
      }
      if (g.e != null) {
        bVals.push(g.e);
        bWeeks.push(r.week);
      }
    }
  }
  const a = clusteredT(aVals, aWeeks);
  const b = clusteredT(bVals, bWeeks);
  const bT = b.t == null ? null : -b.t;
  const due = opts.due ?? (aVals.length >= INJ_NEED || now >= INJ_DEADLINE);
  const min = opts.min ?? INJ_MIN;
  const h = holm(a.mean != null && a.mean > 0 ? a.t : null, b.mean != null && b.mean < 0 ? bT : null);
  const permP = aVals.length ? signFlipP(aVals, aWeeks) : null;
  const verdictA = !due ? "running" : aVals.length < min ? "too few to tell" : h.a && permP != null && permP > 0.05 ? "void" : h.a ? "passed" : "did not pass";
  const verdictB = !due ? "running" : bVals.length < min ? "too few to tell" : h.b ? "passed" : "did not pass";
  return {
    written: rows.length, byStatus, cases, qb, notCases, ungraded, open,
    a: { n: aVals.length, agree, mean: a.mean, t: a.t, permP },
    b: { n: bVals.length, mean: b.mean, t: bT },
    verdict: { a: verdictA, b: verdictB },
    need: INJ_NEED,
  };
}
