// Unit tests of the identifier's rules. Every headline in THIS file is written for the test (synthetic) and says so;
// the measured accuracy comes only from real stored items (accuracy.test.ts and the fixture).
import assert from "node:assert/strict";
import { test } from "node:test";
import { foldEvents } from "./dedupe.ts";
import { identify } from "./identify.ts";
import { dollarsIn, magnitudeOf, phaseIn, ratioIn, sharesIn } from "./magnitude.ts";
import { readForm, readHalt, readItems } from "./structured.ts";
import { negatedBefore } from "./text-port.ts";
import { chipWord, CATALYST_TYPES, SUBTYPE_WORD, TYPE_WORD, type IdInput } from "./types.ts";

const news = (title: string, snippet = "", tickers: string[] = ["ABCD"], lane = "press", at = "2026-12-10T14:00:00Z", id = title.slice(0, 12)): IdInput => ({ kind: "news", id, title, snippet, source: "test", lane, at, tickers });
const read = (title: string, snippet = "") => identify(news(title, snippet));

test("synthetic: each type is read from a plain announcement, with its direction hint", () => {
  const cases: Array<[string, string, string, string]> = [
    ["Acme Pharma Receives FDA Approval for Zorvex in Adults With Psoriasis", "fda", "approval", "positive"],
    ["Acme Pharma Receives Complete Response Letter From FDA for Zorvex", "fda", "crl", "negative"],
    ["FDA Advisory Committee Votes Against Acme's Zorvex", "fda", "adcomm_against", "negative"],
    ["Acme Announces Phase 3 Trial of Zorvex Met Its Primary Endpoint", "trial", "met", "positive"],
    ["Acme Says Phase 3 Trial of Zorvex Did Not Meet Its Primary Endpoint", "trial", "missed", "negative"],
    ["Acme to Be Acquired by Globex for $12.50 Per Share in Cash", "mna", "target", "positive"],
    ["Globex Terminates Merger Agreement With Acme", "mna", "terminated", "negative"],
    ["Acme Announces Pricing of $40 Million Public Offering of Common Stock", "offering", "public", "negative"],
    ["Acme Withdraws Proposed Public Offering", "offering", "withdrawn", "positive"],
    ["Acme Announces 1-for-20 Reverse Stock Split", "reverse_split", "effective", "negative"],
    ["Acme Board Authorizes $500 Million Share Repurchase Program", "payout", "buyback", "positive"],
    ["Acme Regains Compliance With Nasdaq Minimum Bid Price Requirement", "compliance", "regained", "positive"],
    ["Acme Receives Nasdaq Notification Regarding Minimum Bid Price Deficiency", "distress", "listing_notice", "negative"],
    ["Acme Files for Chapter 11 Bankruptcy Protection", "distress", "bankruptcy", "negative"],
    ["Acme Raises Full-Year Revenue Guidance", "guidance", "raised", "positive"],
    ["Acme Cuts Full-Year Outlook on Weak Demand", "guidance", "cut", "negative"],
    ["Acme Reports Third Quarter 2026 Results", "earnings", "report", "unknown"],
    ["Acme Q3 Earnings Miss Estimates as Costs Rise", "earnings", "miss", "negative"],
    ["Acme Awarded $85 Million Contract by U.S. Army", "contract", "win", "positive"],
    ["Acme Set to Join S&P SmallCap 600", "index", "add", "positive"],
    ["Hindenburg Research Publishes Report on Acme", "short_report", "", "negative"],
    ["Acme Appoints Jane Doe as Chief Financial Officer", "mgmt", "cfo", "unknown"],
    ["Acme Adopts Bitcoin Treasury Strategy", "pump", "crypto_treasury", "unknown"],
    ["Acme Changes Its Name to Acme AI Holdings", "pump", "ai_pivot", "unknown"],
    ["Acme Receives Positive CHMP Opinion for Zorvex", "abroad", "eu_opinion", "positive"],
    ["Acme and Globex Sign Exclusive Licensing Agreement With $30 Million Upfront Payment", "partnership", "licence", "positive"],
    ["Morgan Stanley Downgrades Acme to Underweight", "rating", "downgrade", "negative"],
    ["Starboard Nominates Four Directors to Acme Board in Proxy Fight", "activist", "proxy_fight", "unknown"],
  ];
  for (const [title, type, subtype, direction] of cases) {
    const got = read(title);
    assert.ok(got, `nothing read from: ${title}`);
    assert.deepEqual([got.type, got.subtype, got.direction], [type, subtype, direction], title);
    assert.ok(got.matched.length >= 1 && got.matched.every((m) => m.text.length > 0), `matched text kept: ${title}`);
    assert.ok(title.toLowerCase().includes(got.matched[0].text.toLowerCase()), `the matched phrase is in the headline: ${title}`);
  }
});

