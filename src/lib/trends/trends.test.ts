// earn6: a turn, its noise, industries, the words of a report and the finders' judge, on made-up figures. No store, no network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACROSS, acrossAt, addDays, quarterBefore, quarterEnd, quarterOf, sinceWhen, stepsOf, type Row, type Step } from "./across.ts";
import { figureRows, quartersFromFigures } from "./figures.ts";
import { LISTED, NAMES, assemble, figureWords, pct, thenNow, turnHead, quarterWords, stockLine, type Company } from "./page.ts";
import { readingAt, seriesOf, type Quarter } from "./readings.ts";
import { TURN, byChance, dice, mayJudge, openYear, runsOf, turnAt, turnedBack, turnsIn, type Known } from "./rule.ts";
import { KEEP, markOf, packMarks, partsOf, readWords, saidIn, unpackMarks } from "./words.ts";
import { agreed, judgeWords } from "./words-judge.ts";

const END = (i: number) => new Date(Date.UTC(2010, 3 + 3 * i, 0)).toISOString().slice(0, 10);
const run = (xs: number[], from = 0): Known[] => xs.map((x, i) => ({ end: END(from + i), x, day: addDays(END(from + i), 40) }));
const V = [0.3, 0.28, 0.25, 0.22, 0.18, 0.14, 0.1, 0.13, 0.17];

test("a turn: the lowest in more than a year, then two rises, by a clear amount; known only when its last paper was filed", () => {
  const u = turnAt(run(V), 8, 0.05)!;
  assert.equal(u.way, "up"); assert.equal(u.low, END(6)); assert.equal(u.day, addDays(END(8), 40)); assert.equal(u.from, 0.1); assert.equal(u.to, 0.17);
  assert.equal(turnAt(run(V.map((x) => -x)), 8, 0.05)!.way, "down");
  assert.equal(turnAt(run([...V.slice(0, 8), 0.12]), 8, 0.05), null, "one rise and a fall is no turn");
  assert.equal(turnAt(run([...V.slice(0, 7), 0.11, 0.12]), 8, 0.05), null, "too small");
  assert.equal(turnAt(run([0.3, 0.28, 0.25, 0.05, 0.18, 0.14, 0.1, 0.13, 0.17]), 8, 0.05), null, "not the lowest");
  assert.equal(turnAt(run(V.slice(3)), 5, 0.05), null, "too little history");
  assert.deepEqual(turnsIn(run([...V, 0.2]), 0.05).map((t) => t.t), [8], "counted once, at its second rise");
  const late = run(V); late[4] = { ...late[4], day: addDays(END(9), 0) }; assert.equal(turnAt(late, 8, 0.05)!.day, addDays(END(9), 0));
});
test("a missing quarter breaks the line and is never zero; a turned-back turn is one that gives half of it back", () => {
  const pts = run(V).map((p, i) => (i === 5 ? { ...p, x: null, day: null } : p)); assert.deepEqual(runsOf(pts).map((r) => r.length), [5, 3]);
  assert.equal(runsOf(run(V).filter((_, i) => i !== 5)).length, 2, "a quarter that is not there at all breaks it too");
  const back = (a: number, b: number) => { const r = run([...V, a, b]); return turnedBack(r, turnAt(r, 8, 0.05)!); };
  assert.deepEqual(back(0.19, 0.2), { half: false, all: false }); assert.deepEqual(back(0.13, 0.2), { half: true, all: false }); assert.deepEqual(back(0.16, 0.09), { half: true, all: true });
  assert.equal(turnedBack(run(V), turnAt(run(V), 8, 0.05)!), null);
  const mixed = byChance(run(V), dice(1)); assert.equal(mixed.length, 9); assert.ok(Math.abs(mixed[8].x - V[8]) < 1e-9, "the same changes in another order end at the same place");
});
test("2023 and 2024 stay closed: no turn known then, and none judged on papers filed then", () => {
  assert.deepEqual(["2022-12-31", "2023-01-01", "2024-12-31", "2025-01-01"].map(openYear), [true, false, false, true]);
  const at = (from: number) => { const r = run([...V, 0.2, 0.22], from); return mayJudge(r, turnAt(r, 8, 0.05)!); };
  assert.equal(at(30), true); assert.equal(at(41), false, "its next two reports came in 2023"); assert.equal(at(45), false); assert.equal(at(55), true);
});
test("the share count is stored as a logarithm and is read as one; a split is no reading; the first figure filed stands", () => {
  const q = (x: number): Quarter => ({ end: "2026-06-30", shares: [x, "2026-08-01"] });
  assert.ok(Math.abs(readingAt("shares", [], q(Math.log(1.2)))!.x - 0.2) < 1e-12); assert.equal(readingAt("shares", [], q(Math.log(2))), null); assert.equal(readingAt("shares", [], q(Math.log(1.5))), null);
  assert.equal(readingAt("shares", [], { end: "2026-06-30" }), null);
});

