// tests3: both figures stand together wherever a past figure was taken on prices later splits had changed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { RECORD_LINE } from "../buys11/words.ts";
import { PAST_LINE } from "../buys6/shown.ts";
import { buys1Results } from "../buys1/results.ts";
import { strictLedger } from "../buys1/words.ts";
import { truthTable } from "../buys1/truth-table.ts";
import { swingHistory } from "../swing-results.ts";
import * as W from "./traded.ts";
import { tradedResults as T } from "./traded-results.ts";

const two = (x: number) => `${Math.abs(x * 100).toFixed(2)}%`;
const now = T.strict.first.traded;

test("the shown BUY's lines carry the older figure and the one on prices as they traded", () => {
  for (const l of [PAST_LINE, RECORD_LINE]) { assert.ok(l.includes(two(buys1Results!.strict!.confirmation.spy.mean)), l); assert.ok(l.includes(`${two(now.spy.mean)} on prices as they really traded`), l); }
  assert.ok(Math.abs(now.spy.t) < 2 && Math.abs(buys1Results!.strict!.confirmation.spy.t) < 2, "both are too small to tell from chance");
  assert.ok(strictLedger().said.includes(W.STRICT_TRADED));
});

test("the runs as published give back the published figures", () => {
  assert.ok(Math.abs(T.strict.first.published.spy.mean - buys1Results!.strict!.confirmation.spy.mean) <= 0.0005);
  const plain = (buys1Results!.why.cells as unknown as Array<{ id: string; confirmation: { net: number; gap: number } }>).find((c) => c.id === "all")!.confirmation;
  assert.deepEqual([T.older.published.all.net, T.older.published.all.gap], [plain.net, plain.gap]);
  for (const f of T.swing.families) {
    const old = swingHistory.families.find((x) => x.id === f.id)!;
    assert.deepEqual([f.was.trades, f.was.meanExcess, f.was.t, f.was.pRandom, f.was.verdict], [old.full.trades, old.full.meanExcess, old.full.nw.t, old.random.pRandom, old.verdict], f.id);
  }
});

test("no verdict moves: nothing that failed passes on the new prices", () => {
  assert.equal(buys1Results!.strict!.verdict, T.strict.verdict);
  for (const f of T.swing.families) assert.equal(f.now.verdict, "did not pass", f.id);
  for (const o of [T.older.traded.all, T.older.traded.strong, T.older.traded.weak]) assert.ok(Math.abs(o.t) < 2);
});

test("the five setups show both figures on the Swing page and in the truth table", async () => {
  assert.match(readFileSync(fileURLToPath(new URL("../../components/swing-tab.tsx", import.meta.url)), "utf8"), /<p>\{SWING_TRADED\}<\/p>/);
  const rows = await truthTable(null, async () => "running");
  for (const f of T.swing.families) {
    for (const x of [f.now.meanExcess, f.was.meanExcess]) assert.ok(W.SWING_TRADED.includes(two(x)), f.id);
    assert.equal(rows.find((r) => r.id === `swing-${f.id}`)!.note, W.swingNote(f.id));
    assert.ok(f.now.meanExcess < 0, "the page says all five still lose to SPY");
  }
});

test("the ledger's words are plain and hold no gap", () => {
  for (const s of [W.STRICT_TRADED, W.SWING_TRADED, W.strictTradedLedger().said, W.olderTradedLedger().said, W.answerKeyLedger().said]) assert.doesNotMatch(s, /NaN|undefined|null|Infinity|guarantee/);
  assert.ok(T.key.checked >= 300);
});
