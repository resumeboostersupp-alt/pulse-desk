// Tests for "Insider filings (Form 4)". Hand-written submissions and ownership-XML fixtures in the SEC's documented
// shapes and a fake fetch only: no live SEC answer was seen on the machine these were written on.
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SecRefused } from "./outside/sec-facts.ts";
import { codeGloss, fetchForm4, form4Page, form4Url, insiderTotals, makePacer, parseForm4Xml, parseSubmissions, rawXmlName, type Form4Doc, type Form4Filing, type Form4Ref } from "./outside/sec-form4.ts";
import { FORM4_MAX_REQUESTS, loadInsiderFilings } from "./insider-filings.server.ts";
import { SEC_REFUSAL_KEY, kvGet, loadFundamentals } from "./company-fundamentals.server.ts";

const owner = (rel: string) => `
  <reportingOwner>
    <reportingOwnerId><rptOwnerCik>0000000001</rptOwnerCik><rptOwnerName>Example Holder &amp; Trust</rptOwnerName></reportingOwnerId>
    <reportingOwnerAddress><rptOwnerCity>Anytown</rptOwnerCity></reportingOwnerAddress>
    <reportingOwnerRelationship>${rel}</reportingOwnerRelationship>
  </reportingOwner>`;
const txn = (date: string, code: string, shares: string, price: string | null, ad: string, after: string, how = "D") => `
    <nonDerivativeTransaction>
      <securityTitle><value>Common Stock</value></securityTitle>
      <transactionDate><value>${date}</value></transactionDate>
      <transactionCoding><transactionFormType>4</transactionFormType><transactionCode>${code}</transactionCode><equitySwapInvolved>0</equitySwapInvolved></transactionCoding>
      <transactionAmounts>
        <transactionShares><value>${shares}</value></transactionShares>
        <transactionPricePerShare>${price == null ? '<footnoteId id="F1"/>' : `<value>${price}</value><footnoteId id="F2"/>`}</transactionPricePerShare>
        <transactionAcquiredDisposedCode><value>${ad}</value></transactionAcquiredDisposedCode>
      </transactionAmounts>
      <postTransactionAmounts><sharesOwnedFollowingTransaction><value>${after}</value></sharesOwnedFollowingTransaction></postTransactionAmounts>
      <ownershipNature><directOrIndirectOwnership><value>${how}</value></directOrIndirectOwnership></ownershipNature>
    </nonDerivativeTransaction>`;
const doc = (txns: string, rel = "<isDirector>0</isDirector><isOfficer>1</isOfficer><isTenPercentOwner>false</isTenPercentOwner><officerTitle>Chief Financial Officer</officerTitle>", plan = "1") => `<?xml version="1.0"?>
<ownershipDocument>
  <schemaVersion>X0508</schemaVersion>
  <documentType>4</documentType>
  <periodOfReport>2026-11-20</periodOfReport>
  <aff10b5One>${plan}</aff10b5One>
  <issuer><issuerCik>0000001234</issuerCik><issuerName>Example Widgets Inc</issuerName><issuerTradingSymbol>WIDG</issuerTradingSymbol></issuer>
  ${owner(rel)}
  <!-- <nonDerivativeTransaction><transactionCode>P</transactionCode></nonDerivativeTransaction> -->
  <nonDerivativeTable>${txns}
    <nonDerivativeHolding><securityTitle><value>Common Stock</value></securityTitle></nonDerivativeHolding>
  </nonDerivativeTable>
  <derivativeTable>
    <derivativeTransaction><securityTitle><value>Stock Option</value></securityTitle><transactionCoding><transactionCode>M</transactionCode></transactionCoding></derivativeTransaction>
  </derivativeTable>
  <footnotes><footnote id="F1">No price.</footnote><footnote id="F2">Weighted average.</footnote></footnotes>
</ownershipDocument>`;

