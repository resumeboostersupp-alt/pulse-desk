// fund1: made-up 13F sets, in the layout the SEC describes, with things in them that the rules must find: a split, a stock
// under a new number, a parent and a child with the same shares, a report in the wrong unit, a line far off, corrections,
// notices, bonds, puts and calls, positions under the reporting line. Every name and number is invented. For the tests and for
// measuring what a quarter takes; it says nothing about any market.
//   node --experimental-strip-types scripts/fund1-made.mjs size [managers] [stocks]   the bytes a made-up quarter packs into
import { crc32, deflateRawSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { checkDigit } from "../src/lib/funds/tables.ts";

export function dice(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const numberOf = (i) => { const e = `ZZ${String(i).padStart(6, "0")}`; return e + checkDigit(e); };
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const said = (d) => `${d.slice(8, 10)}-${MON[Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`;
/** A zip archive of text files. */
export function zipOf(files) {
  const parts = [], index = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), packed = deflateRawSync(raw), n = Buffer.from(name), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(crc32(raw), 14); l.writeUInt32LE(packed.length, 18); l.writeUInt32LE(raw.length, 22); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc32(raw), 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, n, packed); index.push(c, n); at += 30 + n.length + packed.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22), k = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(k, 8); end.writeUInt16LE(k, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}
/** The tables of a set from reports: { acc, cik, filed, form, quarter, name, state, amend, type, fileNo, others, secret, stated, rows: [{ n, name, cls, val, sh, prn, pc, how, om }] }. */
export function tablesOf(reports) {
  const t = { "SUBMISSION.tsv": [["ACCESSION_NUMBER", "FILING_DATE", "SUBMISSIONTYPE", "CIK", "PERIODOFREPORT"]], "COVERPAGE.tsv": [["ACCESSION_NUMBER", "REPORTCALENDARORQUARTER", "ISAMENDMENT", "AMENDMENTNO", "AMENDMENTTYPE", "FILINGMANAGER_NAME", "FILINGMANAGER_CITY", "FILINGMANAGER_STATEORCOUNTRY", "REPORTTYPE", "FORM13FFILENUMBER"]], "SIGNATURE.tsv": [["ACCESSION_NUMBER", "NAME"]], "SUMMARYPAGE.tsv": [["ACCESSION_NUMBER", "OTHERINCLUDEDMANAGERSCOUNT", "TABLEENTRYTOTAL", "TABLEVALUETOTAL", "ISCONFIDENTIALOMITTED"]], "OTHERMANAGER2.tsv": [["ACCESSION_NUMBER", "SEQUENCENUMBER", "CIK", "FORM13FFILENUMBER", "NAME"]], "INFOTABLE.tsv": [["ACCESSION_NUMBER", "INFOTABLE_SK", "NAMEOFISSUER", "TITLEOFCLASS", "CUSIP", "FIGI", "VALUE", "SSHPRNAMT", "SSHPRNAMTTYPE", "PUTCALL", "INVESTMENTDISCRETION", "OTHERMANAGER"]] };
  let sk = 0;
  for (const r of reports) {
    const nt = r.form.startsWith("13F-NT");
    t["SUBMISSION.tsv"].push([r.acc, said(r.filed), r.form, r.cik.padStart(10, "0"), said(r.quarter)]);
    t["COVERPAGE.tsv"].push([r.acc, said(r.quarter), r.form.endsWith("/A") ? "Y" : "N", "", r.amend ?? "", r.name, "Nowhere", r.state ?? "NY", nt ? "13F NOTICE" : "13F HOLDINGS REPORT", r.fileNo ?? ""]);
    t["SIGNATURE.tsv"].push([r.acc, "A Person"]);
    if (nt) continue;
    t["SUMMARYPAGE.tsv"].push([r.acc, (r.others ?? []).length, r.stated ?? r.rows.length, Math.round(r.rows.reduce((n, x) => n + x.val, 0)), r.secret ? "true" : "false"]);
    (r.others ?? []).forEach((o, i) => t["OTHERMANAGER2.tsv"].push([r.acc, i + 1, o.cik ?? "", o.fileNo ?? "", o.name ?? "Other"]));
    for (const x of r.rows) t["INFOTABLE.tsv"].push([r.acc, ++sk, x.name ?? "MADE UP CO", x.cls ?? "COM", x.n, "", Math.round(x.val), x.sh, x.prn ? "PRN" : "SH", x.pc === 1 ? "Put" : x.pc === 2 ? "Call" : "", x.how ?? "SOLE", x.om ?? ""]);
  }
  return Object.fromEntries(Object.entries(t).map(([k, l]) => [k, `${l.map((f) => f.join("\t")).join("\n")}\n`]));
}

