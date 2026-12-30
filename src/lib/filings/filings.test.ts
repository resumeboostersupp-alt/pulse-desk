// The filings features (register family filings-2026-12-14), pure parts. Every filing text here is SYNTHETIC (made-up
// companies, written to the documented shapes); sec.gov refuses the machine this was written on.
//
//   node --experimental-strip-types --test src/lib/filings/filings.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { auditorResigned, changedSentences, digestQueue, entrySession, goingConcern, hash64, jaccard, kindOf, materialWeakness, normalizeSentence, olderPages, priorComparable, sections, sentenceSet } from "./define.ts";
import { drawSample, guidanceClass } from "./guidance.ts";
import { compactFacts, measuresAt, restatedFigures, shiftMonths } from "./xbrl.ts";

test("queue kinds: periodic papers read, results and auditor 8-Ks read, amendments and late notices are events only", () => {
  assert.equal(kindOf("10-K", ""), "periodic");
  assert.equal(kindOf("10-K405", ""), "periodic");
  assert.equal(kindOf("10-Q", ""), "periodic");
  assert.equal(kindOf("10-K/A", ""), "event");
  assert.equal(kindOf("NT 10-K", ""), "event");
  assert.equal(kindOf("8-K", "2.02,9.01"), "pr");
  assert.equal(kindOf("8-K", "4.01,9.01"), "auditor");
  assert.equal(kindOf("8-K", "4.02"), "event");
  assert.equal(kindOf("8-K", "5.02"), null);
  assert.equal(kindOf("4", ""), null);
});

test("digestQueue reads the recent block and an older page alike, within the pass's years", () => {
  const cols = { accessionNumber: ["0000000001-24-000001", "0000000001-17-000009", "0000000001-24-000002", "bad"], form: ["10-K", "10-Q", "4", "10-Q"], filingDate: ["2024-02-20", "2017-05-01", "2024-02-21", "2024-03-01"], acceptanceDateTime: ["2024-02-20T16:31:00.000Z", "2017-05-01T08:00:00.000Z", "", ""], reportDate: ["2023-12-31", "2017-03-31", "", ""], items: ["", "", "", ""], primaryDocument: ["acme-10k.htm", "q1.htm", "f4.xml", ""] };
  const main = { filings: { recent: cols, files: [{ name: "CIK0000000001-submissions-001.json", filingFrom: "2001-01-01", filingTo: "2012-12-31" }, { name: "x.json", filingTo: "2015-01-01" }] } };
  const rows = digestQueue("1", main, "2018-01-01");
  assert.deepEqual(rows.map((r) => r.accession), ["0000000001-24-000001"]);
  assert.equal(rows[0].kind, "periodic");
  assert.equal(rows[0].primary_doc, "acme-10k.htm");
  assert.deepEqual([rows[0].accepted_at, rows[0].accepted_raw], ["2024-02-20T16:31:00.000Z", "2024-02-20T16:31:00.000Z"], "UTC, as the text says; the text kept beside it");
  assert.deepEqual(digestQueue("1", cols, "2001-01-01", "2018-12-31").map((r) => r.accession), ["0000000001-17-000009"], "an older page is the bare column arrays");
  assert.deepEqual(olderPages(main, "2001-01-01"), ["CIK0000000001-submissions-001.json"]);
  assert.deepEqual(olderPages(main, "2018-01-01"), [], "pass 1 needs no page that ends before 2018");
});

test("entry is the first open strictly after acceptance", () => {
  // Thursday 2026-12-10: 08:00 New York (13:00Z) -> that day; 10:00 -> Friday; Friday 17:00 -> Monday.
  assert.equal(entrySession(Date.parse("2026-12-10T13:00:00Z")), "2026-12-10");
  assert.equal(entrySession(Date.parse("2026-12-10T15:00:00Z")), "2026-12-11");
  assert.equal(entrySession(Date.parse("2026-12-11T22:00:00Z")), "2026-12-14");
  assert.equal(entrySession(Date.parse("2026-12-12T15:00:00Z")), "2026-12-14", "a Saturday filing enters Monday");
});