const co = (s: string, industry: string, sales: number[], shift = 0): Company => ({ cik: s.replace(/\D/g, "") || "1", symbol: s, name: `${s} Inc`, industry, quarters: sales.map((x, i) => ({ end: END(50 + i), sales: { Revenues: [x, addDays(END(50 + i), 30 + shift)] } })) as Quarter[] });
const sales = (g: number[]) => { const s: number[] = []; g.forEach((x, i) => s.push(i < 4 ? 1e8 : s[i - 4] * (1 + x))); return s; };
const G = [0, 0, 0, 0, 0.3, 0.3, 0.28, 0.25, 0.22, 0.18, 0.14, 0.1, 0.13, 0.17], ASOF = addDays(END(63), 60);

test("industries: a season of many papers is no trend, few papers say nothing, and an industry must stand out from all companies", () => {
  const step = (id: string, industry: string, way: -1 | 0 | 1, day = "2026-05-01"): Step => ({ id, industry, quarter: "2026Q1", way, day, dayOfThree: day });
  const many = (industry: string, up: number, down: number, day?: string) => Array.from({ length: up + down }, (_, i) => step(`${industry}${i}`, industry, i < up ? 1 : -1, day));
  const others = [...many("B", 40, 40), ...many("C", 40, 40)], rowOf = (xs: Step[], asOf = "2026-06-14") => acrossAt([...xs, ...others], "2026Q1", asOf).find((r) => r.industry === "A");
  assert.equal(rowOf(many("A", 28, 2))!.way, "up"); assert.equal(rowOf(many("A", 2, 28))!.way, "down"); assert.equal(rowOf(many("A", 16, 14))!.way, null);
  assert.ok(!rowOf(many("A", 8, 0))?.way, "eight companies are too few");
  assert.ok(!rowOf(many("A", 28, 2, "2026-07-01"))?.way, "nothing filed by that day");
  assert.equal(acrossAt([...many("A", 28, 2), ...many("B", 75, 5), ...many("C", 75, 5)], "2026Q1", "2026-06-14").filter((r) => r.way).length, 0, "when everybody turns, no industry does");
  assert.equal(quarterOf("2026-04-30"), quarterOf("2026-03-31")); assert.equal(quarterBefore("2026Q1"), "2025Q4"); assert.equal(quarterEnd("2025Q4"), "2025-12-31");
  const row = (w: string) => (["2026Q1", "2025Q4"].includes(w) ? ({ way: "up" } as Row) : null); assert.equal(sinceWhen(row, "2026Q1", "up", () => true), "2025Q4");
});
test("the page: fresh turns with both reports, the industry, and one line a stock; the same list for the same day", () => {
  const up = Array.from({ length: 24 }, (_, i) => co(`UP${i + 1}`, "Pumps", sales(G))), flat = Array.from({ length: 60 }, (_, i) => co(`FL${i + 100}`, i % 2 ? "Boats" : "Bricks", sales(G.map((x, k) => (k < 4 ? 0 : i % 4 < 2 ? 0.2 + 0.02 * (k % 2) : 0.2 - 0.02 * (k % 2))))));
  const { page, stocks } = assemble([...up, ...flat], ASOF, "2026-01-01T00:00:00Z");
  assert.equal(page.companies, 84); assert.equal(page.turns.length, 24); const t = page.turns[0];
  assert.deepEqual([t.key, t.way, t.from, t.to, t.low, t.end, t.filed, t.lowFiled], ["sales", "up", 0.1, 0.17, END(61), END(63), addDays(END(63), 30), addDays(END(61), 30)]);
  assert.equal(page.industries.length, 1); assert.equal(page.industries[0].industry, "Pumps"); assert.equal(page.industries[0].up, 24); assert.equal(page.industries[0].names.length, 24);
  assert.match(stockLine(stocks.UP1), /^Sales are growing faster: 10% higher than a year before in the 12 months to June 2025, now 17% higher \(to December 2025\)\.$/); assert.equal(stockLine(stocks.FL100), "No trend just turned in sales."); assert.match(stockLine(null), /^Not enough of its reports/);
  assert.equal(assemble([...up, ...flat], addDays(ASOF, 200), "x").page.turns.length, 0, "a turn from an old report is not fresh");
  assert.equal(assemble([co("UP1", "Pumps", sales(G))].map((c) => ({ ...c, quarters: c.quarters.map((q) => ({ ...q, end: addDays(q.end, -365) })) })), addDays(ASOF, -365), "x").page.turns.length, 0, "a turn known in a closed year is not listed");
  assert.equal(pct(-0.034), "−3.4%"); assert.equal(pct(0.17), "17%"); assert.deepEqual([figureWords("sales", 1), figureWords("margin", -1), figureWords("shares", 1), figureWords("sales", -0.5)], ["100% or more higher than a year before", "$100 or more lost on every $100 sold", "100% more shares than a year before", "50% lower than a year before"]); assert.equal(quarterWords("2026Q3"), "July to September 2026");
  assert.equal(stepsOf("X", "Pumps", runsOf(seriesOf("sales", up[0].quarters)), 0.05).at(-1)!.way, 1); assert.ok(ACROSS.least >= 10 && TURN.freshDays === 120);
});