test("synthetic: a law-firm notice is its own type and never the company's lawsuit, guidance cut or miss", () => {
  const got = read("ACME SHAREHOLDER ALERT: Smith & Jones LLP Reminds Investors of Lead Plaintiff Deadline", "Acme lowered its fiscal 2027 guidance and missed third-quarter estimates.");
  assert.equal(got?.type, "solicitation");
  assert.deepEqual(got?.also, []);
  assert.equal(got?.direction, "unknown");
});

test("synthetic: commentary and bare mentions are not events", () => {
  for (const title of [
    "Acme vs. Globex: Which Stock Is a Better Buy for 2027?",
    "3 Dividend Stocks to Load Up On",
    "Acme Named a Leader in the 2026 Analyst Quadrant",
    "Acme Wins 13 Awards at the 2026 Design Awards",
    "Why the S&P 500 Could Rally Into Year-End",
    "Acme Marks One Year of Collaboration With Local Charity",
    "Acme to Report Third Quarter Results on November 4",
    "Group Asks FDA to Put Warning Labels on Cheese",
  ]) assert.equal(read(title), null, title);
});

test("synthetic: a reaction headline is read from its summary and marked as an echo", () => {
  const got = read("Why Is Acme Stock Falling Friday?", "Acme Inc. (NASDAQ:ABCD) stock fell in premarket trading after the company disclosed plans to sell up to 600 million Class A common shares. Analysts were surprised.");
  assert.equal(got?.type, "offering");
  assert.equal(got?.echo, true);
  assert.equal(got?.magnitude.shares, 600e6);
  assert.equal(read("Why Is Acme Stock Falling Friday?", "Acme Inc. stock is trading lower as tighter financial conditions weigh on the sector."), null);
});

test("size facts: dollars against the company's value, phase, ratio, shares", () => {
  assert.equal(dollarsIn("a $4.4 Million grant"), 4.4e6);
  assert.equal(dollarsIn("up to $7,500,000,000 in common stock"), 7.5e9);
  assert.equal(dollarsIn("US$80 million first close"), 80e6);
  assert.equal(dollarsIn("no figure here"), undefined);
  assert.equal(phaseIn("a Phase III study"), "3");
  assert.equal(phaseIn("Phase 1b/2a data"), "1b/2a");
  assert.equal(ratioIn("a 1-for-20 reverse split"), 20);
  assert.equal(sharesIn("sell up to 600 million Class A common shares"), 600e6);
  const m = magnitudeOf("Acme Awarded $50 Million Five-Year Contract", { capUsd: 200e6, revenueUsd: 100e6 });
  assert.equal(m.dollars, 50e6);
  assert.equal(m.pctOfCap, 25);
  assert.equal(m.pctOfRevenue, 50);
  assert.equal(m.years, 5);
  assert.equal(identify(news("Acme to Be Acquired by Globex at a 45% Premium"))?.magnitude.premiumPct, 45);
});

test("negation is looked for just before the phrase", () => {
  const s = "The trial did not meet its primary endpoint";
  assert.equal(negatedBefore(s, s.indexOf("meet")), true);
  const t = "The trial met its primary endpoint and was not stopped";
  assert.equal(negatedBefore(t, t.indexOf("met")), false);
});

