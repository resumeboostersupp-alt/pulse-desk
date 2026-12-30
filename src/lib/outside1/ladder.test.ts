// outside1: the ladder's rules on made-up rows (register 2026-12-22-outside1-ladder-history / -forward).
import assert from "node:assert/strict";
import test from "node:test";
import { LADDER_RULE, bandOf, baseRateUnits, bhAdjust, buildBaseRates, clustered, familyOf, ladderChip, ladderOf, rateOf, registerFamily, scoreCells, seriesOf, upperTail, type LadderInputs, type LadderMark } from "./ladder.ts";

const DAY = 86400_000;
const iso = (t: number) => new Date(t).toISOString();
const base = Date.parse("2026-11-01T00:00:00Z");

/** n settled bets in one Kalshi series, closing a day apart, each priced p, `won` of them settling yes. */
function series(prefix: string, n: number, p: number, won: number, start = base, category = "Climate and Weather"): LadderMark[] {
  return Array.from({ length: n }, (_, i) => {
    const close = start + (i + 2) * DAY;
    return { venue: "kalshi", id: `${prefix}-${i}-B${i}`, question: `${prefix}-${i}`, category, day: iso(close - 2 * DAY).slice(0, 10), closesAt: iso(close), price: p, yes: i < won };
  });
}

test("bands, series and families", () => {
  assert.equal(bandOf(0.019), -1);
  assert.equal(bandOf(0.02), 0);
  assert.equal(bandOf(0.25), 2);
  assert.equal(bandOf(0.98), 9);
  assert.equal(bandOf(0.981), -1);
  assert.equal(seriesOf("kalshi", "KXHIGHNY-25DEC22-B45"), "KXHIGHNY");
  assert.equal(seriesOf("polymarket", "12345"), null);
  assert.equal(familyOf("Climate and Weather"), "weather");
  assert.equal(familyOf("Economics"), "economy");
  assert.equal(familyOf("Science and Technology"), "ai-tech");
  assert.equal(familyOf("Entertainment"), "entertainment");
  assert.equal(familyOf("Politics"), "politics");
  assert.equal(familyOf(""), "other");
});

test("a class needs 30 sides from 10 questions; under it the rung says few settled and gives no figure", () => {
  const few = buildBaseRates(series("KXA", 12, 0.25, 3), iso(base + 40 * DAY));
  const r = rateOf(few, "kalshi", "KXA-99-B1", "Climate and Weather", 0.27)!;
  // 12 yes sides at 25¢ (band 2) and 12 no sides at 75¢ (band 7): band 2 holds 12 sides.
  assert.equal(r.chance, null);
  assert.equal(r.n, 12);
  assert.match(r.rule, /^Few settled: 12 /);
  const many = buildBaseRates(series("KXA", 40, 0.25, 11), iso(base + 50 * DAY));
  const m = rateOf(many, "kalshi", "KXA-99-B1", "Climate and Weather", 0.21)!;
  assert.equal(m.level, "series");
  assert.equal(m.n, 40);
  assert.equal(m.chance, 11 / 40);
  assert.match(m.rule, /^Of 40 settled Kalshi KXA sides priced 20-30¢ \(40 questions\), 11 won\.$/);
  // The No side of the same bets sits in band 7: 29 of 40 won.
  assert.equal(rateOf(many, "kalshi", "KXA-99-B1", "Climate and Weather", 0.75)!.chance, 29 / 40);
  // Another series with no history falls back to the family.
  const f = rateOf(many, "kalshi", "KXB-1-B1", "Climate and Weather", 0.22)!;
  assert.equal(f.level, "family");
  assert.equal(f.name, "Weather");
});

test("walk-forward: a unit's class holds only bets that closed before its mark day", () => {
  const marks = series("KXA", 60, 0.25, 15);
  const { units, skipped } = baseRateUnits(marks);
  // The first bets have no history (or too little): they are skipped, never scored on their own outcome.
  assert.ok(skipped.few > 0);
  for (const u of units) assert.ok(u.rung >= 0 && u.rung <= 1);
  // The 41st mark's day is close-2d; bets closing before it are 0..38 → 39 settled sides in band 2 (yes sides).
  assert.equal(units.length + skipped.few + skipped.band, 60);
  const prior = marks.filter((m) => Date.parse(m.closesAt) < Date.parse(`${marks[40].day}T00:00:00Z`));
  const u40 = units.find((u) => u.question === "KXA-40")!;
  assert.equal(u40.rung, prior.filter((m) => m.yes).length / prior.length);
});

