// lag1 (register 2026-12-31-lag1-laggard-lists-companies-only): each kind of listing, in or out, by the entry's rule.
import assert from "node:assert/strict";
import { test } from "node:test";
import { companiesOnly, judged, kindOfListing, type Kind, type Known } from "./laggard-companies.ts";

const k = (mark: string, name: string, code: string | null = null, o: Partial<Known> = {}): Known => ({ mark, name, code, read: false, revenue: false, ...o });

test("lag1: what is a company and what is not", () => {
  const cases: Array<[string, Known | undefined, Kind]> = [
    ["AAPL", k("s", "Apple Inc.", "3571"), "company"],
    ["BRK.B", k("s", "Berkshire Hathaway Inc.", "6331"), "company"],
    ["GOOGL", k("s", "Alphabet Inc.", "7370"), "company"],
    ["RYAAY", k("a", "Ryanair Holdings plc", "4512"), "company"],
    ["AKR", k("s", "Acadia Realty Trust", "6798"), "company"],
    ["COF", k("s", "Capital One Financial Corporation", "6021"), "company"],
    ["TPL", k("s", "Texas Pacific Land Corporation", "6792"), "company"],
    ["NEWS", k("s", "Only Figures Inc.", null, { revenue: true }), "company"],
    ["AGG", k("f", "Core Bond ETF"), "fund"],
    ["VXX", k("n", "Short-Term Futures ETN"), "note"],
    ["GAIN", k("s", "Gladstone Investment Corporation - Business Development Company", null, { revenue: true }), "closed-end fund"],
    ["GSBD", k("s", "Goldman Sachs BDC, Inc."), "closed-end fund"],
    ["GAM", k("s", "General American Investors, Inc.", null, { read: true }), "no industry code"],
    ["MAIN", k("s", "Main Street Capital Corporation", null, { read: true, revenue: true }), "no industry code"],
    ["BAC-PL", k("p", "Bank of America Corporation Preferred", "6021"), "preferred"],
    ["RGTIW", k("s", "Rigetti Computing, Inc.", "3674"), "warrant"],
    ["HCICR", k("s", "Hennessy Capital Investment Corp. VIII"), "right"],
    ["HTOEU", k("s", "H2O America - Equity", "4941"), "unit"],
    ["AAC", k("s", "Ares Acquisition Corporation III"), "blank check"],
    ["CXII", k("s", "Churchill Capital Corp XII", "6770"), "blank check"],
    ["SBR", k("s", "Sabine Royalty Trust"), "trust"],
    ["MSB", k("s", "Mesabi Trust", "6795"), "trust"],
    ["DDT", k("s", "Dillard's Capital Trust I", "5311"), "debt paper"],
    ["KTN", k("s", "Structured Products Corp 8.205% CorTS", "6189"), "debt paper"],
    ["WHAT", k("", "Something", "3674"), "unknown mark"],
    ["DARK", k("s", "Never Read Inc."), "nothing known"],
    ["GONE", undefined, "not on the list of securities"],
  ];
  for (const [s, known, want] of cases) assert.equal(kindOfListing(s, known), want, s);
});

test("lag2: revenue or an industry label proves a company where no SEC code is kept; a label funds carry does not", () => {
  const cases: Array<[string, Known, ReturnType<typeof judged>]> = [
    ["BABA", k("a", "Alibaba Group Holding Limited", null, { industry: "Business Services" }), ["company", "industry"]],
    ["APA", k("s", "APA Corporation", null, { industry: "Oil & Gas Production" }), ["company", "industry"]],
    ["O", k("s", "Realty Income Corporation", null, { industry: "Real Estate Investment Trusts" }), ["company", "industry"]],
    ["AAPL", k("s", "Apple Inc.", "3571", { revenue: true, industry: "Computer Manufacturing" }), ["company", "SEC code"]],
    ["REV", k("s", "Broker Inc.", null, { revenue: true, industry: "Investment Managers" }), ["company", "revenue"]],
    ["PDI", k("f", "Dynamic Income Fund", null, { industry: "Oil & Gas Production" }), ["fund"]],
    ["GNAM", k("s", "Growth Fund, Inc.", null, { industry: "Semiconductors" }), ["closed-end fund"]],
    ["GAM", k("s", "General American Investors, Inc.", null, { industry: "Investment Managers" }), ["nothing known"]],
    ["ECC", k("s", "Eagle Point Credit Company", null, { revenue: true, industry: "Trusts Except Educational Religious and Charitable" }), ["trust"]],
    ["TACO", k("s", "Berto Corp.", null, { industry: "Blank Checks" }), ["blank check"]],
    ["CXII", k("s", "Churchill Capital Corp XII", null, { industry: "Hotels/Resorts", unit: true }), ["nothing known"]],
    ["READ", k("s", "Read Without A Code Inc.", null, { read: true, industry: "Semiconductors" }), ["no industry code"]],
    ["NONE", k("s", "No Label Inc.", null, { industry: "" }), ["nothing known"]],
  ];
  for (const [s, known, want] of cases) assert.deepEqual(judged(s, known), want, s);
});

test("lag1: a source that leaves too few companies is not sound; a small market is only small", () => {
  const known = new Map<string, Known>();
  for (let i = 0; i < 400; i++) known.set(`S${i}`, k("s", `Company ${i}`, i < 250 ? "3674" : null));
  const m = { builtOn: "2027-01-04", stocks: 5000, known }, all = [...known.keys()];
  assert.match(companiesOnly("2027-01-04", all, m, 300).why!, /only 250 of 400 names are known to be companies/);
  const small = companiesOnly("2027-01-04", all.slice(0, 200), m, 300);
  assert.deepEqual([small.why, small.companies.length], [null, 200]);
  assert.match(companiesOnly("2027-01-10", all, m, 300).why!, /last built on 2027-01-04/);
  assert.match(companiesOnly("2027-01-04", all, { ...m, stocks: 2999 }, 300).why!, /only 2999 stocks/);
});
