import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { arrowPct, cashPile, cashPileLines, KEEP_QUARTERS, mergeFlows, pileDirection, shortMoney, type FlowQuarter } from "./cash-pile.ts";
import { parseStatements } from "./cheap-growth.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./cheap-growth-fixtures/${name}`, import.meta.url), "utf8"));

test("statements: debt is short-term plus long-term debt, '--' beside a cash figure is none", () => {
  const s = parseStatements(fixture("nasdaq-statements-SOUN.json"))!;
  // SOUN 2026-09-30: short-term debt $3,953K, long-term debt "--".
  assert.equal(s[3].debt, 3_953_000);
  assert.ok(s.every((q) => q.debt === null || Number.isFinite(q.debt)));
});

test("cash pile from a real statement: up on the quarter, net cash, burning with runway", () => {
  const s = parseStatements(fixture("nasdaq-statements-SOUN.json"))!;
  const flows: FlowQuarter[] = s.map((q) => ({ end: q.end, cash: q.cash, shortTerm: q.shortTerm, ocf: q.ocf, debt: q.debt ?? null }));
  const cp = cashPile(flows, "2026-12-06")!;
  assert.equal(cp.end, "2026-09-30");
  assert.equal(cp.now, 207_579_000);
  assert.equal(cp.prior?.end, "2026-06-30");
  assert.equal(cp.prior?.value, 202_776_000);
  assert.ok(Math.abs(cp.prior!.pct! - (207_579 / 202_776 - 1)) < 1e-12);
  assert.equal(cp.yearAgo, null, "four quarters from the page reach back only nine months");
  assert.equal(cp.net?.now, 207_579_000 - 3_953_000);
  assert.equal(cp.burning, true);
  assert.ok(cp.runwayQtrs! > 0);
  assert.equal(pileDirection(cp), "growing");
  const lines = cashPileLines(cp);
  assert.match(lines.pile, /^Cash pile \$208M · ▲ \+2\.4% vs prior qtr · – vs a year ago$/);
  assert.match(lines.net, /^Net cash \$204M/);
  assert.match(lines.source, /quarter to 2026-09-30/);
});

test("year ago: found 330 to 400 days back; short-term investments count; missing cash means no pile", () => {
  const flows: FlowQuarter[] = [
    { end: "2025-09-27", cash: 80, shortTerm: 20, ocf: 5 },
    { end: "2026-06-27", cash: 90, shortTerm: 30, ocf: 5 },
    { end: "2026-09-26", cash: 100, shortTerm: 32, ocf: 5, debt: 200 },
  ];
  const cp = cashPile(flows, "2026-12-01")!;
  assert.equal(cp.now, 132);
  assert.equal(cp.yearAgo?.end, "2025-09-27");
  assert.ok(Math.abs(cp.yearAgo!.pct! - 0.32) < 1e-12);
  assert.equal(cp.burning, false);
  assert.equal(cp.runwayQtrs, null);
  assert.equal(cp.net?.now, -68);
  assert.equal(cp.net?.change, null, "the quarter before has no debt figure");
  assert.equal(cashPile([{ end: "2026-09-30", cash: null, shortTerm: 5, ocf: 1 }], "2026-12-01"), null);
  assert.equal(cashPile([], "2026-12-01"), null);
  assert.equal(cashPile(flows, "2025-01-01"), null, "no quarter on or before the day");
  assert.deepEqual(cashPileLines(null), { pile: "Cash pile –", net: "Net cash –", runway: "", source: "" });
});

test("mergeFlows keeps older quarters, lets a fresh read restate, and stops at eight", () => {
  const old: FlowQuarter[] = [
    { end: "2025-09-30", cash: 1, shortTerm: null, ocf: null },
    { end: "2025-12-31", cash: 2, shortTerm: null, ocf: null },
  ];
  const fresh: FlowQuarter[] = [
    { end: "2026-01-01", cash: 20, shortTerm: null, ocf: null },
    { end: "2026-03-31", cash: 3, shortTerm: null, ocf: null },
  ];
  const m = mergeFlows(old, fresh);
  assert.deepEqual(m.map((q) => [q.end, q.cash]), [["2025-09-30", 1], ["2026-01-01", 20], ["2026-03-31", 3]], "2025-12-31 and 2026-01-01 are one quarter; the fresh read wins");
  const many = Array.from({ length: 12 }, (_, i) => ({ end: `20${20 + Math.floor(i / 4)}-${String((i % 4) * 3 + 3).padStart(2, "0")}-28`, cash: i, shortTerm: null, ocf: null }));
  assert.equal(mergeFlows(many, []).length, KEEP_QUARTERS);
  assert.equal(mergeFlows(many, [])[0].cash, 4);
  assert.deepEqual(mergeFlows(null, undefined), []);
});

test("number words: short money, arrows, flat under half a percent", () => {
  assert.equal(shortMoney(1_234_000_000), "$1.2B");
  assert.equal(shortMoney(-950_000), "−$950K");
  assert.equal(shortMoney(null), "–");
  assert.equal(arrowPct(0.123), "▲ +12.3%");
  assert.equal(arrowPct(-0.04), "▼ −4.0%");
  assert.equal(arrowPct(0.002), "▶ +0.2%");
  assert.equal(arrowPct(NaN), "–");
});

test("a change that rounds to zero is written without a sign (bug sweep 3: \"▶ +0.0%\" on Under $10 cards)", () => {
  assert.equal(arrowPct(0.0004), "▶ 0.0%");
  assert.equal(arrowPct(-0.0004), "▶ 0.0%");
  assert.equal(arrowPct(0), "▶ 0.0%");
  assert.equal(arrowPct(-0.002), "▶ −0.2%");
});

// dataaudit M14 (2026-12-12): one card read "about 7 quarters" (latest quarter's burn) and "about 7.5 quarters of
// runway" (the average burn): the average's line names its basis.
test("the runway line names the quarters its average burn is taken over", () => {
  const flows: FlowQuarter[] = [
    { end: "2026-03-31", cash: 100, shortTerm: 0, ocf: -10 },
    { end: "2026-06-30", cash: 90, shortTerm: 0, ocf: -12 },
    { end: "2026-09-30", cash: 80, shortTerm: 0, ocf: -8 },
  ];
  const cp = cashPile(flows, "2026-12-01")!;
  assert.equal(cp.ocfQuarters, 3);
  assert.match(cashPileLines(cp).runway, /\/qtr \(average of the last 3 quarters\), about 8\.0 quarters of runway at that average$/);
});