test("the scorer: Brier difference, clustered error, halves and the whole-register step", () => {
  // A market that is exactly right in expectation against a base rate that is badly off: the base rate does not match.
  const units = Array.from({ length: 600 }, (_, i) => ({ family: "weather" as const, question: `q${i}`, day: iso(base + Math.floor(i / 20) * DAY).slice(0, 10), market: 0.2, rung: 0.5, y: (i % 5 === 0 ? 1 : 0) as 0 | 1 }));
  const cells = scoreCells(units, registerFamily(500, 1, 100));
  const all = cells[0];
  assert.equal(all.family, "all");
  assert.equal(all.n, 600);
  assert.ok(all.diff! < -0.05);
  assert.equal(all.verdict, "does not match the market");
  assert.equal(cells.find((c) => c.family === "politics")!.verdict, "too few to tell");
  // A rung identical to the market matches it (D = 0 everywhere; SE 0 gives no p, so it cannot pass: honest).
  const same = scoreCells(units.map((u) => ({ ...u, rung: u.market })), []);
  assert.equal(same[0].diff, 0);
  assert.equal(same[0].verdict, "does not match the market");
  // A rung that is better than the market passes "beats" with a large sample and both halves ahead.
  const better = scoreCells(units.map((u) => ({ ...u, market: 0.5, rung: 0.2 })), registerFamily(500, 1, 100));
  assert.equal(better[0].verdict, "beats the market");
  assert.ok(better[0].bhBeat! <= LADDER_RULE.q);
  assert.equal(better[0].calibration[0].decile, 2);
});

test("helpers: clustered SE, normal tail, BH", () => {
  const c = clustered([{ v: 1, q: "a" }, { v: 1, q: "a" }, { v: -1, q: "b" }, { v: -1, q: "b" }]);
  assert.equal(c.mean, 0);
  assert.equal(c.groups, 2);
  assert.ok(Math.abs(upperTail(1.96) - 0.025) < 1e-3);
  assert.ok(Math.abs(upperTail(-1.96) - 0.975) < 1e-3);
  assert.deepEqual(bhAdjust([0.01, 0.04, 0.03]).map((x) => Math.round(x * 1000) / 1000), [0.03, 0.04, 0.04]);
  assert.equal(registerFamily(5, 1, 2).length, 7);
});

const inputs = (over: Partial<LadderInputs> = {}): LadderInputs => ({
  venue: "kalshi",
  family: "weather",
  outcome: { id: "KXA-99-B1", label: "45 to 46°", price: 0.21, category: "Climate and Weather" },
  view: null,
  rates: buildBaseRates(series("KXA", 40, 0.25, 11), "2026-12-22T12:00:00Z"),
  field: null,
  passes: () => ({ passes: false, line: "Does not match the market (history test)." }),
  now: Date.parse("2026-12-22T14:00:00Z"),
  ...over,
});

test("the card's ladder: best rung first, context unless its record passes, never a gap otherwise", () => {
  const l = ladderOf(inputs());
  assert.equal(l.best!.id, "c");
  assert.equal(l.best!.record, "context");
  assert.equal(l.gap, null);
  assert.equal(ladderChip(l), "base rate 28% · n 40");
  // A passing record shows the gap (no stored cost for a base rate: the card's own cost check applies on the card).
  // A passing record shows the gap only where it is larger than the cost to act; no cost known, no gap.
  assert.equal(ladderOf(inputs({ passes: () => ({ passes: true, line: "Matches the market." }) })).gap, null);
  const p = ladderOf(inputs({ passes: () => ({ passes: true, line: "Matches the market." }), cost: () => 0.02 }));
  assert.equal(p.gap, Math.round((11 / 40 - 0.21) * 10000) / 10000);
  assert.equal(ladderOf(inputs({ passes: () => ({ passes: true, line: "x" }), cost: () => 0.08 })).gap, null);
  // Another venue comes first when it prices the outcome.
  const a = ladderOf(inputs({ view: { chance: 0.23, sources: 1, at: "2026-12-22T13:58:00Z", cost: 0.02, beyond: false, proxies: 0 } }));
  assert.equal(a.best!.id, "a");
  assert.equal(a.rungs.length, 2);
  assert.equal(ladderChip(a), "elsewhere 23% · 2 min");
  // A one-winner field with nothing else: the even split, labelled as a floor.
  const d = ladderOf(inputs({ rates: null, field: { n: 8 } }));
  assert.equal(d.best!.id, "d");
  assert.equal(ladderChip(d), "even split 13% · floor");
  // Nothing at all: the reason, never a made-up figure.
  const none = ladderOf(inputs({ rates: buildBaseRates([], "2026-12-22T12:00:00Z") }));
  assert.equal(none.best, null);
  assert.equal(none.none, "no settled history for this series or family yet");
  assert.equal(ladderChip(none), "no settled history for this series or family yet");
  const few = ladderOf(inputs({ rates: buildBaseRates(series("KXA", 12, 0.25, 3), "2026-12-22T12:00:00Z") }));
  assert.equal(few.best, null);
  assert.equal(few.none, "few settled, n=12");
  assert.equal(ladderOf(inputs({ outcome: { id: "KXA-1", label: "x", price: 0.99, category: "" } })).none, "priced under 2¢ or over 98¢: all but decided");
});

