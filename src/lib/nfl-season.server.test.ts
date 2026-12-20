// nfl2 (2026-12-20): the NFL season's box scores are read from the newer of the file built into the site and the copy
// the weekly job keeps in the database (saved_snapshots part "nfl-season"), against an in-memory Postgres (PGlite)
// with the saved-snapshots migration.
import { closeAfter } from "./test-pglite.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const snap = await import("./saved-snapshots.server.ts");
const { newerSeason, loadNflSeason } = await import("./nfl-season.server.ts");
const { nflSeason } = await import("./nfl-season.ts");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(readFileSync(new URL("../../migrations/0185_saved_snapshots.sql", import.meta.url), "utf8"));
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

type GameRec = import("./nfl-model.ts").GameRec;
const game = (id: string, week: number): GameRec => ({ id, week, home: "KC", away: "LAR", homePts: 20, awayPts: 17, total: 47, homeSpread: -3, indoor: false, lines: [] });
// Times relative to the file built into the site, so the test means the same on any day.
const fileAt = Date.parse(nflSeason.builtAt);
const later = (h: number) => new Date(fileAt + h * 3600_000).toISOString();
const record = (builtAt: string, games: GameRec[], extra: Record<string, unknown> = {}) => ({
  year: nflSeason.year, builtAt, throughWeek: Math.max(...games.map((g) => g.week)), pos: {}, rosterTeam: {}, scores: null, games, ...extra,
});
const fileGames: GameRec[] = nflSeason.games.map((g) => ({ ...g }));

test("a season record must have games with ids, weeks, teams and scores before it is stored", () => {
  assert.equal(snap.checkSnapshot("nfl-season", record(later(1), [game("1", 1)])), null);
  assert.match(String(snap.checkSnapshot("nfl-season", record(later(1), []))), /no games/);
  assert.match(String(snap.checkSnapshot("nfl-season", { ...record(later(1), [game("1", 1)]), builtAt: "soon" })), /no valid time \(builtAt\)/);
  const bad = record(later(1), [{ ...game("1", 1), homePts: "20" as unknown as number }]);
  assert.match(String(snap.checkSnapshot("nfl-season", bad)), /missing its id, week, teams, score or lines/);
});

test("two builds of the same games are one stored copy (builtAt is not part of the content)", () => {
  const a = snap.snapshotHash("nfl-season", record(later(1), [game("1", 1)]));
  const b = snap.snapshotHash("nfl-season", record(later(30), [game("1", 1)]));
  const c = snap.snapshotHash("nfl-season", record(later(30), [game("1", 1), game("2", 2)]));
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("the database copy is read when it is newer than the file and has at least its games; never when shorter or malformed", () => {
  const check = snap.checkNflSeason;
  const newer = record(later(24), [...fileGames, game("x", 18)]) as unknown as typeof nflSeason;
  assert.equal(newerSeason(nflSeason, newer, check).from, "database");
  assert.equal(newerSeason(nflSeason, null, check).from, "file");
  const shorter = record(later(24), fileGames.slice(0, 3)) as unknown as typeof nflSeason;
  assert.equal(newerSeason(nflSeason, shorter, check).from, "file", "a build that lost games never replaces the file");
  const older = record(new Date(fileAt - 3600_000).toISOString(), [...fileGames, game("x", 18)]) as unknown as typeof nflSeason;
  assert.equal(newerSeason(nflSeason, older, check).from, "file");
  const broken = { ...newer, games: [{ id: 1 }] } as unknown as typeof nflSeason;
  assert.equal(newerSeason(nflSeason, broken, check).from, "file");
});

test("stored through the job's path and read back by the NFL tab's loader", async () => {
  const sql = await memoryDb();
  assert.equal((await loadNflSeason({ sql })).from, "file", "nothing stored yet: the file");
  const body = record(later(48), [...fileGames, game("401873999", nflSeason.throughWeek + 1)]);
  const r = await snap.storeSnapshot(sql, "nfl-season", body, "actions runner");
  assert.equal(r.stored, true, r.why);
  const again = await snap.storeSnapshot(sql, "nfl-season", { ...body, builtAt: later(49) }, "actions runner");
  assert.equal(again.stored, false);
  assert.match(again.why, /unchanged/);
  const read = await loadNflSeason({ sql });
  assert.equal(read.from, "database");
  assert.equal(read.builtAt, later(48));
  assert.equal(read.games.length, fileGames.length + 1);
});
