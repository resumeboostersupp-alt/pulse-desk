// fund1: the rules of 2026-12-30-fund1-what-funds-hold on small made-up cases, one a rule. The larger made-up market with the
// second program is in scripts/fund1-suite.test.mjs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clean, findTwice, giveRoles, isOdd, references, unitFrom } from "./clean.ts";
import { BARS, KINDS, KIND_VERSION, PASSED, judgeKinds, kindOf, sameTwice, shownKind, type Features, type Kind, type Label } from "./kinds.ts";
import { commonest, isFit, onBasis, see, settle, tidy, type Basis, type SeenTwo } from "./basis.ts";
import { fundPage, listsOf, movesOf as movesOn, restsOnOne, stockLines, stockPage, turnover, type Line, type Quarter } from "./moves.ts";
import { classLetter, matchAll, nameLot, paperKind, plainName, type Listed } from "./names.ts";
import { packHeld, unpackHeld, type Held } from "./pack.ts";
import { FIRST_QUARTER, addQuarters, isOpen, lastFilingDay, openQuarters, setOf, setUrl } from "./quarters.ts";
import { SetReader, amount, checkDigit, dayOf, fullNumber, readerOf, type Report } from "./tables.ts";
import { beginning, directoryOf, eachLine, packedOf, piecesFor } from "./zip.ts";

const NOW = Date.parse("2026-12-31T22:40:00Z");

test("quarters: nothing that touches 2023 or 2024, by its end or its last filing day; each with the set that holds it", () => {
  for (const q of ["2022-12-31", "2023-03-31", "2023-12-31", "2024-06-30", "2024-12-31", "2013-03-31", "2026-08-31"]) assert.equal(isOpen(q), false, q);
  for (const q of [FIRST_QUARTER, "2022-09-30", "2025-03-31", "2026-09-30"]) assert.equal(isOpen(q), true, q);
  const l = openQuarters(NOW); assert.equal(l[0], "2026-09-30"); assert.equal(l.length, 45); assert.equal(l.filter((q) => q < "2023").length, 38); assert.equal(l.filter((q, i) => l[i + 1] === addQuarters(q, -1)).length, 43, "pairs");
  assert.equal(openQuarters(Date.parse("2026-12-10T00:00:00Z"))[0], "2026-06-30", "not before the set can be out"); assert.equal(openQuarters(Date.parse("2027-04-30T00:00:00Z"))[0], "2026-12-31");
  assert.equal(lastFilingDay("2026-09-30"), "2026-11-14"); assert.equal(addQuarters("2026-03-31", -1), "2025-12-31"); assert.equal(addQuarters("2025-12-31", 2), "2026-06-30");
  assert.deepEqual(setOf("2026-09-30"), { name: "01sep2026-30nov2026", from: "2026-09-01", to: "2026-11-30" }); assert.equal(setOf("2025-12-31").name, "01dec2025-28feb2026"); assert.equal(setOf("2027-12-31").name, "01dec2027-29feb2028"); assert.equal(setOf("2025-03-31").name, "01mar2025-31may2025");
  assert.deepEqual(setOf("2022-09-30"), { name: "2022q4", from: "2022-10-01", to: "2022-12-31" }); assert.equal(setOf("2013-06-30").name, "2013q3"); assert.equal(setOf("2021-12-31").name, "2022q1");
  assert.match(setUrl("2022q4"), /^https:\/\/www\.sec\.gov\/files\/structureddata\/data\/form-13f-data-sets\/2022q4_form13f\.zip$/);
  // the folders as the SEC's page named them on 2026-12-31
  for (const [n, f] of [["01mar2026-31may2026", "structureddata"], ["01jun2026-31aug2026", "datastandardsinnovation"], ["01sep2026-30nov2026", "datastandardsinnovation"], ["01dec2026-28feb2027", "datastandardsinnovation"]]) assert.ok(setUrl(n).includes(`/files/${f}/`), n);
});

