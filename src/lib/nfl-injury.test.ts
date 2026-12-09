// The injury section's pure rules (nfl-injury.ts, inj-v1 of 2026-12-08-nfl-injury-benefit-forward) on hand-built
// tables, each figure worked out by hand. No network.
//   node --experimental-strip-types --test src/lib/nfl-injury.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildBoard, candidatesFor, caseRows, estimate, genericAfter, gradeCase, holm, oppFromGameId, isStarter, mergeTrail, practiceOf, profileOf, signFlipP, statusOf, tally,
  INJ_FROM, INJ_KIND, INJ_REGISTER_ID, PRIOR_GAMES, type CaseDetail, type Chart, type GradedRow, type Shares, type Trail,
} from "./nfl-injury.ts";
import { historyOf, type GameLine, type TeamHistory, type UsageHistory } from "./outside/nflverse-history.ts";
import type { Injury } from "./nfl-data.ts";
import type { Pos } from "./outside/nflverse-usage.ts";

const close = (a: number | null | undefined, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} vs ${b}`);

type P = [string, Pos];
/** A team table from week rows: each player's [snap, targets, carries]; team totals are the sums. */
function team(players: Record<string, P>, weeks: Array<Record<string, GameLine>>, first = 1): TeamHistory {
  return {
    players: Object.fromEntries(Object.entries(players).map(([k, [name, pos]]) => [k, { name, pos }])),
    weeks: weeks.map((p, i) => ({ w: first + i, s: true, tgt: Object.values(p).reduce((a, l) => a + l[1], 0), car: Object.values(p).reduce((a, l) => a + l[2], 0), p })),
  };
}
const hist = (season: number, teams: Record<string, TeamHistory>, throughWeek?: number): UsageHistory => ({
  season, throughWeek: throughWeek ?? Math.max(...Object.values(teams).flatMap((t) => t.weeks.map((w) => w.w))), snapWeek: throughWeek ?? Math.max(...Object.values(teams).flatMap((t) => t.weeks.map((w) => w.w))), teams, others: {},
});

// KC: WR1 "a" misses week 4; b is next on the depth chart; t is the tight end; r the back; q the quarterback.
const KC_PLAYERS: Record<string, P> = { a: ["Al Alpha", "WR"], b: ["Bo Beta", "WR"], c: ["Cy Gamma", "WR"], t: ["Ty End", "TE"], r: ["Ray Back", "RB"], q: ["Quinn Arm", "QB"] };
const withA: Record<string, GameLine> = { a: [0.9, 10, 0], b: [0.7, 5, 0], c: [0.4, 2, 0], t: [0.8, 3, 0], r: [0.6, 2, 18], q: [1, 0, 2] };
const withoutA: Record<string, GameLine> = { b: [0.9, 9, 0], c: [0.7, 5, 0], t: [0.85, 5, 0], r: [0.6, 3, 20], q: [1, 0, 2] };
const KC = team(KC_PLAYERS, [withA, withA, withA, withoutA, withA, withA]);
const CHART: Chart = { WR: [{ id: "a", name: "Al Alpha" }, { id: "b", name: "Bo Beta" }, { id: "c", name: "Cy Gamma" }], TE: [{ id: "t", name: "Ty End" }], RB: [{ id: "r", name: "Ray Back" }], QB: [{ id: "q", name: "Quinn Arm" }, { id: "q2", name: "Sam Backup" }] };

test("the register entry exists and names this version", () => {
  const reg = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8"));
  const e = reg.entries.find((x: { id: string }) => x.id === INJ_REGISTER_ID);
  assert.ok(e, "registered");
  assert.match(e.rule, /inj-v1/);
  assert.match(e.data, new RegExp(INJ_KIND));
  assert.match(e.family, /nfl-role-news/);
  assert.equal(INJ_FROM, Date.parse("2026-12-09T00:00:00Z"));
});

test("report words: status and practice", () => {
  assert.equal(statusOf("Out"), "Out");
  assert.equal(statusOf("Doubtful"), "Doubtful");
  assert.equal(statusOf("Questionable"), "Questionable");
  assert.equal(statusOf(""), "");
  assert.equal(practiceOf("Did Not Participate In Practice"), "DNP");
  assert.equal(practiceOf("Limited Participation in Practice"), "Limited");
  assert.equal(practiceOf("Full Participation in Practice"), "Full");
  assert.equal(practiceOf(""), "");
});

test("the practice trail: one step per New York day, rewritten the same day, old weeks dropped", () => {
  const row = (practice: string, status = "", week = 14): Injury => ({ id: "a", name: "Al Alpha", team: "KC", pos: "WR", week, status, practice, injury: "Hamstring" });
  const trail: Trail = { "12|KC|a": [{ d: "2026-11-27", p: "DNP", s: "Out" }] };
  assert.equal(mergeTrail(trail, [row("Did Not Participate In Practice")], Date.parse("2026-12-10T12:00:00Z")), true);
  assert.equal(mergeTrail(trail, [row("Did Not Participate In Practice")], Date.parse("2026-12-10T20:00:00Z")), false, "same day, same words");
  mergeTrail(trail, [row("Limited Participation in Practice")], Date.parse("2026-12-11T12:00:00Z"));
  mergeTrail(trail, [row("Full Participation in Practice", "Questionable")], Date.parse("2026-12-12T12:00:00Z"));
  mergeTrail(trail, [row("Full Participation in Practice", "Doubtful")], Date.parse("2026-12-12T20:00:00Z"));
  assert.deepEqual(trail["14|KC|a"], [{ d: "2026-12-10", p: "DNP", s: "" }, { d: "2026-12-11", p: "Limited", s: "" }, { d: "2026-12-12", p: "Full", s: "Doubtful" }]);
  assert.equal(trail["12|KC|a"], undefined, "week 12 is more than one behind week 14");
});

test("historyOf: snap rows join the statistics id by name and team; team totals are sums of targets and carries", () => {
  const stats = [
    { id: "00-1", name: "Al Alpha", pos: "WR", team: "KC", week: 1, targets: 8, carries: 0 },
    { id: "00-2", name: "Ray Back Jr.", pos: "RB", team: "KC", week: 1, targets: 2, carries: 15 },
    { id: "00-3", name: "Lin Man", pos: "T", team: "KC", week: 1, targets: 0, carries: 0 },
  ].map((r) => ({ ...r, targetShare: null, airYards: 0, receptions: 0, recYards: 0, rushYards: 0, tds: 0, passAtt: 0, passYards: 0, passTds: 0 }));
  const snaps = [
    { pfr: "AlphAl00", name: "Al Alpha", pos: "WR", team: "KC", week: 1, snaps: 60, pct: 0.92 },
    { pfr: "BackRa00", name: "Ray Back", pos: "RB", team: "KC", week: 1, snaps: 40, pct: 0.61 },
    { pfr: "DeepDe00", name: "Deep Guy", pos: "WR", team: "KC", week: 1, snaps: 5, pct: 0.08 },
  ];
  const others = [{ name: "Cor Back", pos: "CB", team: "KC", week: 1, pct: 0.97 }, { name: "Cor Back", pos: "CB", team: "KC", week: 2, pct: 0.89 }];
  const h = historyOf(2026, snaps, stats, others)!;
  const tw = h.teams.KC.weeks[0];
  assert.equal(tw.tgt, 10);
  assert.equal(tw.car, 15);
  assert.deepEqual(tw.p["00-1"], [0.92, 8, 0]);
  assert.deepEqual(tw.p["00-2"], [0.61, 2, 15], "Ray Back and Ray Back Jr. are one player");
  assert.deepEqual(tw.p["n:deep guy"], [0.08, 0, 0], "a snap row with no statistics row keeps a name key");
  assert.equal(tw.s, true);
  assert.equal(h.teams.KC.players["00-3"], undefined, "linemen are not in the skill table");
  assert.deepEqual(h.others.KC["cor back"], { name: "Cor Back", pos: "CB", g: 2, share: 0.93 });
});

test("starter: at least half the snaps over 2+ games played; else the depth chart's first", () => {
  assert.equal(isStarter(profileOf(KC, "a"), "WR", CHART, "a", "Al Alpha"), true);
  assert.equal(isStarter(profileOf(KC, "c"), "WR", CHART, "c", "Cy Gamma"), false, "40% of snaps");
  const none = profileOf(undefined, "x");
  assert.equal(isStarter(none, "WR", CHART, "b", "Bo Beta"), true, "second WR on the chart, no snap record");
  assert.equal(isStarter(none, "WR", CHART, "c", "Cy Gamma"), false, "third WR");
  assert.equal(isStarter(none, "QB", CHART, "q2", "Sam Backup"), false);
});

test("candidates: next three on the chart, then the absorbing group by opportunity share; hurt players left out", () => {
  const c = candidatesFor({ pos: "WR", id: "a", name: "Al Alpha", chart: CHART, h: KC, hurt: () => false });
  assert.deepEqual(c.map((x) => [x.key, x.fromDepth]), [["b", true], ["c", true], ["t", false]], "WR out: b and c from the chart, then the TE (the back is not in a WR's group)");
  const hurt = candidatesFor({ pos: "WR", id: "a", name: "Al Alpha", chart: CHART, h: KC, hurt: (id) => id === "b" });
  assert.deepEqual(hurt.map((x) => x.key), ["c", "t"]);
  const qb = candidatesFor({ pos: "QB", id: "q", name: "Quinn Arm", chart: CHART, h: KC, hurt: () => false });
  assert.deepEqual(qb.map((x) => x.key), ["q2", "a", "b", "t", "c", "r"], "QB out: the next QB, then pass catchers by target share");
});

test("estimate with one game without him this season: blend of that game and the rule, worth 2 games", () => {
  const cands = candidatesFor({ pos: "WR", id: "a", name: "Al Alpha", chart: CHART, h: KC, hurt: () => false });
  const e = estimate({ pos: "WR", starter: "a", cands, h: KC, last: undefined });
  const b = e.list.find((x) => x.key === "b")!;
  // BEFORE (5 games with a): targets+carries 5 of 52 (10+5+2+3+2+0 tgt=22, car 18+2=20... team = 22+20 = 42) -> 5/42.
  close(b.before.opp, Math.round((5 / 42) * 1e4) / 1e4);
  // S (a's own) = 10/42; generic for b (next man) = 5/42 + 0.5 * 10/42 = 10/42.
  // Without game (week 4): team tgt 22, car 22 -> 44; b had 9 -> 9/44.
  const want = (1 * (9 / 44) + PRIOR_GAMES * (10 / 42)) / (1 + PRIOR_GAMES);
  close(b.after.opp, Math.round(want * 1e4) / 1e4);
  assert.equal(b.basis, "this season");
  assert.equal(b.n, 1);
  // Snap share: without-game 0.9; generic min(0.95, 0.7 + 0.6 * 0.9) = 0.95 -> (0.9 + 2 * 0.95) / 3.
  close(b.after.snap, Math.round(((0.9 + 2 * 0.95) / 3) * 1e4) / 1e4);
  assert.equal(e.depthNext, "b");
  assert.ok(e.top, "a top-ranked candidate");
  const gains = e.list.map((x) => x.gain!);
  assert.deepEqual(gains, [...gains].sort((x, y) => y - x), "ranked by gain");
});

test("generic rule: next man gets half, others 30% in proportion, 20% unassigned; QB out moves only the backup", () => {
  const S: Shares = { snap: 0.9, opp: 0.2, tgt: 0.3, car: 0 };
  const cands = [
    { key: "b", id: "b", name: "B", pos: "WR" as Pos, fromDepth: true, before: { snap: 0.7, opp: 0.1, tgt: 0.15, car: 0 } },
    { key: "c", id: "c", name: "C", pos: "WR" as Pos, fromDepth: true, before: { snap: 0.4, opp: 0.05, tgt: 0.05, car: 0 } },
    { key: "t", id: "t", name: "T", pos: "TE" as Pos, fromDepth: false, before: { snap: 0.8, opp: 0.15, tgt: 0.15, car: 0 } },
  ];
  const g = genericAfter("WR", S, cands);
  close(g[0].opp, 0.1 + 0.1);
  close(g[1].opp, 0.05 + 0.3 * 0.2 * (0.05 / 0.2));
  close(g[2].opp, 0.15 + 0.3 * 0.2 * (0.15 / 0.2));
  close(g[0].snap, 0.95, 1e-12);
  close(g[1].snap, 0.4);
  const moved = g.reduce((a, x, i) => a + (x.opp! - cands[i].before.opp), 0);
  close(moved, 0.8 * 0.2, 1e-12);
  const q = genericAfter("QB", { snap: 1, opp: 0.05, tgt: 0, car: 0.1 }, [
    { key: "q2", id: "q2", name: "Q2", pos: "QB", fromDepth: true, before: { snap: 0, opp: 0, tgt: 0, car: 0 } },
    { key: "a", id: "a", name: "A", pos: "WR", fromDepth: false, before: { snap: 0.9, opp: 0.24, tgt: 0.45, car: 0 } },
  ]);
  assert.deepEqual(q[0], { snap: 1, opp: 0.05, tgt: 0, car: 0.1 });
  assert.deepEqual(q[1], { snap: 0.9, opp: 0.24, tgt: 0.45, car: 0 });
});

test("last season's games are used only when this season has none, and only for the same two players on this team", () => {
  const now = team({ a: ["Al Alpha", "WR"], b: ["Bo Beta", "WR"] }, [{ a: [0.9, 10, 0], b: [0.6, 4, 0] }, { a: [0.9, 10, 0], b: [0.6, 4, 0] }]);
  const last = team({ a: ["Al Alpha", "WR"], b: ["Bo Beta", "WR"] }, [{ a: [0.9, 10, 0], b: [0.6, 4, 0] }, { b: [0.95, 12, 0] }, { b: [0.9, 10, 0] }]);
  const cands = candidatesFor({ pos: "WR", id: "a", name: "Al Alpha", chart: CHART, h: now, hurt: () => false });
  const e = estimate({ pos: "WR", starter: "a", cands, h: now, last });
  const b = e.list.find((x) => x.key === "b")!;
  assert.equal(b.basis, "last season");
  assert.equal(b.n, 2);
  // Last season without a: 12/12 and 10/10 -> 1.0 each; generic 4/14 + 0.5 * 10/14 = 9/14.
  close(b.after.opp, Math.round(((2 * 1 + 2 * (9 / 14)) / 4) * 1e4) / 1e4);
  const none = estimate({ pos: "WR", starter: "a", cands, h: now, last: undefined });
  assert.equal(none.list.find((x) => x.key === "b")!.basis, "depth chart only");
});

test("a game he left early (under half his usual snaps) counts as a game without him", () => {
  const h = team({ a: ["Al Alpha", "WR"], b: ["Bo Beta", "WR"] }, [{ a: [0.9, 10, 0], b: [0.6, 4, 0] }, { a: [0.9, 10, 0], b: [0.6, 4, 0] }, { a: [0.2, 1, 0], b: [0.9, 9, 0] }]);
  const cands = candidatesFor({ pos: "WR", id: "a", name: "Al Alpha", chart: CHART, h, hurt: () => false });
  const b = estimate({ pos: "WR", starter: "a", cands, h, last: undefined }).list.find((x) => x.key === "b")!;
  assert.equal(b.basis, "this season");
  assert.equal(b.leftEarly, 1);
});

const KICK = Date.parse("2026-12-14T18:00:00Z");
const games = [{ id: "2026_14_DEN_KC", home: "KC", away: "DEN", kickoff: KICK, played: false }];
const report = (rows: Array<Partial<Injury> & { id: string; name: string; pos: string }>): Injury[] => rows.map((r) => ({ team: "KC", week: 14, status: "", practice: "", injury: "", ...r }));

test("board: rows sorted by share so far; Out starters get a case, Questionable 'if he sits', a starting CB is context for the other side", () => {
  const DEN = team({ d1: ["Dee Wide", "WR"], d2: ["Den Two", "WR"] }, [{ d1: [0.9, 9, 0], d2: [0.7, 3, 0] }, { d1: [0.9, 9, 0], d2: [0.7, 3, 0] }]);
  const h = { ...hist(2026, { KC, DEN }), others: { KC: { "cor back": { name: "Cor Back", pos: "CB", g: 6, share: 0.95 } } } };
  const board = buildBoard({
    season: 2026, week: 14, games,
    report: report([
      { id: "c", name: "Cy Gamma", pos: "WR", status: "Out", injury: "Ankle" },
      { id: "a", name: "Al Alpha", pos: "WR", status: "Out", injury: "Hamstring", practice: "Did Not Participate In Practice" },
      { id: "r", name: "Ray Back", pos: "RB", status: "Questionable", injury: "Knee" },
      { id: "x", name: "Cor Back", pos: "CB", status: "Doubtful", injury: "Groin" },
    ]),
    reserve: [], chart: { KC: CHART }, history: h, last: null, trail: {},
    headlines: [{ key: "al alpha", team: "KC", title: "Chiefs' Al Alpha: Ruled out", url: "https://www.cbssports.com/x", outlet: "CBS Sports", published: "2026-12-12T15:00:00Z" }],
  });
  const kc = board.find((t) => t.team === "KC")!;
  assert.deepEqual(kc.rows.map((r) => r.name), ["Cor Back", "Al Alpha", "Cy Gamma", "Ray Back"], "listed first, then by snap share");
  assert.equal(kc.rows.find((r) => r.name === "Al Alpha")!.headline?.title, "Chiefs' Al Alpha: Ruled out");
  assert.deepEqual(kc.cases.map((c) => [c.starter.name, c.ifSits]), [["Al Alpha", false], ["Ray Back", true]], "Cy Gamma is not a starter (40% of snaps)");
  const alpha = kc.cases[0];
  assert.ok(!alpha.list.some((e) => e.key === "c"), "an Out teammate is never a candidate");
  assert.match(kc.context.join(" "), /Cor Back \(CB, 95% of snaps\) is doubtful: DEN's leading target, Dee Wide \(75% of targets\)/);
  assert.ok(board.find((t) => t.team === "DEN"), "the other side is on the board too");
});

test("caseRows: games 1 hour to 7 days away from INJ_FROM; practice-only starters are shown but not written", () => {
  const board = buildBoard({
    season: 2026, week: 14, games,
    report: report([{ id: "a", name: "Al Alpha", pos: "WR", status: "", practice: "Did Not Participate In Practice" }, { id: "r", name: "Ray Back", pos: "RB", status: "Doubtful" }]),
    reserve: [], chart: { KC: CHART }, history: hist(2026, { KC }), last: null, trail: {}, headlines: [],
  });
  const kc = board.find((t) => t.team === "KC")!;
  assert.equal(kc.cases.length, 2);
  const rows = caseRows(board, 2026, 14, 6, KICK - 24 * 3600_000);
  assert.deepEqual(rows.map((r) => r.subject), ["2026|14|KC|r"]);
  assert.equal(rows[0].dueAt, new Date(KICK + 36 * 3600_000).toISOString());
  assert.equal(caseRows(board, 2026, 14, 6, KICK - 30 * 60_000).length, 0, "inside the last hour");
  assert.equal(caseRows(board, 2026, 14, 6, KICK - 8 * 24 * 3600_000).length, 0, "more than 7 days away");
});

/** The opponent's table with a week 7 row (the game of detailFor's case). */
const DEN7 = team({ d1: ["Dee Wide", "WR"] }, [{ d1: [0.9, 9, 0] }], 7);

function detailFor(): CaseDetail {
  const board = buildBoard({ season: 2026, week: 7, games: [{ id: "g", home: "KC", away: "DEN", kickoff: KICK, played: false }], report: report([{ id: "a", name: "Al Alpha", pos: "WR", status: "Out", week: 7 }]), reserve: [], chart: { KC: CHART }, history: hist(2026, { KC }), last: null, trail: {}, headlines: [] });
  return caseRows(board, 2026, 7, 6, KICK - 3600_000 * 5)[0].detail;
}

test("grading: a new absence is a case; D and E by hand", () => {
  const d = detailFor();
  // Week 7: a sits; b 12 targets, c 3, t 4, r 2 tgt + 20 car -> team 21 tgt + 20 car = 41.
  const week7: Record<string, GameLine> = { b: [0.95, 12, 0], c: [0.6, 3, 0], t: [0.8, 4, 0], r: [0.6, 2, 20], q: [1, 0, 0] };
  const h7 = hist(2026, { KC: team(KC_PLAYERS, [withA, withA, withA, withoutA, withA, withA, week7]), DEN: DEN7 });
  const g = gradeCase(d, h7, KICK + 40 * 3600_000, KICK + 36 * 3600_000)!;
  assert.equal(g.kind, "case");
  if (g.kind !== "case") return;
  const act = (k: string) => g.actual[k].opp!;
  close(act("b"), 12 / 41);
  const byKey = Object.fromEntries(d.list.map((e) => [e.key, e]));
  assert.equal(d.top, "b");
  assert.equal(d.depthNext, "b");
  assert.equal(g.d, null, "top-ranked is the depth chart's next man: no D, counted as agreeing");
  // Had the ranking put the tight end first: D = (t's actual - before) - (b's actual - before).
  const g2 = gradeCase({ ...d, top: "t" }, h7, KICK + 40 * 3600_000, KICK + 36 * 3600_000)!;
  assert.equal(g2.kind, "case");
  if (g2.kind === "case") close(g2.d, 4 / 41 - byKey.t.before.opp! - (12 / 41 - byKey.b.before.opp!));
  const mae = (pick: (k: string) => number) => d.list.reduce((a, e) => a + Math.abs(pick(e.key) - act(e.key)), 0) / d.list.length;
  close(g.e, mae((k) => byKey[k].after.opp!) - mae((k) => byKey[k].before.opp!));
});

test("grading: he played, not a new absence, team bye, a QB case, waiting, and ungraded after 21 days", () => {
  const d = detailFor();
  const due = KICK + 36 * 3600_000;
  const played = hist(2026, { KC: team(KC_PLAYERS, [withA, withA, withA, withoutA, withA, withA, withA]), DEN: DEN7 });
  assert.deepEqual(gradeCase(d, played, due + 1, due), { kind: "not a case", why: "he played" });
  const twice = hist(2026, { KC: team(KC_PLAYERS, [withA, withA, withA, withoutA, withA, withoutA, withoutA]), DEN: DEN7 });
  assert.deepEqual(gradeCase(d, twice, due + 1, due), { kind: "not a case", why: "not a new absence" });
  // The league's files have reached week 7 but this team has no week 7 row: wait, and only after 21 days read it as not played.
  const bye = { ...hist(2026, { KC }), throughWeek: 7, snapWeek: 7 };
  assert.equal(gradeCase(d, bye, due + 1, due), null, "before the fix this was graded 'team did not play' at once, for good");
  assert.deepEqual(gradeCase(d, bye, due + 22 * 86400_000, due), { kind: "not a case", why: "team did not play" });
  assert.equal(gradeCase(d, hist(2026, { KC }), due + 1, due), null, "week 7 not in the table yet");
  assert.deepEqual(gradeCase(d, hist(2026, { KC }), due + 22 * 86400_000, due), { kind: "ungraded", why: "the week was not in nflverse's files 21 days after the game" });
  const qb = { ...d, starter: { ...d.starter, pos: "QB" as Pos } };
  const sat = hist(2026, { KC: team(KC_PLAYERS, [withA, withA, withA, withoutA, withA, withA, withoutA]), DEN: DEN7 });
  assert.equal(gradeCase(qb, sat, due + 1, due)?.kind, "qb");
});

test("Holm over the two arms, the sign-flip p, and the tally's verdicts", () => {
  assert.deepEqual(holm(2.5, 2.0), { a: true, b: true });
  assert.deepEqual(holm(2.1, 3.0), { a: true, b: true });
  assert.deepEqual(holm(2.0, 2.1), { a: false, b: false }, "neither reaches 2.24");
  assert.deepEqual(holm(2.3, 1.5), { a: true, b: false });
  const p1 = signFlipP([0.05, 0.04, 0.06, 0.05, 0.03, 0.05], [1, 2, 3, 4, 5, 6]);
  const p2 = signFlipP([0.05, 0.04, 0.06, 0.05, 0.03, 0.05], [1, 2, 3, 4, 5, 6]);
  assert.equal(p1, p2, "seeded");
  assert.ok(p1! < 0.05, `all positive across 6 weeks: p ${p1}`);
  const rows: GradedRow[] = [
    { week: 14, status: "Out", pos: "WR", basis: "this season", graded: { kind: "case", d: 0.05, e: -0.01, actual: {}, dSnap: null, eSnap: null } },
    { week: 14, status: "Out", pos: "WR", basis: "depth chart only", graded: { kind: "case", d: null, e: -0.02, actual: {}, dSnap: null, eSnap: null } },
    { week: 15, status: "Doubtful", pos: "RB", basis: null, graded: { kind: "not a case", why: "he played" } },
    { week: 15, status: "IR", pos: "QB", basis: null, graded: { kind: "qb", actual: {} } },
    { week: 15, status: "Out", pos: "TE", basis: null, graded: null },
  ];
  const t = tally(rows, Date.parse("2026-12-20T00:00:00Z"));
  assert.equal(t.written, 5);
  assert.equal(t.cases, 2);
  assert.equal(t.a.n, 1);
  assert.equal(t.a.agree, 1);
  assert.equal(t.b.n, 2);
  assert.equal(t.qb, 1);
  assert.equal(t.open, 1);
  assert.deepEqual(t.notCases, { "he played": 1 });
  assert.deepEqual(t.verdict, { a: "running", b: "running" });
  const late = tally(rows, Date.parse("2027-02-20T00:00:00Z"));
  assert.deepEqual(late.verdict, { a: "too few to tell", b: "too few to tell" });
});

// graderfix 2026-12-09
test("grading waits until the usage table carries the week for both teams of the game", () => {
  const d = detailFor();
  assert.equal(d.opp, "DEN");
  const due = KICK + 36 * 3600_000;
  const kc7 = team(KC_PLAYERS, [withA, withA, withA, withoutA, withA, withA, withoutA]);
  // Thursday's game (two other teams) is in the files: the league-wide week is 7, KC and DEN have no week 7 yet.
  const thursday = { ...hist(2026, { KC, NYJ: team({ n: ["Ny Jet", "WR"] }, [{ n: [0.9, 5, 0] }], 7) }), throughWeek: 7, snapWeek: 7 };
  assert.equal(gradeCase(d, thursday, due + 1, due), null);
  // KC's week 7 is in, DEN's is not (a half-updated table): still waiting.
  assert.equal(gradeCase(d, hist(2026, { KC: kc7 }), due + 1, due), null);
  // DEN's row is there but its snap counts are not.
  const noSnaps: typeof DEN7 = { ...DEN7, weeks: DEN7.weeks.map((w) => ({ ...w, s: false })) };
  assert.equal(gradeCase(d, hist(2026, { KC: kc7, DEN: noSnaps }), due + 1, due), null);
  // Both in: graded.
  assert.equal(gradeCase(d, hist(2026, { KC: kc7, DEN: DEN7 }), due + 1, due)?.kind, "case");
  // 21 days on, a missing opponent no longer holds a row whose own team week is complete.
  assert.equal(gradeCase(d, hist(2026, { KC: kc7 }), due + 22 * 86400_000, due)?.kind, "case");
  // A row written before this fix has no opponent on it: it is read from the nflverse game id.
  assert.equal(oppFromGameId("2026_07_DEN_KC", "KC"), "DEN");
  assert.equal(oppFromGameId("2026_07_DEN_KC", "DEN"), "KC");
  assert.equal(oppFromGameId("g", "KC"), null);
  const old = { ...d, opp: undefined, gameId: "2026_07_DEN_KC" };
  assert.equal(gradeCase(old, hist(2026, { KC: kc7 }), due + 1, due), null);
  assert.equal(gradeCase(old, hist(2026, { KC: kc7, DEN: DEN7 }), due + 1, due)?.kind, "case");
});

test("a week's rows wait for that week's injury report until the last day; a reserve-list case does not wait", () => {
  const mk = (reportWeek: number) =>
    buildBoard({
      season: 2026, week: 14, games,
      report: report([{ id: "r", name: "Ray Back", pos: "RB", status: "Doubtful", week: reportWeek }]),
      reserve: [{ team: "KC", id: "a", name: "Al Alpha", pos: "WR", code: "R01" }], chart: { KC: CHART }, history: hist(2026, { KC }), last: null, trail: {}, headlines: [],
    });
  // Monday of week 14: the newest report on file is week 13's. Before the fix Ray Back's week 13 status was written as a week 14 row.
  const early = caseRows(mk(13), 2026, 14, 6, KICK - 5 * 24 * 3600_000);
  assert.deepEqual(early.map((r) => r.subject), ["2026|14|KC|a"], "only the reserve-list case");
  // No week 14 report ever arrives: inside the last day the newest report on file is used, as registered, and the row says so.
  const last = caseRows(mk(13), 2026, 14, 6, KICK - 20 * 3600_000);
  assert.deepEqual(last.map((r) => [r.subject, r.detail.reportWeek]).sort(), [["2026|14|KC|a", 13], ["2026|14|KC|r", 13]]);
  const later = caseRows(mk(14), 2026, 14, 6, KICK - 2 * 24 * 3600_000);
  assert.deepEqual(later.map((r) => r.subject).sort(), ["2026|14|KC|a", "2026|14|KC|r"]);
  assert.equal(later.find((r) => r.subject.endsWith("|r"))!.detail.reportWeek, 14, "the record says which report it was read from");
});
