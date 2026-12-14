// Small-company deals, pure parts. EVERY TEXT BELOW IS SYNTHETIC: written to the SEC's documented shapes and to common
// agreement wording, with made-up companies. These tests pin the parsers' behaviour; they are not the classifier's
// accuracy, which is measured on the hand-labelled sample of real filings before anything is shown.
//
//   node --experimental-strip-types --test src/lib/smalldeals/smalldeals.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { BAND, BAND_WORDS, benchmarkFor, inBand } from "./band.ts";
import { classify, financingHouse, normName } from "./classify.ts";
import { dailyIndexUrl, dealExhibits, documentUrl, filingIndexUrl, htmlToText, itemSections, mainDocument, parseDailyIndex, parseFilingIndex, parseFormD, parseThirteenD } from "./edgar.ts";
import { dealNumbers, readDeal, type CompanyFacts } from "./perks.ts";
import { counterpartyOf, money, readTerms } from "./terms.ts";

test("the band: $0.01 to $5 inclusive, exchange-listed words; IWM where the sector is unknown", () => {
  assert.deepEqual([inBand(0.01), inBand(5), inBand(0.009), inBand(5.01), inBand(null), inBand(Number.NaN)], [true, true, false, false, false, false]);
  assert.equal(BAND.min, 0.01);
  assert.equal(BAND_WORDS, "$0.01 to $5, exchange-listed only");
  assert.equal(benchmarkFor("Health Care").symbol, "XLV");
  assert.equal(benchmarkFor("").symbol, "IWM");
  assert.equal(benchmarkFor(null).symbol, "IWM");
});

test("addresses: daily index by quarter; documents stay inside the filing's folder", () => {
  assert.equal(dailyIndexUrl("2026-12-11"), "https://www.sec.gov/Archives/edgar/daily-index/2026/QTR4/form.20261211.idx");
  assert.equal(dailyIndexUrl("2026-03-31"), "https://www.sec.gov/Archives/edgar/daily-index/2026/QTR1/form.20260331.idx");
  assert.equal(dailyIndexUrl("bad"), null);
  assert.equal(filingIndexUrl("0001234567", "0001234567-26-000123"), "https://www.sec.gov/Archives/edgar/data/1234567/000123456726000123/0001234567-26-000123-index.htm");
  assert.equal(documentUrl("1234567", "0001234567-26-000123", "/Archives/edgar/data/1234567/000123456726000123/ex10-1.htm"), "https://www.sec.gov/Archives/edgar/data/1234567/000123456726000123/ex10-1.htm");
  assert.equal(documentUrl("1234567", "0001234567-26-000123", ".."), null);
  assert.equal(documentUrl("1234567", "bad", "a.htm"), null);
});

const IDX = `Description:           Daily Index of EDGAR Dissemination Feed by Form Type
Last Data Received:    December 11, 2026

Form Type   Company Name                                                  CIK         Date Filed  File Name
---------------------------------------------------------------------------------------------------------------------------------------------
8-K              ACME WIDGETS INC                                              1234567     20261211    edgar/data/1234567/0001234567-26-000123.txt
D                SMALLCO THERAPEUTICS, INC.                                    7654321     20261211    edgar/data/7654321/0007654321-26-000004.txt
SCHEDULE 13D/A   TINY MINING CORP                                              555         20261211    edgar/data/555/0000950170-26-000777.txt
garbage line
`;

test("the daily index: one row per filing, forms with spaces kept, header skipped", () => {
  const rows = parseDailyIndex(IDX);
  assert.deepEqual(rows.map((r) => [r.form, r.company, r.cik, r.day, r.accession]), [
    ["8-K", "ACME WIDGETS INC", "1234567", "2026-12-11", "0001234567-26-000123"],
    ["D", "SMALLCO THERAPEUTICS, INC.", "7654321", "2026-12-11", "0007654321-26-000004"],
    ["SCHEDULE 13D/A", "TINY MINING CORP", "555", "2026-12-11", "0000950170-26-000777"],
  ]);
  assert.deepEqual(parseDailyIndex(""), []);
});

