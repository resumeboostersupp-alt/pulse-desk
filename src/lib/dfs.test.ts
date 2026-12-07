// The DFS pure part: saved real Daily Fantasy Fuel pages (read 2026-12-07) parsed field by field, DraftKings scoring
// against real box-score lines, and the registered test's arithmetic. No network.
//   node --experimental-strip-types --test src/lib/dfs.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import {
  DFS_MIN_SLATES,
  K_PRIOR,
  baselineK,
  dkNflPoints,
  dkNhlGoalie,
  dkNhlSkater,
  easternDate,
  isChallenge,
  nameKey,
  nflTeam,
  nhlTeam,
  parseDffPage,
  perThousand,
  positionsOf,
  ranks,
  scoreSlate,
  spearman,
  sportVerdict,
  toiSeconds,
  type GradedSlate,
} from "./dfs.ts";

const page = (name: string) => gunzipSync(readFileSync(new URL(`./__fixtures__/dfs/${name}`, import.meta.url))).toString("utf8");
const NFL = page("dff-nfl-draftkings-2026-12-07.html.gz");
const NHL = page("dff-nhl-draftkings-2026-12-07.html.gz");
const MLB = page("dff-mlb-draftkings-2026-12-07.html.gz");
const NBA_FD = page("dff-nba-fanduel-2026-12-07.html.gz");

test("the NFL DraftKings page: every data- field of every row", () => {
  const p = parseDffPage(NFL, "nfl", "draftkings")!;
  assert.ok(p);
  assert.equal(p.players.length, 25);
  assert.equal(p.slateDate, "2026-12-07");
  assert.equal(p.slateId, "266F8");
  assert.equal(p.dffUpdatedAt, "2026-12-07T19:57:09.311Z");
  assert.equal(p.loginWall, true);
  const jsn = p.players[0];
  assert.deepEqual(
    { ...jsn, extra: undefined },
    {
      playerId: "128687",
      name: "Jaxon Smith-Njigba",
      firstName: "Jaxon",
      lastName: "Smith-Njigba",
      pos: "WR",
      posAlt: "",
      team: "SEA",
      opp: "DAL",
      loc: "vs",
      spread: -6.5,
      overUnder: 51.5,
      rest: 7,
      inj: "",
      teamTotal: 29,
      salary: 9600,
      oppRank: 31,
      l5: 27.4,
      l10: 28.8,
      szn: 28.8,
      proj: 28.6,
      value: 2.98,
      starter: 0,
      depthRank: 0,
      week: 13,
      startDate: "2026-12-07",
      extra: undefined,
    },
  );
  assert.deepEqual(jsn.extra, {});
  // Every row has a salary, a projection, a team and an opponent; the two DSTs are there.
  assert.ok(p.players.every((x) => x.salary! > 0 && x.proj != null && x.team && x.opp));
  assert.deepEqual(p.players.filter((x) => x.pos === "DST").map((x) => x.team).sort(), ["MIN", "SEA"]);
  assert.deepEqual([...new Set(p.players.flatMap((x) => [x.team, x.opp]))].sort(), ["DAL", "MIN", "NE", "SEA"]);
  // "+6.5" is read as 6.5.
  assert.equal(p.players.find((x) => x.name === "CeeDee Lamb")!.spread, 6.5);
});

test("the NHL page keeps its extra fields (lines); the FanDuel and empty MLB pages read", () => {
  const p = parseDffPage(NHL, "nhl", "draftkings")!;
  assert.equal(p.players.length, 25);
  assert.equal(p.slateId, "26808");
  const hughes = p.players.find((x) => x.name === "Jack Hughes")!;
  assert.equal(hughes.salary, 9000);
  assert.equal(hughes.loc, "@");
  assert.deepEqual(hughes.extra, { reg_line: "1", pp_line: "1" });
  assert.equal(hughes.week, null);
  const fd = parseDffPage(NBA_FD, "nba", "fanduel")!;
  assert.equal(fd.site, "fanduel");
  assert.equal(fd.players.length, 25);
  const mlb = parseDffPage(MLB, "mlb", "draftkings")!;
  assert.ok(mlb);
  assert.equal(mlb.players.length, 0);
  assert.equal(mlb.slateId, "");
});