/** Two quarters of one made-up market. What was put in on purpose is told in `truth`, by stock index. */
export function madeWorld({ seed = 1, managers = 120, stocks = 160, quarters = ["2026-06-30", "2026-09-30"] } = {}) {
  const d = dice(seed), pick = (n) => Math.floor(d() * n), filedOn = quarters.map((q) => { const t = Date.parse(`${q}T00:00:00Z`); return (days) => new Date(t + days * 86_400_000).toISOString().slice(0, 10); });
  const price = Array.from({ length: stocks }, () => Math.round((3 + 300 * d() ** 3) * 100) / 100), later = price.map((p) => Math.round(p * (0.8 + 0.45 * d()) * 100) / 100);
  const truth = { split: { i: 3, f: 4 }, reverse: { i: 5, f: 0.1 }, renamed: { from: 7, to: stocks + 1 }, child: "900001", twin: "900002", parent: "900000", wrongUnit: "1007", noFirst: "1011", noEarlier: "1012", noLater: "1013" };
  later[3] = Math.round((later[3] / 4) * 100) / 100; later[5] = Math.round(later[5] * 1000) / 100;
  const sets = [[], []];
  let acc = 0;
  const add = (k, r) => { const x = { acc: `0009999999-26-${String(++acc).padStart(6, "0")}`, quarter: quarters[k], form: "13F-HR", name: `MADE UP MANAGER ${r.cik}`, others: [], ...r }; sets[k].push(x); return x; };
  const rowsOf = (book, k, unit = 1) => [...book].map(([i, sh]) => ({ n: numberOf(k === 1 && i === 7 ? stocks + 1 : i), name: `MADE UP ${i} INC`, sh, val: (sh * (k ? later : price)[i] * (0.995 + 0.01 * d())) / unit }));
  for (let m = 0; m < managers; m++) {
    const cik = String(1000 + m), n = 8 + pick(m % 10 === 0 ? stocks - 10 : 40), book = new Map();
    while (book.size < n) { const i = d() < 0.5 ? pick(20) : pick(stocks); book.set(i, Math.max(1, Math.round((d() < 0.12 ? 500 : 3e5) * d() ** 2 / 10) * 10)); }
    const next = new Map();
    for (const [i, sh] of book) { const f = i === 3 ? 4 : i === 5 ? 0.1 : 1, r = d(); if (r < 0.12) continue; const now = Math.round(sh * f * (r < 0.6 ? 1 : 0.4 + 1.3 * d())); if (now || f === 1) next.set(i, Math.max(1, now)); } // what a reverse split leaves under one share is paid out
    for (let j = 0; j < 4; j++) { const i = pick(stocks); if (!book.has(i)) next.set(i, 1 + pick(60_000)); }
    for (const [k, b] of [[0, book], [1, next]]) {
      if ((cik === truth.noEarlier && k === 0) || (cik === truth.noLater && k === 1)) continue;
      const rows = rowsOf(b, k, cik === truth.wrongUnit && k === 1 ? 1000 : 1);
      if (m % 6 === 1) rows.push({ n: rows[0].n, pc: 1, sh: 5000, val: 90_000 }, { n: rows[1].n, pc: 2, sh: 7000, val: 50_000 });
      if (m % 9 === 2) rows.push({ n: numberOf(4000 + m), prn: true, cls: "NOTE 1.5%", sh: 1_000_000, val: 990_000 });
      if (m % 8 === 3) { const x = rows[2], a = Math.floor(x.sh / 3); if (a > 0) { rows.push({ ...x, sh: x.sh - a, val: x.val * (1 - a / x.sh), how: "DFND" }); x.val *= a / x.sh; x.sh = a; } }
      if (m === 21) rows[4].val *= 40; // one line far off
      add(k, { cik, filed: filedOn[k](20 + pick(26)), fileNo: `028-${cik}`, ...(cik === truth.noFirst && k === 1 ? { form: "13F-HR/A", amend: "RESTATEMENT" } : {}), rows });
      if (m % 15 === 4) add(k, { cik, filed: filedOn[k](50), form: "13F-HR/A", amend: m % 2 ? "NEW HOLDINGS" : "RESTATEMENT", rows: rowsOf(new Map([[1, 77_000]]), k) });
    }
  }
  // a parent that names its child, and a twin of the child nobody names
  const own = Array.from({ length: 70 }, (_, i) => [i + 20, 1000 * (3 + pick(90)) + 10 * pick(99) + 7]), child = own.slice(0, 30);
  for (const k of [0, 1]) {
    add(k, { cik: truth.parent, filed: filedOn[k](40), fileNo: "028-900000", others: [{ cik: k ? truth.child : "", fileNo: "028-900001", name: "CHILD" }], rows: rowsOf(new Map(own), k) });
    add(k, { cik: truth.child, filed: filedOn[k](41), fileNo: "028-900001", rows: rowsOf(new Map(child), k) });
    add(k, { cik: truth.twin, filed: filedOn[k](42), fileNo: "028-900002", rows: rowsOf(new Map(own.slice(35, 65)), k) });
    add(k, { cik: "900003", filed: filedOn[k](30), form: "13F-NT", rows: [] });
  }
  add(1, { cik: "1001", quarter: "2025-06-30", filed: filedOn[1](30), rows: rowsOf(new Map([[1, 100]]), 1) }); // a late report for another quarter
  return { quarters, sets, truth, stocks };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv[2] === "size") {
  // What a quarter packs into: managers with 8 to a few thousand stocks, sizes spread as in real lists only roughly.
  const { packHeld } = await import("../src/lib/funds/pack.ts"), d = dice(7), managers = Number(process.argv[3] ?? 800), stocks = Number(process.argv[4] ?? 12_000);
  let positions = 0, bytes = 0;
  for (let m = 0; m < managers; m++) {
    const n = Math.min(stocks, Math.round(20 + 90 * Math.exp(1.35 * Math.sqrt(-2 * Math.log(d() + 1e-9)) * Math.cos(6.283 * d())))), seen = new Set();
    while (seen.size < n) seen.add(1 + Math.floor(stocks * d() ** (n < stocks / 2 ? 2 : 1)));
    const rows = [...seen].map((s) => { const sh = Math.max(1, Math.round(10 ** (1.5 + 4 * d()))); return { s, pc: 0, sh, val: sh * (5 + 200 * d()), how: 1, odd: false }; });
    positions += n; bytes += packHeld(rows).length;
  }
  console.log(JSON.stringify({ managers, stocks, positions, bytes, bytesAPosition: Math.round((bytes / positions) * 100) / 100 }));
}
