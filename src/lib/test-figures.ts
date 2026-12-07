// Display helpers for showing a whole stored object (a results file, a register entry, a stored row) on a page.
// Pure. Nothing here changes a figure: long lists are shortened for the page and their true length is kept, numbers
// are only rounded when printed, and a key is only re-spelled as plain words.

/** A value that is safe to send to the page and to print. */
export type Trimmed = null | string | number | boolean | Trimmed[] | { [key: string]: Trimmed };

/** A list that was shortened: the first rows, and how many there really are. */
export const ROWS_KEY = "@rows";
export const TOTAL_KEY = "@total";

export const MAX_ROWS = 40;
export const MAX_BYTES = 60_000;
const MAX_DEPTH = 7;
const MAX_TEXT = 4000;
const TOO_DEEP = "(more detail in the file)";

const isPlain = (v: unknown): v is Record<string, unknown> => v != null && typeof v === "object" && !Array.isArray(v);

function trimOne(value: unknown, cap: number, depth: number, maxDepth: number): Trimmed | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === "string") return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  if (typeof value !== "object") return undefined;
  if (depth >= maxDepth) return TOO_DEEP;
  if (Array.isArray(value)) {
    const rows = value.slice(0, cap).map((v) => trimOne(v, cap, depth + 1, maxDepth) ?? null);
    return value.length > cap ? { [ROWS_KEY]: rows, [TOTAL_KEY]: value.length } : rows;
  }
  const out: Record<string, Trimmed> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    const t = trimOne(v, cap, depth + 1, maxDepth);
    if (t !== undefined) out[key] = t;
  }
  return out;
}

export type TrimResult = {
  figures: Trimmed;
  /** The most rows any list was allowed to keep. */
  rowCap: number;
  /** True when the page copy had to be cut harder than the usual cap to stay small. */
  cutHard: boolean;
};

/**
 * A copy of `value` small enough for a page: every list capped at `maxRows` (its true length kept beside it) and the
 * whole thing under `maxBytes` of JSON. When the usual cap is not enough the lists are capped harder, then the depth.
 */
export function trimFigures(value: unknown, maxRows = MAX_ROWS, maxBytes = MAX_BYTES): TrimResult {
  const tries: Array<[number, number]> = [[maxRows, MAX_DEPTH], [20, MAX_DEPTH], [10, MAX_DEPTH], [5, MAX_DEPTH], [3, 5], [2, 4], [1, 3], [1, 2]];
  for (const [cap, depth] of tries) {
    if (cap > maxRows) continue;
    const figures = trimOne(value, cap, 0, depth) ?? null;
    if (JSON.stringify(figures).length <= maxBytes) return { figures, rowCap: cap, cutHard: cap !== maxRows || depth !== MAX_DEPTH };
  }
  return { figures: "Too large to show here; see the file.", rowCap: 0, cutHard: true };
}

/** A shortened list as its rows and true length, or null when the value is not one. */
export function cutList(value: Trimmed): { rows: Trimmed[]; total: number } | null {
  if (!isPlain(value)) return null;
  const rows = value[ROWS_KEY];
  const total = value[TOTAL_KEY];
  return Array.isArray(rows) && typeof total === "number" && Object.keys(value).length === 2 ? { rows: rows as Trimmed[], total } : null;
}

/** A field name as plain words: "mustAlsoReport" becomes "Must also report", "amendment1" becomes "Amendment 1". */
export function plainKey(key: string): string {
  const words = String(key)
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/(\d)([A-Za-z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  if (!words) return "–";
  const lower = words
    .split(" ")
    .map((w) => (/^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase()))
    .join(" ");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** A number for the page: whole numbers as they are (grouped from 10,000 up), others rounded to a sensible length. */
export function plainNumber(x: number): string {
  if (!Number.isFinite(x)) return "–";
  if (Number.isInteger(x)) return Math.abs(x) >= 10000 ? x.toLocaleString("en-US") : String(x);
  const a = Math.abs(x);
  if (a >= 1000) return x.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (a >= 100) return x.toFixed(1);
  if (a >= 1) return x.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  if (a >= 0.001) return x.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  return String(Number(x.toPrecision(3)));
}

/** One value as a short piece of text; null, missing and non-numbers print as a dash. */
export function plainValue(v: unknown): string {
  if (v == null || v === "") return "–";
  if (typeof v === "number") return plainNumber(v);
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "string") return v;
  return "–";
}

export const isSimple = (v: unknown): v is null | string | number | boolean => v == null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/** True for a row whose every value is a single figure or word, so a list of them can be printed as a table. */
export const isFlatRow = (v: unknown): v is Record<string, null | string | number | boolean> => isPlain(v) && cutList(v as Trimmed) == null && Object.keys(v).length > 0 && Object.values(v).every(isSimple);

/** The column names of a list of flat rows, in first-seen order. */
export function columnsOf(rows: Array<Record<string, unknown>>): string[] {
  const seen: string[] = [];
  for (const row of rows) for (const key of Object.keys(row)) if (!seen.includes(key)) seen.push(key);
  return seen;
}

// ------------------------------------------------------------------ a register entry, as labelled parts

/** Plain headings for the register's usual fields, in the order they are shown. Any other field gets its own name in plain words. */
const REGISTER_LABELS: Array<[key: string, label: string]> = [
  ["passRule", "What passes"],
  ["kill", "What kills it"],
  ["placebo", "Placebo (the same test on something that should show nothing)"],
  ["mustAlsoReport", "Also reported"],
  ["barNote", "About the bar it has to clear"],
  ["power", "Power (how likely the test was to catch a real effect)"],
  ["test", "How it is tested"],
  ["data", "Data"],
  ["why", "Why"],
  ["display", "How it is shown on the site"],
];
/** Fields the page already shows elsewhere. */
const SHOWN_ALREADY = new Set(["id", "registered", "claim"]);

export const isAmendmentKey = (key: string) => /^amend/i.test(key) || /Amendment$/.test(key);

export type RegisterField = { key: string; label: string; amendment: boolean; value: Trimmed };

/** Every field of one register entry beyond its id, date and claim: the usual ones first, then amendments, then the rest. */
export function registerFields(entry: Record<string, unknown>): RegisterField[] {
  const out: RegisterField[] = [];
  const add = (key: string, label: string, amendment: boolean) => {
    const v = entry[key];
    if (v == null || v === "" || (Array.isArray(v) && v.length === 0)) return;
    // Register prose may name NaN as a word (e.g. "a missing day gives NaN"); people read "not a number". Figures are
    // not touched here: a NaN in a figure is still refused by trimFigures and by the test-figures guard.
    const shown = typeof v === "string" ? v.replace(/\bNaN\b/g, "not a number") : v;
    out.push({ key, label, amendment, value: trimFigures(shown, MAX_ROWS, 20_000).figures });
  };
  const named = new Set(REGISTER_LABELS.map(([k]) => k));
  for (const [key, label] of REGISTER_LABELS) add(key, label, false);
  const rest = Object.keys(entry).filter((k) => !named.has(k) && !SHOWN_ALREADY.has(k));
  for (const key of rest.filter(isAmendmentKey)) add(key, plainKey(key), true);
  for (const key of rest.filter((k) => !isAmendmentKey(k))) add(key, plainKey(key), false);
  return out;
}
