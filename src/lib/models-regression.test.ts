// models9 regression guard (brief: "every fixed finding from models6-8 has a test and its page wording matches its
// current evidence"). One test per finding marked (a) implemented in research/models6-weakness-audit.md,
// research/models7-audit.md, research/models8-audit.md and research/models9-audit.md. Each checks the stored evidence
// and the words the page builds from it (through the page's own helper where one exists, else the component's source
// text), so a later edit that drops a correction fails here. A finding that moves must change this file on purpose.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const register = JSON.parse(src("research/register.json")).entries as Array<{ id: string }>;
const ids = new Set(register.map((e) => e.id));

test("models6 F1: rule-sweep passes read 'Leans up, on today's survivors only' on What to buy", () => {
  assert.match(src("src/lib/buying-windows.ts"), /head: "Leans up, on today's survivors only"/);
});

test("models6 F5: the squeeze watch says the chance is counted from the flag-day close, a session before anyone could act", () => {
  const s = src("src/components/squeeze-watch.tsx");
  assert.match(s, /Counted from the close of the day it was flagged, which also sets the score; you could act a session later at the earliest\./);
});

test("models6 F7: every passed verdict carries the whole-register false-discovery word from the stored count", async () => {
  const { verdictFor } = await import("./test-ledger.ts");
  const v = await verdictFor("2026-12-02-rule-sweep", register);
  assert.match(String(v.said), /Does not survive the whole-register false-discovery correction/);
});

test("models6 F10 / models7 G6: the combined model's 'passed' shows its small margin", async () => {
  const { combinedMargin } = await import("./picks-models.ts");
  const { picksModelsResults } = await import("./picks-models-results.ts");
  const line = combinedMargin(picksModelsResults.combined as Parameters<typeof combinedMargin>[0]);
  assert.match(line, /by a very small margin/);
  assert.match(src("src/components/picks-models.tsx"), /combinedMargin\(R\.combined\)/);
});

test("models6 F11: the scorecard route exists, cron-secret only", () => {
  const s = src("src/routes/api/jobs.ts");
  assert.match(s, /params\.get\("scorecard"\) === "1"/);
  assert.match(s, /callScorecardCached/);
});

test("models6 F15 / F16: the Bollinger squeeze card says 'larger' is against the stock's own calm and the break did not beat SPY", () => {
  const s = src("src/components/bb-squeeze.tsx");
  assert.match(s, /"Larger" is against the stock's own recent calm/);
  assert.match(s, /equally quiet today/);
});

test("models6 F17: the options lean reads 'did not pass after a 0.5% cost' when its after-cost leg failed", () => {
  assert.match(src("src/lib/buying-windows-evidence.ts"), /did not pass after a 0\.5% cost/);
});

test("models6 F18: jump-rate passes file as 'bigger swings', never a direction", () => {
  assert.match(src("src/lib/buying-windows.ts"), /head: "No clear up or down: bigger swings"/);
});

test("models7 G1: the Under $10 lists carry their same-volatility line from the kept run", async () => {
  const { volMatchedLine } = await import("./best-plays.ts");
  const { m7VolMatchedResults } = await import("./m7-vol-matched-results.ts");
  const arms = (m7VolMatchedResults as unknown as { arms: Array<{ id: string; returnVerdict: string; jumpVerdict: string }> }).arms;
  const b = arms.find((a) => a.id === "B")!;
  assert.equal(b.jumpVerdict, "PASS ON HISTORY");
  assert.equal(b.returnVerdict, "NO EDGE");
  assert.match(volMatchedLine(b as Parameters<typeof volMatchedLine>[0]), /^Against stocks of the same recent volatility on the same day/);
  assert.match(src("src/components/cheap-stocks.tsx"), /volMatchedLine/);
});

test("models7 G2 / G3: Best plays is headed 'Closest candidates (not best plays)' and failed-return candidates read 'no rise edge'", () => {
  assert.match(src("src/components/best-plays.tsx"), /Closest candidates \(not best plays\)/);
  assert.match(src("src/lib/best-plays.ts"), /"no rise edge"/);
});

test("models7 G7: forward tallies count their day in New York", () => {
  assert.match(src("src/lib/squeeze.server.ts"), /nyTallyDay\(now\)/);
  assert.match(src("src/lib/roll-clean-direction.server.ts"), /today = nyTallyDay\(new Date\(\)\)/);
});

test("models8 H1: the squeeze watch's 'likely' is a description only once the same-volatility test failed", async () => {
  const { m8SqueezeVolMatched } = await import("./m8-squeeze-vol-matched-results.ts");
  assert.notEqual((m8SqueezeVolMatched as unknown as { jumpVerdict: string }).jumpVerdict, "PASS ON HISTORY");
  assert.match(src("src/components/squeeze-watch.tsx"), /passed against all stocks, not against same-volatility stocks: description only/);
});

test("models8 H4: the bets cards that say our record beat the price name the luck count", () => {
  assert.match(src("src/components/bet-value.tsx"), /luckyBeats\(board\.record\.cells, venue\)/);
});

test("models8 H6: What to buy's big movers name the volatility-only check", () => {
  assert.match(src("src/components/top-picks.tsx"), /2026-12-12-explosive-top10-forward/);
});

test("models9 H8: Today's 10 drops the short-selling reasons and its method fold carries both ablation lines", async () => {
  const s = src("src/components/explosive-today.tsx");
  assert.match(s, /reasonsWithoutShort\(reasonsShown\(row\.reasons, CONTRACTION\), m9Explosive4Ablation\)/);
  assert.match(s, /ABLATION\.earn/);
  assert.match(s, /ABLATION\.short/);
  const { m9Explosive4Ablation } = await import("./m9-explosive4-ablation-results.ts");
  assert.equal(m9Explosive4Ablation.sets.short.verdict, "no measurable help");
  assert.equal(m9Explosive4Ablation.sets.earn.verdict, "helps");
});

test("models9 K2: the catalysts study's history line carries its volatility companion", () => {
  assert.match(src("src/lib/catalysts5/study-view.ts"), /volCompanionWords\(study, type\)/);
  assert.match(src("src/lib/catalysts5/study.ts"), /volCompanion: companion/);
});

test("every audit's registered companion and re-test exists in the register", () => {
  for (const id of [
    "2026-12-14-m6-next-open-rescore", "2026-12-14-m6-register-wide-fdr", "2026-12-14-m7-cheap-arms-vol-matched", "2026-12-14-m7-cheap-arms-survivor-free",
    "2026-12-14-m8-squeeze-rebuilt-vol-matched", "2026-12-14-m8-forward-size-vol-companions",
    "2026-12-14-m9-explosive4-earnings-short-ablation", "2026-12-14-m9-sw2-ensemble-vol-companion", "2026-12-14-m9-catalysts5-vol-companion", "2026-12-14-m9-live-vs-history-read",
  ]) assert.ok(ids.has(id), id);
});

test("models9 L6, nfl2: the scorecard no longer says the NFL top-scorer record has no source (it is graded from nflverse's box scores again)", async () => {
  const { whyOf } = await import("./call-scorecard.ts");
  const row = { kind: "nfl-top", written: 147, closed: 57, scored: 57, hits: 21, waiting: 90, overdue: 6, oldestOverdue: "2026-12-11T05:45:00.000Z", nextDue: null, lastWritten: null, lastGraded: "2026-12-08T06:03:02.000Z" };
  const why = whyOf(row, "not grading", [], [], 30, Date.parse("2026-12-14T10:00:00Z"))!;
  assert.doesNotMatch(why, /no source the site may read/);
  assert.match(why, /grade nfl/, "a record still behind names its grading step");
});
