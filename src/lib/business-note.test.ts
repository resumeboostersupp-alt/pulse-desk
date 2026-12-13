import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeFigures, parseRevenuePage, parseStatements, type Figures } from "./cheap-growth.ts";
import { agreementWords, businessNote, dollars, figureDoubts, namesCompany, noteSentence, type NoteFigures } from "./business-note.ts";

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`./cheap-growth-fixtures/${name}`, import.meta.url), "utf8"));
/** Figures as the server stores them: merged, plus every statement quarter's cash and cash flow. */
function stored(symbol: string): NoteFigures {
  const statements = parseStatements(fixture(`nasdaq-statements-${symbol}.json`))!;
  const figs = mergeFigures(statements, parseRevenuePage(fixture(`nasdaq-revenue-${symbol}.json`)))!;
  return { ...figs, flows: statements.map((q) => ({ end: q.end, cash: q.cash, shortTerm: q.shortTerm, ocf: q.ocf })) };
}
const DAY = "2026-12-02";
const note = (symbol: string, figures: NoteFigures | null, status: "ok" | "none" | "error" = "ok") =>
  businessNote({ symbol, day: DAY, market: { sec: "Health Care", ind: "Biotechnology", cap: 250 }, stored: { readAt: "2026-12-02T21:30:00Z", status, figures }, news: null });

const q = (end: string, millions: number | null) => ({ end, revenue: millions == null ? null : { lo: millions * 1e6, hi: millions * 1e6 }, exact: true });
const figs = (quarters: ReturnType<typeof q>[], extra: Partial<NoteFigures> = {}): NoteFigures => ({ quarters, balance: null, unitsChecked: null, problem: null, ...extra });

test("dollars are written in words", () => {
  assert.equal(dollars(64_400_000), "$64 million");
  assert.equal(dollars(9_131_000), "$9.1 million");
  assert.equal(dollars(2_300_000_000), "$2.3 billion");
  assert.equal(dollars(172_000), "$172,000");
  assert.equal(dollars(-1_498_000), "−$1.5 million");
});

test("the real answer that read 'revenue up 1153%': a missing quarter and a quarter out of line, so no growth figure", () => {
  const f = stored("CPIX");
  const doubts = figureDoubts(f, DAY);
  assert.ok(doubts.some((d) => /no figures for a quarter between 2026-03-31 and 2026-09-30/.test(d)), doubts.join(" | "));
  assert.ok(doubts.some((d) => /2025-09-30 is shown as \$172,000, a fraction of the quarters on either side/.test(d)), doubts.join(" | "));
  const n = note("CPIX", f);
  assert.equal(n.status, "doubt");
  assert.match(n.revenue, /look unreliable, so no growth figure is given/);
  assert.ok(!/1153|%/.test(noteSentence(n).split("Why:")[0]));
  assert.ok(n.cautions.length >= 2);
  // The cash line is still given: it comes from the balance sheet, not the doubted revenue.
  assert.match(n.cash ?? "", /^\$81 million of cash at 2026-09-30\. The business used \$1\.5 million of cash in that quarter/);
});