const INDEX_PAGE = `<table class="tableFile" summary="Document Format Files">
<tr><th scope="col">Seq</th><th scope="col">Description</th><th scope="col">Document</th><th scope="col">Type</th><th scope="col">Size</th></tr>
<tr class="blueRow"><td scope="row">1</td><td scope="row">8-K</td><td scope="row"><a href="/ix?doc=/Archives/edgar/data/1234567/000123456726000123/acme-8k.htm">acme-8k.htm</a></td><td scope="row">8-K</td><td scope="row">40000</td></tr>
<tr><td scope="row">2</td><td scope="row">FORM OF WARRANT</td><td scope="row"><a href="/Archives/edgar/data/1234567/000123456726000123/ex4-1.htm">ex4-1.htm</a></td><td scope="row">EX-4.1</td><td scope="row">9000</td></tr>
<tr><td scope="row">3</td><td scope="row">PRESS RELEASE</td><td scope="row"><a href="/Archives/edgar/data/1234567/000123456726000123/ex99-1.htm">ex99-1.htm</a></td><td scope="row">EX-99.1</td><td scope="row">5000</td></tr>
<tr><td scope="row">4</td><td scope="row">SECURITIES PURCHASE AGREEMENT</td><td scope="row"><a href="/Archives/edgar/data/1234567/000123456726000123/ex10-1.htm">ex10-1.htm</a></td><td scope="row">EX-10.1</td><td scope="row">90000</td></tr>
<tr><td scope="row">5</td><td scope="row"></td><td scope="row"><a href="/Archives/edgar/data/1234567/000123456726000123/acme-20261211.xsd">acme-20261211.xsd</a></td><td scope="row">EX-101.SCH</td><td scope="row">1000</td></tr>
</table>`;

test("the filing index: documents with types; the agreement first, then the warrant form; the main paper", () => {
  const docs = parseFilingIndex(INDEX_PAGE);
  assert.deepEqual(docs.map((d) => [d.name, d.type]), [["acme-8k.htm", "8-K"], ["ex4-1.htm", "EX-4.1"], ["ex99-1.htm", "EX-99.1"], ["ex10-1.htm", "EX-10.1"], ["acme-20261211.xsd", "EX-101.SCH"]]);
  assert.deepEqual(dealExhibits(docs).map((d) => d.name), ["ex10-1.htm", "ex4-1.htm"]);
  assert.equal(mainDocument(docs, "8-K")?.name, "acme-8k.htm");
});

test("html to text: entities, blocks and tables", () => {
  assert.equal(htmlToText("<p>Item&nbsp;3.02 &#8220;Unregistered&#8221;</p><div>A&amp;B</div><style>x{}</style>"), 'Item 3.02 "Unregistered"\nA&B');
});

const EIGHT_K = `UNITED STATES SECURITIES AND EXCHANGE COMMISSION
FORM 8-K
Item 1.01 Entry into a Material Definitive Agreement.
On December 10, 2026, Acme Widgets Inc. (the "Company") entered into a Securities Purchase Agreement (the "Purchase Agreement") with Bigco Industries, Inc., a Delaware corporation (the "Investor"), pursuant to which the Company agreed to issue and sell 4,000,000 shares of common stock at a price of $1.50 per share, for aggregate gross proceeds of $6.0 million. Concurrently, the Company and the Investor entered into a Supply Agreement under which the Investor will purchase the Company's widgets for five years, with exclusive distribution rights in North America. The Investor agreed to a lock-up of 12 months. The Investor has the right to designate one director to the Company's board of directors.
Item 3.02 Unregistered Sales of Equity Securities.
The information in Item 1.01 is incorporated by reference. The shares were sold in reliance on Section 4(a)(2).
Item 9.01 Financial Statements and Exhibits.
10.1 Securities Purchase Agreement`;

test("8-K items: each section by number", () => {
  const s = itemSections(EIGHT_K);
  assert.deepEqual(Object.keys(s).sort(), ["1.01", "3.02", "9.01"]);
  assert.match(s["1.01"], /Bigco Industries/);
  assert.match(s["3.02"], /Section 4\(a\)\(2\)/);
});

test("terms: a strategic purchase with a supply agreement, read with quotes", () => {
  const t = readTerms(EIGHT_K);
  assert.equal(t.counterparty?.value, "Bigco Industries, Inc.");
  assert.equal(t.shares?.value, 4_000_000);
  assert.equal(t.price?.value, 1.5);
  assert.equal(t.gross?.value, 6_000_000);
  assert.equal(t.commercial?.value, "supply");
  assert.equal(t.lockup?.value, "12 months");
  assert.equal(t.boardSeat?.value, true);
  assert.equal(t.exclusivity?.value, true);
  assert.equal(t.equityLine, undefined);
  for (const k of ["counterparty", "shares", "price", "gross", "commercial"] as const) assert.ok(t[k]!.quote.length > 10 && t[k]!.quote.length <= 310, k);
});