test("the archive: read by pieces, its checksum kept, and nothing when it is not whole", async () => {
  const { zipOf } = (await import(new URL("../../../scripts/fund1-made.mjs", import.meta.url).href)) as { zipOf: (files: Record<string, string>) => Buffer }, text = Array.from({ length: 4000 }, (_, i) => `row ${i}\t${(i * 7919) % 10007}`).join("\r\n");
  const zip: Buffer = zipOf({ "x/A.tsv": "a\nb\n", "x/SKIP.tsv": "no".repeat(5000), "x/B.tsv": text, "x/C.tsv": "é\tü" }), dir = directoryOf(zip.subarray(-300), zip.length)!;
  assert.deepEqual(dir.entries.map((e) => e.name), ["x/A.tsv", "x/SKIP.tsv", "x/B.tsv", "x/C.tsv"]); assert.equal(directoryOf(zip.subarray(-60), zip.length), null, "an index cut short is none");
  const p = piecesFor(dir, ["x/A.tsv", "x/B.tsv", "x/C.tsv"], 1000); assert.ok(p.every((x) => x.to - x.from < 1000)); assert.ok(p.length > 3); const skip = dir.entries[1]; assert.ok(!p.some((x) => x.from <= skip.at + 40 && x.to >= skip.at + 40), "what is not needed is not asked for");
  const have = p.map((x) => ({ from: x.from, bytes: new Uint8Array(zip.subarray(x.from, x.to + 1)) })).reverse(), b = dir.entries[2], lines: string[] = [], packed = packedOf(b, have)!;
  assert.equal(await eachLine(b, packed, (l) => lines.push(l)), 4000); assert.equal(lines.join("\r\n"), text);
  const c: string[] = []; await eachLine(dir.entries[3], packedOf(dir.entries[3], have)!, (l) => c.push(l)); assert.deepEqual(c, ["é\tü"]);
  assert.equal(packedOf(b, have.filter((h) => h.from !== p[2].from)), null); await assert.rejects(eachLine({ ...b, crc: b.crc ^ 1 }, packed, () => {}), /not whole/);
  assert.ok(text.replace(/\r/g, "").startsWith(beginning(zip.subarray(b.at, b.at + 900))!.replace(/\r/g, "").slice(0, -20))); assert.equal(beginning(Buffer.from("<html>no such file, sorry for that</html>")), null);
});

test("rows, dates, amounts and stock numbers: a missing one is null, never zero", () => {
  const r = readerOf("submission", "\uFEFFACCESSION_NUMBER\tFILING_DATE\tCIK\tSUBMISSIONTYPE\tPERIODOFREPORT"); assert.deepEqual(r.missing, []); assert.equal(r.row("a\tb"), null); assert.equal(r.bad(), 1); assert.equal(r.row("a\tb\t c \td\te")?.CIK, "c"); assert.deepEqual(readerOf("lines", "CUSIP\tVALUE").missing.length, 7);
  assert.equal(dayOf("14-NOV-2026"), "2026-11-14"); assert.equal(dayOf("2026-11-14"), "2026-11-14"); assert.equal(dayOf("11/14/2026"), null); assert.equal(dayOf(""), null);
  assert.equal(amount("1,234"), 1234); assert.equal(amount(""), null); assert.equal(amount("n/a"), null); assert.equal(amount("0"), 0); assert.equal(amount("-5"), null); assert.equal(amount(undefined), null);
  const eight = "ZZ000123", nine = eight + checkDigit(eight); assert.equal(fullNumber(nine), nine); assert.equal(fullNumber(eight), nine, "a missing check digit is worked out"); assert.equal(fullNumber(nine.slice(0, 8) + ((Number(nine[8]) + 1) % 10)), null, "a wrong one is not guessed"); assert.equal(fullNumber("000000000"), null); assert.equal(fullNumber(""), null);
  const zero = "00012345", z = zero + checkDigit(zero); assert.equal(fullNumber(z.replace(/^0+/, "")), z, "lost zeros come back");
});

const Q = "2026-09-30";
let n = 0;
/** A report with shares by stock letter: [shares, value] or shares at $50. */
const rep = (cik: string, held: Record<string, number | [number, number]>, more: Partial<Report> = {}): Report => ({ acc: `a${String(++n).padStart(4, "0")}`, cik, quarter: Q, filed: "2026-11-01", form: "13F-HR", amend: "", name: "", state: "", type: "", fileNo: "", others: [], statedLines: null, statedValue: null, secret: false, role: "again", pos: new Map(Object.entries(held).map(([k, v]) => { const [sh, val] = Array.isArray(v) ? v : [v, v * 50]; return [`${k}0`, { k, pc: 0 as const, sh, val, how: 1 }]; })), lines: 0, prn: 0, unread: 0, ...more });
const many = (count: number, f: (i: number) => number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`S${i}`, f(i)]));

test("which report counts: the first by day, then by number; corrections, second reports and notices stand beside it", () => {
  const a = rep("1", { A: 1 }, { filed: "2026-11-10" }), b = rep("1", { A: 2 }, { filed: "2026-11-02" }), c = rep("1", { A: 3 }, { filed: "2026-10-20", form: "13F-HR/A", amend: "RESTATEMENT" }), d = rep("2", { A: 1 }, { form: "13F-HR/A", amend: "NEW HOLDINGS" }), e = rep("3", {}, { form: "13F-NT" }), r = giveRoles([a, b, c, d, e]);
  assert.deepEqual([a, b, c, d, e].map((x) => x.role), ["again", "first", "corrected", "added", "notice"]); assert.equal(r.onlyCorrected, 1);
});