test("sentences: numbers do not make a sentence new; hashes are int8-sized and stable", () => {
  assert.equal(normalizeSentence("Revenue was $12.5 million in 2025."), normalizeSentence("Revenue was $13.1 million in 2026."));
  assert.equal(normalizeSentence("Too short."), null);
  const h = hash64("abc");
  assert.equal(h, hash64("abc"));
  assert.ok(BigInt(h) >= -(2n ** 63n) && BigInt(h) < 2n ** 63n);
  const a = sentenceSet("We sell widgets to many customers. Our revenue grew in the year. Competition is intense in our markets.");
  const b = sentenceSet("We sell widgets to many customers. Our revenue grew in the year. A pandemic could hurt our operations badly.");
  assert.equal(jaccard(a, b), 2 / 4);
  assert.equal(jaccard(new Set(), new Set()), null);
});

test("sections: the longest span after an item heading wins over the table of contents", () => {
  const body = "We face many risks in our business that could hurt results. ".repeat(10);
  const text = ["Table of Contents", "Item 1. Business", "Item 1A. Risk Factors", "Item 7. Management's Discussion", "PART I", "Item 1. Business", "We make widgets. ".repeat(20), "Item 1A. Risk Factors", body, "Item 1B. Unresolved Staff Comments", "None.", "Item 3. Legal Proceedings", "We are party to suits from time to time in the ordinary course of business. ".repeat(4), "Item 7. Management's Discussion and Analysis", "Revenue rose. ".repeat(30)].join("\n");
  const s = sections(text, "10-K");
  assert.equal(s["1A"]?.trim(), body.trim());
  assert.ok(s["3"]?.includes("party to suits"));
  assert.ok(s["7"]?.includes("Revenue rose"));
  assert.equal(s["9A"], undefined);
  const q = sections(["PART I", "Item 2. Management's Discussion", "Sales were up. ".repeat(30), "PART II", "Item 1. Legal Proceedings", "No new matters this quarter worth any mention to holders here. ".repeat(4), "Item 1A. Risk Factors", "There have been no material changes to our risk factors. ".repeat(5)].join("\n"), "10-Q");
  assert.ok(q.Q2?.includes("Sales were up"));
  assert.ok(q.QII1A?.includes("no material changes"));
});

test("the registered flags read the sentence, with the negation rule for material weakness", () => {
  assert.match(goingConcern("These conditions raise substantial doubt about the Company's ability to continue as a going concern.") ?? "", /substantial doubt/);
  assert.equal(goingConcern("We believe our cash is sufficient. We are a going concern."), null);
  assert.match(materialWeakness("Management identified a material weakness in internal control over financial reporting.") ?? "", /material weakness/);
  assert.equal(materialWeakness("Management concluded there were no material weaknesses in our internal control."), null);
  assert.equal(materialWeakness("A material weakness is a deficiency that is not prevented."), "A material weakness is a deficiency that is not prevented.", "only words BEFORE the phrase negate it");
  assert.match(auditorResigned("On May 1, Smith & Jones LLP resigned as the Company's independent registered public accounting firm.") ?? "", /resigned/);
  assert.equal(auditorResigned("The Audit Committee dismissed Smith & Jones LLP and engaged Doe LLP."), null);
});