test("money and counterparty helpers", () => {
  assert.deepEqual([money("$5,000,000"), money("$5.5 million"), money("US$1.2 billion"), money("no money")], [5_000_000, 5_500_000, 1_200_000_000, null]);
  assert.equal(counterpartyOf('The Company entered into an agreement with Mast Hill Fund, L.P. (the "Purchaser") today.'), "Mast Hill Fund, L.P.");
  assert.equal(counterpartyOf('It signed with the Company (the "Investor").'), null);
});

const FIN_8K = `Item 1.01 Entry into a Material Definitive Agreement.
On December 9, 2026, the Company entered into a common stock purchase agreement with White Lion Capital LLC (the "Investor") providing that the Company may sell up to $20,000,000 of common stock (the "Commitment Amount"), at a purchase price equal to 95% of the lowest daily VWAP during the pricing period.
Item 3.02 Unregistered Sales of Equity Securities.
The Company issued 300,000 commitment shares to the Investor.`;

const RD_8K = `Item 1.01 Entry into a Material Definitive Agreement.
On December 8, 2026, the Company entered into a securities purchase agreement with certain institutional investors for a registered direct offering of 2,500,000 shares at a price of $0.80 per share and warrants to purchase up to 2,500,000 shares at an exercise price of $0.95 per share. H.C. Wainwright & Co., LLC acted as the exclusive placement agent. The warrants contain full ratchet anti-dilution price protection.`;

test("classes: strategic (firm), equity line (financing), registered direct through an agent (financing)", () => {
  const s = classify({ form: "8-K", items: ["1.01", "3.02", "9.01"], terms: readTerms(EIGHT_K) });
  assert.equal(s.cls, "strategic");
  assert.equal(s.confidence, "firm");
  const f = classify({ form: "8-K", items: ["1.01", "3.02"], terms: readTerms(FIN_8K) });
  assert.equal(f.cls, "financing");
  assert.equal(f.confidence, "firm");
  assert.ok(f.reasons.some((r) => /White Lion/.test(r)));
  const rd = classify({ form: "8-K", items: ["1.01"], terms: readTerms(RD_8K) });
  assert.equal(rd.cls, "financing");
  const terms = readTerms(RD_8K);
  assert.equal(terms.placementAgent?.value, "H.C. Wainwright & Co., LLC");
  assert.equal(terms.ratchet?.value, true);
  assert.equal(terms.strike?.value, 0.95);
});

test("classes: a 1.01 with no equity is commercial only; insiders; nothing found", () => {
  const c = classify({ form: "8-K", items: ["1.01"], terms: readTerms("Item 1.01 The Company entered into a Distribution Agreement with Retail Giant Corp. for three years.") });
  assert.equal(c.cls, "commercial");
  const i = classify({ form: "8-K", items: ["3.02"], terms: readTerms("Item 3.02 The Company sold 1,000,000 shares at a price of $0.50 per share to its Chief Executive Officer. The purchasers include a director of the Company.") });
  assert.equal(i.cls, "insider");
  assert.equal(classify({ form: "8-K", items: ["2.02"], terms: {} }).cls, "other");
});

test("the financing list: matched on a normalised name, suffixes ignored", () => {
  assert.equal(normName("Hudson Bay Master Fund Ltd."), "hudson bay fund");
  assert.equal(financingHouse("HUDSON BAY MASTER FUND LTD"), "Hudson Bay Master Fund");
  assert.equal(financingHouse("Lincoln Park Capital Fund, LLC"), "Lincoln Park Capital");
  assert.equal(financingHouse("Bigco Industries, Inc."), null);
  assert.equal(financingHouse(null), null);
});

