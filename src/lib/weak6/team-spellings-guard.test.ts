// weak6 W3 (2026-12-24): weak5 left a question for stored data: does the Props board's one-way spelling lookup ever
// miss a team the scoreboard spells WAS, LA or LVR? The scoreboard side is the nflverse schedule and the season record,
// and both pass every team through the same two-entry map (nfl-slate.ts seasonAbbr, scripts/nfl-season-lib.mjs
// seasonTeam: LA -> LAR, WAS -> WSH); nflverse writes the Raiders LV and the Jaguars JAX. So of nflverse's 32 codes,
// every one that has a second spelling comes out as a key the one-way lookup knows, and WAS, LA, LVR and JAC never come
// out: 0 misses, by construction. The committed season file (data/nfl-2026.json) holds the same 32 codes. This test
// keeps it so: a third map that drifts, or a new nflverse code, fails here instead of silently dropping a game.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { seasonAbbr } from "../nfl-slate.ts";
import { spellingsOneWay, TEAM_SPELLING_PAIRS } from "../team-spellings.ts";

/** nflverse's team codes (schedules games.csv home_team/away_team). */
const NFLVERSE = ["ARI", "ATL", "BAL", "BUF", "CAR", "CHI", "CIN", "CLE", "DAL", "DEN", "DET", "GB", "HOU", "IND", "JAX", "KC", "LA", "LAC", "LV", "MIA", "MIN", "NE", "NO", "NYG", "NYJ", "PHI", "PIT", "SEA", "SF", "TB", "TEN", "WAS"];
const PAIRED = new Set(TEAM_SPELLING_PAIRS.flat());
// The season builder is plain JavaScript the typecheck does not read; loaded by a computed path, so it stays unread.
const libPath = new URL("../../../scripts/nfl-season-lib.mjs", import.meta.url).href;
const { seasonTeam } = (await import(libPath)) as { seasonTeam: (t: string) => string };

test("the schedule and the season record spell every nflverse team the same way", () => {
  for (const code of NFLVERSE) assert.equal(seasonAbbr(code), seasonTeam(code), code);
  assert.equal(new Set(NFLVERSE.map(seasonAbbr)).size, 32);
});

test("every scoreboard spelling with a second form is a key of the one-way lookup: 0 of 32 teams miss", () => {
  const misses = NFLVERSE.map(seasonAbbr).filter((t) => PAIRED.has(t) && spellingsOneWay(t).length < 2);
  assert.deepEqual(misses, []);
  const out = new Set(NFLVERSE.map(seasonAbbr));
  for (const never of ["WAS", "LA", "LVR", "JAC"]) assert.equal(out.has(never), false, `${never} never comes out of the scoreboard side`);
});

test("the committed season file holds only codes the scoreboard side writes", () => {
  const text = readFileSync(new URL("../../../data/nfl-2026.json", import.meta.url), "utf8");
  const codes = new Set([...text.matchAll(/"(?:team|home|away)"\s*:\s*"([A-Z]{2,3})"/g)].map((m) => m[1]));
  const allowed = new Set(NFLVERSE.map(seasonAbbr));
  assert.ok(codes.size >= 30, `read ${codes.size} codes`);
  assert.deepEqual([...codes].filter((c) => !allowed.has(c)), []);
});
