// algo25: one plain line on men's college basketball, on its games and nowhere else, true for as long as nothing is tested.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CBB_ON } from "../bp15/cbb.ts";
import { schoolNamed } from "../bp15/names.ts";
import { schoolOf } from "../outside/college-hoops.ts";
import { COLLEGE_VIEW, leagueView, questionView } from "./college-view.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const game = { venue: "kalshi" as const, title: "Georgia Tech at Mississippi St. (GT at MSST (Jan 6))", category: "Sports", closesAt: "2027-01-09T00:00:00Z", rules: "If Georgia Tech wins the Georgia Tech at Mississippi St. men's college basketball game originally scheduled for Jan 6, 2027, the market resolves to Yes.", outcomes: [{ label: "Georgia Tech", price: 0.3 }] };

test("algo25: the line stands on men's college games and on no other question or league", () => {
  assert.equal(leagueView("NCAAMB"), COLLEGE_VIEW.text);
  for (const code of ["NCAAWB", "NCAAF", "NBA", "NHL", ""]) assert.equal(leagueView(code), null, code);
  assert.deepEqual(questionView(game), [COLLEGE_VIEW.text]);
  assert.deepEqual(questionView({ ...game, rules: game.rules.replace("men's", "women's") }), []);
  assert.deepEqual(questionView({ ...game, title: "Georgia Tech at Mississippi St.: Total Points" }), []);
  assert.deepEqual(questionView({ ...game, title: "Boston at New York", rules: "If Boston wins the NBA game, the market resolves to Yes." }), []);
});

test("algo25: the line says since when, gives no figure of a test, and is on the page", () => {
  assert.match(COLLEGE_VIEW.text, /no tested view .* December 30, 2026/);
  assert.ok(!/\d+%|0\.\d/.test(COLLEGE_VIEW.text));
  assert.match(read("../../components/sports-slate.tsx"), /\{leagueView\(c\) && <p[^>]*>\{leagueView\(c\)\}<\/p>\}/);
});

test("algo25: the words hold while the reader is off and the decision is the register's last word on the sport", () => {
  assert.equal(CBB_ON, false, "a live reader needs its own register entry, and new words here");
  const entries = JSON.parse(read("../../../research/register.json")).entries as Array<{ id: string; registered: string; strategyMap?: unknown }>;
  const own = entries.find((e) => e.id === COLLEGE_VIEW.registerId);
  assert.ok(own);
  assert.equal(own.registered, COLLEGE_VIEW.decided);
  assert.equal(own.strategyMap, "rule");
});

test("algo25: the two Division I schools the third read lost are found, and neither is taken for another", () => {
  const teams = ["Central Connecticut", "Connecticut", "South Carolina Upstate", "South Carolina", "USC"];
  for (const [name, school] of [["Central Connecticut St.", "Central Connecticut"], ["USC Upstate", "South Carolina Upstate"], ["USC", "USC"], ["South Carolina", "South Carolina"]]) {
    assert.deepEqual([schoolNamed(name, teams), schoolOf(name, teams)], [school, school], name);
  }
  assert.equal(schoolOf("USC Upstate", ["USC"]), null, "with the school missing from the list there is no match, not USC");
});
