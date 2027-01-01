// models8 (prediction models round 8, 2026-12-26): the props gate's EXAM units' three chances, register entry
// 2026-12-26-models8-props-gate-exam-reader (amending 2026-12-02-props-model-gate). Pure: no server, no network, no clock.
//
//   stacked  = stacked(crowd, gate-v1's chance, frozen b); a unit the model cannot price keeps the crowd (amendment (vi));
//   shuffled = placebo (2): 200 draws of a same-position teammate's inputs (latest team before the week, a carry or a
//              target in one of the team's last two games, priced by gate-v1 at this stat) at THIS unit's rung, game
//              term and crowd, a fixed seeded draw per run; no pool, no shuffled chances (left out of (2) only);
//   lagged   = placebo (3): every input one week earlier (games before week - 1, week - 1's injury list, the team's
//              previous game row written before this unit's T-6h); the crowd where the lagged model cannot price.
// The player is identified exactly as the freeze identified LEARN units (models7/freeze.server.ts priceUnit): from
// games before the unit's week only, the one matched player whose team plays within 1.5 days of the unit's day.
// Nothing here reads an outcome: the result word only sorts a unit into "built" or "left out", and the hash covers
// chances only.
import { createHash } from "node:crypto";
import { stacked } from "../props-gate.ts";
import { nameKey } from "../props-book-line.ts";
import type { Stat } from "../props-score.ts";
import { buildIndex, impliedFromRow, modelChance, weekdayOf, type Index, type MGame, type Params, type Pos } from "../models7/props-model.ts";

export const SHUFFLE_RUNS = 200;
export const EXAM_STATS: Stat[] = ["rush", "recyds", "rec"];

export type Injuries = Record<string, Array<{ name: string; status: string }>>;
export type GameRow = { made_at: string | Date; detail: unknown };

/** One frozen exam unit as the reader needs it (no quote ladder, no outcome beyond its result word). */
export type ExamRow = { subject: string; game: string; stat: Stat; season: number; week: number; phase: string; player: string; threshold: number; kickoffDay: string; t6: string | null; crowd: number | null; wide: boolean; result: string | null; source: string };

export type ExamUnit = {
  subject: string;
  game: string;
  stat: Stat;
  week: number;
  /** built: the three chances exist; waiting: the week's injury report is not read yet; left out: wide, no quote, part value or unsettled. */
  state: "built" | "waiting" | "left out";
  why: string;
  crowd: number | null;
  pos: Pos | null;
  team: string | null;
  model: number | null;
  stackedChance: number | null;
  shuffledChances: number[] | null;
  poolSize: number;
  laggedModel: number | null;
  laggedChance: number | null;
  gameTerm: boolean;
  laggedGameTerm: boolean;
  shareOut: boolean;
};

/** mulberry32 from a 32-bit seed. */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The registered seed: the first 32 bits of sha256(subject + "|" + run). */
export const seedOf = (subject: string, run: number) => createHash("sha256").update(`${subject}|${run}`).digest().readUInt32BE(0);

/** Which partner each of the 200 runs draws, for a pool of `n` partners: one uniform draw per run from its own seed. */
export function draws(subject: string, n: number, runs = SHUFFLE_RUNS): number[] {
  if (n <= 0) return [];
  return Array.from({ length: runs }, (_, s) => Math.min(n - 1, Math.floor(mulberry32(seedOf(subject, s))() * n)));
}

