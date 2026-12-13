// models5 stage C: the leaderboard's catalogue, its live statuses, the automatic demotion words and the champion /
// challenger rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CATALOGUE, CHAMPION_DECISIONS, CHAMPION_RULE, belowBaseline, buildBoard, demotionWords, onScreen, type Live } from "./leaderboard.ts";
import { verdictFor, type RegisterEntry } from "./test-ledger.ts";
import { MODEL_WORDS } from "./range-record.ts";

const register = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: RegisterEntry[] }).entries;
const ids = new Set(register.map((e) => e.id));
const empty: Live = { ranges: [], chances: [], btc: null, vol: [], scored: {} };

test("every catalogue entry names registered tests, a baseline and a place, and ids are unique", async () => {
  assert.equal(new Set(CATALOGUE.map((c) => c.id)).size, CATALOGUE.length);
  for (const c of CATALOGUE) {
    for (const id of [c.history, c.forward]) if (id) assert.ok(ids.has(id), `${c.id}: ${id} is registered`);
    assert.ok(c.baseline && c.where && c.version, c.id);
    if (c.fwd?.range) assert.ok(c.fwd.range in MODEL_WORDS, `${c.id} reads a range model the record keeps`);
    if (c.history) assert.notEqual((await verdictFor(c.history, register)).verdict, "see results file", `${c.id}: its history verdict settles from its file`);
  }
});

test("statuses: nothing read yet is 'too few to tell' or 'no live record'; a read below the baseline is demoted with words", () => {
  const b0 = buildBoard(empty, {});
  assert.ok(b0.every((r) => r.status !== "below its baseline" && r.demotion == null));
  assert.equal(b0.find((r) => r.id === "ranker")!.status, "not shown");
  const live: Live = {
    ranges: [{ id: "drawer-interval", graded: 900, held: 0.7, state: "not holding", line: "" }, { id: "conformal-20", graded: 9000, held: 0.8, state: "holding", line: "" }],
    chances: [{ id: "G", n: 400, gain: -0.002, verdict: "did not pass", line: "" }],
    btc: { n: 1200, gain: 0.003, verdict: "passed", line: "" },
    vol: [{ h: 5, n: 320, gain: 0.1, verdict: "holding", line: "" }, { h: 20, n: 310, gain: 0.05, verdict: "holding", line: "" }],
    scored: { "explosive4-day": 77 },
  };
  const b = buildBoard(live, {});
  const by = (id: string) => b.find((r) => r.id === id)!;
  assert.equal(by("drawer-interval").status, "below its baseline");
  assert.match(by("drawer-interval").demotion!, /Below its baseline live: .*900 graded/);
  assert.equal(by("drawer-interval").skill, "held 70 in 100 of a said 80");
  assert.equal(by("conformal-stock").status, "holding");
  assert.equal(by("revgrowth").status, "below its baseline");
  assert.equal(by("btc15").status, "holding");
  assert.match(by("btc15").skill!, /better than the rule/);
  assert.equal(by("vol-panel").status, "holding");
  assert.equal(by("vol-panel").forwardN, 310);
  assert.equal(by("explosive4").forwardN, 77);
  assert.equal(by("explosive4").status, "too few to tell");
});

test("demotion words name the record and say a challenger replaces it only after its own forward test", () => {
  const w = demotionWords("X", 1234, "said 80 in 100");
  assert.match(w, /1,234 graded/);
  assert.match(w, /until the owner decides/);
  assert.ok(belowBaseline("not holding") && belowBaseline("the exchange better") && !belowBaseline("flat") && !belowBaseline("too few to tell"));
  for (const f of ["../components/models5-lines.tsx", "../components/heading-block.tsx"]) assert.match(readFileSync(new URL(f, import.meta.url), "utf8"), /demotionWords\(/, `${f} carries the demotion words`);
});

test("champion / challenger: a swap needs the challenger's forward pass AND a recorded owner decision", () => {
  assert.equal(CHAMPION_RULE.length, 4);
  assert.equal(onScreen("swing-drawer-interval", true), "champion", "the recorded decision is 'not swapped'");
  assert.equal(onScreen("swing-drawer-interval", false), "champion");
  const swap = [...CHAMPION_DECISIONS, { date: "2027-03-01", model: "swing-drawer-interval", champion: "a", challenger: "b", decided: "Swapped after the forward test passed.", by: "owner" as const, note: "test" }];
  assert.equal(onScreen("swing-drawer-interval", true, swap), "challenger");
  assert.equal(onScreen("swing-drawer-interval", false, swap), "champion", "no swap before the challenger's forward test passes");
  assert.equal(onScreen("nothing-recorded", true), "champion");
  for (const d of CHAMPION_DECISIONS) assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(d.date) && d.note.length > 0);
});
