// Pure readers for two weekly real-activity gauges shown on the Macro tab as context:
//   - Indeed Hiring Lab job postings index (raw.githubusercontent.com/hiring-lab/job_postings_tracker, CC BY 4.0;
//     cite "Indeed Hiring Lab"): US job postings on Indeed, seasonally adjusted, 1 February 2020 = 100, daily and
//     updated about weekly. Two series: all postings, and postings new in the last week.
//   - Dallas Fed Weekly Economic Index (www.dallasfed.org, an .xlsx file; Lewis, Mertens and Stock): ten weekly
//     indicators scaled to four-quarter GDP growth, so a reading of 2.0 is about 2% growth a year.
// The .xlsx is a zip of XML files; it is opened here with a small reader (central directory + raw inflate), since
// the site has no spreadsheet library. No requests here.

import { csvLine, num } from "./feed-parse.ts";

// ---------------------------------------------------------------- Indeed Hiring Lab

export const INDEED_URL = "https://raw.githubusercontent.com/hiring-lab/job_postings_tracker/master/US/aggregate_job_postings_US.csv";
export const INDEED_PAGE = "https://github.com/hiring-lab/job_postings_tracker";
export const INDEED_CREDIT = "Source: Indeed Hiring Lab (CC BY 4.0).";

export type IndexPoint = { date: string; value: number };
export type IndexTrail = { latest: IndexPoint; fourWeeksAgo: IndexPoint | null; yearAgo: IndexPoint | null; recent: IndexPoint[] };
export type IndeedView = { total: IndexTrail | null; fresh: IndexTrail | null };

/** The latest point, and the newest points at least 28 and 364 days before it. Points oldest first. */
export function indexTrail(points: IndexPoint[], recentEvery = 7, recentCount = 14): IndexTrail | null {
  if (!points.length) return null;
  const latest = points[points.length - 1];
  const at = (days: number) => {
    const cut = Date.parse(latest.date) - days * 86400_000;
    for (let i = points.length - 1; i >= 0; i--) if (Date.parse(points[i].date) <= cut) return Date.parse(points[i].date) >= cut - 10 * 86400_000 ? points[i] : null;
    return null;
  };
  const recent: IndexPoint[] = [];
  for (let i = points.length - 1; i >= 0 && recent.length < recentCount; i -= recentEvery) recent.unshift(points[i]);
  return { latest, fourWeeksAgo: at(28), yearAgo: at(364), recent };
}

/** The aggregate US postings CSV: the seasonally adjusted index for all postings and for new postings. */
export function parseIndeed(text: string): IndeedView | null {
  if (typeof text !== "string") return null;
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const head = csvLine(lines[0] ?? "").map((h) => h.trim());
  const iDate = head.indexOf("date");
  const iSa = head.indexOf("indeed_job_postings_index_SA");
  const iVar = head.indexOf("variable");
  if (iDate < 0 || iSa < 0) return null;
  const total: IndexPoint[] = [];
  const fresh: IndexPoint[] = [];
  for (const line of lines.slice(1)) {
    const f = csvLine(line);
    const v = num(f[iSa]);
    const date = f[iDate];
    if (v == null || !/^\d{4}-\d\d-\d\d$/.test(date ?? "")) continue;
    const kind = iVar >= 0 ? (f[iVar] ?? "").trim().toLowerCase() : "total postings";
    if (kind === "total postings") total.push({ date, value: v });
    else if (kind === "new postings") fresh.push({ date, value: v });
  }
  const sort = (xs: IndexPoint[]) => xs.sort((a, b) => (a.date < b.date ? -1 : 1));
  const view = { total: indexTrail(sort(total)), fresh: indexTrail(sort(fresh)) };
  return view.total || view.fresh ? view : null;
}

// ---------------------------------------------------------------- Dallas Fed WEI

export const WEI_URL = "https://www.dallasfed.org/-/media/documents/research/wei/weekly-economic-index.xlsx";
export const WEI_PAGE = "https://www.dallasfed.org/research/wei";
export const WEI_CREDIT = "Source: Lewis, Mertens and Stock, Weekly Economic Index, Federal Reserve Bank of Dallas.";
export const WEI_SHEET = "2008-current";

type Inflate = (data: Uint8Array) => Promise<Uint8Array>;

