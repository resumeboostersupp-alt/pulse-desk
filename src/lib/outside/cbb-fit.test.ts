// algo13: the home edge and scale for college basketball, fitted once on last season's games (register
// 2026-12-28-algo13-college-elo-curve-fit-history). Made-up games only; no network.
//   node --experimental-strip-types --test src/lib/outside/cbb-fit.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { agree, type DryCopy, type KeptGame } from "../bp15/cbb-dry.ts";
import { chainAgrees, curveChance, daysWithout, filledAndStays, fitCurve, fitGames, fitParams, judgeFit, USUAL, type Curve, type FitGame } from "../bp15/cbb-fit.ts";

aliasImports({ "@/lib/db": DB_STUB });
const { cbbFit, DRY_KEY, FIT_KEY } = await import("../bp15/cbb.server.ts");

const NOW = Date.parse("2026-12-31T15:00:00Z");
const DAY = 86_400_000;
const T0 = Date.parse("2025-11-03T20:00:00Z");
/** A repeatable stream of numbers from 0 to 1. */
const stream = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
/** Games over 150 days whose winners follow `truth`. */
function season(n: number, truth: Curve, seed = 7): FitGame[] {
  const next = stream(seed);
  return Array.from({ length: n }, (_, i) => {
    const [gap, neutral] = [Math.round((next() + next() + next() - 1.5) * 500), next() < 0.12];
    return { start: T0 + Math.floor((i / n) * 150) * DAY, gap, neutral, y: next() < curveChance(truth, gap, neutral) ? 1 : 0 };
  });
}
const CHAIN = agree(Array.from({ length: 50 }, () => [1500, 1500] as const));

test("the settings are the register's", () => {
  const { entries } = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, string>> };
  const e = entries.find((x) => x.id === fitParams.registerId);
  assert.ok(e);
  for (const day of ["2025-11-01", "2026-01-08", "2026-04-15"]) assert.ok(e.calls.includes(day), day);
  assert.ok(e.fit.includes(`FIT PART: tip-off before ${fitParams.checkFrom.slice(0, 16)}Z`));
  assert.match(e.decision, /at least 1,500 games in the fit part and 800 in the check part; \(3\) H is from 0 to 250 and S from 100 to 1,500/);
  assert.deepEqual([fitParams.minFit, fitParams.minCheck, [...fitParams.home], [...fitParams.scale]], [1500, 800, [0, 250], [100, 1500]]);
  assert.deepEqual(USUAL, { home: 65, scale: 400 });
});

test("the fit finds the numbers the games were made with, and gives none when they cannot be settled", () => {
  const c = fitCurve(season(60_000, { home: 110, scale: 550 }))!;
  assert.ok(Math.abs(c.home - 110) <= 8 && Math.abs(c.scale - 550) <= 15, JSON.stringify(c));
  assert.equal(fitCurve([]), null);
  assert.equal(fitCurve(season(500, USUAL).map((g) => ({ ...g, neutral: true }))), null, "no home game, no home edge");
});

test("the fitted pair is used only when every registered bar holds", () => {
  const far = season(5500, { home: 120, scale: 700 });
  const good = judgeFit(far, CHAIN);
  assert.equal(good.useFitted, true);
  assert.deepEqual(good.use, good.fitted);
  assert.ok(good.check.gainOverUsual! > 0 && good.check.t! > 0);
  assert.equal(good.parts.fit.games + good.parts.check.games, 5500);
  assert.equal(good.check.bandsUsual.reduce((n, b) => n + b.games, 0), good.parts.check.games);
  // Fitted on games of one kind and checked on another: the usual pair scores better there and stays.
  const cut = Date.parse(fitParams.checkFrom);
  const turned = [...far.filter((g) => g.start < cut), ...season(5500, USUAL, 11).filter((g) => g.start >= cut)];
  const bad = judgeFit(turned, CHAIN);
  assert.deepEqual([bad.bars.lowerBrierOnTheCheckPart, bad.useFitted, bad.use], [false, false, USUAL]);
  const few = judgeFit(far.filter((_, i) => i % 4 === 0), CHAIN);
  assert.deepEqual([few.bars.enoughGames, few.use], [false, USUAL]);
  const broken = judgeFit(far, agree([[1500, 1500], [1500, 1520]]));
  assert.deepEqual([broken.bars.eloFollowsTheGameBefore, broken.use], [false, USUAL]);
  assert.deepEqual(judgeFit([], agree([])).use, USUAL);
});

const side = (id: string, before: number | null, after: number | null = null) => ({ id, team: `T${id}`, before, after });
const kept = (id: string, over: Partial<KeptGame> = {}): KeptGame => ({ id, start: T0, tbd: false, neutral: false, status: "final", stage: "finished", home: side("1", 1600, 1605), away: side("2", 1500, 1495), ...over });

