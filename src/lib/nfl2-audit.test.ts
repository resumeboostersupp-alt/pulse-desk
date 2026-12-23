// nfl2 accuracy audit (2026-12-20): fixes to figures the NFL tab shows, each found against nflverse or a second source.
//   node --experimental-strip-types --test src/lib/nfl2-audit.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { clockHour, localHour } from "./nfl-anchored.ts";

test("the travel chip's body-clock hour counts daylight time (it read an hour early from September to November)", () => {
  // 1:00 p.m. Eastern on 2026-09-20 (daylight time) is 17:00 UTC: 10:00 in Seattle, 10:00 in Arizona (no daylight time).
  const sept = Date.parse("2026-09-20T17:00:00Z");
  assert.equal(localHour(sept, -8), 9, "the registered rule's standard-offset hour is unchanged");
  assert.equal(clockHour(sept, -8, "SEA"), 10);
  assert.equal(clockHour(sept, -7, "ARI"), 10);
  assert.equal(clockHour(sept, -7, "DEN"), 11);
  // 1:00 p.m. Eastern on 2026-12-13 (standard time) is 18:00 UTC: 10:00 in Seattle either way.
  const dec = Date.parse("2026-12-13T18:00:00Z");
  assert.equal(clockHour(dec, -8, "SEA"), 10);
  assert.equal(clockHour(null, -8, "SEA"), null);
});

test("the top-scorer record is graded from the season's box scores, by nflverse's or ESPN's game id, by the old rule", async () => {
  const { aliasImports, DB_STUB } = await import("./test-pglite.ts");
  aliasImports({ "@/lib/db": DB_STUB });
  const { gradeTopRow } = await import("./ledger.server.ts");
  const line = (pid: string, team: string, ry: number, rtd = 0) => ({ pid, name: pid, team, ra: 10, ry, rtd, tgt: 0, rec: 0, recy: 0, rectd: 0 });
  const season = {
    pos: { a: "RB", b: "RB", c: "RB", w: "WR" } as Record<string, "RB" | "WR" | "TE">,
    games: [{ id: "401873100", gameId: "2026_14_KC_LA", lines: [line("a", "KC", 80), line("b", "LAR", 60, 1), line("c", "LAR", 20), line("w", "KC", 200)] }],
  };
  // b: 6 + 6 = 12 points beats a's 8; the receiver is not in the backs' field.
  assert.deepEqual(gradeTopRow(season, "2026_14_KC_LA", "RB", "b")?.hit, true);
  const miss = gradeTopRow(season, "401873100", "RB", "a")!;
  assert.equal(miss.hit, false);
  assert.equal(miss.outcome.rank, 2);
  assert.equal(miss.outcome.of, 3);
  assert.equal(gradeTopRow(season, "2026_14_KC_LA", "RB", "zz")!.hit, false, "a pick who never touched the ball is a miss");
  assert.equal(gradeTopRow(season, "2026_15_X_Y", "RB", "a"), null, "a game not in the box scores yet waits");
});
