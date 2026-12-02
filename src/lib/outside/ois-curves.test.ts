import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildOisReads,
  entryBytes,
  excelDay,
  forwardAt,
  latestCurve,
  matchBoeDecision,
  meanForward,
  monthsBetween,
  mpcAfter,
  mpcInMonth,
  pricedAfter,
  readXlsxSheet,
  zipEntries,
  type Curve,
} from "./ois-curves.ts";
import type { OutsideQuestion } from "./types.ts";

const NOW = Date.UTC(2026, 11, 1, 21);

// ---- A tiny zip writer for the fixtures (stored or deflated entries).
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
async function deflate(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function makeZip(files: Array<[string, string | Uint8Array]>, compress: boolean): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const locals: number[] = [];
  const central: number[] = [];
  const le16 = (a: number[], v: number) => a.push(v & 0xff, (v >> 8) & 0xff);
  const le32 = (a: number[], v: number) => a.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
  for (const [name, content] of files) {
    const raw = typeof content === "string" ? enc.encode(content) : content;
    const data = compress ? await deflate(raw) : raw;
    const nameB = enc.encode(name);
    const offset = locals.length;
    le32(locals, 0x04034b50); le16(locals, 20); le16(locals, 0); le16(locals, compress ? 8 : 0); le16(locals, 0); le16(locals, 0);
    le32(locals, crc32(raw)); le32(locals, data.length); le32(locals, raw.length); le16(locals, nameB.length); le16(locals, 0);
    locals.push(...nameB, ...data);
    le32(central, 0x02014b50); le16(central, 20); le16(central, 20); le16(central, 0); le16(central, compress ? 8 : 0); le16(central, 0); le16(central, 0);
    le32(central, crc32(raw)); le32(central, data.length); le32(central, raw.length); le16(central, nameB.length); le16(central, 0); le16(central, 0);
    le16(central, 0); le16(central, 0); le32(central, 0); le32(central, offset);
    central.push(...nameB);
  }
  const end: number[] = [];
  le32(end, 0x06054b50); le16(end, 0); le16(end, 0); le16(end, files.length); le16(end, files.length);
  le32(end, central.length); le32(end, locals.length); le16(end, 0);
  return new Uint8Array([...locals, ...central, ...end]);
}