test("the ownership XML: owner, role boxes, plan box, each ordinary-share transaction; derivatives and comments left out", () => {
  const d = parseForm4Xml(doc(txn("2026-11-18", "S", "1,000", "25.50", "D", "9000") + txn("2026-11-19", "F", "200", null, "D", "8800", "I")))!;
  assert.deepEqual(d.owners, [{ name: "Example Holder & Trust", isDirector: false, isOfficer: true, isTenPercentOwner: false, officerTitle: "Chief Financial Officer" }]);
  assert.equal(d.plan, true);
  assert.equal(d.periodOfReport, "2026-11-20");
  assert.equal(d.transactions.length, 2);
  assert.deepEqual(d.transactions[0], { date: "2026-11-18", code: "S", security: "Common Stock", shares: 1000, price: 25.5, acquired: false, ownedAfter: 9000, direct: true });
  assert.deepEqual(d.transactions[1], { date: "2026-11-19", code: "F", security: "Common Stock", shares: 200, price: null, acquired: false, ownedAfter: 8800, direct: false });
  assert.equal(parseForm4Xml(doc("", "<isDirector>true</isDirector>", "0"))!.owners[0].isDirector, true);
  assert.equal(parseForm4Xml(doc("", "", "0"))!.plan, false);
  assert.equal(parseForm4Xml("<html><body>not a filing</body></html>"), null);
  assert.equal(parseForm4Xml(null), null);
  assert.deepEqual(parseForm4Xml(doc(txn("bad", "??", "x", "-3", "Q", "y")))!.transactions, [], "a code that is not letters is skipped");
  const odd = parseForm4Xml(doc(txn("not a day", "P", "abc", "-3", "Q", "-1")))!.transactions[0];
  assert.deepEqual([odd.date, odd.shares, odd.price, odd.acquired, odd.ownedAfter], [null, null, null, null, null]);
  assert.match(codeGloss("F"), /tax/i);
  assert.match(codeGloss("Q"), /Other/);
});

const SUBMISSIONS = {
  cik: "1234",
  filings: {
    recent: {
      accessionNumber: ["0001234567-26-000020", "0001234567-26-000019", "0001234567-26-000018", "0001234567-26-000017", "0001234567-26-000016"],
      filingDate: ["2026-11-21", "2026-11-20", "2026-11-15", "2026-10-30", "2026-01-10"],
      reportDate: ["2026-11-19", "", "2026-11-13", "2026-09-30", "2026-01-08"],
      form: ["4", "4/A", "8-K", "4", "4"],
      primaryDocument: ["xslF345X05/wk-form4_1.xml", "xslF345X05/a.xml", "d8k.htm", "form4.xml", "../../etc/passwd"],
    },
  },
};

test("the filing list: newest Form 4s only, the styled folder stripped, odd document names refused", () => {
  const { refs, form4Days } = parseSubmissions(SUBMISSIONS, 12);
  assert.deepEqual(refs.map((r) => [r.accession, r.doc, r.reportDate]), [["0001234567-26-000020", "wk-form4_1.xml", "2026-11-19"], ["0001234567-26-000017", "form4.xml", "2026-09-30"]]);
  assert.deepEqual(form4Days, ["2026-11-21", "2026-10-30", "2026-01-10"], "every Form 4's day is counted for coverage, even one whose document name is refused");
  assert.equal(parseSubmissions(SUBMISSIONS, 1).refs.length, 1);
  assert.deepEqual(parseSubmissions(null), { refs: [], form4Days: [] });
  assert.equal(rawXmlName("xslF345X04/doc.xml"), "doc.xml");
  assert.equal(rawXmlName("doc.htm"), null);
  assert.equal(form4Url("0000001234", refs[0]), "https://www.sec.gov/Archives/edgar/data/1234/000123456726000020/wk-form4_1.xml");
  assert.equal(form4Page("0000001234", refs[0]), "https://www.sec.gov/Archives/edgar/data/1234/000123456726000020/xslF345X05/wk-form4_1.xml");
  assert.equal(form4Url("abc", refs[0]), null);
});