test("the hover lists every rung with its record, and says why no gap is drawn", async () => {
  const { ladderTitle } = await import("./ladder.ts");
  const l = ladderOf(inputs({ view: { chance: 0.23, sources: 2, at: "2026-12-22T12:00:00Z", cost: 0.02, beyond: true, proxies: 0 } }));
  const t = ladderTitle(l);
  assert.match(t, /^Outside views of "45 to 46°" \(the market: 21%\):\n2 venues and forecasts: 23% \(2 sources, 2 h old\)\. The same question/);
  assert.match(t, /\nBase rate: 28% \(n 40 sides, 2 h old\)\. Of 40 settled Kalshi KXA sides priced 20-30¢/);
  assert.match(t, /Shown as context: no view here has a record/);
  assert.equal(ladderTitle(ladderOf(inputs({ rates: null }))), 'Outside views of "45 to 46°" (the market: 21%): none. the base rates have not been worked out yet');
});

test("the header's ladder sentence", async () => {
  const { ladderCountsLine } = await import("./ladder.ts");
  assert.equal(ladderCountsLine({ a: 40, c: 3900, d: 300, few: 500, none: 98, passing: 0 }), "Outside views: 4,240 of 4,838 open events have one (40 another venue or forecast, 3,900 a base rate, 300 an even split); 500 have too few settled questions to give one and 98 have none. All are context: none rests on a record that matches the market.");
});

test("a board card's ladder: the view's outcome when another venue prices it, else the market's pick side", async () => {
  const { cardLadder } = await import("./ladder-card.ts");
  const rates = buildBaseRates(series("KXA", 40, 0.25, 11), "2026-12-22T12:00:00Z");
  const outcomes = [{ id: "KXA-99-B1", label: "45 to 46°", price: 0.21, bid: 0.2, ask: 0.22, volumeDay: 10, changeDay: null, changeHour: null, other: null }];
  const card = { venue: "kalshi" as const, title: "Highest temperature", exclusive: false, outcomeCount: 1, outcomes, pick: { label: "No", line: "45 to 46°", side: "no" as const, marketId: "KXA-99-B1", chance: 0.79 } } as unknown as Parameters<typeof cardLadder>[0];
  const now = Date.parse("2026-12-22T14:00:00Z");
  // The pick is No at 79¢: the base rate of sides priced 70-80¢ (the No sides of the 40 settled bets: 29 won).
  const l = cardLadder(card, undefined, rates, () => "Climate and Weather", now);
  assert.equal(l.best!.id, "c");
  assert.equal(l.label, "No");
  assert.equal(l.best!.chance, 29 / 40);
  assert.equal(l.gap, null);
  const row = { venue: "kalshi", eventId: "E", at: "2026-12-22T13:00:00Z", outcomeId: "KXA-99-B1", label: "45 to 46°", market: 0.21, chance: 0.3, gap: 0.09, cost: 0.02, spread: null, sources: 1, proxies: 0, weight: 1, verdict: "higher" as const, beyond: true, stale: 0, coverage7: 0, stanceYes: 0, stanceNo: 0, stanceNeutral: 0, stanceWord: "none" as const };
  const v = cardLadder(card, row, rates, () => "Climate and Weather", now);
  assert.equal(v.best!.id, "a");
  assert.equal(v.label, "45 to 46°");
  // Untested: shown as context, so no gap even though the old rule called it beyond fees and spread.
  assert.equal(v.best!.record, "context");
  assert.equal(v.gap, null);
});