test("the set reader keeps one open quarter, adds up lines, keeps bonds and options apart", () => {
  assert.throws(() => new SetReader("2024-06-30"), /not an open quarter/);
  const s = new SetReader(Q), num = `ZZ000001${checkDigit("ZZ000001")}`, line = (o: object) => s.line({ ACCESSION_NUMBER: "x", NAMEOFISSUER: "Made Up", TITLEOFCLASS: "COM", CUSIP: num, VALUE: "100", SSHPRNAMT: "10", SSHPRNAMTTYPE: "SH", PUTCALL: "", INVESTMENTDISCRETION: "SOLE", ...o });
  s.submission({ ACCESSION_NUMBER: "x", FILING_DATE: "02-NOV-2026", SUBMISSIONTYPE: "13F-HR", CIK: "0000000042", PERIODOFREPORT: "30-SEP-2026" }); s.submission({ ACCESSION_NUMBER: "y", FILING_DATE: "02-NOV-2026", SUBMISSIONTYPE: "13F-HR", CIK: "43", PERIODOFREPORT: "30-JUN-2024" }); s.submission({ ACCESSION_NUMBER: "z", FILING_DATE: "", SUBMISSIONTYPE: "13F-HR", CIK: "43", PERIODOFREPORT: "30-SEP-2026" });
  line({}); line({ SSHPRNAMT: "5", VALUE: "50", INVESTMENTDISCRETION: "DFND" }); line({ PUTCALL: "Put" }); line({ SSHPRNAMTTYPE: "PRN" }); line({ CUSIP: "?" }); line({ VALUE: "" }); line({ ACCESSION_NUMBER: "y" });
  const r = s.reports.get("x")!; assert.equal(r.cik, "42"); assert.equal(r.lines, 6); assert.equal(r.prn, 1); assert.equal(r.unread, 2); assert.deepEqual(r.pos.get(`${num}0`), { k: num, pc: 0, sh: 15, val: 150, how: 3, parts: [10, 5] }); assert.equal(r.pos.get(`${num}1`)?.sh, 10); assert.equal(s.reports.size, 1); assert.deepEqual(s.otherQuarters, { "2024-06-30": 1 }); assert.equal(s.badDates, 1); assert.equal(s.strayLines, 1);
});

test("units: thousands before January 2023, dollars after, the wrong ones mended, the unclear ones left without money", () => {
  const price: Record<string, number> = { A: 10, B: 20, C: 30, D: 40, E: 50, F: 60 }, at = (unit: number, sh = 1000) => Object.fromEntries(Object.entries(price).map(([k, p]) => [k, [sh, (sh * p) / unit] as [number, number]]));
  const run = (filed: string, usual: number, odd: number) => { const l = ["1", "2", "3", "4"].map((c) => rep(c, at(usual), { filed })), x = rep("9", at(odd), { filed }); return { c: clean(new Map([...l, x].map((r) => [r.acc, r]))), x }; };
  let r = run("2026-11-01", 1, 1000); assert.deepEqual(r.c.units.get(r.x.acc), { factor: 1000, why: "thousands though stated in dollars" }); assert.equal(r.c.refs.get("A"), 10);
  r = run("2022-11-01", 1000, 1); assert.deepEqual(r.c.units.get(r.x.acc), { factor: 1, why: "dollars though stated in thousands" }); assert.equal(r.c.refs.get("C"), 30);
  r = run("2022-11-01", 1000, 1000); assert.equal(r.c.units.get(r.x.acc)?.why, "as stated"); r = run("2026-11-01", 1, 30); assert.deepEqual(r.c.units.get(r.x.acc), { factor: null, why: "unit not clear" }); assert.equal(r.c.refs.get("A"), 10);
  assert.equal(unitFrom("2023-01-02", null, 0).factor, 1000); assert.equal(unitFrom("2023-01-03", null, 0).factor, 1); assert.equal(unitFrom("2026-11-01", 0.001, 4).why, "not checked"); assert.equal(references([rep("1", { A: 1 }), rep("2", { A: 1 })], () => 1).size, 0, "two managers make no reference");
  assert.equal(isOdd({ sh: 1, val: 51 }, 1, 10), true); assert.equal(isOdd({ sh: 1, val: 50 }, 1, 10), false); assert.equal(isOdd({ sh: 1, val: 1.9 }, 1, 10), true); assert.equal(isOdd({ sh: 1, val: 51 }, 1, undefined), false, "unknown is not odd"); assert.equal(isOdd({ sh: 1, val: 51 }, null, 10), false);
});