test("changed sentences and the year-earlier match", () => {
  const before = "Our main risk is competition from much larger rivals in every market we serve today. We depend on a few suppliers for our key parts and components.";
  const now = "Our main risk is competition from much larger rivals in every market we serve today. A new tariff on imported components could raise our costs sharply next year.";
  const c = changedSentences(now, before);
  assert.deepEqual(c.added, ["A new tariff on imported components could raise our costs sharply next year."]);
  assert.deepEqual(c.removed, ["We depend on a few suppliers for our key parts and components."]);
  assert.equal(c.shareNew, 0.5);
  const list = [{ form: "10-Q", filed: "2025-05-01" }, { form: "10-K", filed: "2025-02-20" }, { form: "10-K405", filed: "2024-02-22" }];
  assert.deepEqual(priorComparable({ form: "10-K", filed: "2026-02-19" }, list), list[1]);
  assert.deepEqual(priorComparable({ form: "10-K", filed: "2025-02-20" }, list), list[2], "a 10-K405 is a 10-K");
  assert.equal(priorComparable({ form: "10-Q", filed: "2025-08-01" }, list), null, "three months is not a year");
});

test("guidance: cut beats raised, a raised dividend is not guidance, reaffirmed and none", () => {
  assert.equal(guidanceClass("The Company raised its full-year revenue guidance to $5.0 billion.").cls, "RAISED");
  assert.equal(guidanceClass("We are raising our outlook for fiscal 2026. We are withdrawing our guidance for the second half.").cls, "CUT");
  assert.equal(guidanceClass("The Board increased the quarterly dividend by 10%.").cls, "NONE");
  assert.equal(guidanceClass("The Company reaffirmed its full-year outlook.").cls, "REAFFIRMED");
  assert.equal(guidanceClass("Revenue rose 12% to $40 million.").cls, "NONE");
  const accs = Array.from({ length: 50 }, (_, i) => `0000000001-24-${String(i).padStart(6, "0")}`);
  assert.deepEqual(drawSample(accs, 5), drawSample([...accs].reverse(), 5), "the draw depends on the set, not its order");
  assert.equal(new Set(drawSample(accs, 50)).size, 50);
});

// A synthetic companyfacts file: quarters of 2024 and 2025 (calendar year), as 10-Qs and 10-Ks file them.
function facts(): unknown {
  const q = (start: string, end: string, val: number, accn: string, filed: string, form = "10-Q") => ({ start, end, val, accn, filed, form });
  const i = (end: string, val: number, accn: string, filed: string, form = "10-Q") => ({ end, val, accn, filed, form });
  const yr = (y: number) => [`${y}-01-01`, `${y}-03-31`, `${y}-04-01`, `${y}-06-30`, `${y}-07-01`, `${y}-09-30`];
  const rev: unknown[] = [];
  const ni: unknown[] = [];
  const cfo: unknown[] = [];
  const eps: unknown[] = [];
  const assets: unknown[] = [];
  const shares: unknown[] = [];
  for (const y of [2023, 2024, 2025]) {
    const [s1, e1, s2, e2, s3, e3] = yr(y);
    const base = y === 2023 ? 100 : y === 2024 ? 110 : 130;
    const acc = (k: number) => `0000000001-${String(y).slice(2)}-00000${k}`;
    const fq = (k: number) => [`${y}-05-01`, `${y}-08-01`, `${y}-11-01`][k - 1];
    rev.push(q(s1, e1, base, acc(1), fq(1)), q(s2, e2, base, acc(2), fq(2)), q(s3, e3, base, acc(3), fq(3)), q(s1, `${y}-12-31`, base * 4, `0000000001-${String(y + 1).slice(2)}-000009`, `${y + 1}-02-20`, "10-K"));
    ni.push(q(s1, e1, 10, acc(1), fq(1)), q(s2, e2, 10, acc(2), fq(2)), q(s3, e3, 10, acc(3), fq(3)), q(s1, `${y}-12-31`, 40, `0000000001-${String(y + 1).slice(2)}-000009`, `${y + 1}-02-20`, "10-K"));
    // cash flow is filed year to date only
    cfo.push(q(s1, e1, 15, acc(1), fq(1)), q(s1, e2, 30, acc(2), fq(2)), q(s1, e3, 45, acc(3), fq(3)), q(s1, `${y}-12-31`, 60, `0000000001-${String(y + 1).slice(2)}-000009`, `${y + 1}-02-20`, "10-K"));
    const e = y === 2023 ? 0.5 : y === 2024 ? 0.6 : 0.9;
    eps.push(q(s1, e1, e, acc(1), fq(1)), q(s2, e2, e + 0.01, acc(2), fq(2)), q(s3, e3, e - 0.01, acc(3), fq(3)), q(`${y}-10-01`, `${y}-12-31`, e, `0000000001-${String(y + 1).slice(2)}-000009`, `${y + 1}-02-20`, "10-K"));
    assets.push(i(e1, 1000 + (y - 2023) * 100, acc(1), fq(1)), i(e2, 1000 + (y - 2023) * 100, acc(2), fq(2)), i(e3, 1000 + (y - 2023) * 100, acc(3), fq(3)), i(`${y}-12-31`, 1000 + (y - 2023) * 100, `0000000001-${String(y + 1).slice(2)}-000009`, `${y + 1}-02-20`, "10-K"));
    shares.push(i(`${y}-04-25`, 1_000_000 * (1 + (y - 2023) * 0.1), acc(1), fq(1)));
  }
  // a restatement: 2024 Q1 revenue re-filed as 105 by the 2025 Q1 10-Q
  rev.push(q("2024-01-01", "2024-03-31", 105, "0000000001-25-000001", "2025-05-01"));
  return { facts: { "us-gaap": { Revenues: { units: { USD: rev } }, NetIncomeLoss: { units: { USD: ni } }, NetCashProvidedByUsedInOperatingActivities: { units: { USD: cfo } }, EarningsPerShareDiluted: { units: { "USD/shares": eps } }, Assets: { units: { USD: assets } }, Bogus: { units: { USD: [] } } }, dei: { EntityCommonStockSharesOutstanding: { units: { shares } } } } };
}