const FORM_D = `<?xml version="1.0"?><edgarSubmission><primaryIssuer><cik>0007654321</cik><entityName>SMALLCO THERAPEUTICS, INC.</entityName></primaryIssuer>
<relatedPersonsList><relatedPersonInfo><relatedPersonName><firstName>Jane</firstName><middleName>N/A</middleName><lastName>Doe</lastName></relatedPersonName><relatedPersonRelationshipList><relationship>Executive Officer</relationship><relationship>Director</relationship></relatedPersonRelationshipList></relatedPersonInfo></relatedPersonsList>
<offeringData><industryGroup><industryGroupType>Pharmaceuticals</industryGroupType></industryGroup><federalExemptionsExclusions><item>06b</item></federalExemptionsExclusions><isAmendment>false</isAmendment>
<dateOfFirstSale><value>2026-12-01</value></dateOfFirstSale><typesOfSecuritiesOffered><isEquityType>true</isEquityType><isOptionToAcquireType>true</isOptionToAcquireType></typesOfSecuritiesOffered>
<salesCompensationList><recipient><recipientName>Maxim Group LLC</recipientName></recipient></salesCompensationList>
<offeringSalesAmounts><totalOfferingAmount>5000000</totalOfferingAmount><totalAmountSold>5000000</totalAmountSold></offeringSalesAmounts>
<investors><hasNonAccreditedInvestors>false</hasNonAccreditedInvestors><totalNumberAlreadyInvested>7</totalNumberAlreadyInvested></investors></offeringData></edgarSubmission>`;

test("Form D: issuer, amounts, investors, related persons, the broker; classified financing", () => {
  const d = parseFormD(FORM_D)!;
  assert.equal(d.issuer, "SMALLCO THERAPEUTICS, INC.");
  assert.deepEqual([d.offered, d.sold, d.investors, d.nonAccredited, d.firstSale, d.equity, d.option, d.pooledFund], [5_000_000, 5_000_000, 7, false, "2026-12-01", true, true, false]);
  assert.deepEqual(d.exemptions, ["06b"]);
  assert.deepEqual(d.relatedPersons, [{ name: "Jane Doe", relationships: ["Executive Officer", "Director"] }]);
  assert.deepEqual(d.salesRecipients, ["Maxim Group LLC"]);
  assert.equal(classify({ form: "D", items: [], terms: {}, formD: d }).cls, "financing");
  assert.equal(parseFormD("<html>not a form</html>"), null);
  assert.equal(classify({ form: "D", items: [], terms: {}, formD: { ...d, pooledFund: true } }).cls, "other");
});

const THIRTEEN_XML = `<edgarSubmission><formData><coverPageHeader><issuerInfo><issuerName>TINY MINING CORP</issuerName></issuerInfo></coverPageHeader>
<reportingPersons><reportingPersonInfo><reportingPersonName>Big Smelter Holdings Ltd.</reportingPersonName><fundsSource>WC</fundsSource><typeOfReportingPerson>CO</typeOfReportingPerson><percentOfClass>19.9</percentOfClass></reportingPersonInfo></reportingPersons>
<items1To7><item4><transactionPurpose>The Reporting Person acquired the shares under an offtake and investment agreement.</transactionPurpose></item4></items1To7></formData></edgarSubmission>`;

const THIRTEEN_TEXT = `1. NAMES OF REPORTING PERSONS
Sabby Volatility Warrant Master Fund, Ltd.
4. SOURCE OF FUNDS (SEE INSTRUCTIONS)
WC
13. PERCENT OF CLASS REPRESENTED BY AMOUNT IN ROW (11)
9.99%
14. TYPE OF REPORTING PERSON (SEE INSTRUCTIONS)
CO
Item 4. Purpose of Transaction
Investment purposes.
Item 5. Interest in Securities of the Issuer`;

test("Schedule 13D: XML and text covers; a corporation buying with working capital is strategic, a known fund is financing", () => {
  const x = parseThirteenD(THIRTEEN_XML)!;
  assert.deepEqual([x.persons, x.types, x.percent, x.funds], [["Big Smelter Holdings Ltd."], ["CO"], 19.9, ["WC"]]);
  assert.match(x.purpose!, /offtake/);
  const v = classify({ form: "SCHEDULE 13D", items: [], terms: {}, thirteen: x });
  assert.deepEqual([v.cls, v.confidence], ["strategic", "firm"]);
  const t = parseThirteenD(THIRTEEN_TEXT)!;
  assert.deepEqual([t.persons[0], t.types, t.percent], ["Sabby Volatility Warrant Master Fund, Ltd.", ["CO"], 9.99]);
  assert.equal(t.purpose, "Investment purposes.");
  assert.equal(classify({ form: "SC 13D", items: [], terms: {}, thirteen: t }).cls, "financing");
  assert.equal(parseThirteenD("nothing here"), null);
});

const FACTS: CompanyFacts = { sharesOut: 20_000_000, sharesAsOf: "2026-11-10", cash: 3_000_000, burnPerQuarter: 2_000_000, priorClose: 1.2, priorCloseDay: "2026-12-09", flags: [{ key: "concern", text: '"going concern" doubt in its reports (newest 2026-11-10)', avoid: true }] };