test("a page for another sport or site, or no DFF page at all, is refused", () => {
  assert.equal(parseDffPage(NFL, "nba", "draftkings"), null);
  assert.equal(parseDffPage(NFL, "nfl", "fanduel"), null);
  assert.equal(parseDffPage("<html><body>hello</body></html>", "nfl", "draftkings"), null);
});

test("bot checks are recognised; the real pages are not bot checks", () => {
  assert.equal(isChallenge(200, NFL), false);
  assert.equal(isChallenge(403, "<html><head><title>Just a moment...</title></head></html>"), true);
  assert.equal(isChallenge(503, "<html>Cloudflare Ray ID</html>"), true);
  assert.equal(isChallenge(200, '<script src="/cdn-cgi/challenge-platform/h/b/orchestrate"></script>'), true);
});

test("DraftKings NFL points, checked by hand against real week-12 lines", () => {
  const z = { passYds: 0, passTd: 0, int: 0, rushYds: 0, rushTd: 0, rec: 0, recYds: 0, recTd: 0, fumLost: 0, twoPt: 0, stTd: 0, fumRecTd: 0 };
  // Smith-Njigba: 7 catches, 138 yards, 1 TD -> 7 + 13.8 + 6 + 3 (100-yard bonus) = 29.8
  assert.equal(dkNflPoints({ ...z, rec: 7, recYds: 138, recTd: 1 }), 29.8);
  // Darnold: 211 passing yards, 2 TD, 2 INT, 26 rushing yards -> 8.44 + 8 - 2 + 2.6 = 17.04
  assert.equal(dkNflPoints({ ...z, passYds: 211, passTd: 2, int: 2, rushYds: 26 }), 17.04);
  // A 300-yard passer gets the +3; 99 rushing yards does not get the 100-yard bonus.
  assert.equal(dkNflPoints({ ...z, passYds: 300 }), 15);
  assert.equal(dkNflPoints({ ...z, rushYds: 99 }), 9.9);
  assert.equal(dkNflPoints({ ...z, fumLost: 1, twoPt: 1, stTd: 1 }), 7);
});

test("DraftKings NHL points from box-score lines", () => {
  assert.equal(dkNhlSkater({ goals: 1, assists: 0, sog: 2, blocks: 0 }), 11.5);
  assert.equal(dkNhlSkater({ goals: 0, assists: 0, sog: 5, blocks: 0 }), 10.5);
  assert.equal(dkNhlSkater({ goals: 3, assists: 0, sog: 5, blocks: 3 }), 25.5 + 7.5 + 3.9 + 3 + 3 + 3 + 3);
  assert.equal(dkNhlGoalie({ decision: "O", saves: 30, goalsAgainst: 3, toiSeconds: toiSeconds("63:05") }), 12.5);
  assert.equal(dkNhlGoalie({ decision: "W", saves: 29, goalsAgainst: 2, toiSeconds: 3785 }), 19.3);
  assert.equal(dkNhlGoalie({ decision: "W", saves: 35, goalsAgainst: 0, toiSeconds: 3600 }), 6 + 24.5 + 4 + 3);
  assert.equal(toiSeconds("00:00"), 0);
  assert.equal(toiSeconds(undefined), 0);
});

test("names and team codes", () => {
  assert.equal(nameKey("Aaron Jones Sr."), "aaron jones");
  assert.equal(nameKey("Jaxon Smith-Njigba"), "jaxon smith njigba");
  assert.equal(nameKey("Tim Stützle"), "tim stutzle");
  assert.equal(nameKey("D'Andre Swift"), "dandre swift");
  assert.equal(nflTeam("LAR"), "LA");
  assert.equal(nflTeam("sea"), "SEA");
  assert.equal(nhlTeam("TB"), "TBL");
  assert.equal(nhlTeam("NJD"), "NJD");
});

