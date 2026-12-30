// algo22: the arithmetic of the three judges on made-up units, and the page's line. Pure: no database, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { finishOnce } from "../algo11/cells.ts";
import { stream } from "../algo11/made-up.ts";
import { calendarCell, calendarRule, calibration, companion, inOrder, ranking, type CalendarEvent } from "./calendar.ts";
import { cheapLine } from "./cheap-line.ts";
import { cheapCell, cheapRule, type CheapBet } from "./cheap-yes.ts";
import { ids } from "./ids.ts";
import { contrast, OPEN_WORD, tierAlso, tierCell, tierPower, tierReads, tierRule, WEIGHTS, type TierUnit } from "./scorecard.ts";

const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string }> }).entries;
const words = (id: string) => JSON.stringify(entries.find((e) => e.id === id));

test("the figures are the entries' own words, and each reading is registered", () => {
  assert.match(words(ids.cheapYes), /at least 300 scored bets have settled/); assert.match(words(ids.cheapYes), /three standard errors above zero/); assert.match(words(ids.cheapYes), /from 2 to 20 in 100/);
  assert.match(words(ids.scorecard), /at 1,500 events with at least 300 THIN, or on 2027-06-30/); assert.match(words(ids.scorecard), /500 shuffles/); assert.match(words(ids.scorecard), /bands 0-10, 10-25, 25-50, 50-75, 75-90, 90-100/);
  assert.match(words(ids.calendar), /1,000 graded events or on 2027-12-31/); assert.match(words(ids.calendar), /z >= 2 with the top fifth's share >= 1.3x/);
  assert.deepEqual([cheapRule.needs, cheapRule.tBar, tierRule.events, tierRule.thin, calendarRule.needs, calendarRule.big], [300, 3, 1500, 300, 1000, 0.25]);
  for (const id of ["cheap-yes", "live-scorecard", "catalysts-calendar"]) assert.ok(entries.some((e) => e.id === `2026-12-29-algo22-${id}-rows`), id);
});

const bets = (n: number, hits: number, ask = 0.1): CheapBet[] => Array.from({ length: n }, (_, i) => ({ price: ask - 0.01, ask, yes: i < hits, day: `2026-12-0${2 + (i % 5)}` }));
test("cheap yes: usable at three standard errors, not usable under it, no word short of 300", () => {
  const word = (xs: CheapBet[]) => finishOnce(cheapCell(xs), []).verdict;
  assert.equal(word(bets(300, 90)), "verdict: USABLE");
  assert.equal(word(bets(300, 33)), "verdict: NOT USABLE");
  assert.equal(word(bets(300, 0)), "verdict: NOT USABLE", "no spread at all is not a pass");
  assert.equal(word(bets(299, 290)), "verdict: TOO FEW TO TELL");
  const c = cheapCell(bets(300, 45, 0.1));
  assert.ok(Math.abs(c.meanD! - 0.05) < 1e-9 && Math.abs(c.t! - 0.05 / Math.sqrt((0.15 * 0.85 * 300) / 299 / 300)) < 1e-3);
});
test("the page's line: a running figure only while filling in, none past the count, then the kept answer", () => {
  const f = { said: 0.09, asked: 0.1, came: 0.12, result: 0.02, t: 1.2 }, base = { since: "2026-12-02", needed: 300 };
  assert.match(cheapLine({ ...base, settled: 0 }), /^No scored bet has settled yet/);
  assert.match(cheapLine({ ...base, settled: 299, figures: f }), /299 settled of the 300 needed.*\+2\.0¢.*decides nothing yet/);
  const past = cheapLine({ ...base, settled: 5000, figures: f });
  assert.match(past, /read once, and the answer will stand here/); assert.doesNotMatch(past, /¢|%|[Pp]assed|usable/);
  assert.match(cheapLine({ ...base, settled: 5000, kept: { word: "NOT USABLE", mean: -0.01, t: -0.6, priced: 0.09, asked: 0.1, cameTrue: 0.09, bets: 300 } }), /first 300 to settle: not usable\..*−1\.0¢/);
  assert.match(cheapLine({ ...base, settled: 5, figures: undefined }), /5 settled of the 300 needed\. Still/, "a copy kept from before this build");
});

const DAY = 86_400_000, T0 = Date.parse("2026-12-05T12:00:00Z");
/** `worse`: how much likelier a thin quote's result is to go against it than its price says. */
function tierUnits(n: number, worse: number, seed = 11): TierUnit[] {
  const r = stream(seed);
  return Array.from({ length: n }, (_, i) => {
    const thin = i % 4 === 0, price = [0.05, 0.2, 0.4, 0.6, 0.8, 0.95][Math.floor(r() * 6)], off = thin ? worse : 0, p = price > 0.5 ? price - off : price + off;
    return { venue: i % 2 ? "kalshi" : "polymarket", category: ["Politics", "Sports"][Math.floor(r() * 2)], price, spread: thin ? 0.15 : 0.02, thin, closes: T0 + (i % 30) * DAY, stored: T0 + (i % 30) * DAY + 3600_000, yes: r() < p };
  });
}
test("thin quotes: less accurate ones pass, equal ones do not, and more accurate ones do not", () => {
  const word = (u: TierUnit[]) => { const r = tierReads(u, 100); return finishOnce(tierCell(u, r), []).verdict; };
  assert.equal(word(tierUnits(3000, 0.35)), "verdict: PASSES");
  assert.equal(word(tierUnits(3000, 0)), "verdict: DID NOT PASS");
  assert.equal(word(tierUnits(3000, -0.05)), "verdict: DID NOT PASS");
  assert.equal(word(tierUnits(3, 0)), "verdict: TOO FEW TO TELL");
  assert.equal(word([]), "verdict: TOO FEW TO TELL");
});
test("ways to weigh that disagree give no verdict: the entry stays open", () => {
  const u = tierUnits(400, 0), reads = tierReads(u, 10), mixed = reads.map((r, i) => ({ ...r, word: i ? "DID NOT PASS" : "PASSES" }));
  const cell = tierCell(u, mixed);
  assert.deepEqual([cell.own!.verdict, cell.barsOk], [OPEN_WORD, false]);
});
test("the contrast by hand: strata with one kind only are left out, and the weights are the three named", () => {
  const it = (s: number, day: number, strat: number) => ({ s, day, strat });
  const items = [it(1, 1, 0), it(0, 2, 0), it(0, 3, 0), it(0, 4, 0), it(2, 1, 1), it(0, 2, 1), it(9, 9, 2)], thin = [1, 0, 0, 0, 1, 0, 1];
  const d = Object.fromEntries(WEIGHTS.map((w) => [w, contrast(items, thin, w).diff!]));
  assert.equal(d["thin events"], 1.5); assert.ok(Math.abs(d["all events"] - (4 * 1 + 2 * 2) / 6) < 1e-12); assert.ok(Math.abs(d["both counts"] - (0.75 + 0.5 * 2) / 1.25) < 1e-12);
  assert.deepEqual([contrast(items, thin, "all events").leftOut, contrast(items, thin, "all events").used], [1, 6]);
  assert.deepEqual([contrast([it(9, 1, 0)], [1], "all events").diff, contrast([], [], "all events").t], [null, null]);
});
test("what is reported beside it: early ends, six cents, power without a difference", () => {
  const u = tierUnits(2000, 0).map((x, i) => (i < 40 ? { ...x, stored: x.closes - 1, spread: i % 4 ? 0.08 : x.spread } : x)), a = tierAlso(u, tierReads(u, 5));
  assert.equal(a.endedEarly.events, 40); assert.equal(a.shareThin, 0.25); assert.ok(a.atSixCents.diff != null);
  assert.equal(Object.values(a.byExchange).reduce((n, x) => n + x.events, 0), 2000);
  assert.ok(tierPower(u).every((p) => p.smallest! > 0 && p.thin + p.active > 0));
  assert.doesNotMatch(JSON.stringify([a, tierPower(u), tierPower([])]), /NaN|Infinity/);
});

const event = (i: number, o: Partial<CalendarEvent> = {}): CalendarEvent => ({ subject: `S${String(i).padStart(4, "0")}`, slot: "2027-01-05:2027-01-06:earnings", gradedAt: T0 + i, kind: "earnings", eventDate: "2027-01-06", move: 0.1, price: 20, share: 0.05, interval: [0.045, 0.055], topFifth: i % 5 === 0, ...o });
test("the calendar: a share inside its interval passes, outside does not; under 100 and no figure say so", () => {
  const many = (hits: number) => Array.from({ length: 1000 }, (_, i) => event(i, { move: i < hits ? 0.3 : 0.1 }));
  assert.equal(calibration(many(50))[0].word, "PASSES"); assert.equal(calibration(many(80))[0].word, "DID NOT PASS"); assert.equal(calibration(many(20))[0].word, "DID NOT PASS");
  assert.equal(calibration(many(50).slice(0, 99))[0].word, "TOO FEW TO TELL");
  assert.equal(calibration(Array.from({ length: 200 }, (_, i) => event(i, { kind: "split", share: null, interval: null })))[0].word, "NO FIGURE WAS SHOWN");
  // 0.24 is over the log of 1.25 and under 0.25: the entry's MOVE does not count it.
  assert.equal(calibration(Array.from({ length: 200 }, (_, i) => event(i, { move: 0.24 })))[0].observed, 0);
  assert.equal(calibration(Array.from({ length: 200 }, (_, i) => event(i, { move: 0.25 })))[0].observed, 1);
});
test("the top fifth: ahead by z 2 and 1.3 times passes; level or empty does not; both words reach the cell", () => {
  const good = Array.from({ length: 1000 }, (_, i) => event(i, { move: i % 5 === 0 ? (i % 25 === 0 ? 0.4 : 0.1) : i % 33 === 1 ? 0.4 : 0.1 }));
  assert.equal(ranking(good).word, "PASSES"); assert.equal(ranking(good.map((e) => ({ ...e, move: 0.1 }))).word, "TOO FEW TO TELL"); assert.equal(ranking([]).word, "TOO FEW TO TELL");
  const level = ranking(Array.from({ length: 1000 }, (_, i) => event(i, { move: i % 50 < 5 ? 0.3 : 0.1 })));
  assert.deepEqual([level.shareTop, level.shareRest, level.word], [0.1, 0.1, "DID NOT PASS"]);
  assert.deepEqual(Object.keys(calendarCell(good).own!), ["history figure, earnings", "top fifth by set-up score"]);
  const c = companion(good, (e) => (Number(e.subject.slice(1)) % 3) + 1);
  assert.ok(c.top === 200 && c.rest === 800 && c.ratio! > 1); assert.doesNotMatch(JSON.stringify([c, companion([], () => 0)]), /NaN|Infinity/);
});
test("the order: by grade time, ties by stock; an event missing from the last list before its day is left out", () => {
  const w = (subject: string, slot: string, gradedAt: number) => ({ subject, slot, gradedAt }), days = ["2027-01-04", "2027-01-05", "2027-01-06"];
  const r = inOrder([w("B", "2027-01-05:2027-01-06:earnings", 5), w("A", "2027-01-05:2027-01-06:earnings", 5), w("GONE", "2027-01-04:2027-01-06:earnings", 1), w("Z", "2027-01-04:2027-01-05:split", 2)], days);
  assert.deepEqual([r.events.map((e) => e.subject), r.left.map((e) => e.subject)], [["Z", "A", "B"], ["GONE"]]);
});