test("totals: purchases (P) and sales (S) over 3 and 12 months, in shares and dollars; other codes left out", () => {
  const mk = (filed: string, transactions: Form4Doc["transactions"]): Form4Filing => ({ owners: [], plan: null, periodOfReport: null, transactions, accession: filed, filed, page: null });
  const t = (date: string | null, code: string, shares: number | null, price: number | null) => ({ date, code, security: null, shares, price, acquired: code === "P", ownedAfter: null, direct: true });
  const filings = [
    mk("2026-11-21", [t("2026-11-19", "S", 1000, 25), t("2026-11-19", "F", 500, 25), t("2026-11-19", "A", 9000, null)]),
    mk("2026-10-01", [t(null, "P", 100, 10), t("2026-09-30", "S", 50, null)]),
    mk("2026-03-01", [t("2026-02-27", "P", 200, 12)]),
    mk("2025-01-01", [t("2024-12-30", "S", 7, 1)]),
  ];
  const s = insiderTotals(filings, "2026-12-05");
  assert.deepEqual(s.m3.sold, { shares: 1050, dollars: 25000, trades: 2, unpriced: 1 });
  assert.deepEqual(s.m3.bought, { shares: 100, dollars: 1000, trades: 1, unpriced: 0 }, "a missing transaction day falls back to the filing day");
  assert.deepEqual(s.m12.bought, { shares: 300, dollars: 3400, trades: 2, unpriced: 0 });
  assert.equal(s.m12.sold.trades, 2, "a sale over a year old is left out");
});

test("the pacer: request starts at least 250 ms apart (at most 4 a second)", async () => {
  let t = 0;
  const starts: number[] = [];
  const pace = makePacer(250, () => t, async (ms) => { t += ms; });
  for (let i = 0; i < 5; i++) {
    await pace();
    starts.push(t);
  }
  assert.deepEqual(starts, [0, 250, 500, 750, 1000]);
});

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec("create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());");
  return (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as never;
}

const many = (n: number, offset = 0) => {
  const accessionNumber: string[] = [];
  const filingDate: string[] = [];
  const form: string[] = [];
  const primaryDocument: string[] = [];
  for (let i = 0; i < n; i++) {
    accessionNumber.push(`0001234567-26-${String(900 - i - offset).padStart(6, "0")}`);
    filingDate.push(new Date(Date.UTC(2026, 10, 30) - (i + offset) * 5 * 86400_000).toISOString().slice(0, 10));
    form.push("4");
    primaryDocument.push("xslF345X05/form4.xml");
  }
  return { filings: { recent: { accessionNumber, filingDate, reportDate: filingDate, form, primaryDocument } } };
};

