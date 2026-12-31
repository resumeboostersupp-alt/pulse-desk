// buys13 item 4: how sure a shown past figure is, against the stored studies. No figure is worked out anew for a verdict.
//   node --experimental-strip-types --test src/lib/buys13/sure.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buys1Results } from "../buys1/results.ts";
import { truthTable } from "../buys1/truth-table.ts";
import { RECORD_LINE } from "../buys11/words.ts";
import { PAST_LINE } from "../buys6/shown.ts";
import { breakRecord } from "../catboll/bb-break-record.ts";
import { learn8Bases } from "../learn/learn8-arms.ts";
import { basesSaid } from "../learn/learn8-words.ts";
import { swingRecord } from "../plain/say.ts";
import { splitLedger, steadyLedger } from "./ledger.ts";
import { buys13Results as r } from "./results.ts";
import { sureHalves, sureWords } from "./sure.ts";

test("the words follow the stored t: under 2 is chance, no t says so, two halves speak by the weaker", () => {
  assert.equal(sureWords(-0.68), "too small to tell from chance, t −0.7");
  assert.equal(sureWords(2), "more than chance alone usually gives, t 2.0");
  assert.equal(sureWords(0.01), "too small to tell from chance, t 0.0");
  for (const x of [null, undefined, NaN, Infinity]) assert.equal(sureWords(x), "we have not worked out how sure this is");
  assert.equal(sureHalves(5, 1.9), "too small to tell from chance, weaker half t 1.9");
  assert.equal(sureHalves(5, null), "we have not worked out how sure this is");
});

test("the stock BUY's two figures: the test's is within chance by its own t, the other's give or take is the stored swing's", () => {
  const spy = buys1Results!.strict!.confirmation.spy;
  assert.ok(Math.abs(Number(spy.t)) < 2);
  const s = r.split.lists.find((x: { id: string }) => x.id === "strict")!, around = 1.96 * (s.noise! / Math.sqrt(s.blocks!));
  const give = `give or take ${(around * 100).toFixed(1)}%`;
  for (const line of [PAST_LINE, RECORD_LINE]) {
    assert.ok(line.includes("(both too small to tell from chance)"), line);
    assert.ok(line.includes(give), `${line} has no ${give}`);
  }
});

test("the other records carry theirs", async () => {
  const strict = (await truthTable(null, async () => "running")).find((x) => x.id === "strict")!;
  assert.ok(strict.note!.includes(`over SPY (t ${Number(buys1Results!.strict!.confirmation.spy.t).toFixed(1)})`), strict.note!);
  assert.match(breakRecord().effect!, /after costs, (too small|more than).*t [−\d.]+$/);
  assert.match(swingRecord({ dates: 146, net: -0.0047, universe: 0.002, t: -1.94 })!, /\(a gap too small to tell from chance, t −1\.9\)\.$/);
  assert.match(basesSaid(learn8Bases), /likely laggard over 120 sessions .*more than chance alone usually gives, t 3\.1/);
});

test("the two ledger lines are plain and come from the stored run", () => {
  assert.deepEqual(JSON.parse(readFileSync(new URL("../../../research/buys13/buys13-results.json", import.meta.url), "utf8")), JSON.parse(JSON.stringify(r)));
  for (const s of [splitLedger().said, steadyLedger().said]) assert.doesNotMatch(s, /NaN|undefined|null|Infinity|guarantee|proven/i);
  assert.match(splitLedger().said, /single stocks \(41%\), company size \(39%\)/);
  assert.match(steadyLedger().said, /about 10 months, so one forward test in shadow follows/);
});

test("the likely-laggard warning's history says that the harder checks broke it, as the stored check found", async () => {
  const { ratings6Attack } = await import("../ratings6/results.ts");
  assert.equal(ratings6Attack!.verdict, "broken");
  assert.match(readFileSync(new URL("../learn/laggard.functions.ts", import.meta.url), "utf8"), /later broke its result \(2026-12-22-ratings6-lag-short-attack\)/);
});