test("the real answer that read 'no quarterly figures on file': no revenue, but cash and its use are described", () => {
  const n = note("ANTX", stored("ANTX"));
  assert.equal(n.status, "no-revenue");
  assert.match(n.revenue, /^No revenue is shown in any of the 4 quarters on file/);
  assert.match(n.cash ?? "", /\$64 million of cash and short-term investments at 2026-09-30/);
  assert.match(n.cash ?? "", /used \$6\.1 million of cash in that quarter and \$30 million over the last four; at the latest quarter's rate the cash covers about 11 quarters/);
  assert.equal(n.what, "Health Care · Biotechnology · worth about $250 million");
  assert.equal(n.cautions.length, 0);
});

test("a steady ramp is not doubted; a spike or a hole between two neighbours is", () => {
  const ends = ["2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
  const series = (xs: number[]) => figs(xs.map((x, i) => q(ends[i], x)));
  assert.deepEqual(figureDoubts(series([0.2, 0.9, 4, 17, 70]), DAY), []);
  assert.deepEqual(figureDoubts(series([10, 11, 9, 12, 13]), DAY), []);
  assert.equal(figureDoubts(series([10, 11, 60, 12, 13]), DAY).length, 1);
  assert.equal(figureDoubts(series([10, 11, 0.2, 12, 13]), DAY).length, 1);
  // The two pages disagreeing on units is carried through as a doubt.
  assert.deepEqual(figureDoubts({ ...series([10, 11, 9, 12, 13]), problem: "the two Nasdaq pages disagree on the size of the figures" }, DAY), ["the two Nasdaq pages disagree on the size of the figures"]);
});

test("sound figures give dollars, the year-earlier figure and the count of rising quarters", () => {
  const f = figs([q("2025-09-30", 10), q("2025-12-31", 10.5), q("2026-03-31", 11), q("2026-06-30", 10.8), q("2026-09-30", 12.5)]);
  const n = note("GOOD", f);
  assert.equal(n.status, "ok");
  assert.equal(n.revenue, "Revenue of $13 million in the quarter to 2026-09-30, up 25% on a year earlier ($10 million). It rose in 3 of the last 4 quarters.");
  assert.equal(n.age, "Figures for the quarter to 2026-09-30, 63 days old.");
});

test("one bad quarter of cash flow in a year that brought cash in gives no runway", () => {
  const f = figs([q("2025-12-31", 400), q("2026-03-31", 410), q("2026-06-30", 420), q("2026-09-30", 430)], {
    flows: [
      { end: "2025-12-31", cash: 50e6, shortTerm: null, ocf: 60e6 },
      { end: "2026-03-31", cash: 50e6, shortTerm: null, ocf: 40e6 },
      { end: "2026-06-30", cash: 50e6, shortTerm: null, ocf: 30e6 },
      { end: "2026-09-30", cash: 40e6, shortTerm: null, ocf: -20e6 },
    ],
  });
  const cash = note("BGS", f).cash ?? "";
  assert.match(cash, /used \$20 million of cash in that quarter but brought in \$110 million over the last four/);
  assert.ok(!/covers/.test(cash));
});

test("older stored figures without the yearly cash figures still give a cash line from the newest quarter", () => {
  const f = figs([q("2026-06-30", 5), q("2026-09-30", 6)], { balance: { end: "2026-09-30", cash: 30e6, shortTerm: 10e6, ocf: -8e6 } });
  assert.equal(note("OLD", f).cash, "$40 million of cash and short-term investments at 2026-09-30. The business used $8.0 million of cash in that quarter; at the latest quarter's rate the cash covers about 5 quarters.");
});

test("not read, nothing at the source, a failed read and figures too old each say so plainly", () => {
  assert.equal(businessNote({ symbol: "X", day: DAY, market: null, stored: null, news: null }).status, "unread");
  assert.equal(note("X", null, "none").status, "none");
  assert.equal(note("X", null, "error").status, "error");
  const old = note("X", figs([q("2025-03-31", 5), q("2025-06-30", 6)]));
  assert.equal(old.status, "stale");
  assert.match(old.revenue, /too old to describe the business now/);
  const kept = note("X", figs([q("2026-06-30", 5), q("2026-09-30", 6)]), "error");
  assert.ok(kept.cautions.some((c) => /earlier read/.test(c)));
});

test("headlines: only those naming the company are counted and shown, newest first", () => {
  const items = [
    { title: "Arq wins supply contract", url: "https://example.com/1", date: "2026-11-25T10:00:00Z" },
    { title: "ClearSign Technologies to Participate in the Water Tower Research Forum", url: "https://example.com/2", date: "2026-12-02T10:00:00Z" },
    { title: "Why ARQ stock jumped today", url: "https://example.com/3", date: "2026-11-30T10:00:00Z" },
    { title: "Marquee names lead the market", url: "https://example.com/4", date: "2026-12-01T10:00:00Z" },
  ];
  const n = businessNote({ symbol: "ARQ", name: "Arq Inc.", day: DAY, market: null, stored: null, news: { readAt: "2026-12-02T21:00:00Z", items } });
  assert.deepEqual(n.headlines.map((h) => h.url), ["https://example.com/3", "https://example.com/1"]);
  assert.match(n.headlineLean, /^2 headlines naming the company in the last 14 days; by a crude count/);
  assert.equal(businessNote({ symbol: "X", day: DAY, market: null, stored: null, news: null }).headlineLean, "Headlines have not been read yet.");
});

test("naming a company: ticker in capitals, or the distinctive start of its name", () => {
  assert.equal(namesCompany("Should Value Investors Buy B&G Foods (BGS) Stock?", "BGS", "B&G Foods Inc."), true);
  assert.equal(namesCompany("B&G Foods lifts outlook", "BGS", "B&G Foods Inc."), true);
  assert.equal(namesCompany("Can Pilgrim's Pride Turn Just BARE Into a New Growth Engine?", "BGS", "B&G Foods Inc."), false);
  assert.equal(namesCompany("Newell Brands Entering 'Sweet Spot'", "NWL", "Newell Brands Inc."), true);
  assert.equal(namesCompany("Clorox (CLX) Up 16.1% Since Last Earnings Report", "NWL", "Newell Brands Inc."), false);
  assert.equal(namesCompany("AN2 Therapeutics Announces Pricing", "ANTX", "AN2 Therapeutics Inc."), true);
  assert.equal(namesCompany("New Fortress Energy update", "NFE", "New Fortress Energy Inc."), true);
  assert.equal(namesCompany("New rules for banks", "NFE", "New Fortress Energy Inc."), false);
});

// dataaudit M14 (2026-12-12): "the revenue figure matches" was printed for $21.7M against the SEC's $21.0M.
test("the SEC check says matches only within half a percent, otherwise how close with both figures", () => {
  assert.equal(agreementWords(21_000_000, 21_050_000), "the revenue figure matches.");
  assert.equal(agreementWords(21_000_000, 21_700_000), "the revenue figure agrees within 3.2% ($21.0 million filed, $21.7 million shown here).");
});