test("shares told twice: a named child, a line of a parent, a list nobody names; not by few or round numbers", () => {
  const go = (...l: Report[]) => { giveRoles(l); return findTwice(l); }, own = many(30, (i) => 1000 + 37 * i);
  let a = rep("10", own, { others: [{ cik: "11", fileNo: "", name: "" }] }), b = rep("11", { S0: 1000, S1: 1037, S2: 1074, S3: 1111, X: 5 }); assert.deepEqual([...go(a, b)], [[b.acc, { of: a.acc, how: "named" }]]);
  b = rep("11", { S0: 1000, S1: 1037, S2: 1074, X: 5, Y: 6 }); assert.equal(go(a, b).size, 0, "3 of 5 are too few"); b = rep("11", { S0: 1000, S1: 1037 }); assert.equal(go(a, b).size, 0, "two stocks are too few");
  a = rep("10", { ...own, S0: 5000 }, { others: [{ cik: "", fileNo: "028-7", name: "" }] }); a.pos.get("S00")!.parts = [1000, 4000]; b = rep("11", { S0: 1000, S1: 1037, S2: 1074 }, { fileNo: "028-7" }); assert.equal(go(a, b).size, 1, "by file number, one line of the parent's sum");
  a = rep("10", own); b = rep("11", many(20, (i) => 1000 + 37 * i)); assert.deepEqual([...go(a, b)], [[b.acc, { of: a.acc, how: "same list" }]]); b = rep("11", many(19, (i) => 1000 + 37 * i)); assert.equal(go(a, b).size, 0, "19 stocks are too few");
  b = rep("11", many(22, (i) => (i < 19 ? 1000 + 37 * i : 5))); assert.equal(go(a, b).size, 0, "19 of 22 is under 90 in 100"); b = rep("11", own, { filed: "2026-10-30" }); assert.deepEqual([...go(a, b)], [[a.acc, { of: b.acc, how: "same list" }]], "equal: the later one is the double");
  const x = rep("10", own, { others: [{ cik: "11", fileNo: "", name: "" }] }), y = rep("11", own, { others: [{ cik: "10", fileNo: "", name: "" }] }); assert.equal(go(x, y).size, 1, "two that name each other: one stays");
});

const q = (funds: Record<string, Record<number, number | Line>>, ref: Record<number, number>): Quarter => ({ funds: new Map(Object.entries(funds).map(([f, l]) => [f, new Map(Object.entries(l).map(([s, v]) => [Number(s), typeof v === "number" ? { sh: v, val: v * (ref[Number(s)] ?? 1) } : v]))])), ref: new Map(Object.entries(ref).map(([s, p]) => [Number(s), p])) });
/** The second program seeing what the first sees, unless said otherwise. */
const alike = (a: Quarter, b: Quarter): SeenTwo => { const x = see(a, b); return { split: Object.fromEntries(x.split), link: Object.fromEntries([...x.link].map(([s, l]) => [s, [l.to, l.f]])) }; };
const basisOf = (a: Quarter, b: Quarter, stored: Map<number, number> = new Map(), two: SeenTwo = alike(a, b)): Basis => settle(see(a, b), two, stored, a, b);
const movesOf = (a: Quarter, b: Quarter, x: Basis) => movesOn(onBasis(a, x, "before"), onBasis(b, x, "now"), x);
const said = (a: Quarter, b: Quarter, stored?: Map<number, number>) => Object.fromEntries(movesOf(a, b, basisOf(a, b, stored)).map((m) => [`${m.fund}:${m.s}`, m.told]));

