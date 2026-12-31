// buys11: every figure a page or the test ledger shows, checked against the stored readings.
//   node --experimental-strip-types --test src/lib/buys11/words.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buys1Results } from "../buys1/results.ts";
import { RULE_LINE } from "../buys6/shown.ts";
import { badLedger, crowdLedger, flipsLedger } from "./ledger.ts";
import { buys11Results as r } from "./results.ts";
import { shadowFollows } from "./study.ts";
import { LOSE_LINE, RECORD_LINE, USUAL_R, buyNote, crowdLine } from "./words.ts";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const PLAIN = /better|more accurate|proven|guarantee|NaN|undefined|null|Infinity/i;

test("the losing line says what the stored reading says, and names a cause only where the registered rule allows one", () => {
  const a = r.bad.againstSpy;
  assert.ok(LOSE_LINE.includes(`trailed SPY by ${Math.abs(a.mean * 100).toFixed(1)} points`), String(a.mean));
  assert.equal(a.circumstances.length, 10);
  assert.deepEqual(a.named, []);
  assert.deepEqual(r.bad.ownReturn.named, ["spy-fell"]);
  const fell = r.bad.ownReturn.circumstances.find((c: { id: string }) => c.id === "spy-fell")!;
  for (const x of [fell.worstShare, fell.stretches / fell.ofStretches]) assert.ok(x > 0.45 && x < 0.6, String(x));
});

test("the record line is buys1's run and the registered dates of the forward test", () => {
  const m = Number(buys1Results!.strict!.confirmation.spy.mean);
  assert.ok(m < 0 && RECORD_LINE.includes(`by ${Math.abs(m * 100).toFixed(2)}% in its test on past dates`), String(m));
  assert.ok(r.bad.all.mean < 0 && RECORD_LINE.includes(`by ${Math.abs(r.bad.all.mean * 100).toFixed(2)}% over every session since December 2012`), String(r.bad.all.mean));
  assert.ok(r.bad.data.from.startsWith("2012-12"));
  // buytest1: both studies divide by the close the list was read on, so the line says that price was already gone.
  assert.match(read("scripts/buys1.mjs"), /s\.c\[u\] \/ s\.c\[t\] - s\.spy\[u\] \/ s\.spy\[t\] - cost/);
  assert.match(read("scripts/buys11.mjs"), /ret = c\[u\] \/ c\[t\] - 1/);
  assert.ok(RECORD_LINE.includes("All three count from the closing price that made the BUY, a price already gone when the BUY appeared."));
  const reg = JSON.parse(read("research/register.json"));
  const e = (Array.isArray(reg) ? reg : reg.entries).find((x: { id: string }) => x.id === "2026-12-27-buys1-strict-buy-forward");
  assert.ok(JSON.stringify(e).includes("2028-01-31"));
});

test("the stored files are one reading, and the shadow the rule would have allowed did not follow", () => {
  assert.deepEqual(JSON.parse(read("research/buys11/buys11-results.json")), JSON.parse(JSON.stringify(r)));
  assert.equal(r.flips.shadowFollows, false);
  assert.equal(shadowFollows(r.flips.cells.first10DaysBack), false);
  assert.equal(USUAL_R, Number(r.crowd.all.drawR.median.toFixed(3)));
});

test("the crowding line: counts, the usual beside them, and a sector only from 30%", () => {
  const c = { names: 41, read: 41, bets: 2.9, sector: { sector: "Technology", n: 15, share: 15 / 41 } };
  assert.equal(crowdLine(c), "The 41 stock BUYs have moved like about 3 separate stocks over the last 60 sessions (any 41 easily traded stocks usually move like about 4), so they tend to rise and fall together. The largest sector is Technology: 15 of 41.");
  assert.equal(crowdLine({ ...c, read: 39, bets: 4.1, sector: { sector: "Technology", n: 9, share: 0.22 } }), "39 of the 41 stock BUYs (the others have too few closes) have moved like about 4 separate stocks over the last 60 sessions (any 39 easily traded stocks usually move like about 4), so they tend to rise and fall together.");
  assert.match(crowdLine({ ...c, bets: 0.7 })!, /about 1 separate stock over/);
  assert.equal(crowdLine(null), null);
});

test("plain words everywhere, and the note keeps the rule", () => {
  const note = buyNote(null, null);
  assert.ok(note.includes(RULE_LINE) && note.endsWith(RECORD_LINE), note);
  for (const s of [LOSE_LINE, RECORD_LINE, ...[badLedger(), crowdLedger(), flipsLedger()].map((x) => x.said)]) assert.doesNotMatch(s, PLAIN);
});