/** The player of a unit, from games before its week only (as the freeze's priceUnit). */
export function identify(ix: Index, games: MGame[], unit: { player: string; week: number; kickoffDay: string }): { pid: string; team: string; game: MGame } | { why: string } {
  const key = nameKey(unit.player);
  const pids = [...ix.names].filter(([, n]) => nameKey(n.name) === key).map(([pid]) => pid);
  const day = Date.parse(`${unit.kickoffDay}T12:00:00Z`);
  const gameOf = (team: string) => games.find((g) => g.week === unit.week && (g.home === team || g.away === team) && (!g.date || Math.abs(Date.parse(`${g.date}T12:00:00Z`) - day) <= 1.5 * 86400000));
  const matched = pids.filter((pid) => gameOf(ix.names.get(pid)!.team));
  if (matched.length !== 1) return { why: matched.length ? "name matches more than one player" : pids.length ? "no game for the player's team that day" : "name not matched" };
  const team = ix.names.get(matched[0])!.team;
  return { pid: matched[0], team, game: gameOf(team)! };
}

/** Players of the team listed Out or Doubtful for a Sunday game (pids from the index's names); empty otherwise. */
export function outPidsOf(ix: Index, team: string, list: Array<{ name: string }> | null | undefined, sunday: boolean): Set<string> {
  const out = new Set<string>();
  if (!sunday || !list?.length) return out;
  const listed = new Set(list.map((r) => nameKey(r.name)));
  for (const [p, n] of ix.names) if (n.team === team && listed.has(nameKey(n.name))) out.add(p);
  return out;
}

/** Placebo (2)'s pool: other players of the position whose latest team is `team` and who had volume in its last two games. */
export function partnerPool(ix: Index, pid: string, team: string, pos: Pos, posOf: (pid: string) => Pos | null): string[] {
  const recent = (ix.team.get(team) ?? []).slice(0, 2);
  const pool = new Set<string>();
  for (const w of recent) for (const q of w.pids) if (q !== pid && posOf(q) === pos && ix.names.get(q)?.team === team) pool.add(q);
  return [...pool].sort();
}

/** The team's previous game before `week` (most recent), or null. */
export function previousGame(games: MGame[], team: string, week: number): MGame | null {
  return games.filter((g) => g.week < week && (g.home === team || g.away === team)).sort((a, b) => b.week - a.week)[0] ?? null;
}

export type ExamArgs = {
  rows: ExamRow[];
  /** The season's games with the model's team codes (teamCode already applied). */
  games: MGame[];
  posOf: (pid: string) => Pos | null;
  gameRows: Map<string, GameRow>;
  /** The injury list of a week, by "week|team"; null for a week whose report has not been read. */
  injuriesOf: (week: number) => Injuries | null;
  params: Params;
  b: number;
  /**
   * audit36: true only in the decision step, after the Super Bowl. The reader entry's (b): a week whose report is not had by
   * the decision date is priced with the share-out off. Only for the playoffs (week 19 on), which neither the site's injury
   * read nor the season record covers, and only while the record holds no game of that week: no player can then be placed,
   * so each such unit keeps the crowd's chance whatever a report would say.
   */
  atDecision?: boolean;
};
/** The last week the site's injury read and the season record cover. */
export const LAST_COVERED_WEEK = 18;