test("bought, sold, new, closed; the reporting line; no report at one end; a far-off line", () => {
  const ref = { 1: 10, 2: 10, 3: 10, 4: 10, 5: 100, 6: 10 }, a = q({ f: { 1: 100, 2: 100, 3: 50_000, 4: 9_000 }, gone: { 1: 5 }, o: { 1: { sh: 100, val: 100_000, odd: true } } }, ref), b = q({ f: { 1: 150, 2: 60, 5: 3_000, 6: 9_000 }, fresh: { 1: 50_000 }, o: { 1: 500 } }, ref);
  assert.deepEqual(said(a, b), { "f:1": "bought", "f:2": "sold", "f:3": "closed", "f:4": "not told", "f:5": "new", "f:6": "not told", "o:1": "not told" });
  const m = movesOf(a, b, basisOf(a, b)); assert.equal(m.find((x) => x.s === 1 && x.fund === "f")?.money, 500); assert.equal(m.find((x) => x.s === 3)?.money, -500_000);
  const l = stockLines(b, m); assert.equal(l.get(1)?.holders, 2 + 1); assert.equal(l.get(1)?.buyers, 1); assert.equal(l.get(3)?.closed, 1); assert.equal(l.get(3)?.holders, 0);
  const none = q({ f: { 9: 10_000 } }, {}), nb = q({ f: { 9: 20_000 } }, {}), x = movesOf(none, nb, basisOf(none, nb)); assert.equal(x[0].money, null, "no reference, no money"); assert.deepEqual(listsOf(stockLines(nb, x)).mostBought, []); assert.equal(stockLines(nb, x).get(9)?.value, null);
});

