// cause1: the pure half: the first rule for talk of the move, a page of the feed, the windows, the clock's bars. Made-up headlines.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as C from "./clock.ts";
import { PICKS } from "./picks.ts";
import { joined, pack, readPage, unpack, wordsFrom } from "./stories.ts";
import { talkOf } from "./talk.ts";
import { dayUnits, pickLine, pickUnits, readPicks, windowOf } from "./units.ts";

test("talk of the move is marked, and a reason in it makes it 2, never 0", () => {
  for (const h of ["Acme Shares Are Trading Higher", "Acme stock jumps 30%", "Why Is Acme Stock Moving Today?", "What's Going On With Acme Shares Friday?", "12 Health Care Stocks Moving In Friday's Pre-Market Session", "Top Gainers And Losers", "Biggest stock movers today", "Acme Hits 52-Week High", "Acme trades lower", "Stocks That Hit 52-Week Lows On Friday", "Acme stock halted, circuit breaker to the upside"]) assert.equal(talkOf(h), 1, h);
  for (const h of ["Acme shares are trading higher after the company reported results", "Acme stock surges on FDA approval", "Why Acme Shares Are Trading Lower By 20%? Here Are Other Stocks Moving As Results Miss", "Acme shares fall following offering"]) assert.equal(talkOf(h), 2, h);
  for (const h of ["Acme Reports Q3 EPS $0.20, Beats $0.15 Estimate", "Acme Raises FY Guidance", "FDA Approves Acme's Drug", "Acme Announces $50M Share Offering", "Acme to buy Widget for $20 a share", "Acme Declares Stock Split", "Analyst Raises Price Target On Acme To $30", "Acme board approves share buyback", "Acme moves headquarters to Texas"]) assert.equal(talkOf(h), 0, h);
});

const raw = (id: number, made: string, changed: string, headline: string, symbols: string[], more = {}) => ({ id, created_at: made, updated_at: changed, headline, symbols, source: "Feed", url: "https://www.site.example/x/1", summary: "SECRET TEXT", content: "SECRET TEXT", author: "Somebody", ...more });
test("a page keeps the few things and nothing else; a coin is no stock; asked tickers come first", () => {
  const many = Array.from({ length: 24 }, (_, i) => `A${String.fromCharCode(65 + i)}`), p = readPage({ news: [raw(7, "2026-05-05T12:00:00Z", "2026-05-05T12:00:30Z", " Acme  wins ", [...many, "BTCUSD", "ZZZ"]), raw(8, "2026-05-05T12:00:00Z", "2026-05-06T12:00:00Z", "Later", ["BRK.B"]), { id: "x" }], next_page_token: "t" }, ["ZZZ"]);
  assert.ok(p); assert.equal(p.bad, 1); assert.equal(p.next, "t");
  const [a, b] = p.stories;
  assert.equal(a.h, "Acme wins"); assert.equal(a.n, 25); assert.equal(a.t.length, 10); assert.equal(a.t[0], "ZZZ"); assert.equal(a.src, "feed|site.example");
  assert.equal(wordsFrom(a), a.made, "changed within a minute"); assert.equal(wordsFrom(b), b.changed, "changed later: its words count from then");
  assert.deepEqual(unpack(pack(p.stories)), p.stories); assert.doesNotMatch(JSON.stringify(unpack(pack(p.stories))), /SECRET|Somebody|https/);
  assert.equal(readPage({ news: null, next_page_token: null })?.stories.length, 0);
  for (const x of [null, {}, { message: "no" }, []]) assert.equal(readPage(x), null);
  assert.equal(joined(p.stories, [{ ...a, changed: a.changed + 900, h: "New words" }]).find((s) => s.id === 7)?.h, "New words");
});