test("which games count, and why the others do not", () => {
  const list = [kept("a"), kept("a"), kept("b", { stage: "ahead" }), kept("c"), kept("d", { away: side("2", null) }), kept("e", { away: side("9", 1400) }), kept("f", { start: Date.parse("2025-10-20T00:00:00Z") })];
  const { games, left } = fitGames(list, new Map<string, readonly [number | null, number | null]>([["a", [60, 70]], ["c", [70, 70]], ["d", [1, 2]], ["e", [1, 2]], ["f", [1, 2]]]), new Set(["1", "2"]));
  assert.deepEqual(games, [{ start: T0, gap: 100, neutral: false, y: 0 }]);
  assert.deepEqual(left, { notFinal: 1, noScore: 1, noElo: 1, notDivisionI: 1, twice: 1, outsideTheSeason: 1 });
  assert.deepEqual(daysWithout([T0], "2025-11-02T00:00:00Z", "2025-11-05T00:00:00Z"), ["2025-11-02", "2025-11-04"]);
});

test("the Elo before a game must follow from the game before it", () => {
  const next = (before: number) => kept("b", { start: T0 + 3 * DAY, home: side("1", before), away: side("3", 1500) });
  assert.deepEqual(chainAgrees([next(1605), kept("a")]), { compared: 1, same: 1, withinOne: 0, further: 0 });
  assert.equal(chainAgrees([kept("a"), next(1590)]).further, 1);
});

/** Two dry reads: twelve games ahead at the first, over at the second. */
function reads(before: number | null, after: number): DryCopy[] {
  const teams = Array.from({ length: 365 }, (_, i) => ({ id: String(i), school: `T${i}` }));
  const list = (stage: KeptGame["stage"], e: number | null) => Array.from({ length: 12 }, (_, i) => kept(String(i), { stage, start: NOW - DAY, home: side("1", e), away: side("2", e) }));
  return [{ at: new Date(NOW - 2 * DAY).toISOString(), elo: {}, teams, list: list("ahead", before) }, { at: new Date(NOW - DAY / 2).toISOString(), elo: {}, teams, list: list("finished", after) }];
}

test("no call before the dry reads show the Elo is there ahead of a game and stays", () => {
  assert.deepEqual([filledAndStays(reads(1500, 1500)).ok, filledAndStays(reads(1500, 1512)).ok, filledAndStays(reads(null, 1500)).ok, filledAndStays([]).ok], [true, false, false, false]);
  assert.equal(filledAndStays(reads(null, 1500)).emptyBefore, 24);
});

test("the route: two calls once ever, the result kept, no rating printed, and no call while a condition is missing", async () => {
  const sql = (await migratedDb()) as Sql;
  const made = season(5500, { home: 120, scale: 700 });
  const asked: URL[] = [];
  const rows = made.map((g, i) => ({ id: i, startDate: new Date(g.start).toISOString(), homeTeam: `T${i % 180}`, awayTeam: `T${180 + (i % 180)}`, homeTeamId: i % 180, awayTeamId: 180 + (i % 180), neutralSite: g.neutral, status: "final", homePoints: g.y ? 70 : 60, awayPoints: g.y ? 60 : 70, homeTeamEloStart: 1500 + g.gap, awayTeamEloStart: 1500, homeTeamEloEnd: null, awayTeamEloEnd: null }));
  const fetch = async (url: string) => {
    const u = new URL(url);
    asked.push(u);
    const [from, to] = ["startDateRange", "endDateRange"].map((k) => Date.parse(u.searchParams.get(k)!));
    return new Response(JSON.stringify(rows.filter((r) => Date.parse(r.startDate) >= from && Date.parse(r.startDate) < to)), { status: 200, headers: { "content-type": "application/json" } });
  };
  const deps = { sql, fetch, now: NOW, env: { CFBD_API_KEY: "test-key" } };
  const store = async (copies: DryCopy[]) => { for (const c of copies) await sql`insert into kv (key, value, at) values (${`${DRY_KEY}:${c.at.slice(0, 10)}`}, ${JSON.stringify(c)}::jsonb, now()) on conflict (key) do update set value = excluded.value`; };
  await store(reads(null, 1500));
  const early = await cbbFit(deps, true);
  assert.deepEqual([early.ok, early.asked], [false, 0]);
  assert.match(early.note, /65 and 400 stay/);
  await store(reads(1500, 1500));
  assert.deepEqual([(await cbbFit(deps, false)).ok, asked.length], [true, 0], "without go=1 nothing is asked");
  await sql`insert into api_quota (id, win, period, used, cap) values ('cbbd', 'day', '2026-12-31', 3, 4)`;
  assert.match((await cbbFit(deps, true)).note, /another UTC day/);
  await sql`delete from api_quota`;
  assert.equal(asked.length, 0);

  const both = await Promise.all([cbbFit(deps, true), cbbFit(deps, true)]);
  assert.deepEqual([asked.length, both.map((r) => r.asked).sort()], [2, [0, 2]]);
  const run = both.find((r) => r.asked === 2)! as { result: { counted: number; useFitted: boolean; bars: Record<string, boolean>; use: Curve } };
  assert.equal(run.result.counted, 5500);
  // These made-up answers carry no Elo after a game, so the chain cannot be checked: the usual pair stays.
  assert.deepEqual([run.result.bars.eloFollowsTheGameBefore, run.result.useFitted, run.result.use], [false, false, USUAL]);
  assert.ok(!/test-key|T17|Elo(Start|End)/.test(JSON.stringify(run)), "no key, no team, no rating");
  const again = await cbbFit({ ...deps, now: NOW + 5 * DAY }, true);
  assert.deepEqual([again.ok, again.asked, asked.length], [true, 0, 2]);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from kv where key = ${FIT_KEY}`)[0].n, 1);
});