// ---- Fixture trimmed from "OIS daily data current month.xlsx" in the Bank of England's
// latest-yield-curve-data.zip (downloaded 2026-12-01): sheet "1. fwds, short end", columns A to M, rows 3-6 and 26.
const WORKBOOK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="info" sheetId="10" r:id="rId1"/><sheet name="1. fwds, short end" sheetId="9" r:id="rId2"/><sheet name="2. fwd curve" sheetId="2" r:id="rId3"/></sheets></workbook>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
const SST = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="23" uniqueCount="16"><si><t>Maturity</t></si><si><t>years:</t></si><si><t>Bank of England UK OIS curve data</t></si><si><t>For documentation and descriptions, see the statistics/yield curve area of the</t></si><si><t>Bank of England website at www.bankofengland.co.uk.</t></si><si><t xml:space="preserve">Every effort has been made to ensure this information is correct but we can not </t></si><si><t>in any way guarantee its accuracy and you use it entirely at your own risk.</t></si><si><t>As of 14 December 2021 we have extended the range of the OIS curve maturities (from 5 to 25 years).</t></si><si><t xml:space="preserve">For more details please see the FAQs section on the yield curve area of  the Bank </t></si><si><t>of England website at www.bankofengland.co.uk.</t></si><si><t>Sources: Bloomberg Finance L.P. and Bank calculations</t></si><si><t>months:</t></si><si><t xml:space="preserve">UK instantaneous OIS forward curve </t></si><si><t>UK OIS spot curve</t></si><si><t>UK OIS spot curve, short end</t></si><si><t>UK instantaneous OIS forward curve, short end</t></si></sst>`;
const SHEET2 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1" spans="1:61"><c r="B1" s="2" t="s"><v>15</v></c></row><row r="2" spans="1:61"><c r="A2" s="3" t="s"><v>0</v></c></row>` +
  `<row r="3" spans="1:61" x14ac:dyDescent="0.35"><c r="A3" s="3" t="s"><v>11</v></c><c r="B3" s="1"><f>B4/0.08333333</f><v>1.0000000400000015</v></c><c r="C3" s="1"><f>C4/0.08333333</f><v>2.0000000800000031</v></c><c r="D3" s="1"><f t="shared" ref="D3:BI3" si="0">D4/0.08333333</f><v>3.000000120000005</v></c><c r="E3" s="1"><f t="shared" si="0"/><v>4.0000001600000061</v></c><c r="F3" s="1"><f t="shared" si="0"/><v>5.0000002000000077</v></c><c r="G3" s="1"><f t="shared" si="0"/><v>6.0000002400000092</v></c><c r="H3" s="1"><f t="shared" si="0"/><v>7.0000002800000107</v></c><c r="I3" s="1"><f t="shared" si="0"/><v>8.0000003200000123</v></c><c r="J3" s="1"><f t="shared" si="0"/><v>9.0000003600000156</v></c><c r="K3" s="1"><f t="shared" si="0"/><v>10.000000400000017</v></c><c r="L3" s="1"><f t="shared" si="0"/><v>11.000000440000019</v></c><c r="M3" s="1"><f t="shared" si="0"/><v>12.00000048000002</v></c></row>` +
  `<row r="4" spans="1:61" x14ac:dyDescent="0.35"><c r="A4" s="3" t="s"><v>1</v></c><c r="B4" s="6"><f>1/12</f><v>8.3333333333333329E-2</v></c><c r="C4" s="6"><f>B4+(1/12)</f><v>0.16666666666666666</v></c><c r="D4" s="6"><v>0.25</v></c></row>` +
  `<row r="5" spans="1:61" x14ac:dyDescent="0.35"><c r="A5" s="4" t="e"><v>#VALUE!</v></c><c r="B5" s="12"/></row>` +
  `<row r="6" spans="1:61"><c r="A6" s="5"><v>46328</v></c><c r="B6" s="12"><v>3.9664770034996835</v></c><c r="C6" s="8"><v>4.0559755800755513</v></c><c r="D6" s="8"><v>4.156769914612938</v></c><c r="E6" s="8"><v>4.2624002846094191</v></c><c r="F6" s="8"><v>4.3615125136860531</v></c><c r="G6" s="8"><v>4.4482951462236011</v></c><c r="H6" s="8"><v>4.5225582891619593</v></c><c r="I6" s="8"><v>4.5834193559110403</v></c><c r="J6" s="8"><v>4.6329879396561831</v></c></row>` +
  `<row r="26" spans="1:61" x14ac:dyDescent="0.35"><c r="A26" s="5"><v>46356</v></c><c r="B26" s="12"><v>4.1595124976712432</v></c><c r="C26" s="8"><v>4.2598396336071636</v></c><c r="D26" s="8"><v>4.3689579315491791</v></c><c r="E26" s="8"><v>4.4750610036711977</v></c><c r="F26" s="8"><v>4.569070765994244</v></c><c r="G26" s="8"><v>4.6474025545639099</v></c><c r="H26" s="8"><v>4.7107365704375841</v></c><c r="I26" s="8"><v>4.7589446270018554</v></c><c r="J26" s="8"><v>4.7942259461715899</v></c><c r="K26" s="8"><v>4.8201612106092719</v></c><c r="L26" s="8"><v>4.8379342130303442</v></c><c r="M26" s="8"><v>4.8488138635191049</v></c></row>` +
  `<row r="78" spans="1:61"><c r="A78" s="5"/><c r="B78" s="12"/></row></sheetData></worksheet>`;

async function fixtureXlsx(): Promise<Uint8Array> {
  return makeZip([["xl/workbook.xml", WORKBOOK], ["xl/_rels/workbook.xml.rels", RELS], ["xl/sharedStrings.xml", SST], ["xl/worksheets/sheet2.xml", SHEET2]], true);
}

// Rules trimmed from Polymarket's "Bank of England Decision in March?" (gamma-api, 2026-12-01).
const MARCH_RULES =
  "This market will resolve according to the change in basis points in the Bank Rate resulting from the March 2027 meeting of the Bank of England’s Monetary Policy Committee, relative to the level it was prior to this meeting. The resolution source will be official information from the Bank of England, including the statement or release from its March 2027 Monetary Policy Committee meeting, scheduled for March 18, 2027, as listed on the official Bank of England calendar (https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates).";
const DEC_RULES = MARCH_RULES.replace(/March 2027/g, "December 2026").replace("March 18, 2027", "December 17, 2026");
const LABELS = ["50+ bps decrease", "25 bps decrease", "No Change", "25 bps increase", "50+ bps increase"];

const q = (title: string, rules: string, closesAt: string | null, outcomes = LABELS): OutsideQuestion => ({
  venue: "polymarket",
  title,
  category: "Economy",
  closesAt,
  rules,
  outcomes: outcomes.map((label) => ({ label, price: null })),
});

