// weak2 (W2): the results wiring for bets14's stance variants (fast entry, maker entry). No network, no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VARIANTS, listResultsFile, resultOf, wireLedger, wordOf } from "./stance-variants-results.mjs";

const cell = (name, before, p, extra = {}) => ({ cell: name, units: 140, events: 130, meanCents: -1.2, t: -0.8, p, before, reasons: before === "did not pass" ? ["mean net not above zero"] : [], halves: { later: { meanCents: -1 } }, placebo: { reach: 50, draws: 200 }, ...extra });

test("a variant's answer becomes its results object; the Kalshi cell decides; the word follows the corrected p", () => {
  const answer = { registerId: VARIANTS.maker.id, scoredAt: "2026-12-24T08:31:00.000Z", scored: { units: 4013, dropped: { "not filled": 900 }, cells: [cell("KM", "did not pass", 0.79, { posted: 400, fillShare: 0.35 }), cell("PM", "too few to tell", null)] } };
  const r = resultOf("maker", answer, (own) => ({ m: 500, adjusted: own.map(() => 1) }));
  assert.equal(r.registerId, VARIANTS.maker.id);
  assert.equal(r.verdict, "did not pass");
  assert.equal(r.family.m, 500);
  assert.match(r.headline, /Kalshi: -1\.20¢ a contract after costs \(140 trades, 130 events, 400 orders posted, fill share 0\.35/);
  assert.equal(r.units, 4013);
  assert.equal(wordOf({ before: "meets the bar before the correction" }, 0.2), "did not pass", "a pass needs the corrected p");
  assert.equal(wordOf({ before: "meets the bar before the correction" }, 0.01), "passed");
  assert.throws(() => resultOf("fast", answer, () => ({ m: 1, adjusted: [1, 1] })), /not the kept fast history answer/);
});

test("until scored, the file is null and the ledger rows stay file: null; the script wires each row when it writes it", async () => {
  const f = await import("../src/lib/weak2/stance-variants-results.ts").catch(() => null);
  if (f) {
    assert.equal(f.weak1FastHistory, null);
    assert.equal(f.weak2MakerHistory, null);
  }
  const ledger = readFileSync(new URL("../src/lib/test-ledger.ts", import.meta.url), "utf8");
  let wired = ledger;
  for (const kind of Object.keys(VARIANTS)) wired = wireLedger(wired, kind);
  for (const v of Object.values(VARIANTS)) {
    assert.match(ledger, new RegExp(`"${v.id}": \\{ file: null`), "the registered row is untouched until the score is written");
    assert.match(wired, new RegExp(`"${v.id}": \\{\\n\\s*// [^\\n]*\\n\\s*file: "src/lib/weak2/stance-variants-results\\.ts",\\n\\s*exportName: "${v.exportName}"`));
    assert.match(wired, new RegExp(`\\(await import\\("\\./weak2/stance-variants-results\\.ts"\\)\\)\\.${v.exportName};`));
  }
  assert.throws(() => wireLedger(wired, "maker"), /not in its registered one-line form/, "a wired row is never rewritten");
  assert.equal(wired.split("\n").length - ledger.split("\n").length, 26, "each one-line row becomes fourteen lines");
  const files = readFileSync(new URL("../src/lib/results-files.ts", import.meta.url), "utf8");
  const once = listResultsFile(files);
  assert.equal(listResultsFile(once), once);
  assert.match(once, /"src\/lib\/weak2\/stance-variants-results\.ts": \(\) => import\("\.\/weak2\/stance-variants-results\.ts"\),/);
});