const nodeInflate: Inflate = async (data) => {
  const { inflateRawSync } = await import("node:zlib");
  return new Uint8Array(inflateRawSync(data));
};

/** The files in a zip archive, by name, inflated on demand. Only stored (0) and deflated (8) entries are read. */
export async function unzip(buf: Uint8Array, want: (name: string) => boolean, inflate: Inflate = nodeInflate): Promise<Map<string, string>> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("bad zip directory");
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = buf.subarray(start, start + csize);
    if (method === 0) out.set(name, dec.decode(raw));
    else if (method === 8) out.set(name, dec.decode(await inflate(raw)));
  }
  return out;
}

const unxml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export type SheetRows = Array<Record<string, string>>;
/** A workbook's sheet names in their order, and the rows of any of them; null when it is not a workbook. */
export async function openXlsx(buf: Uint8Array, inflate?: Inflate): Promise<{ names: string[]; rows: (sheetName: string) => SheetRows | null } | null> {
  const files = await unzip(buf, (n) => n === "xl/workbook.xml" || n === "xl/_rels/workbook.xml.rels" || n === "xl/sharedStrings.xml" || n.startsWith("xl/worksheets/sheet"), inflate);
  const wb = files.get("xl/workbook.xml");
  const rels = files.get("xl/_rels/workbook.xml.rels");
  if (!wb || !rels) return null;
  const tags = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ tag: m[0], name: unxml(m[0].match(/name="([^"]*)"/)?.[1] ?? "") }));
  let shared: string[] | null = null;
  const strings = () => (shared ??= [...(files.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join(""))));
  return { names: tags.map((t) => t.name), rows: (sheetName) => sheetRows(files, rels, tags.find((t) => t.name === sheetName)?.tag, strings) };
}

/** Rows of one named sheet as cell text by column letter. Shared strings are resolved; numbers stay as written. */
export async function xlsxSheet(buf: Uint8Array, sheetName: string, inflate?: Inflate): Promise<SheetRows | null> {
  return (await openXlsx(buf, inflate))?.rows(sheetName) ?? null;
}

function sheetRows(files: ReadonlyMap<string, string>, rels: string, sheet: string | undefined, strings: () => string[]): SheetRows | null {
  const rid = sheet?.match(/r:id="([^"]*)"/)?.[1];
  const rel = rid ? [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((tag) => tag.includes(`Id="${rid}"`)) : undefined;
  const target = rel?.match(/Target="([^"]*)"/)?.[1];
  if (!target) return null;
  const xml = files.get(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
  if (!xml) return null;
  const shared = strings(), rows: SheetRows = [];
  for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: Record<string, string> = {};
    for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = c[1].match(/r="([A-Z]+)\d+"/)?.[1];
      const type = c[1].match(/t="([^"]*)"/)?.[1];
      const v = c[2]?.match(/<v>([^<]*)<\/v>/)?.[1] ?? c[2]?.match(/<t[^>]*>([^<]*)<\/t>/)?.[1];
      if (!ref || v == null) continue;
      cells[ref] = type === "s" ? shared[Number(v)] ?? "" : unxml(v);
    }
    rows.push(cells);
  }
  return rows;
}

/** A date cell: "MM/DD/YYYY" text, ISO text, or an Excel serial day number. */
export function cellDate(v: string | undefined): string | null {
  if (!v) return null;
  const us = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  if (/^\d{4}-\d\d-\d\d/.test(v)) return v.slice(0, 10);
  const serial = num(v);
  if (serial != null && serial > 20000 && serial < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86400_000).toISOString().slice(0, 10);
  return null;
}

/** The WEI's weekly readings from the workbook ("2008-current" sheet: column A the week, column B the index). */
export async function parseWei(buf: Uint8Array, inflate?: Inflate): Promise<IndexTrail | null> {
  const rows = await xlsxSheet(buf, WEI_SHEET, inflate);
  if (!rows) return null;
  const points: IndexPoint[] = [];
  for (const r of rows) {
    const date = cellDate(r.A);
    const v = num(r.B);
    if (date && v != null) points.push({ date, value: v });
  }
  points.sort((a, b) => (a.date < b.date ? -1 : 1));
  return indexTrail(points, 1, 13);
}
