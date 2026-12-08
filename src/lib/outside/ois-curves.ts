// What the sterling swap market prices in for the Bank of England's next rate decision, from the Bank's own daily
// overnight index swap (OIS) curve. An OIS is a contract that swaps a fixed rate for the average overnight rate
// (SONIA) over a period, so the curve of those fixed rates shows where traders expect the overnight rate to be on
// each future day. The Bank fits that curve every business day and publishes it, key-less, as spreadsheets inside a
// zip ("latest yield curve data" on https://www.bankofengland.co.uk/statistics/yield-curves). This reader:
//   - downloads that zip at most once per process every few hours (about 450 KB) and reads the sheet
//     "1. fwds, short end" of "OIS daily data current month.xlsx": one row per business day, one column per month
//     ahead (1 to 60 months), each cell the instantaneous forward overnight rate in percent;
//   - takes the latest day's curve and averages it from the decision day to the day before the following
//     decision, which is the overnight rate the market expects while the new Bank Rate is in force;
//   - compares that with today's SONIA (the Bank's own database, the same series the swaps settle on) and divides
//     the gap by 25 basis points, exactly as fed-futures.ts does with fed funds futures.
// A chance is given ONLY for the next decision after the curve's date, only when the decision date is on the
// Bank's published calendar (below) and agrees with the question's rules, only when the curve is at most six days
// old and only more than a day before the question closes. A later meeting gets the expected rate as context: its
// gap also holds any move at the meetings before it.
//
// The European Central Bank and the Bank of Canada were tried again and dropped (2026-12-01): the ECB Data
// Portal's €STR dataflow (EST) holds only realised €STR and its compounded averages, and the Bank of Canada's
// Valet service lists no current CORRA swap or forward series (only fixed chart series from past staff notes).
// Neither gives, without a key, what the market prices in.
//
// Requests per question: the zip (once per process every few hours) + the Bank's database for SONIA = at most 2.

import { politeFetch } from "../polite-fetch.ts";
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { fetchBank, matchBank } from "./central-banks.ts";
import { moveChances, outcomeChances, parseMeeting, type MoveChances } from "./fed-futures.ts";

const ID = "boe-ois";
const SOURCE = "Bank of England OIS curve (swap market)";
const PAGE = "https://www.bankofengland.co.uk/statistics/yield-curves";
const ZIP_URL = "https://www.bankofengland.co.uk/-/media/boe/files/statistics/yield-curves/latest-yield-curve-data.zip";
const OIS_FILE = "OIS daily data current month.xlsx";
const SHEET = "1. fwds, short end";

/**
 * Bank of England Monetary Policy Committee announcement days, as published on
 * https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates ("Monetary Policy Committee dates for 2026 and
 * 2027", read 2026-12-01; the page was last updated 21 September 2026). Announcements are at 12:00 UK time.
 */
export const MPC_DATES: readonly string[] = [
  "2026-02-05", "2026-03-19", "2026-04-30", "2026-06-18", "2026-07-30", "2026-09-17", "2026-11-05", "2026-12-17",
  "2027-02-04", "2027-03-18", "2027-04-29", "2027-06-17", "2027-07-29", "2027-09-16", "2027-11-04", "2027-12-16",
];

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY_MS = 86400000;
const MONTH_DAYS = 365.25 / 12;

// ---------------------------------------------------------------------------------------------------------------
// Zip and xlsx reading (plain web APIs; an .xlsx is itself a zip of XML files).
// ---------------------------------------------------------------------------------------------------------------

export type ZipEntry = { name: string; method: number; data: Uint8Array };

function u16(b: Uint8Array, p: number): number {
  return b[p] | (b[p + 1] << 8);
}
function u32(b: Uint8Array, p: number): number {
  return (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16)) + b[p + 3] * 0x1000000;
}