test("the loader: at most 13 requests a symbol a day, kept a day, a slow view finishes later, a refusal pauses every SEC read", async () => {
  const sql = await memory();
  const now = Date.parse("2026-12-05T15:00:00Z");
  let lists = 0;
  const docsAsked: string[] = [];
  let paced = 0;
  const tickers = async () => ({ WIDG: "0000001234" });
  const deps = {
    sql, tickers,
    pace: async () => { paced += 1; },
    submissions: async () => { lists += 1; return many(20); },
    form4: async (_cik: string, ref: Form4Ref) => {
      docsAsked.push(ref.accession);
      if (ref.accession.endsWith("895")) throw new Error("bad xml");
      return parseForm4Xml(doc(txn(ref.filed, "S", "100", "20", "D", "1000")));
    },
  };
  const v = await loadInsiderFilings("WIDG", now, deps);
  assert.equal(v.status, "ok");
  assert.equal(lists, 1);
  assert.equal(docsAsked.length, 12, "the newest 12 Form 4s");
  assert.equal(lists + docsAsked.length, FORM4_MAX_REQUESTS);
  assert.equal(paced, 13, "every request waits for the pacer");
  assert.equal(v.coverage.listed, 12);
  assert.equal(v.coverage.read, 11);
  assert.equal(v.coverage.unreadable, 1, "one bad document does not stop the rest");
  assert.equal(v.coverage.filedIn12, 20);
  assert.ok(v.totals.m3.sold.trades > 0);
  assert.equal(v.filings[0].page, "https://www.sec.gov/Archives/edgar/data/1234/000123456726000900/xslF345X05/form4.xml");

  await loadInsiderFilings("WIDG", now + 3 * 3600_000, deps);
  assert.equal(lists + docsAsked.length, 13, "kept a day: nothing asked again");
  // A day later the list is read again; documents already read are not.
  const next = { ...deps, submissions: async () => { lists += 1; return many(13, -1); } };
  const day2 = await loadInsiderFilings("WIDG", now + 25 * 3600_000, next);
  assert.equal(lists, 2);
  assert.deepEqual(docsAsked.slice(12), ["0001234567-26-000901", "0001234567-26-000895"], "only the new filing and the one that could not be read are asked for");
  assert.equal(day2.coverage.listed, 12);

  // A slow view stops at its time budget; a later view reads the rest without passing 13 requests in the day.
  const sql2 = await memory();
  let t = 0;
  let reads = 0;
  const slow = {
    sql: sql2, tickers, pace: async () => {}, clock: () => t, budgetMs: 5000,
    submissions: async () => many(12),
    form4: async (_c: string, ref: Form4Ref) => { reads += 1; t += 1000; return parseForm4Xml(doc(txn(ref.filed, "P", "10", "5", "A", "10"))); },
  };
  const first = await loadInsiderFilings("WIDG", now, slow);
  assert.equal(reads, 5);
  assert.equal(first.coverage.waiting, 7);
  assert.match(first.note ?? "", /7 of the 12 newest filings have not been read yet/);
  t = 0;
  const second = await loadInsiderFilings("WIDG", now + 600_000, { ...slow, budgetMs: 60_000 });
  assert.equal(reads, 12);
  assert.equal(second.coverage.waiting, 0);
  assert.equal(second.note, null);

  // Unknown symbols and non-symbols.
  assert.equal((await loadInsiderFilings("ZZZZ", now, deps)).status, "none");
  assert.equal((await loadInsiderFilings("^VIX", now, deps)).status, "none");

  // A refusal from the insider reader pauses the fundamentals reader too, through the shared key.
  const sql3 = await memory();
  let asked = 0;
  const refusing = { ...deps, sql: sql3, submissions: async () => { asked += 1; return many(3); }, form4: async () => { asked += 1; throw new SecRefused(403); } };
  const r = await loadInsiderFilings("WIDG", now, refusing);
  assert.equal(r.paused, true);
  assert.equal(asked, 2, "stopped at the refusal");
  assert.equal((await kvGet<{ status: number }>(sql3, SEC_REFUSAL_KEY))?.status, 403);
  const again = await loadInsiderFilings("WIDG", now + 3600_000, refusing);
  assert.equal(asked, 2, "nothing asked while paused");
  assert.equal(again.paused, true);
  let factsAsked = 0;
  const f = await loadFundamentals("WIDG", 10, now + 3600_000, { sql: sql3, tickers, factsJson: async () => { factsAsked += 1; return {}; } });
  assert.equal(factsAsked, 0);
  assert.equal(f.paused, true);
});

test("the document request: the raw XML URL with the contact header, nothing without a contact, a refusal thrown", async () => {
  const saved = { c: process.env.SEC_CONTACT, d: process.env.SEC_DATA };
  const ref: Form4Ref = { accession: "0001234567-26-000020", filed: "2026-11-21", reportDate: null, doc: "form4.xml", styled: "xslF345X05/form4.xml" };
  try {
    delete process.env.SEC_CONTACT;
    delete process.env.SEC_DATA;
    let calls = 0;
    assert.equal(await fetchForm4("0000001234", ref, (async () => { calls += 1; return new Response(""); }) as typeof fetch), null);
    assert.equal(calls, 0);
    process.env.SEC_CONTACT = "Test client ops@example.invalid";
    const urls: string[] = [];
    const ok = (async (url: string, init: RequestInit) => {
      urls.push(url);
      assert.match(String((init.headers as Record<string, string>).Accept), /xml/);
      return new Response(doc(txn("2026-11-18", "P", "10", "5", "A", "10")), { status: 200 });
    }) as unknown as typeof fetch;
    const d = await fetchForm4("0000001234", ref, ok);
    assert.deepEqual(urls, ["https://www.sec.gov/Archives/edgar/data/1234/000123456726000020/form4.xml"]);
    assert.equal(d?.transactions[0].code, "P");
    await assert.rejects(fetchForm4("0000001234", ref, (async () => new Response("", { status: 429 })) as typeof fetch), SecRefused);
  } finally {
    if (saved.c === undefined) delete process.env.SEC_CONTACT;
    else process.env.SEC_CONTACT = saved.c;
    if (saved.d === undefined) delete process.env.SEC_DATA;
    else process.env.SEC_DATA = saved.d;
  }
});
