// algo22: the arithmetic of the two NFL entries. Which rows are read is in register entries
// 2026-12-29-algo22-props-usage-matchup-rows and 2026-12-29-algo22-nfl-role-news-rows. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { rd, type OnceCell } from "../algo11/cells.ts";
import { binomialP, clusteredT, mulberry32, passes } from "../nfl-role-news.ts";
import { dirOf, matchupWord, nudged } from "../props-context.ts";
import { afterWeek } from "../props-score.ts";

/** The first UTC day that is wholly after the 2027 season's week 8 (the site's own date for those words). */
const LAST = new Date(afterWeek(2027, 8) + 86_400_000).toISOString().slice(0, 10);
export const propsRule = { needs: 400, fewest: 150, endsOn: LAST, t: 2, draws: 200, seed: 20261207, mayPass: 20 } as const;
export const roleRule = { needs: 150, fewest: 40, units: 100, endsOn: LAST, t: 1.96, controls: 3, draws: 200, seed: 20261207, mayPass: 20 } as const;
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const less = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------- props: usage and matchup
export type Side = "up" | "down";
export type PropUnit = { subject: string; game: string; kickoff: number; mid: number; side: Side | null; yes: boolean; stat: string };
export const gapOf = (u: { mid: number; yes: boolean }, side: Side) => { const y = u.yes ? 1 : 0; return (u.mid - y) ** 2 - (nudged(u.mid, side) - y) ** 2; };
type Gap = { game: string; kickoff: number; subject: string; gap: number };
/** Mean gap, t clustered by game, and the two halves by kickoff. */
function readGaps(xs: readonly Gap[]) {
  const o = [...xs].sort((a, b) => a.kickoff - b.kickoff || less(a.game, b.game) || less(a.subject, b.subject)), c = clusteredT(o.map((x) => x.gap), o.map((x) => x.game)), cut = Math.floor(o.length / 2);
  const halves = [mean(o.slice(0, cut).map((x) => x.gap)), mean(o.slice(cut).map((x) => x.gap))];
  return { ...c, halves, pass: c.mean != null && c.mean > 0 && c.t != null && c.t >= propsRule.t && halves.every((h) => h != null && h > 0) };
}
/** `pool`: every settled row of the games read, agreeing or not. */
export function propsRead(units: readonly PropUnit[], pool: readonly PropUnit[], draws: number = propsRule.draws) {
  const real = readGaps(units.map((u) => ({ ...u, gap: gapOf(u, u.side!) }))), games = new Map<string, { labels: Side[]; rows: PropUnit[] }>();
  for (const u of [...units].sort((a, b) => less(a.subject, b.subject))) { const g = games.get(u.game) ?? { labels: [], rows: [] }; g.labels.push(u.side!); games.set(u.game, g); }
  for (const r of [...pool].sort((a, b) => less(a.subject, b.subject))) games.get(r.game)?.rows.push(r);
  const rnd = mulberry32(propsRule.seed), list = [...games.entries()].sort(([a], [b]) => less(a, b));
  let fired = 0;
  for (let d = 0; d < draws; d++) {
    const out: Gap[] = [];
    for (const [, g] of list) {
      const left = [...g.rows];
      for (const side of g.labels) { if (!left.length) break; const [u] = left.splice(Math.floor(rnd() * left.length), 1); out.push({ ...u, gap: gapOf(u, side) }); }
    }
    if (readGaps(out).pass) fired++;
  }
  const word = units.length < propsRule.fewest ? "TOO FEW TO TELL" : fired > draws * (propsRule.mayPass / propsRule.draws) ? "VOID" : real.pass ? "PASS" : "NO EDGE";
  return { ...real, fired, draws, word };
}
export function propsCell(units: readonly PropUnit[], r: ReturnType<typeof propsRead>): OnceCell {
  return { rows: units.length, dueDays: r.groups, meanD: rd(r.mean, 6), t: rd(r.t, 3), z: null, halves: r.halves.map((h) => rd(h, 6)), p: null, enough: units.length >= propsRule.fewest, barsOk: r.word === "PASS", own: { verdict: r.word } };
}
export type PropContext = PropUnit & { last3: number | null; season: number | null; rank: number | null; teams: number };
export function propsAlso(units: readonly PropUnit[], pool: readonly PropContext[], r: ReturnType<typeof propsRead>) {
  const line = (xs: ReadonlyArray<{ mid: number; yes: boolean; side: Side | null; game: string }>) => { const c = clusteredT(xs.map((x) => gapOf(x, x.side!)), xs.map((x) => x.game)); return { units: xs.length, gap: rd(c.mean, 6), t: rd(c.t, 3), cameTrue: rd(mean(xs.map((x) => ((x.side === "up") === x.yes ? 1 : 0))), 4), priceSaid: rd(mean(xs.map((x) => (x.side === "up" ? x.mid : 1 - x.mid))), 4) }; };
  const by = (f: (u: PropUnit) => string) => Object.fromEntries([...new Set(units.map(f))].sort().map((k) => [k, line(units.filter((u) => f(u) === k))]));
  const alone = (f: (u: PropContext) => Side | null) => line(pool.filter((u) => u.side == null).map((u) => ({ ...u, side: f(u) })).filter((u) => u.side != null));
  return {
    chanceCheck: { draws: r.draws, passed: r.fired, allowed: propsRule.mayPass }, bySide: by((u) => u.side!), byStat: by((u) => u.stat),
    trendAlone: alone((u) => { const d = dirOf(u.last3, u.season, 0.03); return d === "up" || d === "down" ? d : null; }),
    matchupAlone: alone((u) => { const w = matchupWord(u.rank, u.teams); return w === "soft" ? "up" : w === "tough" ? "down" : null; }),
  };
}

