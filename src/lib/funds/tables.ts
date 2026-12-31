// fund1: the tables of the SEC's quarterly 13F sets, line by line, into reports with their positions. Every assumption
// about the files is written in ASSUMPTIONS and checked by the probe (store.server.ts) before anything is stored. Pure.
import { isOpen } from "./quarters.ts";

// The probe of 2026-12-31 found the tables as assumed; only the folder of the two newest files was another (quarters.ts
// setUrl). The parser is unchanged, so the version stays and the probe need not be run again.
export const TABLES_VERSION = 1;
export const ASSUMPTIONS = [
  { id: "address", text: "The sets stand at www.sec.gov/files/structureddata/data/form-13f-data-sets/<name>_form13f.zip, from the set of June 2026 on in the folder datastandardsinnovation instead of structureddata: calendar quarters of filing days to 2023 (2022q4), then three months from March, June, September, December (01sep2026-30nov2026). The SEC's page of the sets names them; a name on the page goes before ours." },
  { id: "ranges", text: "The SEC answers a ranged read of such a file (206) and says the whole size." },
  { id: "size", text: "A set of 2025 or 2026 is 70 to 120 MB packed; the table of holdings is nearly all of it and 350 to 500 MB unpacked, about 3 million lines." },
  { id: "members", text: "The archive holds SUBMISSION, COVERPAGE, OTHERMANAGER, SIGNATURE, SUMMARYPAGE, OTHERMANAGER2 and INFOTABLE as .tsv, with or without a folder before the name." },
  { id: "text", text: "Tab between fields, one line a row, names of the columns in the first line, no quotes around fields." },
  { id: "dates", text: "Dates are written 14-NOV-2026. The filing date is there, the minute is not." },
  { id: "forms", text: "SUBMISSIONTYPE is 13F-HR, 13F-HR/A, 13F-NT or 13F-NT/A; a correction's AMENDMENTTYPE is RESTATEMENT or NEW HOLDINGS." },
  { id: "values", text: "VALUE is as the manager wrote it: thousands of dollars before 2023-01-03, dollars after. SSHPRNAMTTYPE is SH or PRN, PUTCALL is empty, Put or Call." },
] as const;

export const MEMBERS = { submission: "SUBMISSION.tsv", cover: "COVERPAGE.tsv", summary: "SUMMARYPAGE.tsv", others: "OTHERMANAGER2.tsv", lines: "INFOTABLE.tsv" } as const;
export type Table = keyof typeof MEMBERS;
/** The columns that must be there; any other is not read. */
export const COLUMNS: Record<Table, readonly string[]> = {
  submission: ["ACCESSION_NUMBER", "FILING_DATE", "SUBMISSIONTYPE", "CIK", "PERIODOFREPORT"],
  cover: ["ACCESSION_NUMBER", "ISAMENDMENT", "AMENDMENTTYPE", "FILINGMANAGER_NAME", "FILINGMANAGER_STATEORCOUNTRY", "REPORTTYPE", "FORM13FFILENUMBER"],
  summary: ["ACCESSION_NUMBER", "TABLEENTRYTOTAL", "TABLEVALUETOTAL", "ISCONFIDENTIALOMITTED"],
  others: ["ACCESSION_NUMBER", "CIK", "FORM13FFILENUMBER", "NAME"],
  lines: ["ACCESSION_NUMBER", "NAMEOFISSUER", "TITLEOFCLASS", "CUSIP", "VALUE", "SSHPRNAMT", "SSHPRNAMTTYPE", "PUTCALL", "INVESTMENTDISCRETION"],
};
/** Read when there, never missed when not (the open identifier came with the form of 2023). */
export const MAYBE = ["FIGI"];
/** The member of the archive that holds a table: its own name, whatever folder stands before it. */
export const memberOf = (names: readonly string[], t: Table): string | null => names.find((n) => n.toUpperCase().split("/").pop() === MEMBERS[t].toUpperCase()) ?? null;

export type Reader = { row: (line: string) => Record<string, string> | null; columns: string[]; missing: string[]; bad: () => number; rows: () => number };
/** Reads rows by the names in the header line. A row with another number of fields is counted and left out. */
export function readerOf(t: Table, header: string): Reader {
  const columns = header.replace(/^\uFEFF/, "").split("\t").map((c) => c.trim().toUpperCase()), want = [...COLUMNS[t], ...MAYBE].filter((c) => columns.includes(c)).map((c) => [c, columns.indexOf(c)] as const);
  let bad = 0, rows = 0;
  return { columns, missing: COLUMNS[t].filter((c) => !columns.includes(c)), bad: () => bad, rows: () => rows, row: (line) => {
    if (!line) return null;
    const f = line.split("\t");
    if (f.length !== columns.length) { bad++; return null; }
    rows++;
    const o: Record<string, string> = {};
    for (const [c, i] of want) o[c] = f[i].trim();
    return o;
  } };
}