test("perks and cons: premium, runway added, dilution, the flags reused; the claim worded as a claim", () => {
  const t = readTerms(EIGHT_K);
  const v = classify({ form: "8-K", items: ["1.01", "3.02"], terms: t });
  const n = dealNumbers(t, FACTS);
  assert.equal(n.gross, 6_000_000);
  assert.equal(n.dilution, 0.2);
  assert.ok(Math.abs(n.vsMarket! - 0.25) < 1e-9);
  assert.equal(n.runwayAdded, 3);
  const r = readDeal(v, t, FACTS, { name: "Bigco Industries, Inc.", listedSymbol: "BIGC", sector: "Industrials" });
  const keys = (ls: { key: string }[]) => ls.map((l) => l.key);
  assert.deepEqual(keys(r.perks), ["partner", "cash", "runway", "price", "commercial", "new-market", "board", "lockup", "exclusive"]);
  assert.deepEqual(keys(r.cons), ["exclusive-cap", "dilution", "flag-concern"]);
  assert.match(r.perks.find((p) => p.key === "price")!.text, /25% above the prior close of \$1\.2/);
  assert.match(r.claim!, /company's claim, untested/);
  for (const l of [...r.perks, ...r.cons]) if (l.source === "paper") assert.ok(l.quote, `${l.key} has its sentence`);
});

test("perks and cons: a financing deal's cons, and what is not stated", () => {
  const t = readTerms(RD_8K);
  const v = classify({ form: "8-K", items: ["1.01"], terms: t });
  const r = readDeal(v, t, { ...FACTS, priorClose: 1.0, burnPerQuarter: null, flags: [] }, { name: null, listedSymbol: null, sector: null });
  assert.ok(r.cons.some((c) => c.key === "price" && /20% below/.test(c.text)));
  assert.ok(["warrants", "ratchet", "agent", "dilution"].every((k) => r.cons.some((c) => c.key === k)));
  assert.ok(r.notStated.includes("who the buyer is"));
  assert.ok(r.notStated.some((s) => /lock-up/.test(s)));
  assert.equal(r.claim, null);
});

test("the daily index listing: the quarter folder's index.json, form indexes only; not the shape, null", async () => {
  const { dailyListingUrl, parseDailyListing } = await import("./edgar.ts");
  assert.equal(dailyListingUrl("2026-12-07"), "https://www.sec.gov/Archives/edgar/daily-index/2026/QTR4/index.json");
  const json = { directory: { item: [{ name: "company.20261207.idx", type: "file" }, { name: "form.20261207.idx", type: "file" }, { name: "form.20261208.idx", type: "file" }, { name: "master.20261208.idx" }, { name: "sitemap.quarterlyindex.xml" }], name: "daily-index/2026/QTR4/" } };
  assert.deepEqual([...parseDailyListing(json)!], ["2026-12-07", "2026-12-08"]);
  assert.deepEqual([...parseDailyListing(JSON.stringify(json))!], ["2026-12-07", "2026-12-08"]);
  assert.equal(parseDailyListing("<html>not json</html>"), null);
  assert.equal(parseDailyListing({ items: [] }), null);
});

test("smalldeals-2: new-market and government-buyer wording; a press release naming one is a partnership, possible", () => {
  const a = readTerms("The Company was awarded a $4.2 million contract by the U.S. Army to supply drone batteries.");
  assert.ok(a.newMarket && /awarded a \$4\.2 million contract/.test(a.newMarket.value));
  const b = readTerms("Under the joint venture, the Company will enter the Japanese market through its partner.");
  assert.ok(b.commercial && b.newMarket);
  const c = readTerms("The Company held its annual meeting and re-elected its directors.");
  assert.equal(c.newMarket, undefined);
  const v = classify({ form: "8-K", items: ["7.01"], terms: a, formD: null, thirteen: null, counterpartyListed: false });
  assert.equal(v.cls, "commercial");
  assert.equal(v.confidence, "possible");
  assert.equal(classify({ form: "8-K", items: ["8.01"], terms: c, formD: null, thirteen: null, counterpartyListed: false }).cls, "other");
  const sixk = classify({ form: "6-K", items: [], terms: readTerms("The Company signed a distribution agreement with Gulf Retail LLC to sell its products in Saudi Arabia."), formD: null, thirteen: null, counterpartyListed: false });
  assert.equal(sixk.cls, "commercial");
});
