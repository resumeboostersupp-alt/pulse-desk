// Shared, read-only access to the Becker archive for the scripts in scripts/atlas/.
// Plain helpers only: paths, a parquet reader, timestamp conversion and New York clock maths.
// Nothing here reads a result field; callers name the columns they read.
import { fileURLToPath } from "node:url";
import { asyncBufferFromFile, parquetReadObjects, parquetRead } from "hyparquet";
import { compressors } from "hyparquet-compressors";

export const REPO = fileURLToPath(new URL("../../", import.meta.url));
export const ARCHIVE = REPO + "data/cache/becker/data/";
export const KALSHI = ARCHIVE + "kalshi/";
export const POLY = ARCHIVE + "polymarket/";

/** Columns that hold outcomes. No script in scripts/atlas/ may request these before the
 *  stage-A snapshot is hashed (see cells.mjs ORDER). readColumns() refuses them. */
export const RESULT_COLUMNS = new Set(["result", "outcome_prices", "winner", "resolved", "closed", "settlement_value", "expiration_value"]);

export async function readColumns(path, columns) {
  for (const c of columns) if (RESULT_COLUMNS.has(c)) throw new Error(`refusing to read result column '${c}' before the snapshot is frozen`);
  return parquetReadObjects({ file: await asyncBufferFromFile(path), compressors, columns });
}
export async function readRows(path, columns) {
  for (const c of columns) if (RESULT_COLUMNS.has(c)) throw new Error(`refusing to read result column '${c}' before the snapshot is frozen`);
  let rows; await parquetRead({ file: await asyncBufferFromFile(path), compressors, columns, onComplete: (r) => { rows = r; } });
  return rows;
}

/** Milliseconds since epoch from a parquet timestamp (Date, bigint nanos, number) or null -> NaN. */
export const ms = (v) => (v instanceof Date ? v.getTime() : typeof v === "bigint" ? Number(v / 1000000n) : v == null ? NaN : Number(v));

export const MIN = 60000, HOUR = 3600000, DAY = 86400000;

// ---- New York time ----
const nyFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const offCache = new Map();
/** New York offset from UTC in minutes (e.g. -300 or -240) at instant t (ms). Cached per UTC hour. */
export function nyOffsetMin(t) {
  const hk = Math.floor(t / HOUR);
  let off = offCache.get(hk);
  if (off === undefined) {
    const p = Object.fromEntries(nyFmt.formatToParts(hk * HOUR).filter((x) => x.type !== "literal").map((x) => [x.type, +x.value]));
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    off = Math.round((asUtc - hk * HOUR) / MIN);
    offCache.set(hk, off);
  }
  return off;
}
/** New York calendar date 'YYYY-MM-DD' of instant t. */
export function nyDate(t) { return new Date(t + nyOffsetMin(t) * MIN).toISOString().slice(0, 10); }
/** New York minute of day (0..1439) of instant t. */
export function nyMinuteOfDay(t) { const l = t + nyOffsetMin(t) * MIN; return Math.floor((((l % DAY) + DAY) % DAY) / MIN); }
/** The instant of New York wall time (date 'YYYY-MM-DD', minute of day). Handles DST by a two-step fix. */
export function nyWall(date, minuteOfDay = 0) {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d) + minuteOfDay * MIN;
  let t = guess - nyOffsetMin(guess) * MIN;
  t = guess - nyOffsetMin(t) * MIN;
  return t;
}
/** Add whole days to a 'YYYY-MM-DD' date. */
export function addDays(date, n) { const [y, m, d] = date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
/** Days between two 'YYYY-MM-DD' dates (b - a). */
export function dayDiff(a, b) { return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY); }
export function lastDayOfMonth(y, m1) { return new Date(Date.UTC(y, m1, 0)).getUTCDate(); }
export const iso = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : null);
export function fmtNY(t) { if (!Number.isFinite(t)) return "none"; const m = nyMinuteOfDay(t); return `${nyDate(t)} ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")} ET`; }

/** Deterministic PRNG (mulberry32) for samples and seeds. */
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