test("codes decide: 8-K items, form types and halt codes", () => {
  assert.equal(readItems(["9.01", "2.02", "7.01"])?.type, "earnings");
  assert.equal(readItems(["5.02", "1.03"])?.subtype, "bankruptcy");
  assert.equal(readItems(["7.01", "8.01", "9.01"]), null);
  assert.equal(readItems(["1.01"])?.confidence, "possible");
  assert.deepEqual([readForm("424B5")?.type, readForm("424B5")?.confidence], ["offering", "firm"]);
  assert.deepEqual([readForm("S-3")?.subtype, readForm("S-3")?.confidence], ["shelf", "possible"]);
  assert.equal(readForm("SC 13D/A")?.type, "activist");
  assert.equal(readForm("NT 10-K")?.subtype, "late_filing");
  assert.equal(readForm("10-Q"), null);
  assert.equal(readHalt("T1")?.subtype, "news_pending");
  assert.equal(readHalt("LUDP")?.subtype, "volatility_pause");
  assert.equal(readHalt("H10")?.direction, "negative");
  assert.equal(readHalt("IPO1"), null);
  const f = identify({ kind: "filing", symbol: "ABCD", form: "8-K", items: ["8.01", "9.01"], day: "2026-12-10", headline: "Acme Receives FDA Approval for Zorvex" });
  assert.deepEqual([f?.type, f?.subtype, f?.sourceKind], ["fda", "approval", "filing"]);
  assert.equal(identify({ kind: "filing", symbol: "ABCD", form: "8-K", items: ["8.01"], day: "2026-12-10" }), null);
  const coarse = identify({ kind: "filing", symbol: "ABCD", form: "8-K", items: ["1.01"], day: "2026-12-10", headline: "Acme Announces $40 Million Registered Direct Offering" });
  assert.deepEqual([coarse?.type, coarse?.subtype], ["offering", "registered_direct"]);
});

test("registry and calendar rows", () => {
  assert.equal(identify({ kind: "calendar", symbol: "ABCD", calendarKind: "earnings", title: "Earnings", date: "2026-12-20" })?.timing, "scheduled");
  assert.equal(identify({ kind: "calendar", symbol: null, calendarKind: "fomc", title: "Fed decision", date: "2026-12-16" }), null);
  const a = identify({ kind: "award", symbol: "ABCD", id: "X1", recipient: "ACME INC", amount: 30e6, agency: "Department of the Navy", date: "2026-12-09", description: "sonar spares" }, { capUsd: 120e6 });
  assert.deepEqual([a?.type, a?.subtype, a?.magnitude.pctOfCap], ["contract", "government_award", 25]);
  assert.equal(identify({ kind: "halt", symbol: "ABCD", code: "T1", day: "2026-12-10" })?.type, "halt");
  assert.equal(identify({ kind: "trial", symbol: "ABCD", nct: "NCT01", title: "A Phase 3 Study of Zorvex", sponsor: "Acme", date: "2026-12-30", estimated: true, status: "ACTIVE" })?.magnitude.phase, "3");
});

test("one event carried by a filing, a release and news stories is one event, read from the filing", () => {
  const items = [
    identify(news("Why Is Acme Stock Falling Friday?", "Acme Inc. stock fell after the company announced a $40 million registered direct offering. More follows.", ["ABCD"], "markets", "2026-12-11T13:00:00Z", "n1")),
    identify(news("Acme Announces $40 Million Registered Direct Offering", "", ["ABCD"], "press", "2026-12-10T21:30:00Z", "p1")),
    identify({ kind: "filing", symbol: "ABCD", form: "424B5", items: [], day: "2026-12-10" }),
    identify(news("Acme Appoints Jane Doe as Chief Financial Officer", "", ["ABCD"], "press", "2026-12-10T21:30:00Z", "p2")),
    identify(news("Globex Announces $10 Million Registered Direct Offering", "", ["GLBX"], "press", "2026-12-10T21:30:00Z", "p3")),
  ].filter((x) => x != null);
  const events = foldEvents(items);
  assert.equal(events.length, 3);
  const offering = events.find((e) => e.symbol === "ABCD" && e.type === "offering")!;
  assert.equal(offering.sources.length, 3);
  assert.equal(offering.sourceKind, "filing");
  assert.equal(offering.magnitude.dollars, 40e6, "the size fact from the release is kept on the folded event");
  const later = foldEvents([...items, identify(news("Acme Announces $15 Million Private Placement", "", ["ABCD"], "press", "2026-12-18T21:30:00Z", "p9"))!]);
  assert.equal(later.filter((e) => e.symbol === "ABCD" && e.type === "offering").length, 2, "a second offering a week later is a second event");
});

test("every type and every subtype the rules can give has plain words", () => {
  for (const t of CATALYST_TYPES) assert.ok(TYPE_WORD[t]);
  assert.match(chipWord({ type: "offering", subtype: "atm", confidence: "possible" }), /^Possible: Share offering \(dilution\): at-the-market programme$/);
  assert.ok(SUBTYPE_WORD.thirteen_d);
});