test("zip entries, stored and deflated, and the xlsx sheet", async () => {
  const xlsx = await fixtureXlsx();
  const outer = await makeZip([["OIS daily data current month.xlsx", xlsx], ["note.txt", "hello"]], false);
  const files = zipEntries(outer);
  assert.ok(files);
  assert.deepEqual([...files.keys()], ["OIS daily data current month.xlsx", "note.txt"]);
  const inner = await entryBytes(files.get("OIS daily data current month.xlsx")!);
  assert.ok(inner);
  const rows = await readXlsxSheet(inner, "1. fwds, short end");
  assert.ok(rows);
  assert.equal(rows.get(3)?.get("A"), "months:");
  assert.equal(rows.get(5)?.get("A"), "#VALUE!");
  assert.equal(await readXlsxSheet(inner, "no such sheet"), null);
  assert.equal(zipEntries(new TextEncoder().encode("not a zip at all, just text")), null);
});

test("the latest complete curve", async () => {
  const rows = (await readXlsxSheet(await fixtureXlsx(), "1. fwds, short end"))!;
  const curve = latestCurve(rows)!;
  assert.equal(excelDay(46356), "2026-11-30");
  assert.equal(excelDay(46328), "2026-11-02");
  assert.equal(curve.date, "2026-11-30");
  assert.equal(curve.points.length, 12);
  assert.equal(curve.points[0].months, 1);
  assert.ok(Math.abs(curve.points[0].rate - 4.1595) < 1e-3);
  // Row 6 (2 November) has only nine months in the trimmed fixture, so it is not complete: row 26 wins regardless.
});

const CURVE: Curve = {
  date: "2026-11-30",
  points: [4.1595, 4.2598, 4.369, 4.4751, 4.5691, 4.6474, 4.7107, 4.7589, 4.7942, 4.8202, 4.8379, 4.8488].map((rate, i) => ({ months: i + 1, rate })),
};

test("forward interpolation and averages", () => {
  assert.equal(forwardAt(CURVE, 0.3), 4.1595);
  assert.ok(Math.abs(forwardAt(CURVE, 1.5) - (4.1595 + 4.2598) / 2) < 1e-9);
  assert.equal(forwardAt(CURVE, 40), 4.8488);
  assert.ok(Math.abs(meanForward(CURVE, 1, 2) - (4.1595 + 4.2598) / 2) < 1e-6);
  assert.ok(Math.abs(monthsBetween("2026-11-30", "2026-12-30") - 30 / (365.25 / 12)) < 1e-9);
});

test("MPC calendar", () => {
  assert.equal(mpcInMonth(2026, 11), "2026-12-17");
  assert.equal(mpcInMonth(2027, 2), "2027-03-18");
  assert.equal(mpcInMonth(2027, 0), null);
  assert.equal(mpcAfter("2026-11-30"), "2026-12-17");
  assert.equal(mpcAfter("2026-12-17"), "2027-02-04");
  assert.equal(mpcAfter("2027-12-16"), null);
  const p = pricedAfter(CURVE, "2026-12-17")!;
  assert.equal(p.until, "2027-02-04");
  assert.ok(Math.abs(p.rate - 4.2021) < 0.002);
  assert.equal(pricedAfter(CURVE, "2026-11-05"), null);
});

test("matching: one Bank of England decision, strictly", () => {
  assert.deepEqual(matchBoeDecision(q("Bank of England Decision in March?", MARCH_RULES, "2027-03-18T23:59:00Z"), NOW), { decision: "2027-03-18", rulesDay: "2027-03-18" });
  assert.deepEqual(matchBoeDecision(q("Bank of England Decision in December?", DEC_RULES, "2026-12-17T23:59:00Z"), NOW), { decision: "2026-12-17", rulesDay: "2026-12-17" });
  // Must NOT match.
  assert.equal(matchBoeDecision(q("Fed Decision in December?", "The FOMC ... December 9, 2026 meeting", null), NOW), null);
  assert.equal(matchBoeDecision(q("Bank of England rate hike by March?", MARCH_RULES, null, ["Yes", "No"]), NOW), null);
  assert.equal(matchBoeDecision(q("How many Bank of England rate hikes in 2027?", MARCH_RULES, null, ["0", "1", "2"]), NOW), null);
  assert.equal(matchBoeDecision(q("Bank of Canada Decision in December?", "Bank of Canada December 9, 2026 announcement", null), NOW), null);
  assert.equal(matchBoeDecision(q("UK inflation in November?", "Office for National Statistics CPI", null), NOW), null);
  assert.equal(matchBoeDecision(q("Bank of England Decision in January?", "Bank of England January 2027 meeting", null), NOW), null);
});

