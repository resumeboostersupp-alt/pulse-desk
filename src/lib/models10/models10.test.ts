// models10: gtemp-ytd-v2 (register 2026-12-27-models10-gtemp-rule-line-forward) and the round's two plumbing lines.
// Synthetic kept copies and constructed figures only; no clock is read.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gtempFields, type GistempMonth, type GtempYear } from "../models9/gtemp-ytd.ts";
import { foldGtemp, foldThin } from "../models9/check.server.ts";
import { GTEMP_V2, gtempRuleFields, keptYear, ruleLine } from "./gtemp-rule.ts";

const year = (y: number, v: number, n = 12): GistempMonth[] => Array.from({ length: n }, (_, i) => ({ month: `${y}-${String(i + 1).padStart(2, "0")}-01`, value: v }));
const KEPT = [...year(2024, 1.2817), ...year(2025, 1.19), ...year(2026, 1.31, 11)];
const fig = (ytd: number, sd = 0.02): GtempYear => ({ year: 2026, ytd, sd, known: 11, knownMean: ytd, estimates: [], record: { year: 2024, value: 1.2817 }, offset: 0.6, offsetSd: 0.06, offsetN: 24, era5Last: "2026-12-25" });
/** The live contract's shape: the "0" is a margin over the old record, and the rule text states the real line. */
const LIVE = { ticker: "KXGTEMP-26-P0", title: "Will 2026 be the hottest year on record?", yes_sub_title: "Hottest", strike_type: "greater", floor_strike: 0, cap_strike: null, rules_primary: "If the unsmoothed value for 2026 reported by NASA's Goddard Institute for Space Studies (GISS) is above the 2025 value and 1.28 degrees Celsius, then the market resolves to Yes." };

test("the fault v2 is for: v1 answers 0.995 on the live contract even for a year far below the record; v2 does not", () => {
  const cold = gtempFields(LIVE, fig(0.9));
  assert.equal(cold.oursGtemp, 0.995);
  const v2 = gtempRuleFields(LIVE, fig(0.9), KEPT);
  assert.equal(v2.oursGtemp2, GTEMP_V2.clip[0]);
});

test("the rule's own line: the stated degrees or the named year, whichever is higher, plus the rounding half step", () => {
  assert.deepEqual(ruleLine(LIVE, KEPT, fig(1.3)), { side: "above", line: 1.28, from: "rule" });
  const warm25 = [...year(2024, 1.2817), ...year(2025, 1.34)];
  assert.deepEqual(ruleLine(LIVE, warm25, fig(1.3)), { side: "above", line: 1.34, from: "rule" });
  const even = gtempRuleFields(LIVE, fig(1.285), KEPT);
  assert.ok(even.oursGtemp2 != null && Math.abs(even.oursGtemp2 - 0.5) < 1e-3, JSON.stringify(even));
  const oneSd = gtempRuleFields(LIVE, fig(1.305), KEPT);
  assert.ok(oneSd.oursGtemp2 != null && Math.abs(oneSd.oursGtemp2 - 0.8413) < 1e-3, JSON.stringify(oneSd));
});

test("the named year must be kept whole; a missing month silences v2 with the reason", () => {
  assert.equal(keptYear(KEPT, 2026), null);
  assert.equal(keptYear(KEPT, 2024), 1.28);
  const out = gtempRuleFields(LIVE, fig(1.3), year(2025, 1.19, 11));
  assert.ok(out.oursGtemp2 === null && /2025, which is not kept whole/.test(out.gtemp2Why));
});

test("a record question with no stated line uses the kept record; a real strike is a strike; a margin alone is silent", () => {
  const record = { ...LIVE, rules_primary: "Resolves Yes if NASA GISTEMP shows 2026 as the hottest year on record." };
  assert.deepEqual(ruleLine(record, KEPT, fig(1.3)), { side: "above", line: 1.28, from: "record" });
  const strike = { title: "Global temperature in 2026", strike_type: "greater", floor_strike: 1.3, rules_primary: "NASA GISTEMP value" };
  assert.deepEqual(ruleLine(strike, KEPT, fig(1.3)), { side: "above", line: 1.3, from: "strike" });
  const below = gtempRuleFields({ ...strike, strike_type: "less", floor_strike: null, cap_strike: 1.3 }, fig(1.295), KEPT);
  assert.ok(below.oursGtemp2 != null && Math.abs(below.oursGtemp2 - 0.5) < 1e-3, JSON.stringify(below));
  const margin = gtempRuleFields({ ...strike, floor_strike: 0 }, fig(1.3), KEPT);
  assert.ok(margin.oursGtemp2 === null && /not a temperature/.test(margin.gtemp2Why));
  assert.equal(gtempRuleFields({ ...LIVE, rules_primary: "As reported by NOAA, then NASA." }, fig(1.3), KEPT).oursGtemp2, null);
});

test("the card hands both versions to the ledger, v1's fields untouched, and a Props row keeps how many past games it read", () => {
  const market = readFileSync(new URL("../market.functions.ts", import.meta.url), "utf8");
  assert.match(market, /byTicker\[m\.ticker\] = \{ \.\.\.G\.gtempFields\(m, fig\), \.\.\.gtempRuleFields\(m, fig, gistemp\) \}/);
  const ledger = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8");
  assert.match(ledger, /rows\.push\(\["crowd", row\.ticker[^\n]*pastGames: row\.games, pastAverage: row\.average/);
});

test("the check's folds: v2 is counted beside v1, and thin rows are 3 to 6 past games with unstamped rows apart", () => {
  const g = foldGtemp([
    { day: "2026-12-27", spoke: false, versioned: false, spoke2: false, why: null, why2: null, n: 1 },
    { day: "2026-12-28", spoke: true, versioned: true, spoke2: true, why: null, why2: null, n: 1 },
    { day: "2026-12-29", spoke: true, versioned: true, spoke2: false, why: null, why2: "x", n: 1 },
  ]);
  assert.deepEqual(g.map((d) => [d.day, d.rows, d.oursGtemp, d.oursGtemp2]), [["2026-12-27", 1, 0, 0], ["2026-12-28", 1, 1, 1], ["2026-12-29", 1, 1, 0]]);
  assert.deepEqual(g[2].why2, { x: 1 });
  assert.deepEqual(foldThin([{ day: "d", games: null, n: 4 }, { day: "d", games: 2, n: 1 }, { day: "d", games: 3, n: 2 }, { day: "d", games: 6, n: 3 }, { day: "d", games: 7, n: 5 }]), [{ day: "d", rows: 15, thin: 5, unstamped: 4 }]);
});