test("the board and the panel read the ladder: the column, the panel's one row, context without a gap", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../../components/bet-value.tsx", import.meta.url), "utf8");
  assert.match(src, /<OutsideCell row=\{row\} ladder=\{ladder\} \/>/);
  assert.match(src, /if \(ladder\.gap == null\) return <span className="text-muted"> · context<\/span>;/);
  assert.match(src, /<span className=\{DT\}>Outside view<\/span>/);
  // The four-cell summary is kept.
  for (const cell of ["1 · Market's pick", '{versus.state === "old" || versus.state === "apart" ? "Cost after fees" : "Cheapest after fees"}', "2 · Our record at this price", "3 · Site's pick"]) assert.ok(src.includes(`<dt className={DT}>${cell}</dt>`), cell);
});

test("outside2: a side under 2¢ or over 98¢ and a class under the bar get the registered additions, as context", async () => {
  const { extendedRate, ladderOf: lo } = await import("./ladder.ts");
  // 40 settled bets priced 1¢ in one series: the Yes sides sit under 2¢ (1 won), the No sides over 98¢.
  const marks = series("KXX", 40, 0.01, 1);
  const t = buildBaseRates(marks, iso(base + 60 * DAY));
  const lo1 = extendedRate(t, "kalshi", "KXX-99-B1", "Climate and Weather", 0.015)!;
  assert.equal(lo1.level, "extreme");
  assert.equal(lo1.chance, 1 / 40);
  assert.match(lo1.rule, /^Of 40 settled Kalshi KXX sides priced under 2¢ \(40 questions\), 1 won\.$/);
  assert.equal(extendedRate(t, "kalshi", "KXX-99-B1", "Climate and Weather", 0.99)!.chance, 39 / 40);
  // A priced 2-98¢ side whose own class has a figure gets no addition.
  const many = buildBaseRates(series("KXA", 40, 0.25, 11), iso(base + 60 * DAY));
  assert.equal(extendedRate(many, "kalshi", "KXA-1-B1", "Climate and Weather", 0.25), null);
  // A Polymarket weather side has no class on Polymarket: the pooled class (both exchanges, same family) gives it.
  const pooled = extendedRate(many, "polymarket", "123", "Weather", 0.25)!;
  assert.equal(pooled.level, "pooled");
  assert.equal(pooled.chance, 11 / 40);
  const input: LadderInputs = { venue: "kalshi", family: "weather", outcome: { id: "KXX-99-B1", label: "Yes", price: 0.015, category: "Climate and Weather" }, view: null, rates: t, field: null, passes: () => ({ passes: true, line: "passes" }), added: (l) => `added ${l}`, now: base + 61 * DAY };
  const l = lo(input);
  assert.equal(l.best?.id, "c");
  assert.equal(l.best?.level, "extreme");
  // Context whatever version 1's record says: no gap, the added record line.
  assert.equal(l.best?.record, "context");
  assert.equal(l.best?.recordLine, "added extreme");
  assert.equal(l.gap, null);
  assert.equal(l.none, null);
});

test("outside2: stale marks: a kept table over 24 hours old, a stored view whose every source is past 72 hours", () => {
  const t = buildBaseRates(series("KXA", 40, 0.25, 11), iso(base + 50 * DAY));
  const at = (h: number) => Date.parse(t.at) + h * 3600_000;
  const input = (now: number, view: LadderInputs["view"] = null): LadderInputs => ({ venue: "kalshi", family: "weather", outcome: { id: "KXA-99-B1", label: "Yes", price: 0.25, category: "Climate and Weather" }, view, rates: t, field: null, passes: () => ({ passes: false, line: "context" }), now });
  assert.equal(ladderOf(input(at(6))).best?.stale, false);
  const old = ladderOf(input(at(30)));
  assert.equal(old.best?.stale, true);
  assert.match(ladderChip(old), / · stale$/);
  assert.match(old.best!.rule, /Stale: the table was worked out 30 hours ago/);
  const v = ladderOf(input(at(1), { chance: 0.3, sources: 2, at: iso(at(1)), cost: 0.02, beyond: false, proxies: 0, stale: 2 }));
  assert.equal(v.best?.id, "a");
  assert.equal(v.best?.stale, true);
  assert.equal(ladderOf(input(at(1), { chance: 0.3, sources: 2, at: iso(at(1)), cost: 0.02, beyond: false, proxies: 0, stale: 1 })).best?.stale, false);
});
