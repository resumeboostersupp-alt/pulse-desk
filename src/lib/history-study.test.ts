// Checks the market-history study's generated results against the register and its own rules, and the frozen
// forward readings (history-signals.ts) on made-up prices.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { historyResults } from "./history-results.ts";
import { HISTORY_CELL_VERDICTS, HISTORY_QUESTIONS, historyPct, historyVerdictWords } from "./history-study.ts";
import { historyFlags, isPreHoliday, movePercentile } from "./history-signals.ts";

const register = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")).entries as Array<Record<string, unknown>>;
const frozen = JSON.parse(readFileSync(new URL("../../research/frozen/history-study-2026-12-07.json", import.meta.url), "utf8"));

test("the results were scored on the frozen register entries", () => {
  for (const q of HISTORY_QUESTIONS) {
    const e = historyResults[q.key];
    const entry = register.find((x) => x.id === e.registerId);
    assert.ok(entry, `${e.registerId} is in the register`);
    const h = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
    assert.equal(h, frozen.entries[e.registerId], `${e.registerId} unchanged since frozen`);
    assert.equal(e.registerSha256, h);
  }
});

test("47 cells, each verdict follows its own checks, entry verdicts follow the cells", () => {
  let n = 0;
  let bh = 0;
  for (const q of HISTORY_QUESTIONS) {
    const e = historyResults[q.key];
    for (const c of e.cells) {
      n++;
      if (c.bh) bh++;
      assert.ok(HISTORY_CELL_VERDICTS.includes(c.verdict));
      const ch = c.checks;
      const all = ch.t && ch.placebo && ch.bh && ch.halves && ch.cost && ch.heldOut;
      assert.equal(c.verdict, !ch.enough ? "too few to tell" : all ? "passed" : "did not pass", `${q.key}:${c.id}`);
      if (c.verdict === "passed") {
        assert.ok(Math.abs(c.discover.t ?? 0) >= 1.96 && (c.placeboP ?? 1) <= 0.025);
        assert.equal(Math.sign(c.heldOut.d ?? 0), Math.sign(c.discover.d ?? 0));
      }
    }
    const passes = e.cells.filter((c) => c.verdict === "passed").length;
    assert.equal(e.passes, passes);
    assert.equal(e.verdict, passes ? "passed in part" : e.cells.every((c) => c.verdict === "too few to tell") ? "too few to tell" : "did not pass");
  }
  assert.equal(n, 47);
  assert.equal(historyResults.bh.cells, 47);
  assert.equal(historyResults.bh.discoveries, bh);
});

test("the plain words", () => {
  assert.equal(historyVerdictWords("did not pass", 0), "no edge");
  assert.match(historyVerdictWords("passed in part", 2), /^2 held up/);
  assert.equal(historyPct(0.0123), "+1.23%");
  assert.equal(historyPct(null), "–");
});

test("forward readings: percentiles use only earlier moves and need five years", () => {
  const flat = Array.from({ length: 1000 }, (_, i) => 100 + i * 0.01);
  assert.equal(movePercentile(flat, 5), null);
  // A steady climb with a sharp last-week drop: the last 5-session move is the worst in the window.
  const up = Array.from({ length: 1400 }, (_, i) => 100 * Math.exp(i * 0.0004 + 0.01 * Math.sin(i)));
  const dropped = [...up.slice(0, -5), ...up.slice(-5).map((v, i) => v * (1 - 0.03 * (i + 1)))];
  const f = historyFlags(dropped);
  assert.equal(f.worstWeek, true);
  assert.equal(f.bestMonth, false);
  const g = historyFlags(up);
  assert.equal(g.worstWeek, false);
});

test("forward readings: pre-holiday sessions from the NYSE calendar", () => {
  assert.equal(isPreHoliday("2026-12-24"), true); // before Christmas (a Friday)
  assert.equal(isPreHoliday("2026-11-25"), true); // before Thanksgiving
  assert.equal(isPreHoliday("2026-12-04"), false); // an ordinary Friday
  assert.equal(isPreHoliday("2027-03-25"), true); // before Good Friday, 2027-03-26
});