test("ranks average ties; Spearman on known cases", () => {
  assert.deepEqual(ranks([10, 20, 20, 5]), [2, 3.5, 3.5, 1]);
  assert.equal(spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1);
  assert.equal(spearman([1, 2, 3, 4], [40, 30, 20, 10]), -1);
  assert.equal(spearman([1, 2], [1, 2]), null);
  assert.equal(spearman([1, 1, 1], [1, 2, 3]), null);
  assert.ok(Math.abs(spearman([1, 2, 3, 4, 5], [2, 1, 4, 3, 5])! - 0.8) < 1e-12);
});

test("one slate: DFF and the salary baseline against actual points", () => {
  const players = [
    { proj: 20, salary: 9000, actual: 25 },
    { proj: 15, salary: 6000, actual: 10 },
    { proj: 10, salary: 7000, actual: 12 },
    { proj: 5, salary: 4000, actual: 3 },
  ];
  const s = scoreSlate(players, 2);
  assert.equal(s.n, 4);
  assert.equal(s.rhoProj, spearman([20, 15, 10, 5], [25, 10, 12, 3]));
  assert.equal(s.rhoSalary, spearman([9000, 6000, 7000, 4000], [25, 10, 12, 3]));
  assert.equal(s.maeProj, (5 + 5 + 2 + 2) / 4);
  assert.equal(s.maeSalary, (7 + 2 + 2 + 5) / 4);
  assert.equal(s.sumActual, 50);
  assert.equal(s.sumSalary, 26000);
  assert.equal(baselineK("nhl", []), K_PRIOR.nhl);
  assert.equal(baselineK("nfl", [{ sumActual: 50, sumSalary: 25000 }, { sumActual: 30, sumSalary: 15000 }]), 2);
});

test("the verdict: running before 20 slates, read once at the first 20, both measures needed", () => {
  const slate = (i: number, rp: number, rs: number, mp: number, ms: number): GradedSlate => ({ slateDate: `2026-12-${String(8 + i).padStart(2, "0")}`, slateId: "x", n: 20, rhoProj: rp, rhoSalary: rs, maeProj: mp, maeSalary: ms });
  const few = Array.from({ length: 19 }, (_, i) => slate(i, 0.5, 0.3, 5, 6));
  assert.equal(sportVerdict("nhl", few).state, "running");
  assert.match(sportVerdict("nhl", few).said, /19 of 20/);
  // A clear gain on both, with some spread.
  const both = Array.from({ length: DFS_MIN_SLATES }, (_, i) => slate(i, 0.5 + (i % 3) * 0.02, 0.3, 5, 6 + (i % 2) * 0.1));
  assert.equal(sportVerdict("nhl", both).state, "passed");
  // Better ranking, worse error: did not pass.
  const half = Array.from({ length: DFS_MIN_SLATES }, (_, i) => slate(i, 0.5 + (i % 3) * 0.02, 0.3, 6 + (i % 2) * 0.1, 5));
  assert.equal(sportVerdict("nhl", half).state, "did not pass");
  // Slates after the 20th do not change the verdict.
  const later = [...both, ...Array.from({ length: 30 }, (_, i) => slate(40 + i, 0, 0.9, 9, 1))];
  assert.equal(sportVerdict("nhl", later.map((s, i) => ({ ...s, slateDate: `2027-${String(1 + Math.floor(i / 28)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}` }))).state, "passed");
  // Slates with fewer than 10 players do not count.
  assert.equal(sportVerdict("nhl", both.map((s) => ({ ...s, n: 9 }))).counted, 0);
});

test("small helpers", () => {
  assert.equal(perThousand(28.6, 9600), 2.98);
  assert.equal(perThousand(null, 9600), null);
  assert.equal(perThousand(10, 0), null);
  assert.equal(easternDate(Date.parse("2026-12-08T03:00:00Z")), "2026-12-07");
  assert.deepEqual(positionsOf("nfl", [{ pos: "WR" }, { pos: "DST" }, { pos: "QB" }, { pos: "FLEX" }]), ["QB", "WR", "DST", "FLEX"]);
});
