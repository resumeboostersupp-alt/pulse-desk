//   node --experimental-strip-types --test src/lib/display-signs.test.ts
// Display round (platform health, 2026-12-08): figures read "−0.0%", "-0.00%", "$-93.9 billion" and a visitor's own
// locale's separators on the live site. Each case below is a string seen on a live tab, written by the helper that
// wrote it, before and after.
import test from "node:test";
import assert from "node:assert/strict";
import { fmtBillions, fmtSigned, fmtSignedPct } from "../components/ui/format.ts";
import { fmt, pct } from "./signals.ts";
import { signedPct } from "./desk-figures.ts";
import { fmtPct as congressPct } from "./congress-who.ts";
import { pctWords } from "./buying-windows.ts";

test("a change that rounds to zero has no sign, in every shared percent helper", () => {
  // Stocks tab change column and Futures/Currencies (signals.pct): "-0.00%" for SR3=F and pegged currencies.
  assert.equal(pct(-0.00001), "0.00%");
  assert.equal(pct(0), "0.00%");
  assert.equal(pct(-0.0088), "−0.88%", "true minus, as every other column");
  assert.equal(pct(0.0105), "+1.05%");
  assert.equal(pct(null), "—");
  // Stocks tab 5d/20d and Commodities' Day column (desk-figures.signedPct): "−0.0%".
  assert.equal(signedPct(-0.0004), "0.0%");
  assert.equal(signedPct(0.0004), "0.0%");
  assert.equal(signedPct(-0.012), "−1.2%");
  assert.equal(signedPct(0), "0.0%", "zero read \"+0.0%\"");
  // Politicians' trades (congress-who.fmtPct): "Since made public: -0.0%".
  assert.equal(congressPct(-0.0004), "0.0%");
  assert.equal(congressPct(-0.074), "−7.4%");
  // Buying windows' words.
  assert.equal(pctWords(-0.0001), "0.0%");
});

test("fmtSigned and fmtSignedPct: sign only when the written figure is not zero; chosen word for missing", () => {
  assert.equal(fmtSigned(2.5), "+2.5");
  assert.equal(fmtSigned(-0.04), "0.0");
  assert.equal(fmtSigned(-0.06), "−0.1");
  assert.equal(fmtSigned(-3, 0, " bp"), "−3 bp");
  assert.equal(fmtSigned(-0.4, 0, " pts"), "0 pts");
  assert.equal(fmtSigned(null), "–");
  assert.equal(fmtSigned(Number.NaN, 1, "", "not known"), "not known");
  assert.equal(fmtSignedPct(-0.00004, 2), "0.00%");
  assert.equal(fmtSignedPct(undefined, 1, "n/a"), "n/a");
});

test("billions: the minus goes before the dollar sign (Macro: \"$-93.9 billion in a week\")", () => {
  assert.equal(fmtBillions(-93.9), "−$93.9 billion");
  assert.equal(fmtBillions(-64.5), "−$64.5 billion");
  assert.equal(fmtBillions(872), "$872 billion");
  assert.equal(fmtBillions(36_200), "$36.20 trillion");
  assert.equal(fmtBillions(-1500), "−$1.50 trillion");
  assert.equal(fmtBillions(-0.01), "$0.0 billion");
  assert.equal(fmtBillions(null), "–");
});

test("prices are written en-US whatever the visitor's locale, with the true minus", () => {
  assert.equal(fmt(2296), "2,296.00");
  assert.equal(fmt(593.3), "593.30");
  assert.equal(fmt(-12.5), "−12.50");
  assert.equal(fmt(0.00123), "0.0012");
  assert.equal(fmt(null), "—");
});
