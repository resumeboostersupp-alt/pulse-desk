import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBankRead, changesSince, lastChange, matchBank, parseBoeCsv, parseEcbSeries, parseValet } from "./central-banks.ts";
import type { OutsideQuestion } from "./types.ts";

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "polymarket",
  title: "Bank of Canada Decision in December?",
  category: "",
  closesAt: "2026-12-09T00:00:00Z",
  // Trimmed from Polymarket's rules, 2026-12-01.
  rules: "This market will resolve according to the change in basis points in the target for the overnight rate resulting from the December 2026 interest rate announcement of the Bank of Canada, relative to the level it was prior to this announcement.",
  outcomes: [{ label: "25 bps increase", price: 0.905 }, { label: "No Change", price: 0.1 }],
  ...over,
});

// Trimmed from www.bankofcanada.ca/valet/observations/V39079,AVG.INTWO/json?start_date=..., 2026-12-01.
const VALET = {
  terms: { url: "https://www.bankofcanada.ca/terms/" },
  seriesDetail: { "AVG.INTWO": { label: "Canadian Overnight Repo Rate Average (CORRA)" }, V39079: { label: "Target for the overnight rate (business daily)" } },
  observations: [
    { d: "2025-10-29", "AVG.INTWO": { v: "2.5200" }, V39079: { v: "2.50" } },
    { d: "2025-10-30", "AVG.INTWO": { v: "2.2800" }, V39079: { v: "2.25" } },
    { d: "2026-10-28", "AVG.INTWO": { v: "2.2700" }, V39079: { v: "2.25" } },
    { d: "2026-10-29", "AVG.INTWO": { v: "2.5300" }, V39079: { v: "2.50" } },
    { d: "2026-11-27", "AVG.INTWO": { v: "2.5400" } },
    { d: "2026-11-30", "AVG.INTWO": { v: "2.5400" }, V39079: { v: "2.50" } },
  ],
};

// Trimmed from data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?format=jsondata&detail=dataonly.
const ECB = {
  header: { id: "x", test: false, sender: { id: "ECB" } },
  dataSets: [{ action: "Replace", series: { "0:0:0:0:0:0:0": { observations: { "0": [2.25], "1": [2.5], "2": [2.5], "3": [2.5] } } } }],
  structure: { dimensions: { observation: [{ id: "TIME_PERIOD", values: [{ id: "2026-09-15" }, { id: "2026-09-16" }, { id: "2026-12-01" }, { id: "2026-12-02" }] }] } },
};

// Trimmed from the Bank of England's IADB CSV for IUDBEDR and IUDSOIA, 2026-12-01.
const BOE = `DATE,IUDBEDR,IUDSOIA
18 Dec 2025,3.75,3.7264
04 Nov 2026,3.75,3.7261
05 Nov 2026,4,3.9824
27 Nov 2026,4,3.9859
30 Nov 2026,4,`;

test("the three services parse", () => {
  const boc = parseValet(VALET)!;
  assert.equal(boc.policy.length, 5);
  assert.deepEqual(boc.policy.at(-1), { date: "2026-11-30", value: 2.5 });
  assert.equal(boc.overnight.length, 6);
  // The ECB's daily series runs past today; future days are dropped.
  assert.deepEqual(parseEcbSeries(ECB, "2026-12-01"), [{ date: "2026-09-15", value: 2.25 }, { date: "2026-09-16", value: 2.5 }, { date: "2026-12-01", value: 2.5 }]);
  const boe = parseBoeCsv(BOE)!;
  assert.deepEqual(boe.policy.at(-1), { date: "2026-11-30", value: 4 });
  assert.deepEqual(boe.overnight.at(-1), { date: "2026-11-27", value: 3.9859 });
  assert.equal(parseValet({ error: "not found" }), null);
  assert.equal(parseEcbSeries("<html>", "2026-12-01"), null);
  assert.equal(parseBoeCsv("<html><body>Error</body></html>"), null);
});

test("last change and moves in a year", () => {
  const boe = parseBoeCsv(BOE)!;
  assert.deepEqual(lastChange(boe.policy), { date: "2026-11-05", from: 3.75, to: 4 });
  assert.equal(changesSince(boe.policy, "2025-12-01"), 1);
  assert.equal(lastChange([{ date: "2026-01-01", value: 2 }, { date: "2026-02-01", value: 2 }]), null);
});

test("bank matching is strict", () => {
  assert.deepEqual(matchBank(q({})), { bank: "boc", ecbRate: "dfr" });
  assert.deepEqual(matchBank(q({ title: "ECB Interest Rates: December 2026", rules: "the change in basis points in the deposit facility rate resulting from the December 2026 meeting of the European Central Bank" })), { bank: "ecb", ecbRate: "dfr" });
  assert.equal(matchBank(q({ title: "ECB main refinancing rate decision in December?", rules: "the main refinancing operations rate of the European Central Bank" }))?.ecbRate, "mrr");
  assert.equal(matchBank(q({ title: "Bank of England decision in December?", rules: "the Bank Rate resulting from the December 2026 meeting of the Bank of England's Monetary Policy Committee" }))?.bank, "boe");
  for (const title of [
    "Bank of Japan Decision in December?",
    "Fed Decision in December?",
    "Will Lagarde say 'tariffs' at the ECB press conference?",
    "How many Bank of England MPC members vote for a hike?",
    "Canada Annual Inflation 2026",
    "Bank of Canada Governor Macklem to resign in 2026?",
    "Will the ECB and Fed both cut in December?",
  ]) {
    assert.equal(matchBank(q({ title, rules: "" })), null, title);
  }
  // "BOC" is also the Bank of China: without the Canadian bank's full name, or with China named, no match.
  assert.equal(matchBank(q({ title: "Bank of China (BOC) rate cut?", rules: "BOC loan prime rate" })), null);
  assert.equal(matchBank(q({ title: "Will BOC raise its dividend?", rules: "Bank of China dividend BOC" })), null);
  assert.equal(matchBank(q({ title: "BOC rate cut in December?", rules: "" })), null);
  // Rules about another bank do not fit a title naming this one.
  assert.equal(matchBank(q({ rules: "the European Central Bank's deposit facility rate" })), null);
});

test("the read is context only: rate, last change, overnight rate, and no chance", () => {
  const read = buildBankRead({ match: { bank: "boc", ecbRate: "dfr" }, data: parseValet(VALET)!, now: Date.parse("2026-12-01T15:00:00Z") })!;
  assert.equal(read.id, "central-bank-boc");
  assert.equal(read.value, "2.50%, last changed Oct 29, 2026");
  assert.match(read.detail, /up 25 basis points \(0\.25 percentage points\) from 2\.25%/);
  assert.match(read.detail, /changed 1 time in the past year/);
  assert.match(read.detail, /CORRA/);
  assert.match(read.detail, /background only/);
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.match(read.url, /^https:\/\/www\.bankofcanada\.ca\//);
});