test("next decision: a chance for each named outcome", () => {
  const question = q("Bank of England Decision in December?", DEC_RULES, "2026-12-17T23:59:00Z");
  const reads = buildOisReads({ question, meeting: { decision: "2026-12-17", rulesDay: "2026-12-17" }, curve: CURVE, sonia: { date: "2026-11-27", value: 3.9891 }, now: NOW });
  assert.equal(reads[0].chance, undefined);
  assert.match(reads[0].value, /about 4\.20%, 21 basis points above today's SONIA of 3\.99%/);
  const hike = reads.find((r) => r.chanceFor === "25 bps increase")!;
  const hold = reads.find((r) => r.chanceFor === "No Change")!;
  assert.ok(Math.abs(hike.chance! - 0.852) < 0.01);
  assert.ok(Math.abs(hike.chance! + hold.chance! - 1) < 1e-9);
  assert.match(hike.method!, /2026-12-17 decision to the next on 2027-02-04/);
  assert.ok(reads.every((r) => r.url.startsWith("https://www.bankofengland.co.uk/")));
  // A cut outcome is the other direction: the method cannot price it, so no read for it.
  assert.equal(reads.find((r) => r.chanceFor === "25 bps decrease"), undefined);
});

test("no chance for a later meeting, a stale curve, a rules/calendar clash, or the last day", () => {
  const march = q("Bank of England Decision in March?", MARCH_RULES, "2027-03-18T23:59:00Z");
  const later = buildOisReads({ question: march, meeting: { decision: "2027-03-18", rulesDay: "2027-03-18" }, curve: CURVE, sonia: { date: "2026-11-27", value: 3.9891 }, now: NOW });
  assert.equal(later.length, 1);
  assert.equal(later[0].chance, undefined);
  assert.match(later[0].detail, /not the next one/);
  const dec = q("Bank of England Decision in December?", DEC_RULES, "2026-12-17T23:59:00Z");
  const args = { question: dec, meeting: { decision: "2026-12-17", rulesDay: "2026-12-17" }, curve: CURVE, sonia: { date: "2026-11-27", value: 3.9891 } };
  assert.equal(buildOisReads({ ...args, now: Date.UTC(2026, 11, 9) }).filter((r) => r.chance !== undefined).length, 0);
  assert.equal(buildOisReads({ ...args, now: Date.UTC(2026, 11, 17, 6) }).filter((r) => r.chance !== undefined).length, 0);
  const clash = buildOisReads({ ...args, meeting: { decision: "2026-12-17", rulesDay: "2026-12-18" }, now: NOW });
  assert.equal(clash.filter((r) => r.chance !== undefined).length, 0);
  assert.match(clash[0].detail, /rules give/);
});

test("no chance when SONIA predates a decision already made, and nothing once the decision is announced", () => {
  const dec = q("Bank of England Decision in December?", DEC_RULES, "2026-12-17T23:59:00Z");
  const meeting = { decision: "2026-12-17", rulesDay: "2026-12-17" };
  // The curve of 6 November already holds the 5 November decision; SONIA of 4 November does not.
  const before = buildOisReads({ question: dec, meeting, curve: { ...CURVE, date: "2026-11-06" }, sonia: { date: "2026-11-04", value: 3.9891 }, now: Date.UTC(2026, 10, 7, 9) });
  assert.equal(before.filter((r) => r.chance !== undefined).length, 0);
  assert.match(before[0].detail, /count that decision again/);
  // SONIA from the day after the decision is fine.
  const after = buildOisReads({ question: dec, meeting, curve: { ...CURVE, date: "2026-11-06" }, sonia: { date: "2026-11-06", value: 3.9891 }, now: Date.UTC(2026, 10, 7, 9) });
  assert.ok(after.some((r) => r.chance !== undefined));
  // Decision day after noon UK time: the decision is known, so the reader says nothing.
  assert.deepEqual(buildOisReads({ question: dec, meeting, curve: { ...CURVE, date: "2026-12-16" }, sonia: { date: "2026-12-16", value: 3.9891 }, now: Date.UTC(2026, 11, 17, 12) }), []);
});

test("yes/no titles take the chance from the title", () => {
  const question = q("Will the Bank of England hike rates in December?", DEC_RULES, "2026-12-17T23:59:00Z", ["Yes", "No"]);
  const reads = buildOisReads({ question, meeting: { decision: "2026-12-17", rulesDay: "2026-12-17" }, curve: CURVE, sonia: { date: "2026-11-27", value: 3.9891 }, now: NOW });
  const yes = reads.find((r) => r.chanceFor === "Yes")!;
  assert.ok(yes.chance! > 0.8);
  assert.equal(reads.find((r) => r.chanceFor === "No"), undefined);
});