test("the drawn windows: New York midnights, names together, no closed year, the last stretch first", () => {
  assert.deepEqual(windowOf("2026-03-06", "2026-03-09"), { from: "2026-03-06T05:00:00.000Z", to: "2026-03-11T03:59:59.000Z" });
  const line = "J ABC 2026-05-04 2026-05-05 XX,YY 2026-06-01:2026-06-02,2022-12-29:2022-12-30", [p] = readPicks(line);
  assert.equal(pickLine(p), line);
  const u = pickUnits([p, { ...p, s: "DEF", like: [], ordinary: [] }, { ...p, s: "GHI", from: "2022-12-30", to: "2023-01-03", like: [], ordinary: [] }]);
  assert.deepEqual(u.map((x) => [x.id, x.symbols.join()]), [["p:2026-05-05:0", "ABC,DEF,XX,YY"], ["p:2026-06-02:0", "ABC"], ["p:2022-12-30:0", "ABC"]]);
  const d = dayUnits(Date.parse("2025-01-04T10:00:00Z"), "2022-12-30T08:00:00Z").map((x) => x.id);
  assert.deepEqual(d, ["d:2025-01-02", "d:2025-01-01", "d:2022-12-31", "d:2022-12-30"]);
});

test("the days drawn: 1,320 moves, none in a closed year, jumps and falls in turn, no day twice", () => {
  const p = readPicks(PICKS), u = pickUnits(p);
  assert.equal(p.length, 1320); assert.equal(p.filter((x) => x.kind === "J").length, 660); assert.equal(new Set(p.map(pickLine)).size, 1320);
  assert.deepEqual(p.slice(0, 4).map((x) => x.kind), ["J", "F", "J", "F"]);
  assert.ok(p.slice(0, 600).every((x) => x.from >= "2026-04-29" && x.ordinary.every(([a]) => a >= "2026-04-29")));
  assert.equal(new Set(u.map((x) => x.id)).size, u.length); assert.ok(u.every((x) => x.symbols.length <= 20 && (x.to < "2023-01-01T05:00:00.000Z" || x.from >= "2025-01-01T05:00:00.000Z")));
});

const paper = (at: number[], year = "2026", summer = true): C.Paper => ({ year, summer, at });
test("test A: a clock four hours out fails, a right one passes, too few say so", () => {
  const many = (f: (i: number) => number[]) => Array.from({ length: 60 }, (_, i) => paper(f(i)));
  const right = C.shiftTest(many((i) => (i % 2 ? [2 + (i % 5), 400] : [-200 - i * 7]))), wrong = C.shiftTest(many((i) => (i % 2 ? [242] : [900])));
  assert.equal(right.verdict, "passes"); assert.equal(right.atNoShift, 0.5); assert.equal(right.minutesOff.middle, 4);
  assert.equal(wrong.verdict, "fails"); assert.equal(wrong.nextBest.hours, 4);
  assert.equal(C.shiftTest(many(() => [])).verdict, "fails", "no story at all proves nothing");
  assert.equal(C.shiftTest(many(() => [1]).slice(0, 39)).verdict, "too few to tell");
  const y = C.bySeason([...many(() => [1]), ...Array.from({ length: 60 }, () => paper([61], "2026", false))]);
  assert.equal(y["2026"].verdict, "fails", "right in summer, an hour out in winter");
});
test("tests B and C, the same words, and what a year may be used for", () => {
  assert.ok(C.sameWords("Acme Corp. Announces Third Quarter 2026 Results", "Acme Corp Announces Third Quarter 2026 Results And Dividend"));
  assert.ok(!C.sameWords("Acme wins prize", "Acme wins prize"), "under five words"); assert.ok(!C.sameWords("Acme Announces Third Quarter 2026 Results", "Acme Announces New Chief Financial Officer Today"));
  assert.equal(C.pairTest(Array(50).fill(1)).verdict, "passes"); assert.equal(C.pairTest(Array(49).fill(1)).verdict, "too few to tell"); assert.equal(C.pairTest([...Array(90).fill(1), ...Array(10).fill(-9)]).verdict, "fails"); assert.equal(C.pairTest(Array(50).fill(30)).verdict, "fails");
  const t = Date.parse("2026-05-05T12:00:00Z") / 1000, s = [{ id: 1, made: t, src: "a|x" }, { id: 2, made: t - 3600, src: "a|y" }, { id: 3, made: t - 3600, src: "b|x" }, { id: 4, made: t - 60, src: "a|x" }];
  assert.deepEqual([...C.datedBack(s)], [2], "each supplier's numbers are their own"); assert.equal(C.backTest(s)["2026"].datedBack, 1);
  assert.equal(C.useOf("passes", "passes"), "to the minute"); assert.match(C.useOf("passes", "fails"), /without the stories dated back/); assert.equal(C.useOf("too few to tell", "passes"), "by the day only"); assert.equal(C.useOf(undefined, "passes"), "by the day only");
});