/** Every entry of a zip file, still packed, from its central directory. Null when it is not a zip. */
export function zipEntries(zip: Uint8Array): Map<string, ZipEntry> | null {
  try {
    let end = -1;
    for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) {
      if (zip[i] === 0x50 && zip[i + 1] === 0x4b && zip[i + 2] === 0x05 && zip[i + 3] === 0x06) {
        end = i;
        break;
      }
    }
    if (end < 0) return null;
    const count = u16(zip, end + 10);
    let p = u32(zip, end + 16);
    const out = new Map<string, ZipEntry>();
    for (let i = 0; i < count; i++) {
      if (u32(zip, p) !== 0x02014b50) return null;
      const method = u16(zip, p + 10);
      const packed = u32(zip, p + 20);
      const nameLen = u16(zip, p + 28);
      const extraLen = u16(zip, p + 30);
      const commentLen = u16(zip, p + 32);
      const local = u32(zip, p + 42);
      const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nameLen));
      const dataAt = local + 30 + u16(zip, local + 26) + u16(zip, local + 28);
      out.set(name, { name, method, data: zip.subarray(dataAt, dataAt + packed) });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  } catch {
    return null;
  }
}

/** The unpacked bytes of one zip entry (stored or deflated). */
export async function entryBytes(entry: ZipEntry): Promise<Uint8Array | null> {
  try {
    if (entry.method === 0) return entry.data;
    if (entry.method !== 8) return null;
    const stream = new Blob([entry.data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

async function entryText(files: Map<string, ZipEntry>, name: string): Promise<string | null> {
  const e = files.get(name);
  if (!e) return null;
  const b = await entryBytes(e);
  return b ? new TextDecoder().decode(b) : null;
}

const xmlText = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export type SheetRows = Map<number, Map<string, string | number>>;

/** One sheet's cells, by row number and column letters, from the workbook's XML files. */
export function parseSheetXml(sheetXml: string, shared: string[]): SheetRows {
  const rows: SheetRows = new Map();
  for (const row of sheetXml.matchAll(/<row\s[^>]*?r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = new Map<string, string | number>();
    for (const c of row[2].matchAll(/<c\s+r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = c[3]?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      if (v == null) continue;
      const attrs = c[2];
      if (/t="s"/.test(attrs)) cells.set(c[1], shared[Number(v)] ?? "");
      else if (/t="(str|e|inlineStr)"/.test(attrs)) cells.set(c[1], xmlText(v));
      else if (Number.isFinite(Number(v))) cells.set(c[1], Number(v));
    }
    rows.set(Number(row[1]), cells);
  }
  return rows;
}

/** The named sheet of an .xlsx, or null. */
export async function readXlsxSheet(xlsx: Uint8Array, sheetName: string): Promise<SheetRows | null> {
  try {
    const files = zipEntries(xlsx);
    if (!files) return null;
    const sst = (await entryText(files, "xl/sharedStrings.xml")) ?? "";
    const shared: string[] = [];
    for (const si of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      shared.push(xmlText([...si[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
    }
    const wb = await entryText(files, "xl/workbook.xml");
    const rels = await entryText(files, "xl/_rels/workbook.xml.rels");
    if (!wb || !rels) return null;
    const sheet = [...wb.matchAll(/<sheet\s[^>]*?name="([^"]*)"[^>]*?r:id="([^"]*)"/g)].find((m) => xmlText(m[1]) === sheetName);
    if (!sheet) return null;
    const rel = [...rels.matchAll(/<Relationship\s[^>]*?Id="([^"]*)"[^>]*?Target="([^"]*)"/g)].find((m) => m[1] === sheet[2]);
    if (!rel) return null;
    const target = rel[2].startsWith("/") ? rel[2].slice(1) : `xl/${rel[2]}`;
    const xml = await entryText(files, target);
    return xml ? parseSheetXml(xml, shared) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The forward curve.
// ---------------------------------------------------------------------------------------------------------------

/** One day's forward curve: overnight forward rates (percent) at whole months ahead of `date`. */
export type Curve = { date: string; points: Array<{ months: number; rate: number }> };

export function excelDay(serial: number): string {
  return new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * DAY_MS).toISOString().slice(0, 10);
}

/** The latest complete row of the "fwds, short end" sheet. Null when the layout is not the expected one. */
export function latestCurve(rows: SheetRows): Curve | null {
  let monthsRow: Map<string, string | number> | null = null;
  for (const cells of rows.values()) {
    if (typeof cells.get("A") === "string" && /^months:?$/i.test(String(cells.get("A")).trim())) {
      monthsRow = cells;
      break;
    }
  }
  if (!monthsRow) return null;
  const cols: Array<{ col: string; months: number }> = [];
  for (const [col, v] of monthsRow) {
    if (col === "A" || typeof v !== "number") continue;
    cols.push({ col, months: Math.round(v) });
  }
  if (cols.length < 6 || cols[0].months !== 1) return null;
  let best: Curve | null = null;
  for (const cells of rows.values()) {
    const a = cells.get("A");
    if (typeof a !== "number" || a < 40000 || a > 80000) continue;
    const points: Array<{ months: number; rate: number }> = [];
    for (const { col, months } of cols.slice(0, 24)) {
      const v = cells.get(col);
      if (typeof v === "number" && Number.isFinite(v) && v > -5 && v < 30) points.push({ months, rate: v });
    }
    // The short end must be complete: the first 12 months.
    if (points.length < 12 || points[0].months !== 1) continue;
    const date = excelDay(a);
    if (!best || date > best.date) best = { date, points };
  }
  return best;
}

/** The forward rate `t` months ahead: linear between the curve's points, flat before the first and after the last. */
export function forwardAt(curve: Curve, t: number): number {
  const p = curve.points;
  if (t <= p[0].months) return p[0].rate;
  for (let i = 1; i < p.length; i++) {
    if (t <= p[i].months) {
      const w = (t - p[i - 1].months) / (p[i].months - p[i - 1].months);
      return p[i - 1].rate + w * (p[i].rate - p[i - 1].rate);
    }
  }
  return p[p.length - 1].rate;
}

/** The average forward rate from `t1` to `t2` months ahead. */
export function meanForward(curve: Curve, t1: number, t2: number): number {
  const steps = 200;
  let sum = 0;
  for (let i = 0; i < steps; i++) sum += forwardAt(curve, t1 + ((i + 0.5) / steps) * (t2 - t1));
  return sum / steps;
}

/** Months from one "YYYY-MM-DD" to another. */
export function monthsBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS / MONTH_DAYS;
}

/** The MPC announcement in a month, or null. */
export function mpcInMonth(year: number, month0: number): string | null {
  const key = `${year}-${String(month0 + 1).padStart(2, "0")}-`;
  return MPC_DATES.find((d) => d.startsWith(key)) ?? null;
}

/** The first MPC announcement strictly after a day, or null beyond the published calendar. */
export function mpcAfter(day: string): string | null {
  return MPC_DATES.find((d) => d > day) ?? null;
}

/** What the curve prices for the Bank Rate period starting on `decision`: the average forward until the next one. */
export function pricedAfter(curve: Curve, decision: string): { rate: number; until: string } | null {
  const until = mpcAfter(decision);
  if (!until || decision <= curve.date) return null;
  const t1 = monthsBetween(curve.date, decision);
  const t2 = monthsBetween(curve.date, until);
  if (t2 > curve.points[curve.points.length - 1].months) return null;
  return { rate: meanForward(curve, t1, t2), until };
}

// ---------------------------------------------------------------------------------------------------------------
// Matching.
// ---------------------------------------------------------------------------------------------------------------

const SPAN = /\bby\b|\bbefore\b|\bend of\b|\bin 20\d\d\b|\bthis year\b|\bnext year\b|\bhow many\b|\bconsecutive\b|\bin a row\b|\bemergency\b|\bvote|\bdissent/i;

export type BoeMeeting = { decision: string; rulesDay: string | null };

/** The MPC decision a Bank of England rate question is about, or null when it is not plainly one decision. */
export function matchBoeDecision(q: OutsideQuestion, now: number): BoeMeeting | null {
  const m = matchBank(q);
  if (!m || m.bank !== "boe") return null;
  if (SPAN.test(q.title)) return null;
  const meeting = parseMeeting(q, now);
  if (!meeting) return null;
  const decision = mpcInMonth(meeting.year, meeting.month);
  if (!decision) return null;
  const rulesDay = meeting.day !== null ? `${meeting.year}-${String(meeting.month + 1).padStart(2, "0")}-${String(meeting.day).padStart(2, "0")}` : null;
  return { decision, rulesDay };
}

// ---------------------------------------------------------------------------------------------------------------
// The read.
// ---------------------------------------------------------------------------------------------------------------

const pct = (x: number) => `${x.toFixed(2)}%`;
const pc = (x: number) => `${Math.round(x * 100)}%`;
const dayText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

export function buildOisReads(args: {
  question: OutsideQuestion;
  meeting: BoeMeeting;
  curve: Curve;
  sonia: { date: string; value: number };
  now: number;
}): OutsideRead[] {
  const { question, meeting, curve, sonia, now } = args;
  const priced = pricedAfter(curve, meeting.decision);
  if (!priced) return [];
  const today = new Date(now).toISOString().slice(0, 10);
  if (meeting.decision < today) return [];
  // Announced at noon UK time (11:00 UTC in summer): from then on the decision is known, not priced.
  if (now >= Date.parse(`${meeting.decision}T11:00:00Z`)) return [];
  // A decision on or after the SONIA figure's day, and before today, is already in the curve but not (or only partly)
  // in SONIA, so the gap would count it again.
  const unseen = MPC_DATES.find((d) => d >= sonia.date && d < today);
  const changeBp = (priced.rate - sonia.value) * 100;
  const nextAfterCurve = mpcAfter(curve.date);
  const isNext = nextAfterCurve === meeting.decision;
  const curveAge = (now - Date.parse(`${curve.date}T18:00:00Z`)) / DAY_MS;
  const soniaAge = (now - Date.parse(`${sonia.date}T18:00:00Z`)) / DAY_MS;
  const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
  const hoursLeft = Number.isFinite(closes) ? (closes - now) / 3600000 : Infinity;
  const rulesAgree = meeting.rulesDay === null || meeting.rulesDay === meeting.decision;
  const chances: MoveChances | null = moveChances(changeBp);
  const monthName = `${MONTH_NAMES[Number(meeting.decision.slice(5, 7)) - 1]} ${meeting.decision.slice(0, 4)}`;
  const asOf = `${curve.date}T18:00:00.000Z`;
  const why: string[] = [];
  if (!isNext) why.push(`the ${monthName} meeting is not the next one (that is ${dayText(nextAfterCurve ?? meeting.decision)}), so this gap also holds any move before it`);
  if (!rulesAgree) why.push(`the question's rules give ${dayText(meeting.rulesDay as string)}, but the Bank's calendar says ${dayText(meeting.decision)}`);
  if (curveAge > 6 || soniaAge > 7) why.push("the curve or SONIA figure is more than a week old");
  if (unseen) why.push(`the latest SONIA figure (${dayText(sonia.date)}) is from before the ${dayText(unseen)} decision, so the gap would count that decision again`);
  if (hoursLeft < 24) why.push("the question closes within a day, when news can move the rate faster than this daily curve");
  if (!chances) why.push("the gap is too large to split into the usual quarter-point steps");
  const giveChance = why.length === 0 && chances !== null;
  const dir = changeBp >= 0 ? "above" : "below";
  const limits =
    "The curve is a smooth line the Bank fits once a day to swap prices, so it blurs the step at each meeting and lags the market by about a day; swap rates also carry a small premium for risk, and this method splits the priced-in change into quarter-point steps in one direction only.";
  const reads: OutsideRead[] = [
    {
      id: ID,
      source: SOURCE,
      url: PAGE,
      label: `Overnight rate the swap market expects after the ${monthName} Bank of England decision`,
      value: `about ${pct(priced.rate)}, ${Math.abs(Math.round(changeBp))} basis points ${dir} today's SONIA of ${pct(sonia.value)}`,
      detail:
        `Overnight index swaps are contracts on the average overnight rate between banks (SONIA), so the Bank of England's daily curve of them shows where traders expect that rate to be; this is its average from the ${dayText(meeting.decision)} decision to the next one on ${dayText(priced.until)} (a basis point is 0.01 percentage point; a usual move is 25). ` +
        (giveChance && chances
          ? `That works out to about a ${pc(chances.hold)} chance of no change and ${pc(chances.move25)} of a 25-point ${chances.direction}${chances.move50 > 0 ? `, ${pc(chances.move50)} of a 50-point ${chances.direction}` : ""}. `
          : `No chance is worked out from it because ${why.join("; ")}. `) +
        `Curve of ${dayText(curve.date)}. ${limits}`,
      asOf,
    },
  ];
  if (!giveChance || !chances) return reads;
  const method = `Averaged the Bank of England's instantaneous OIS forward curve of ${curve.date} from the ${meeting.decision} decision to the next on ${priced.until} (${pct(priced.rate)}), subtracted SONIA of ${sonia.date} (${pct(sonia.value)}) and divided the ${Math.round(changeBp)} basis-point gap by 25.`;
  for (const oc of outcomeChances(question, chances, null, true).slice(0, 3)) {
    reads.push({
      id: ID,
      source: SOURCE,
      url: PAGE,
      label: `Swap-implied chance: ${oc.label}`,
      value: `about ${pc(oc.chance)}`,
      detail: `What sterling overnight index swaps imply for "${oc.label}" at the ${monthName} Bank of England decision. ${limits}`,
      chance: oc.chance,
      chanceFor: oc.label,
      method,
      asOf,
    });
  }
  return reads;
}

// ---------------------------------------------------------------------------------------------------------------
// Fetching, with the curve kept in memory.
// ---------------------------------------------------------------------------------------------------------------

let cached: { at: number; curve: Curve | null } | null = null;
let inFlight: Promise<Curve | null> | null = null;
const KEEP_MS = 3 * 3600000;
const KEEP_FAIL_MS = 15 * 60000;

/**
 * Today's curve: the zip is fetched at most once every few hours per process (a failure is remembered briefly), and
 * questions read at the same moment share one download.
 */
export async function boeCurve(now: number): Promise<Curve | null> {
  if (cached && now - cached.at < (cached.curve ? KEEP_MS : KEEP_FAIL_MS)) return cached.curve;
  if (inFlight) return inFlight;
  inFlight = loadCurve(now).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function loadCurve(now: number): Promise<Curve | null> {
  let curve: Curve | null = null;
  try {
    const res = await politeFetch(ZIP_URL, { headers: { "User-Agent": "PulseDesk/1.0" }, signal: AbortSignal.timeout(8000) });
    if (res.status === 200) {
      const zip = new Uint8Array(await res.arrayBuffer());
      const files = zipEntries(zip);
      const ois = files?.get(OIS_FILE);
      const xlsx = ois ? await entryBytes(ois) : null;
      const rows = xlsx ? await readXlsxSheet(xlsx, SHEET) : null;
      curve = rows ? latestCurve(rows) : null;
    }
  } catch {
    curve = null;
  }
  cached = { at: now, curve };
  return curve;
}

export const readOisCurves: OutsideReader = async (question, now) => {
  try {
    const meeting = matchBoeDecision(question, now);
    if (!meeting) return [];
    const closes = question.closesAt ? Date.parse(question.closesAt) : NaN;
    if (Number.isFinite(closes) && closes <= now) return [];
    const curve = await boeCurve(now);
    if (!curve) return [];
    const data = await fetchBank({ bank: "boe", ecbRate: "dfr" }, now);
    const sonia = data?.overnight[data.overnight.length - 1];
    if (!sonia) return [];
    return buildOisReads({ question, meeting, curve, sonia, now });
  } catch {
    return [];
  }
};

export default readOisCurves;