const fact = (rows: Array<[end: string, start: string | null, v: number, filed: string]>) => rows.map(([end, start, val, filed], i) => ({ end, ...(start ? { start } : {}), val, filed, form: "10-Q", accn: `a-${filed}-${i}`, fy: 2026, fp: "Q2" }));
test("a row says the direction now and never calls a slower fall a rise (earn7)", () => {
  assert.equal(turnHead("sales", "up", -0.57, -0.19), "Sales are still falling, but more slowly"); assert.equal(thenNow("sales", -0.57, -0.19, "2026-03-31", "2026-09-30"), "57% lower than a year before in the 12 months to March 2026, now 19% lower (to September 2026)");
  assert.equal(turnHead("margin", "down", 0.05, -0.02), "A loss after a profit"); assert.equal(thenNow("margin", 0.05, -0.02, "2026-03-31", "2026-09-30"), "$5.00 left of every $100 sold in the 12 months to March 2026, now $2.00 lost on every $100 (to September 2026)");
  assert.equal(turnHead("shares", "down", 0.12, 0.03), "The number of shares is still growing, but more slowly"); assert.equal(thenNow("shares", 0.12, 0.03, "2026-03-31", "2026-09-30"), "12% more shares than a year before in March 2026, now 3.0% more shares (September 2026)");
  // every pair of signs: the words follow the side of zero the figure is on now, and never say faster growth of a fall
  for (const key of LISTED) for (const from of [-0.4, -0.1, 0, 0.1, 0.4]) for (const to of [-0.3, 0, 0.3]) if (from !== to) {
    const way = to > from ? "up" : "down", head = turnHead(key, way, from, to), good = /growing faster|More of each sale|A profit after/.test(head);
    if (good) assert.ok(to > 0 && way === "up", `${key} ${from} ${to}: ${head}`);
    if (to < 0) assert.match(head, /fall|loss/, `${key} ${from} ${to}: ${head}`);
    if (to > 0) assert.doesNotMatch(head, /^A (?:bigger )?loss|are falling|is falling/, `${key} ${from} ${to}: ${head}`);
  }
  assert.ok(LISTED.every((k) => NAMES[k].length < 20));
});
test("first-filed figures out of an SEC file: a later correction never replaces what was filed first, and nothing is made up", () => {
  const raw = { cik: 42, facts: { "us-gaap": { Assets: { units: { USD: fact([["2026-03-31", null, 100, "2026-05-01"], ["2026-06-30", null, 110, "2026-08-01"], ["2026-03-31", null, 90, "2026-08-01"]]) } }, InventoryNet: { units: { USD: fact([["2026-03-31", null, 7, "2026-05-01"], ["2026-03-31", null, 5, "2026-08-01"], ["2026-06-30", null, 9, "2026-08-01"]]) } } } } };
  const rows = figureRows(raw), q = quartersFromFigures(rows);
  assert.deepEqual(q.map((x) => [x.end, x.inventory]), [["2026-03-31", [7, "2026-05-01"]], ["2026-06-30", [9, "2026-08-01"]]]); assert.ok(q.every((x) => x.receivables == null && x.capex == null && x.dueSoon == null));
  assert.deepEqual(figureRows({}), []); assert.deepEqual(figureRows(null), []);
});

