// src5 (2026-12-25): the props gate freezer's two src5 changes (patches/src5-propsgate.patch), read as text: the
// collector imports through "@/" paths, so the node test reads the source instead of running it.
//   register 2026-12-25-src5-props-gate-settlement-value: a unit that settled neither yes nor no keeps Kalshi's own
//     settlement fields from the market list already read (no new request); yes and no units are unchanged.
//   register 2026-12-25-src5-event-candles-same-quote: with kv src5-event-candles on, one event-candles read per live
//     event, by the same rule and window, a fall-back per rung, never for an archived event; off, nothing changes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync(new URL("../props-gate.server.ts", import.meta.url), "utf8");

test("freezer: settlement fields copied from the same market list, only for units that settled neither yes nor no", () => {
  assert.match(src, /settlementValue: dollarsOf\(mk\.settlement_value_dollars\)/);
  assert.match(src, /const settled = result === "yes" \|\| result === "no" \? \{\} : \{ settlementValue: rung\.settlementValue/);
  assert.match(src, /JSON\.stringify\(\{ result, \.\.\.settled \}\)/);
  assert.match(src, /hit, outcome\) values \(\$1, \$2, 'T-6h'[\s\S]*?on conflict \(kind, subject, slot\) do nothing/, "a frozen unit is never rewritten");
});

test("freezer: the event read is switch-guarded, never for an archived event, read once, and falls back per rung", () => {
  assert.match(src, /const eventCandlesOn = await \(await import\("@\/lib\/src5\/src5\.server"\)\)\.eventCandlesOn\(sql\);/);
  assert.match(src, /let eventCandles: EventCandles \| null \| undefined = eventCandlesOn && !fromArchive \? undefined : null;/);
  assert.match(src, /if \(eventCandles === undefined\) \{[\s\S]*?eventCandles = null;[\s\S]*?candles \+= 1;[\s\S]*?eventCandlesPath\(SERIES\[stat\], eventTicker, range\.start, range\.end\)/, "one read, counted inside the candle cap");
  assert.match(src, /if \(kalshiWaitReason\(error\)\) throw error;/, "a refusal or full queue still stops the run");
  assert.match(src, /const fromEv = eventCandles \? rungQuote\(eventCandles, rung\.ticker, rung\.close\) : "fall back";\s*if \(fromEv !== "fall back"\) \{/);
  assert.match(src, /continue;\s*\}\s*candles \+= 1;\s*if \(fromArchive\) \{/, "the per-rung read is unchanged when the event answer cannot stand in");
  assert.match(src, /\.\.\.\(fromEvent \? \{ eventCandleRungs: fromEvent \} : \{\}\)/, "a unit read from the event route says so");
});