/** Every exam unit's state and chances. */
export function examUnits(a: ExamArgs): ExamUnit[] {
  const indexes = new Map<string, Index>();
  const ixOf = (stat: Stat, week: number) => {
    const k = `${stat}|${week}`;
    if (!indexes.has(k)) indexes.set(k, buildIndex(a.games, week, stat));
    return indexes.get(k)!;
  };
  const out: ExamUnit[] = [];
  for (const r of a.rows) {
    const base: ExamUnit = { subject: r.subject, game: r.game, stat: r.stat, week: r.week, state: "left out", why: "", crowd: r.crowd, pos: null, team: null, model: null, stackedChance: null, shuffledChances: null, poolSize: 0, laggedModel: null, laggedChance: null, gameTerm: false, laggedGameTerm: false, shareOut: false };
    if (!EXAM_STATS.includes(r.stat)) { out.push({ ...base, why: "not a gate stat" }); continue; }
    if (r.wide) { out.push({ ...base, why: "wide quote" }); continue; }
    if (r.crowd == null || !Number.isFinite(r.crowd)) { out.push({ ...base, why: "no quote" }); continue; }
    if (r.result !== "yes" && r.result !== "no") { out.push({ ...base, why: r.result && r.result !== "unsettled" ? "part value" : "unsettled" }); continue; }
    const injuries = a.injuriesOf(r.week) ?? (a.atDecision && r.week > LAST_COVERED_WEEK && !a.games.some((g) => g.week === r.week) ? {} : null);
    if (!injuries) { out.push({ ...base, state: "waiting", why: "injury report not read" }); continue; }
    const crowd = r.crowd;
    const ix = ixOf(r.stat, r.week);
    const who = identify(ix, a.games, r);
    const crowdOnly = (why: string, extra: Partial<ExamUnit> = {}): ExamUnit => ({ ...base, state: "built", why, stackedChance: crowd, laggedChance: crowd, ...extra });
    if ("why" in who) { out.push(crowdOnly(who.why)); continue; }
    const pos = a.posOf(who.pid);
    if (!pos) { out.push(crowdOnly("no position", { team: who.team })); continue; }
    const priceTime = r.t6 ? Date.parse(r.t6) : NaN;
    const isHome = who.game.home === who.team;
    const implied = Number.isFinite(priceTime) ? impliedFromRow(a.gameRows.get(who.game.id), isHome, priceTime) : null;
    const sunday = weekdayOf(r.kickoffDay) === 0;
    const outPids = outPidsOf(ix, who.team, injuries[`${r.week}|${who.team}`], sunday);
    const inputs = { team: who.team, pos, stat: r.stat, threshold: r.threshold, implied, outPids, posOf: a.posOf };
    const real = modelChance(ix, a.params, { pid: who.pid, ...inputs });
    // Placebo (3): every input one week earlier; the identity and the Sunday rule are this unit's own.
    const lagIx = ixOf(r.stat, r.week - 1);
    const prev = previousGame(a.games, who.team, r.week);
    const lagImplied = prev && Number.isFinite(priceTime) ? impliedFromRow(a.gameRows.get(prev.id), prev.home === who.team, priceTime) : null;
    const lagInjuries = a.injuriesOf(r.week - 1) ?? {};
    const lagOut = outPidsOf(lagIx, who.team, lagInjuries[`${r.week - 1}|${who.team}`], sunday);
    const lag = modelChance(lagIx, a.params, { pid: who.pid, team: who.team, pos, stat: r.stat, threshold: r.threshold, implied: lagImplied, outPids: lagOut, posOf: a.posOf });
    const laggedChance = lag.chance == null ? crowd : stacked(crowd, lag.chance, a.b);
    const common = { pos, team: who.team, laggedModel: lag.chance, laggedChance, gameTerm: implied != null, laggedGameTerm: lagImplied != null };
    if (real.chance == null) { out.push(crowdOnly(real.why, common)); continue; }
    // Placebo (2): the partner's inputs at this unit's rung, game term and crowd.
    const pool = partnerPool(ix, who.pid, who.team, pos, a.posOf)
      .map((q) => ({ q, chance: modelChance(ix, a.params, { pid: q, ...inputs }).chance }))
      .filter((p): p is { q: string; chance: number } => p.chance != null);
    const shuffledChances = pool.length ? draws(r.subject, pool.length).map((i) => stacked(crowd, pool[i].chance, a.b)) : null;
    out.push({ ...base, ...common, state: "built", why: real.why, model: real.chance, stackedChance: stacked(crowd, real.chance, a.b), shuffledChances, poolSize: pool.length, shareOut: (real.shareOut ?? 0) > 0 });
  }
  return out;
}

