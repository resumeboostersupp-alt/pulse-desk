// Small-company deals, the tab's pure view (smalldeals stage C). SYNTHETIC rows only (made-up companies).
//   node --experimental-strip-types --test src/lib/smalldeals/deals-view.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { classify } from "./classify.ts";
import { readDeal, type CompanyFacts } from "./perks.ts";
import { readTerms } from "./terms.ts";
import { CLAIM_WORDS, DEAL_SORTS, DEAL_TRUST_RECORD, NO_DEAL_FILTERS, companyLine, emptyWords, formKind, listOf, passesDeal, plainDeal, rowFromDb, sortDeals, type DealRow } from "./deals-view.ts";
import { readingGrade, longestSentence } from "../plain/readability.ts";

const ADVICE = /\b(buy|sell|should|best deal|recommend)\b/i;

/** A stored row as the reader writes it, from a synthetic paper. */
function stored(over: Partial<Record<string, unknown>>, paper: string, facts: Partial<CompanyFacts> = {}): Record<string, unknown> {
  const terms = readTerms(paper);
  const verdict = classify({ form: "8-K", items: ["1.01", "3.02"], terms, formD: null, thirteen: null, counterpartyListed: !!over.partnerSymbol });
  const company: CompanyFacts = { sharesOut: 20_000_000, sharesAsOf: "2026-09-30", cash: 3e6, burnPerQuarter: 1.5e6, priorClose: 1, priorCloseDay: "2026-12-10", flags: [], ...facts };
  const reading = readDeal(verdict, terms, company, { name: terms.counterparty?.value ?? null, listedSymbol: (over.partnerSymbol as string) ?? null, sector: null });
  return {
    accession: "0000000001-26-000001", symbol: "ACME", cik: "1234", form: "8-K", filed: "2026-12-11", items: "1.01,3.02",
    cls: verdict.cls, confidence: verdict.confidence, reasons: verdict.reasons, counterparty: terms.counterparty?.value ?? null,
    terms: { terms, formD: null, thirteen: null },
    numbers: { ...reading.numbers, partnerSymbol: over.partnerSymbol ?? null, perks: reading.perks, cons: reading.cons, notStated: reading.notStated, claim: reading.claim },
    docs: ["acme-8k.htm"], prior_close: 1, prior_close_day: "2026-12-10", sector: null, benchmark: "IWM", first_seen: "2026-12-12 01:00:00+00",
    ...over,
  };
}

const STRATEGIC = "On December 10, 2026, Acme Corp. entered into a Securities Purchase Agreement with Bigco Industries, Inc. (the \"Investor\"), pursuant to which the Company agreed to sell 4,000,000 shares of common stock at a purchase price of $1.25 per share, for aggregate gross proceeds of $5,000,000. Concurrently, the parties entered into a supply agreement for the Investor's products. The Investor will be entitled to designate one member of the Board of Directors.";
const FINANCING = "On December 10, 2026, the Company entered into a securities purchase agreement with Alpha Capital Anstalt (the \"Purchaser\"), pursuant to which the Company agreed to sell 6,000,000 shares of common stock at a purchase price of $0.80 per share, and warrants to purchase up to 6,000,000 shares at an exercise price of $0.90. H.C. Wainwright & Co., LLC acted as the exclusive placement agent.";

test("a stored row becomes a card row: kind, list, numbers, every term with its sentence, the EDGAR page", () => {
  const r = rowFromDb(stored({ partnerSymbol: "BIGC" }, STRATEGIC))!;
  assert.equal(r.cls, "strategic");
  assert.equal(r.list, "strategic");
  assert.equal(r.kind, "8-K");
  assert.equal(r.partnerSymbol, "BIGC");
  assert.equal(r.size, 5_000_000);
  assert.equal(r.sizeFrom, "paper");
  assert.equal(r.dilution, 0.2);
  assert.ok(Math.abs((r.vsMarket ?? 0) - 0.25) < 1e-9);
  assert.ok(r.terms.find((t) => t.key === "shares")!.quote.includes("4,000,000 shares"));
  assert.equal(r.terms.find((t) => t.key === "gross")!.value, "$5.0 million");
  assert.equal(r.url, "https://www.sec.gov/Archives/edgar/data/1234/000000000126000001/0000000001-26-000001-index.htm");
  assert.ok(r.claim, "a strategic deal with an agreement carries the claim line");
});

test("a financing row names the financing house; the third list holds insiders and other filings", () => {
  const r = rowFromDb(stored({}, FINANCING))!;
  assert.equal(r.list, "financing");
  assert.ok(r.house, "the buyer is a financing house");
  assert.ok(r.agentHouse, "so is the placement agent");
  assert.match(plainDeal(r).says, /a financing house/);
  assert.equal(listOf("insider"), "other");
  assert.equal(listOf("commercial"), "strategic");
  assert.deepEqual(["8-K", "6-K/A", "D", "SCHEDULE 13D", "SC 13D/A", "10-Q"].map(formKind), ["8-K", "6-K", "D", "13D", "13D", null]);
});