test("splits: from the store, from the filings, both, and against each other; a stock under a new number is neither closed nor new", () => {
  const f = (s: number, sh: (i: number) => number) => Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}`, { [s]: sh(i), 99: 100 }])), base = (i: number) => 20_000 + 100 * i;
  const a = q(f(1, base), { 1: 100, 99: 1 }), b = q(f(1, (i) => (i < 5 ? 4 * base(i) : 4 * base(i) + 1000 * i)), { 1: 26, 99: 1 }), t = said(a, b);
  assert.equal(basisOf(a, b).factor.get(1), 4); assert.equal(t["f0:1"], "same"); assert.equal(t["f7:1"], "bought");
  const stood = basisOf(a, q(f(1, (i) => 4 * base(i)), { 1: 100, 99: 1 })); assert.deepEqual([stood.factor.size, [...stood.unclear]], [0, [1]], "four times the shares and the price stood: not settled, nothing told"); assert.equal(basisOf(a, b, new Map([[1, 4]])).factor.get(1), 4);
  const c = basisOf(a, b, new Map([[1, 2]])); assert.ok(c.unclear.has(1)); assert.ok(!Object.keys(said(a, b, new Map([[1, 2]]))).some((k) => k.endsWith(":1")), "left out when the two do not agree");
  const few = q({ f: { 1: 20_000 } }, { 1: 100 }), fb = q({ f: { 1: 40_000 } }, { 1: 50 }); assert.equal(said(few, fb)["f:1"], "bought", "one holder is no split"); assert.equal(said(few, fb, new Map([[1, 2]]))["f:1"], "same");
  const r = q(f(2, base), { 2: 100, 99: 1 }), rt = said(a, r); assert.deepEqual(basisOf(a, r).renamed.get(1), { to: 2, f: 1 }); assert.equal(rt["f3:2"], "same"); assert.ok(!Object.values(rt).includes("closed")); assert.ok(!Object.values(rt).includes("new"));
  assert.equal(basisOf(a, q(f(2, (i) => base(i) * (1.37 + i / 7)), { 2: 100, 99: 1 })).renamed.size, 0, "another stock bought with the money is not the same stock");
});

test("what the lists of 1 January 2027 got wrong: a split and a new number that few hold unchanged, wrong share counts, one seller", () => {
  // 100 managers, 12 of them unchanged, the others trading around the split; the price fell to a quarter
  const crowd = (s: number, sh: (i: number) => number, more: Record<number, number> = {}) => Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`f${i}`, { [s]: sh(i), 99: 100, ...more }])), base = (i: number) => 20_000 + 137 * i, trade = (i: number) => (i < 12 ? 1 : 0.8 + 0.4 * ((i * 37) % 100) / 100);
  const a = q(crowd(1, base), { 1: 400, 99: 1 }), b = q(crowd(1, (i) => Math.round(4 * base(i) * trade(i))), { 1: 103, 99: 1 }); assert.equal(basisOf(a, b).factor.get(1), 4); assert.equal(said(a, b)["f3:1"], "same");
  const l = stockLines(b, movesOf(a, b, basisOf(a, b))).get(1)!; assert.ok(Math.abs(l.bought - l.sold) < 0.05 * 103 * l.shares, "four times the shares is no purchase");
  const alone = basisOf(a, b, new Map(), { split: {}, link: {} }); assert.equal(alone.factor.size, 0); assert.ok(alone.unclear.has(1), "one program alone settles nothing"); assert.ok(basisOf(a, b, new Map(), { split: { 1: 2 }, link: {} }).unclear.has(1));
  // the same stock under a new number, nearly everybody trading a little
  const to = q(crowd(2, (i) => Math.round(base(i) * trade(i))), { 2: 110, 99: 1 }), from = q(crowd(1, base), { 1: 100, 99: 1 }); assert.deepEqual(basisOf(from, to).renamed.get(1), { to: 2, f: 1 }); assert.equal(said(from, to)["f3:2"], "same"); assert.ok(!/new|closed/.test(Object.values(said(from, to)).join()));
  const apart = basisOf(from, to, new Map(), { split: {}, link: { 1: [3, 1] } }); assert.deepEqual([...apart.unclear].sort(), [1, 2, 3]); assert.equal(apart.renamed.size, 0);
  // taken over for shares by a stock many already held: what they had and what they got are added up
  const own = (i: number) => (i % 2 ? 5_000 : 0), x = { funds: new Map([...from.funds].map(([k, m], i) => [k, own(i) ? new Map([...m, [2, { sh: own(i), val: own(i) * 40 }]]) : m])), ref: new Map([...from.ref, [2, 40]]) }, y = q(crowd(2, (i) => Math.floor(base(i) * 2.5) + own(i)), { 2: 41, 99: 1 }), got = basisOf(x, y); assert.deepEqual(got.renamed.get(1), { to: 2, f: 2.5 }); assert.deepEqual([...new Set(movesOf(x, y, got).filter((m) => m.s === 2).map((m) => m.told))], ["same"]);
  // a new number that only 20 of 100 use yet counts as the old one; a fund many left for another at another price does not
  const some = (i: number) => i < 20, old = q(crowd(1, base), { 1: 50, 99: 1 }), mix = (price: number): Quarter => ({ funds: new Map(Array.from({ length: 100 }, (_, i) => [`f${i}`, new Map([[some(i) ? 2 : 1, { sh: base(i) + (i % 2 ? 0 : 300), val: base(i) * 50 }], [99, { sh: 100, val: 100 }]])])), ref: new Map([[1, 50], [2, price], [99, 1]]) });
  assert.deepEqual(basisOf(old, mix(50)).renamed.get(2), { to: 1, f: 1 }); assert.equal(said(old, mix(50))["f3:1"], "same"); assert.ok(!/new|closed/.test(Object.values(said(old, mix(50))).join())); assert.equal(basisOf(old, mix(60)).renamed.size, 0); assert.equal(said(old, mix(60))["f3:2"], "new");
  // reports that cannot be right, and a row that one manager makes
  assert.equal(isFit(false, [{}]), false); assert.equal(isFit(true, Array.from({ length: 20 }, (_, i) => ({ odd: i < 2 }))), true); assert.equal(isFit(true, Array.from({ length: 20 }, (_, i) => ({ odd: i < 3 }))), false);
  const line = { bought: 100, sold: 900, mostBought: 90, mostSold: 399 } as never as Parameters<typeof restsOnOne>[0]; assert.equal(restsOnOne(line), false); assert.equal(restsOnOne({ ...line, mostSold: 400 }), true); assert.equal(restsOnOne({ ...line, bought: 900 }), false, "nothing net is in no money list");
  assert.deepEqual(commonest([1, 2, 2.001, 2.002, 5]), { f: 2.001, n: 3, middle: 2.001 }); assert.equal(tidy(1.4998), 1.5); assert.equal(tidy(1 / 30.001), 1 / 30); assert.equal(tidy(2.0547), 2.0547);
});

test("lists, a manager's page, a stock's page, turnover", () => {
  const ref = { 1: 10, 2: 10, 3: 10 }, a = q({ f: { 1: 50_000, 2: 50_000 }, g: { 1: 50_000, 3: 50_000 } }, ref), b = q({ f: { 1: 90_000, 3: 30_000 }, g: { 1: 50_000, 3: 10_000 } }, ref), m = movesOf(a, b, basisOf(a, b)), lines = stockLines(b, m), l = listsOf(lines);
  assert.deepEqual(l, { mostBought: [], mostSold: [], newPositions: [3], closedPositions: [2], widelyHeld: [1, 3], biggestBets: [1, 3] });
  const p = fundPage("f", b, m); assert.deepEqual(p.rows.map((r) => [r.s, r.told, r.part]), [[1, "bought", 0.75], [3, "new", 0.25]]); assert.deepEqual(p.closed, [{ s: 2, before: 50_000, money: -500_000 }]); assert.equal(fundPage("f", b, null).rows[0].told, null, "without an earlier quarter nothing is said of a change");
  assert.deepEqual(stockPage(3, b, m).holders.map((h) => [h.fund, h.told]), [["f", "new"], ["g", "sold"]]); assert.deepEqual(stockPage(2, b, m), { holders: [], closed: ["f"] });
  assert.ok(Math.abs(turnover("f", a, b, m)! - 500_000 / 1_100_000) < 1e-12); assert.equal(turnover("nobody", a, b, m), null);
});

test("positions packed small come back the same, money in steps of a thousand, unknown stays unknown", () => {
  const l: Held[] = [{ s: 70_000, pc: 0, sh: 12_345_678_901, val: 9_876_543_000, how: 7, odd: true }, { s: 3, pc: 2, sh: 1, val: null, how: 0, odd: false }, { s: 3, pc: 0, sh: 500, val: 0, how: 1, odd: false }, { s: 3, pc: 1, sh: 128, val: 128_000, how: 2, odd: false }];
  assert.deepEqual(unpackHeld(packHeld(l)), [l[2], l[3], l[1], l[0]]); assert.deepEqual(unpackHeld(packHeld([])), []); assert.equal(unpackHeld(packHeld([{ ...l[2], val: 1499 }]))[0].val, 1000);
});

test("tickers: the open identifier, then name and class, a price that must agree; two that fit are none", () => {
  assert.equal(plainName("MADE UP HLDGS INC DEL"), plainName("Made Up Holdings, Inc. - Class A Common Stock")); assert.equal(plainName("MAIN STREET CAPITAL CORP"), "MAIN STREET CAPITAL"); assert.equal(plainName("COMMONWEALTH TECHS CORP"), "COMMONWEALTH TECHNOLOGY"); assert.notEqual(plainName("Alpha Bio Inc"), plainName("Alpha Brands Inc"));
  assert.equal(classLetter("CL A"), "A"); assert.equal(classLetter("COM"), ""); assert.equal(paperKind("X", "NOTE 1.5%"), "other"); assert.equal(paperKind("ISHARES TR", "CORE S&P"), "fund"); assert.equal(paperKind("X", "SPONSORED ADS"), "adr"); assert.equal(paperKind("X", "COM"), "stock");
  const l = (id: string, name: string, more: Partial<Listed> = {}): Listed => ({ id, symbol: id, name, kind: "s", figi: null, close: null, ...more }), listed = [l("AAA", "Alpha Corp Class A Common Stock", { close: 50 }), l("AAB", "Alpha Corp Class B Common Stock"), l("BET", "Beta Inc - Common Stock", { close: 10 }), l("GAM", "Gamma Ltd", { figi: "BBG000000001" }), l("DEL", "Delta Inc"), l("DLT", "Delta Corp"), l("EPS", "Epsilon Inc")];
  const h = (s: number, name: string, cls = "COM", ref: number | null = null, figi: string | null = null) => ({ s, name, cls, ref, figi }), r = matchAll([h(1, "ALPHA CORP", "CL A", 51), h(2, "ALPHA CORP", "CL B"), h(3, "BETA INC", "COM", 12), h(4, "OLD NAME", "COM", null, "BBG000000001"), h(5, "DELTA INC"), h(6, "ZETA INC"), h(7, "ALPHA CORP", "NOTE 2%"), h(8, "EPSILON INC"), h(9, "EPSILON CORP")], listed);
  assert.deepEqual(r.matched.map((m) => [m.s, m.symbol, m.how]), [[1, "AAA", "name and price"], [2, "AAB", "name"], [4, "GAM", "identifier"]]);
  assert.deepEqual(r.not.map((m) => [m.s, m.why]), [[3, "the price does not agree"], [5, "several listings of that name"], [6, "no such name"], [7, "not a stock or fund"], [8, "several listings of that name"], [9, "several listings of that name"]]);
  const lot = nameLot(Array.from({ length: 500 }, (_, s) => ({ s, id: "x", symbol: "x", how: "name" as const }))); assert.equal(lot.length, 200); assert.equal(new Set(lot.map((m) => m.s)).size, 200);
});

test("what sort of paper a line is: a unit may be a fund's or a partnership's share; notes, warrants, dated units and preferred shares are not the stock", () => {
  const is = { fund: [["STATE STR SPDR S&P 500 ETF T", "TR UNIT"], ["INVESCO QQQ TR", "UNIT SER 1"], ["CAPITAL GROUP GROWTH ETF", "SHS CREATION UNI"], ["CAPITAL GROUP DIVIDEND VALUE", "SHS CREATION UNI"], ["VANGUARD BD INDEX FDS", "INTERMED TERM BOND"], ["ISHARES TR", "PFD AND INCM SEC"], ["SPDR SERIES TRUST", "BBG CONV SEC ETF"], ["SCHWAB STRATEGIC TR", "US DIVIDEND EQ"], ["J P MORGAN EXCHANGE TRADED F", "EQUITY PREMIUM"], ["T ROWE PRICE EXCHANGE-TRADED", "CAP APPRECIATION"], ["WISDOMTREE TR", "FLOATNG RAT TREA"], ["INNOVATOR ETFS TRUST", "US EQTY BUFR"], ["DFA INVT DIMENSIONS GROUP IN", "US CORE EQT 2"], ["UNITED STS OIL FD LP", "UNITS"], ["EA SERIES TRUST", "MADE UP"], ["GRAYSCALE BITCOIN MINI TR ET", "SHS NEW"]],
    stock: [["MPLX LP", "COM UNIT REP LTD"], ["BROOKFIELD INFRASTRUCTURE PA", "LP INT UNIT"], ["ICAHN ENTERPRISES LP", "DEPOSITARY UNIT"], ["WISDOMTREE INC", "COM"], ["NORTHERN TR CORP", "COM"], ["VORNADO RLTY TR", "SH BEN INT"], ["INTERCONTINENTAL EXCHANGE IN", "COM"], ["MADE UP CAPITAL GROUP INC", "COM CL A"], ["BED BATH & BEYOND INC", "COM"]],
    adr: [["ITAU UNIBANCO HLDG S A", "SPON ADR REP PFD"], ["BANCO SANTANDER BRASIL S A", "ADS REP 1 UNIT"], ["FOMENTO ECONOMICO MEXICANO S", "SPON ADR UNITS"]],
    other: [["BOEING CO", "DEP CONV PFD A"], ["NEXTERA ENERGY INC", "UNIT 11/01/2029"], ["MADE UP ACQUISITION CORP", "UNIT"], ["X", "NOTE 1.5%"], ["X", "*W EXP 01/01/2030 WTS"], ["X", "RIGHT 06/01/2027 RTS"], ["ISHARES TR", "NOTE 2.000% 1/1"]] } as const;
  for (const [kind, l] of Object.entries(is)) for (const [name, cls] of l) assert.equal(paperKind(name, cls), kind, `${name} ${cls}`);
});

test("kinds: the rule is a draft that nobody is shown; the bars are the entry's", () => {
  assert.equal(KIND_VERSION, 0); assert.deepEqual(PASSED.kinds, []);
  const f: Features = { name: "MADE UP CAPITAL", stocks: 30, top10: 0.7, options: 0.2, funds: 0, turnover: 0.5, money: 1e9, others: 0 }; assert.equal(kindOf(f), "hedge-fund-like"); assert.equal(shownKind(f), "unclear", "a rule that has not passed names nobody"); assert.equal(kindOf({ ...f, name: "MADE UP TEACHERS RETIREMENT" }), "pension or endowment"); assert.equal(kindOf({ ...f, options: null, turnover: null }), "unclear", "what is not known makes nobody a hedge fund");
  const judge = (right: number, wrong: number, missed: number, kind: Kind = "insurer") => { const l: Label[] = [], s = new Map<string, Kind>(); const put = (k: number, is: Kind, says: Kind) => { for (let i = 0; i < k; i++) { const cik = `${l.length}`; l.push({ cik, kind: is, on: "name" }); s.set(cik, says); } }; put(right, kind, kind); put(wrong, "unclear", kind); put(missed, kind, "unclear"); return judgeKinds(l, s).kinds.find((k) => k.kind === kind)!.verdict; };
  assert.equal(judge(27, 3, 5), "passed"); assert.equal(judge(26, 4, 5), "passed"); assert.equal(judge(26, 4, 5, "hedge-fund-like"), "did not pass"); assert.equal(judge(27, 3, 5, "hedge-fund-like"), "passed"); assert.equal(judge(25, 5, 5), "did not pass"); assert.equal(judge(27, 3, 28), "did not pass", "too few of them found"); assert.equal(judge(9, 0, 0), "too few to tell"); assert.equal(judge(9, 0, 5), "did not pass"); assert.throws(() => judgeKinds([{ cik: "1", kind: "insurer", on: "name" }], new Map()));
  const two = (alike: number) => sameTwice(Array.from({ length: 60 }, (_, i) => ({ cik: `${i}`, kind: KINDS[0], on: "name" as const })), Array.from({ length: 60 }, (_, i) => ({ cik: `${i}`, kind: KINDS[i < alike ? 0 : 1], on: "name" as const }))).clear; assert.equal(two(BARS.twiceAgree), true); assert.equal(two(BARS.twiceAgree - 1), false);
});
