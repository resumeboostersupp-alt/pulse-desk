// USDA NASS's weekly Crop Progress report, keyless, from USDA's ESMIS library (the same library the WASDE reader uses).
// The publication page lists every release, newest first, each with a PDF, a text file and a zip:
//   https://esmis.nal.usda.gov/publication/crop-progress
//   https://esmis.nal.usda.gov/sites/default/release-files/<id>/prog<WW><YY>.txt
// Checked from this machine on 2026-12-08: both answered 200 with no key. Released Mondays at 4 PM Eastern from
// early April to the end of November; the last report of a season says so. Public domain (US government work);
// credited as "USDA NASS Crop Progress". The Quick Stats API needs a key and is not used.
//
// Read: national (the "<n> States" row) condition for corn, soybeans and winter wheat (all five classes, the week
// before and the year before) and each progress stage the report carries for them (this week, the week before, the
// same week last year and the 5-year average). In the text tables "-" stands for zero (the report's own footnote);
// "(NA)", "(D)", "(X)" or a missing cell is null, never zero. Pure.

export const ESMIS_HOST = "https://esmis.nal.usda.gov";
export const CROP_PROGRESS_PAGE = `${ESMIS_HOST}/publication/crop-progress`;
export const CROP_CREDIT = "Source: USDA NASS Crop Progress (weekly report, public domain).";

export const CROPS = [
  { key: "Corn", label: "Corn" },
  { key: "Soybeans", label: "Soybeans" },
  { key: "Winter Wheat", label: "Winter wheat" },
] as const;