test("rows the store cannot vouch for are dropped; JSON text columns are read; a Form D sizes by its amount sold", () => {
  assert.equal(rowFromDb({ accession: "x", symbol: "A", filed: "2026-12-11", cls: "best" }), null);
  assert.equal(rowFromDb({ symbol: "A", filed: "2026-12-11", cls: "other" }), null);
  const d = rowFromDb({ accession: "0000000002-26-000002", symbol: "BETA", cik: "99", form: "D", filed: new Date("2026-12-09T00:00:00Z") as unknown, cls: "financing", confidence: "possible", reasons: "[\"Form D\"]", terms: JSON.stringify({ terms: {}, formD: { sold: 750000, salesRecipients: ["Spartan Capital Securities, LLC"] } }), numbers: "{}" })!;
  assert.equal(d.filed, "2026-12-09");
  assert.deepEqual(d.reasons, ["Form D"]);
  assert.equal(d.size, 750_000);
  assert.equal(d.sizeFrom, "Form D, sold so far");
  assert.equal(d.benchmark, "IWM");
});

test("filters: price band, kind, size, dilution, partner listed or not, firm only", () => {
  const a = rowFromDb(stored({ partnerSymbol: "BIGC" }, STRATEGIC))!;
  const b = rowFromDb(stored({ accession: "0000000001-26-000003", prior_close: 0.5 }, FINANCING))!;
  const all = [a, b];
  const pick = (f: Partial<typeof NO_DEAL_FILTERS>) => all.filter((r) => passesDeal(r, { ...NO_DEAL_FILTERS, ...f })).map((r) => r.accession);
  assert.equal(pick({}).length, 2);
  assert.deepEqual(pick({ price: "under1" }), [b.accession]);
  assert.deepEqual(pick({ price: "1to5" }), [a.accession]);
  assert.deepEqual(pick({ partner: "listed" }), [a.accession]);
  assert.deepEqual(pick({ partner: "unlisted" }), [b.accession]);
  assert.deepEqual(pick({ partner: "unnamed" }), []);
  assert.deepEqual(pick({ sizeMin: 5e6 }), [a.accession]);
  assert.deepEqual(pick({ dilutionMax: 0.25 }), [a.accession]);
  assert.deepEqual(pick({ kind: "D" }), []);
  assert.deepEqual(pick({ search: "bigco" }), [a.accession]);
});

test("the only orders are date, size and dilution; rows without the figure go last", () => {
  assert.deepEqual(DEAL_SORTS.map(([k]) => k), ["date", "size", "dilution"]);
  const mk = (acc: string, filed: string, size: number | null, dilution: number | null) => ({ accession: acc, filed, size, dilution }) as DealRow;
  const rows = [mk("a", "2026-12-01", 1e6, null), mk("b", "2026-12-05", null, 0.5), mk("c", "2026-12-03", 9e6, 0.1)];
  assert.deepEqual(sortDeals(rows, "date").map((r) => r.accession), ["b", "c", "a"]);
  assert.deepEqual(sortDeals(rows, "size").map((r) => r.accession), ["c", "a", "b"]);
  assert.deepEqual(sortDeals(rows, "dilution").map((r) => r.accession), ["b", "c", "a"]);
  assert.deepEqual(sortDeals(rows, "dilution", "asc").map((r) => r.accession), ["c", "b", "a"]);
});

test("the plain line: says who and how much, means in pluses and minuses with the claim, trust 'Not tested yet'; no advice", () => {
  const r = rowFromDb(stored({ partnerSymbol: "BIGC" }, STRATEGIC))!;
  const l = plainDeal(r, Date.parse("2026-12-13T00:00:00Z"));
  assert.match(l.says, /^ACME said on Fri Dec 11 that Bigco Industries, Inc\. \(BIGC\) will invest \$5\.0 million in it\.$/);
  assert.match(l.means, /New shares add 20% to the shares there were before\./);
  assert.match(l.means, /25% above the last close/);
  assert.ok(l.means.includes(CLAIM_WORDS));
  assert.equal(l.trust.kind, "untested");
  assert.equal(l.trust.phrase, "Not tested yet");
  assert.ok(l.trust.line.endsWith(DEAL_TRUST_RECORD));
  for (const s of [l.says, l.means, l.trust.line]) assert.doesNotMatch(s, ADVICE);
  assert.ok(longestSentence(l.means).words <= 25);
});

test("the empty state names the switches that are off and says what the tab will show, in plain words", () => {
  const e = emptyWords([{ name: "Small-company deals", on: false }, { name: "SEC filings", on: true }], 0);
  assert.match(e.title, /switches are off/);
  assert.match(e.lines[0], /^These server switches are off: Small-company deals\./);
  assert.ok(e.lines.some((x) => /\$0\.01 to \$5, exchange-listed only/.test(x)));
  assert.ok(e.lines.some((x) => /pluses and minuses/.test(x)));
  const on = emptyWords([{ name: "Small-company deals", on: true }], 0);
  assert.match(on.lines[0], /switches are on/);
  const text = e.lines.join(" ");
  assert.ok(readingGrade(text) <= 8.5, `grade ${readingGrade(text)}`);
  assert.ok(longestSentence(text).words <= 25);
});

test("the company block's summary line", () => {
  assert.equal(companyLine([]), null);
  const a = rowFromDb(stored({ partnerSymbol: "BIGC" }, STRATEGIC))!;
  const b = rowFromDb(stored({ accession: "0000000001-26-000003", filed: "2026-12-12" }, FINANCING))!;
  assert.equal(companyLine([a, b]), "2 deals on file (1 strategic, 1 financing), newest filed Sat Dec 12.");
});
