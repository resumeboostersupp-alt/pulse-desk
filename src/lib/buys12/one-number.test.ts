// buys12 item 1: wherever a page says how the stock BUY did against SPY, it gives both figures: its test's, and every
// session's since December 2012. Neither alone.
//   node --experimental-strip-types --test src/lib/buys12/one-number.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { truthMarkdown, truthTable } from "../buys1/truth-table.ts";
import { buys1Results } from "../buys1/results.ts";
import { strictLedger } from "../buys1/words.ts";
import { buys11Results } from "../buys11/results.ts";
import { RECORD_LINE, buyNote } from "../buys11/words.ts";
import { PAST_LINE, strictEvidence, strictNote } from "../buys6/shown.ts";
import { callsLedger, leagueLedger } from "./ledger.ts";
import { buys12Results as r } from "./results.ts";

const two = (x: number) => `${Math.abs(x * 100).toFixed(2)}%`;
const TEST = two(Number(buys1Results!.strict!.confirmation.spy.mean)), EVERY = two(Number(buys11Results.bad.all.mean));

test("every line about the BUY's past carries both figures, from the stored runs", async () => {
  assert.notEqual(TEST, EVERY);
  const strict = (await truthTable(null, async () => "running")).find((x) => x.id === "strict")!;
  const lines = { PAST_LINE, RECORD_LINE, evidence: strictEvidence("Leans up, not a proven edge"), note: strictNote([], "2026-12-24"), buyNote: buyNote([], "2026-12-24"), truth: strict.note!, markdown: truthMarkdown([strict]), strict: strictLedger().said, calls: callsLedger().said };
  for (const [name, s] of Object.entries(lines)) for (const x of [TEST, EVERY]) assert.ok(s.includes(x), `${name} has no ${x}: ${s}`);
});

test("no source line types one figure without the other", () => {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$|results\.ts$|changelog/.test(f));
  assert.ok(files.length > 500, "the source files were found");
  // The figure as a share of money lost to SPY: other tables may hold the same digits about something else.
  const alone = files.flatMap((f) => readFileSync(`${src}/${f}`, "utf8").split("\n").filter((l) => /SPY/.test(l) && l.includes(TEST) !== l.includes(EVERY)).map((l) => `${f}: ${l.trim().slice(0, 120)}`));
  assert.deepEqual(alone, []);
});

test("the ledger's words are plain and follow the stored result", () => {
  for (const s of [leagueLedger().said, callsLedger().said, PAST_LINE]) assert.doesNotMatch(s, /NaN|undefined|null|Infinity|guarantee|more accurate/i);
  assert.equal(r.league.survivors.length, 0);
  assert.equal(r.league.combinedCallFollows, false);
  assert.match(leagueLedger().said, /none cleared the bar/);
  assert.match(callsLedger().said, /Clearly behind: Pullback in an uptrend, Relative-strength leader\./);
  const year = r.calls.rows.find((x) => x.id === "best-formula")!;
  assert.match(year.note!, /fragile/, "the one row that reads ahead says at once that it did not hold");
});