const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export function dayOf(s: string): string | null {
  const a = /^(\d{2})-([A-Z]{3})-(\d{4})$/i.exec(s), m = a ? MON.indexOf(a[2].toUpperCase()) : -1;
  if (a && m >= 0) return `${a[3]}-${String(m + 1).padStart(2, "0")}-${a[1]}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}
/** A count or an amount; null when it is not a number (never zero for a missing one). */
export const amount = (s: string | undefined): number | null => { const t = (s ?? "").replace(/,/g, ""); if (!/^-?\d+(\.\d+)?$/.test(t)) return null; const n = Number(t); return Number.isFinite(n) && n >= 0 ? n : null; };

/** The check digit of the first eight characters of a holding's number. */
export function checkDigit(eight: string): string {
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    const c = eight.charCodeAt(i), v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 90 ? c - 55 : c === 42 ? 36 : c === 64 ? 37 : 38, w = i % 2 ? v * 2 : v;
    sum += Math.floor(w / 10) + (w % 10);
  }
  return String((10 - (sum % 10)) % 10);
}
/** A holding's number in its full nine characters: zeros lost at the front are put back, a missing check digit is worked out. Null when it cannot be one. */
export function fullNumber(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[^A-Z0-9*@#]/g, "");
  if (s.length < 5 || s.length > 9 || /^0+$/.test(s)) return null;
  const nine = s.padStart(9, "0");
  if (checkDigit(nine.slice(0, 8)) === nine[8]) return nine;
  return s.length === 8 ? s + checkDigit(s) : null;
}

export type Role = "first" | "corrected" | "added" | "again" | "notice";
/** Shares (pc 0), puts (1) and calls (2) of one stock number, added up over the report's lines. */
export type Pos = { k: string; pc: 0 | 1 | 2; sh: number; val: number; how: number; parts?: number[] };
export type Report = { acc: string; cik: string; quarter: string; filed: string; form: string; amend: string; name: string; state: string; type: string; fileNo: string; others: Array<{ cik: string; fileNo: string; name: string }>; statedLines: number | null; statedValue: number | null; secret: boolean; role: Role; pos: Map<string, Pos>; lines: number; prn: number; unread: number };
export type Stock = { k: string; names: Map<string, number>; classes: Map<string, number>; figis: Map<string, number> };
const plain = (cik: string) => cik.replace(/^0+/, "");
const HOW: Record<string, number> = { SOLE: 1, DFND: 2, OTR: 4 };

/** Takes the tables of one set in any order but SUBMISSION first and INFOTABLE last, and keeps the reports for one quarter. */
export class SetReader {
  reports = new Map<string, Report>();
  stocks = new Map<string, Stock>();
  /** Reports of other quarters in the set, by quarter: counted, not kept. */
  otherQuarters: Record<string, number> = {};
  badDates = 0; strayLines = 0;
  quarter: string;
  constructor(quarter: string) { if (!isOpen(quarter)) throw new Error(`${quarter} is not an open quarter`); this.quarter = quarter; }
  submission(r: Record<string, string>) {
    const quarter = dayOf(r.PERIODOFREPORT), filed = dayOf(r.FILING_DATE), cik = plain(r.CIK);
    if (!quarter || !filed || !/^\d+$/.test(cik)) { this.badDates++; return; }
    if (quarter !== this.quarter) { this.otherQuarters[quarter] = (this.otherQuarters[quarter] ?? 0) + 1; return; }
    if (!/^13F-(HR|NT)(\/A)?$/.test(r.SUBMISSIONTYPE)) return;
    this.reports.set(r.ACCESSION_NUMBER, { acc: r.ACCESSION_NUMBER, cik, quarter, filed, form: r.SUBMISSIONTYPE, amend: "", name: "", state: "", type: "", fileNo: "", others: [], statedLines: null, statedValue: null, secret: false, role: "again", pos: new Map(), lines: 0, prn: 0, unread: 0 });
  }
  cover(r: Record<string, string>) { const x = this.reports.get(r.ACCESSION_NUMBER); if (x) Object.assign(x, { amend: r.AMENDMENTTYPE.toUpperCase(), name: r.FILINGMANAGER_NAME, state: r.FILINGMANAGER_STATEORCOUNTRY, type: r.REPORTTYPE, fileNo: r.FORM13FFILENUMBER }); }
  summary(r: Record<string, string>) { const x = this.reports.get(r.ACCESSION_NUMBER); if (x) Object.assign(x, { statedLines: amount(r.TABLEENTRYTOTAL), statedValue: amount(r.TABLEVALUETOTAL), secret: /^(Y|true|1)/i.test(r.ISCONFIDENTIALOMITTED) }); }
  others(r: Record<string, string>) { this.reports.get(r.ACCESSION_NUMBER)?.others.push({ cik: plain(r.CIK), fileNo: r.FORM13FFILENUMBER, name: r.NAME }); }
  line(r: Record<string, string>) {
    const x = this.reports.get(r.ACCESSION_NUMBER);
    if (!x) { this.strayLines++; return; }
    x.lines++;
    if (r.SSHPRNAMTTYPE.toUpperCase() === "PRN") { x.prn++; return; }
    const k = fullNumber(r.CUSIP), sh = amount(r.SSHPRNAMT), val = amount(r.VALUE);
    if (!k || !sh || val == null) { x.unread++; return; }
    const pc = /^put/i.test(r.PUTCALL) ? 1 : /^call/i.test(r.PUTCALL) ? 2 : 0, id = `${k}${pc}`, had = x.pos.get(id), how = HOW[r.INVESTMENTDISCRETION.toUpperCase()] ?? 0;
    if (had) { (had.parts ??= [had.sh]).push(sh); had.sh += sh; had.val += val; had.how |= how; } else x.pos.set(id, { k, pc, sh, val, how });
    const s = this.stocks.get(k) ?? this.stocks.set(k, { k, names: new Map(), classes: new Map(), figis: new Map() }).get(k)!, add = (m: Map<string, number>, v: string) => { if (v && (m.has(v) || m.size < 40)) m.set(v, (m.get(v) ?? 0) + 1); };
    add(s.names, r.NAMEOFISSUER.toUpperCase()); add(s.classes, r.TITLEOFCLASS.toUpperCase()); if (/^BBG[0-9A-Z]{9}$/i.test(r.FIGI ?? "")) add(s.figis, r.FIGI.toUpperCase());
  }
}
/** The commonest spelling; ties by the alphabet. */
export const commonest = (m: ReadonlyMap<string, number>): string => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? "";