// ---------------------------------------------------------------- role news
export type RoleEvent = { url: string; hash: string; key: string; team: string; game: string; week: string; kickoff: number; claim: "bigger" | "smaller"; storedAt: number; excess: number | null; raw: number | null; props: ReadonlyArray<{ subject: string; mid: number; hit: boolean | null }> };
export const byKickoff = (a: RoleEvent, b: RoleEvent) => a.kickoff - b.kickoff || less(a.game, b.game) || less(a.hash, b.hash);
export const NO_CHECK = "STAYS OPEN: its check on chance cannot be run, the games it needs are no longer stored";
/** What a draw makes of the events: each one's excess in another stored game of the same player, or null when he has none. */
export type Move = (e: RoleEvent, rnd: () => number) => { excess: number; week: string } | null;
export function roleRead(events: readonly RoleEvent[], move: Move, movable: number, draws: number = roleRule.draws) {
  const o = [...events].sort(byKickoff), used = o.filter((e) => e.excess != null), ex = used.map((e) => e.excess!), c = clusteredT(ex, used.map((e) => e.week)), pos = ex.filter((x) => x > 0).length;
  const cut = Math.floor(used.length / 2), halves = [mean(ex.slice(0, cut)), mean(ex.slice(cut))];
  let fired = 0;
  const check = movable >= roleRule.fewest, rnd = mulberry32(roleRule.seed);
  if (check) for (let d = 0; d < draws; d++) {
    const got = used.map((e) => move(e, rnd)).filter((x) => x != null);
    if (passes(got.map((x) => x.excess), got.map((x) => x.week))) fired++;
  }
  const good = passes(ex, used.map((e) => e.week)) && halves.every((h) => h != null && h > 0);
  const wordA = events.length < roleRule.fewest ? "TOO FEW TO TELL" : !check ? NO_CHECK : fired > draws * (roleRule.mayPass / roleRule.draws) ? "VOID" : good ? "PASSED" : "DID NOT PASS";
  const seen = new Set<string>(), units: Array<{ game: string; v: number }> = [];
  for (const e of o) for (const p of e.props) {
    if (p.hit == null || seen.has(`${p.subject}|${e.claim}`)) continue;
    seen.add(`${p.subject}|${e.claim}`);
const off = (p.hit ? 1 : 0) - p.mid;
    units.push({ game: p.subject.split("|")[0], v: e.claim === "bigger" ? off : -off });
  }
  const b = clusteredT(units.map((u) => u.v), units.map((u) => u.game)), wordB = units.length < roleRule.units ? "TOO FEW TO TELL" : b.mean! > 0 && b.t != null && b.t >= roleRule.t ? "PASSED" : "DID NOT PASS";
  return { events: events.length, used: used.length, a: { mean: c.mean, t: c.t, positive: pos, binomialP: binomialP(pos, ex.length), halves, fired, draws: check ? draws : 0, movable, word: wordA }, b: { units: units.length, mean: b.mean, t: b.t, word: wordB }, weeks: c.groups };
}
export function roleCell(r: ReturnType<typeof roleRead>): OnceCell {
  return { rows: r.events, dueDays: r.weeks, meanD: rd(r.a.mean, 6), t: rd(r.a.t, 3), z: null, halves: r.a.halves.map((h) => rd(h, 6)), p: null, enough: r.events >= roleRule.fewest, barsOk: r.a.word === "PASSED" && r.b.word === "PASSED", own: { "a, snap share": r.a.word, "b, prop price": r.b.word } };
}