/** One hash over every unit's three chances (no outcome): it must repeat on two reads with no unit added. */
export function chancesHash(units: ExamUnit[], b: number, paramsHash: string): string {
  const f = (v: number | null) => (v == null ? null : v.toFixed(9));
  const rows = [...units].sort((x, y) => x.subject.localeCompare(y.subject)).map((u) => [u.subject, u.state, f(u.stackedChance), f(u.laggedChance), u.shuffledChances ? createHash("sha256").update(u.shuffledChances.map((p) => p.toFixed(9)).join(",")).digest("hex").slice(0, 16) : null]);
  return createHash("sha256").update(JSON.stringify({ b: b.toFixed(9), paramsHash, rows })).digest("hex");
}

const bump = (o: Record<string, number>, k: string) => (o[k] = (o[k] ?? 0) + 1);

/** Counts for the read-only check: by week and stat, by state and reason, placebo coverage. Nothing joined to an outcome. */
export function examSummary(units: ExamUnit[]) {
  const byWeek: Record<string, { units: number; built: number; priced: number; waiting: number; leftOut: number }> = {};
  const byStat: Record<string, { units: number; priced: number; withPartners: number }> = {};
  const offByReason: Record<string, number> = {};
  const leftOutByReason: Record<string, number> = {};
  const noPartner: Record<string, number> = {};
  for (const u of units) {
    const w = (byWeek[`w${u.week}`] ??= { units: 0, built: 0, priced: 0, waiting: 0, leftOut: 0 });
    const s = (byStat[u.stat] ??= { units: 0, priced: 0, withPartners: 0 });
    w.units += 1;
    s.units += 1;
    if (u.state === "waiting") w.waiting += 1;
    if (u.state === "left out") {
      w.leftOut += 1;
      bump(leftOutByReason, u.why);
    }
    if (u.state !== "built") continue;
    w.built += 1;
    if (u.model != null) {
      w.priced += 1;
      s.priced += 1;
      if (u.shuffledChances) s.withPartners += 1;
      else bump(noPartner, `${u.stat} ${u.pos}`);
    } else bump(offByReason, u.why);
  }
  const built = units.filter((u) => u.state === "built");
  const priced = built.filter((u) => u.model != null);
  return {
    units: units.length,
    built: built.length,
    priced: priced.length,
    waiting: units.filter((u) => u.state === "waiting").length,
    leftOut: units.filter((u) => u.state === "left out").length,
    byWeek,
    byStat,
    offByReason,
    leftOutByReason,
    gameTerm: { on: built.filter((u) => u.gameTerm).length, off: built.filter((u) => !u.gameTerm).length },
    shareOutUnits: built.filter((u) => u.shareOut).length,
    ownOut: built.filter((u) => u.why === "listed out").length,
    placeboShuffle: { withPartners: priced.filter((u) => u.shuffledChances).length, noPartner: priced.filter((u) => !u.shuffledChances).length, noPartnerByStatPos: noPartner, medianPool: median(priced.filter((u) => u.poolSize > 0).map((u) => u.poolSize)) },
    placeboLag: { units: built.length, lagPriced: built.filter((u) => u.laggedModel != null).length, lagCrowd: built.filter((u) => u.laggedModel == null).length, lagGameTermOn: built.filter((u) => u.laggedGameTerm).length },
  };
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

/** Register (b): nothing is decided while any exam unit waits for its week's injury report. */
export const readyToDecide = (units: ExamUnit[]) => units.every((u) => u.state !== "waiting");

/** The units in decideGate's shape, for the decision after the Super Bowl (a later, separate step). */
export function forDecision(rows: ExamRow[], units: ExamUnit[]) {
  const by = new Map(units.map((u) => [u.subject, u]));
  return rows.map((r) => {
    const u = by.get(r.subject);
    return { key: r.subject, game: r.game, stat: r.stat, player: r.player, team: u?.team ?? null, pos: u?.pos ?? null, season: r.season, week: r.week, phase: r.phase, crowd: r.crowd, wide: r.wide, result: r.result, played: null, stackedChance: u?.stackedChance ?? null, shuffledChances: u?.shuffledChances ?? null, laggedChance: u?.laggedChance ?? null };
  });
}