export type CropClasses = { veryPoor: number | null; poor: number | null; fair: number | null; good: number | null; excellent: number | null };
export type CropStage = { stage: string; pct: number | null; prevWeek: number | null; lastYear: number | null; avg5: number | null };
export type CropRead = {
  crop: string;
  /** Week ending of the condition table (YYYY-MM-DD), null when the report has none for this crop. */
  weekEnding: string | null;
  /** Good + excellent, %; null if either class is missing. */
  goodExcellent: number | null;
  poorVeryPoor: number | null;
  classes: CropClasses | null;
  goodExcellentPrevWeek: number | null;
  goodExcellentYearAgo: number | null;
  progress: CropStage[];
  /** Week ending of the progress tables (YYYY-MM-DD). */
  progressWeek: string | null;
  /** The report this row came from: its release date, its text file and its end-of-season sentence (see CropReport). */
  released: string | null;
  reportUrl: string | null;
  seasonNote: string | null;
};
export type CropReport = {
  /** The report's own "Released <date>" (YYYY-MM-DD). */
  released: string | null;
  url: string;
  crops: CropRead[];
  /** Crops on the list that this report does not cover (out of season). */
  notIn: string[];
  /** The report's own end-of-season sentence, when it is the last report of the year. */
  seasonNote: string | null;
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** "November 29, 2026" to "2026-11-29". */
export function usDate(s: string | null | undefined): string | null {
  const m = /([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/.exec(s ?? "");
  if (!m) return null;
  const i = MONTHS.indexOf(m[1].toLowerCase());
  return i < 0 ? null : `${m[3]}-${String(i + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

/** The newest release's text file on the ESMIS publication page, by the release's own date (not its place). Pure. */
export function latestCropProgressTxt(html: unknown): { url: string; date: string } | null {
  if (typeof html !== "string") return null;
  let best: { url: string; date: string } | null = null;
  for (const row of html.split(/<tr[\s>]/).slice(1)) {
    const d = /<time datetime="(\d{4}-\d{2}-\d{2})/.exec(row)?.[1];
    const href = /href="([^"]*\/prog\d{4}\.txt)"/.exec(row)?.[1];
    if (!d || !href) continue;
    const url = href.startsWith("http") ? href : `${ESMIS_HOST}${href.startsWith("/") ? "" : "/"}${href}`;
    if (!url.startsWith(`${ESMIS_HOST}/`)) continue;
    if (!best || d > best.date) best = { url, date: d };
  }
  return best;
}

/** One cell: "-" is zero by the report's footnote; a number is itself; anything else ("(NA)", "(D)", blank) is null. */
export function cropCell(s: string | null | undefined): number | null {
  const t = (s ?? "").trim();
  if (t === "-") return 0;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

type Table = { title: string; lines: string[] };
const TITLE = /^(Corn|Soybeans?|Winter Wheat) (.+?) - Selected States/;

/** Cuts the report into tables: a title line through the line before the next title. */
function tables(text: string): Table[] {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\r$/, ""));
  const out: Table[] = [];
  let cur: Table | null = null;
  for (const l of lines) {
    if (/ - Selected States/.test(l) && /^\S/.test(l)) {
      cur = { title: l, lines: [] };
      out.push(cur);
      continue;
    }
    if (/^Crop Progress and Condition Tables Expected/.test(l) || /^Statistical Methodology/.test(l)) cur = null;
    if (cur) cur.lines.push(l);
  }
  return out;
}

/** Column boundaries from the header line holding "State", and each column's joined header text. */
function columns(t: Table): { cuts: number[]; heads: string[] } | null {
  const stateLine = t.lines.find((l) => /^\s*State\s*:/.test(l));
  if (!stateLine) return null;
  const cuts: number[] = [];
  for (let i = 0; i < stateLine.length; i++) if (stateLine[i] === ":") cuts.push(i);
  if (!cuts.length) return null;
  const same = (l: string) => {
    const c: number[] = [];
    for (let i = 0; i < l.length; i++) if (l[i] === ":") c.push(i);
    return c.length === cuts.length && c.every((x, i) => x === cuts[i]);
  };
  const heads = cuts.map(() => "");
  for (const l of t.lines) {
    if (/^-{10,}/.test(l)) {
      if (heads.some((h) => h)) break;
      continue;
    }
    if (!same(l) || /^[\s:-]+$/.test(l)) continue;
    cuts.forEach((c, i) => {
      const cell = l.slice(c + 1, cuts[i + 1] ?? l.length).trim();
      if (cell) heads[i] = `${heads[i]} ${cell}`.trim();
    });
  }
  return { cuts, heads };
}

/** A labelled row's cells, assigned to columns by where each figure sits (a missing figure leaves its cell null). */
function rowCells(t: Table, cuts: number[], label: RegExp): Array<number | null> | null {
  const l = t.lines.find((x) => label.test(x));
  if (!l) return null;
  const cells: Array<string | null> = cuts.map(() => null);
  for (const m of l.matchAll(/\S+/g)) {
    const start = m.index ?? 0;
    if (start <= cuts[0]) continue;
    const mid = start + m[0].length / 2;
    let col = -1;
    for (let i = 0; i < cuts.length; i++) if (mid > cuts[i]) col = i;
    if (col >= 0 && cells[col] == null) cells[col] = m[0];
  }
  return cells.map((c) => cropCell(c));
}

const NATIONAL = /^\s*\d+ States\s*\.*\s*:/;
const sum = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : a + b);

/** One Crop Progress text report: national condition and progress for corn, soybeans and winter wheat. Pure. */
export function parseCropProgress(text: unknown, url = ""): CropReport | null {
  if (typeof text !== "string" || !/Crop Progress/.test(text) || !/National Agricultural Statistics Service/.test(text)) return null;
  const released = usDate(/Released\s+([A-Za-z]+\s+\d{1,2},\s*\d{4})/.exec(text)?.[1]);
  const byCrop = new Map<string, CropRead>();
  for (const t of tables(text)) {
    const m = TITLE.exec(t.title);
    if (!m) continue;
    const crop = CROPS.find((c) => c.key === (m[1] === "Soybean" ? "Soybeans" : m[1]))!;
    const what = m[2].trim();
    const cols = columns(t);
    if (!cols) continue;
    const r = byCrop.get(crop.key) ?? { crop: crop.label, weekEnding: null, goodExcellent: null, poorVeryPoor: null, classes: null, goodExcellentPrevWeek: null, goodExcellentYearAgo: null, progress: [], progressWeek: null, released: null, reportUrl: null, seasonNote: null };
    byCrop.set(crop.key, r);
    if (/^Condition$/i.test(what)) {
      // Columns: State, Very poor, Poor, Fair, Good, Excellent. Placed by their header words, not by count.
      const at = (re: RegExp) => cols.heads.findIndex((h) => re.test(h));
      const ix = { veryPoor: at(/^very poor$/i), poor: at(/^poor$/i), fair: at(/^fair$/i), good: at(/^good$/i), excellent: at(/^excellent$/i) };
      const pick = (cells: Array<number | null> | null): CropClasses | null =>
        cells ? { veryPoor: ix.veryPoor >= 0 ? cells[ix.veryPoor] : null, poor: ix.poor >= 0 ? cells[ix.poor] : null, fair: ix.fair >= 0 ? cells[ix.fair] : null, good: ix.good >= 0 ? cells[ix.good] : null, excellent: ix.excellent >= 0 ? cells[ix.excellent] : null } : null;
      const now = pick(rowCells(t, cols.cuts, NATIONAL));
      const wk = pick(rowCells(t, cols.cuts, /^\s*Previous week\s*\.*\s*:/));
      const yr = pick(rowCells(t, cols.cuts, /^\s*Previous year\s*\.*\s*:/));
      const weekLine = `${t.title} ${t.lines[0] ?? ""}`;
      r.weekEnding = usDate(/Week Ending\s+(.+)/i.exec(weekLine)?.[1]);
      r.classes = now;
      r.goodExcellent = sum(now?.good, now?.excellent);
      r.poorVeryPoor = sum(now?.poor, now?.veryPoor);
      r.goodExcellentPrevWeek = sum(wk?.good, wk?.excellent);
      r.goodExcellentYearAgo = sum(yr?.good, yr?.excellent);
    } else {
      // Columns after the state: the same week a year ago, last week, this week, the 5-year average (NASS's fixed
      // order; the last column's header must say "Average").
      const cells = rowCells(t, cols.cuts, NATIONAL);
      if (!cells || cols.heads.length !== 4 || !/average/i.test(cols.heads[3])) continue;
      r.progress.push({ stage: what.toLowerCase(), lastYear: cells[0], prevWeek: cells[1], pct: cells[2], avg5: cells[3] });
      r.progressWeek ??= usDate(cols.heads[2]);
    }
  }
  const crops = CROPS.map((c) => byCrop.get(c.key)).filter((x): x is CropRead => !!x && (x.classes != null || x.progress.length > 0));
  if (!crops.length) return null;
  const notIn = CROPS.filter((c) => !crops.some((x) => x.crop === c.label)).map((c) => c.label);
  const flat = text.replace(/\s+/g, " ");
  const seasonNote = /last weekly Crop Progress report/i.test(flat) ? (/(The first weekly report for \d{4} will be released in [^.]+\.)/.exec(flat)?.[1] ?? "This is the last weekly report of the season.") : null;
  for (const c of crops) Object.assign(c, { released, reportUrl: url || null, seasonNote });
  return { released, url, crops, notIn, seasonNote };
}