test("XBRL: compaction keeps the wanted tags, first statement of each value", () => {
  const c = compactFacts(facts());
  assert.deepEqual(Object.keys(c).sort(), ["assets", "cfo", "eps", "ni", "revenue", "shares"]);
  assert.equal(c.revenue.Revenues.filter((p) => p[1] === "2024-03-31").length, 2, "the restated value is a second point");
  assert.equal(shiftMonths("2025-09-30", -12), "2024-09-30");
  assert.equal(shiftMonths("2025-03-31", -3), "2024-12-31");
});

test("XBRL measures are point in time: a restatement is seen only from its filing day", () => {
  const c = compactFacts(facts());
  // At the 2025 Q3 10-Q (filed 2025-11-01): trailing net income 40, trailing operating cash 60 (year to date differenced).
  const m = measuresAt(c, "2025-11-01", "2025-09-30");
  assert.equal(m.end, "2025-09-30");
  assert.ok(m.accruals != null && Math.abs(m.accruals - (40 - 60) / ((1200 + 1100) / 2)) < 1e-9, String(m.accruals));
  assert.ok(m.asset_growth != null && Math.abs(m.asset_growth - (1200 / 1100 - 1)) < 1e-9);
  assert.ok(m.share_chg_12m != null && Math.abs(m.share_chg_12m - Math.log(1.2 / 1.1)) < 1e-9);
  // Before the restatement was filed, 2024 Q1 revenue reads 110; after, 105.
  const before = measuresAt(c, "2025-04-30", "2024-12-31");
  const after = measuresAt(c, "2025-05-02", "2024-12-31");
  assert.equal(before.end, after.end);
  const rs = restatedFigures(c);
  assert.deepEqual(rs.map((r) => [r.name, r.end, r.first, r.later]), [["revenue", "2024-03-31", 110, 105]]);
  // Nothing filed by a day before the first filing: no measures.
  assert.equal(measuresAt(c, "2020-01-01").end, null);
});