const S = (i: number) => `Our plant number ${["one", "two", "three", "four", "five", "six", "seven"][i]} in ${["Ohio", "Utah", "Iowa", "Maine", "Texas", "Idaho", "Nevada"][i]} could be harmed by weather events and storms of many kinds.`;
const report = (risk: string[], talk: string[]) => `Item 1. Business\n${"We make pumps for farms and sell them to stores in many states of the country. ".repeat(4)}\nItem 1A. Risk Factors\n${risk.join(" ")}\nItem 1B. Unresolved Staff Comments\nNone.\nItem 7. Management's Discussion and Analysis\n${talk.join(" ")}\nItem 7A. Quantitative Disclosures\nNone.\n`;
const TALK = ["Net sales rose in the year because our stores sold more pumps than the year before that.", "Interest cost was about the same as it was in the year before this one.", ...["wages", "freight", "rent", "travel", "energy"].map((w) => `The amount that we spent on ${w} was close to the amount that we had planned to spend on it at the start.`)];
test("the words of a report: what is new against its last four, what is gone, and nothing said to be new without enough earlier ones", () => {
  const read = (risk: string[], talk: string[], old: ReturnType<typeof unpackMarks>[] = []) => readWords(report(risk, talk), "10-K", old)!;
  const all = [0, 1, 2, 3, 4, 5].map(S), first = read(all, TALK); assert.equal(first.compared, 0); assert.equal(first.n.risk!.fresh, null); assert.equal(first.n.risk!.sentences, 6); assert.ok(first.passages.every((p) => p[2] !== "new"));
  const back = unpackMarks("10-K", packMarks(first.marks)); assert.deepEqual(back, first.marks);
  const now = read([...all.slice(1), S(6)], [...TALK, "Demand for our pumps decreased in the second half of the year in every state."], [first.marks, first.marks]);
  assert.equal(now.compared, 2); assert.equal(now.n.risk!.fresh, 1); assert.equal(now.n.risk!.gone, 1); assert.equal(now.n.talk!.fresh, 1);
  assert.deepEqual(now.passages.filter((p) => p[2] === "new").map((p) => p.slice(0, 3)), [["talk", "demand", "new"], ["risk", null, "new"]]); assert.ok(now.passages.length <= KEEP.passages && now.passages.every((p) => p[3].length <= KEEP.chars));
  assert.equal(readWords("nothing here", "10-K", []), null); assert.equal(markOf("Sales were $5 million in March of 2026 at our stores."), markOf("Sales were $9 million in June of 2025 at our stores."), "a new number alone is not a new sentence"); assert.deepEqual(Object.keys(partsOf(report(all, TALK), "10-K")).sort(), ["business", "risk", "talk"]);
});
test("the finders tell what happened from what could; a sentence no finder took goes in by lot", () => {
  const is = (s: string) => saidIn(s).map((x) => `${x.subject}${x.happened ? "" : "?"}`);
  assert.deepEqual(is("Demand for our products decreased during the quarter."), ["demand"]); assert.deepEqual(is("Demand for our products may decrease."), ["demand?"]);
  assert.deepEqual(is("We announced a workforce reduction and recorded severance."), ["layoffs"]); assert.deepEqual(is("One customer accounted for 24% of our total revenue."), ["customers"]);
  assert.deepEqual(is("These conditions raise substantial doubt about our ability to continue as a going concern."), ["going-concern"]); assert.deepEqual(is("The weather was mild."), []);
  const lot = readWords(report([S(0), S(1), S(2)], [...TALK, "Our customers are mostly farms and garden stores across the northern part of the country."]), "10-K", [])!.passages.filter((p) => p[2] === "lot"); assert.equal(lot.length, 1); assert.match(lot[0][3], /customers are mostly/); assert.equal(lot[0][1], null);
});
test("the judge: 0.85 right, 0.70 found, twelve at least; two readers who differ make a passage unclear", () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ id: `${i}`, sentence: `${i}` })), demand = new Map(items.map((x, i) => [x.id, i < 20 ? (["demand"] as const) : ([] as const)]));
  const of = (takes: (i: number) => boolean) => judgeWords(items, demand, (s) => (takes(Number(s)) ? ["demand"] : [])).find((x) => x.subject === "demand")!;
  assert.equal(of((i) => i < 20).verdict, "passed"); assert.equal(of((i) => i < 13).verdict, "did not pass"); assert.equal(of((i) => i < 25).verdict, "did not pass"); assert.equal(judgeWords(items, demand, () => []).find((x) => x.subject === "supply")!.verdict, "too few to tell");
  const { clear, unclear } = agreed(items.slice(0, 2), { 0: ["demand"], 1: [] }, { 0: ["demand"], 1: ["prices"] }); assert.deepEqual(unclear, ["1"]); assert.equal(clear.size, 1); assert.throws(() => agreed(items.slice(0, 1), { 0: ["growth" as never] }, { 0: [] }));
});
test("what a visitor sees: plain sentences with both reports, what it does not tell, and no call", async () => {
  const { tsxImports, wordsOf } = await import("../test-tsx.ts"); tsxImports();
  const [{ CompanyDocumentsView }, { createElement }, { renderToStaticMarkup }] = await Promise.all([import("../../components/company-documents.tsx"), import("react"), import("react-dom/server")]);
  const draw = (got: Parameters<typeof CompanyDocumentsView>[0]["got"]) => renderToStaticMarkup(createElement(CompanyDocumentsView, { got }));
  const flat = Array.from({ length: 60 }, (_, i) => co(`FL${i + 100}`, i % 2 ? "Boats" : "Bricks", sales(G.map((x, k) => (k < 4 ? 0 : i % 4 < 2 ? 0.2 + 0.02 * (k % 2) : 0.2 - 0.02 * (k % 2)))))), { page } = assemble([...Array.from({ length: 24 }, (_, i) => co(`UP${i + 1}`, "Pumps", sales(G))), ...flat], ASOF, "2026-01-01T00:00:00Z");
  page.turns[0].url = "https://www.sec.gov/Archives/edgar/data/1/x/"; const html = draw({ page, unavailable: null }), words = wordsOf(html);
  assert.match(words, /Pumps\s?: sales are growing faster, or falling more slowly, at 24 of 24 companies; the other way round at 0/); assert.match(words, /Sales are growing faster \(turned after June 2025\)\s?Before: 10% higher in the 12 months to June 2025 \(report of Jul 30, 2025\)\s?Now: 17% higher in the 12 months to December 2025 \(report of Jan 30, 2026/); assert.match(words, /We tested this against past prices: nothing clear\. Such a change did not tell where the stock went next\./); assert.match(html, /href="https:\/\/www\.sec\.gov\/Archives/); assert.match(words, /Show all 24/); assert.match(words, /In 92 of 100 past cases, more than half of the change was still there through the next half year/);
  assert.doesNotMatch(words, /\bBUY\b|\bSELL\b|bullish|bearish|undefined|NaN|\bXBRL\b|\bTTM\b/);
  assert.match(wordsOf(draw({ page: null, unavailable: "This list has not been worked out yet." })), /not been worked out yet/); assert.match(wordsOf(draw(null)), /could not be read/); assert.match(wordsOf(draw(undefined)), /Loading/);
  // card3: the figures of the one run, as the page prints them.
  assert.match(words, /on 3,450 past turns\. Over the next 63 trading days .* by 0\.4 percentage points more than similar stocks\. .* Before 2021 it was 0\.4 points the wrong way, from 2021 0\.9 points the right way/);
  assert.doesNotMatch(words, /not tested that yet|Not tested yet/i);
});
