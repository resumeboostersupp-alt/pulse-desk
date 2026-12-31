// New York Fed Staff Nowcast: the New York Fed's weekly model estimate of US real GDP growth for the current
// quarter, with its own 50% and 80% ranges, for questions on a quarter's GDP growth. Shown beside the Atlanta Fed's
// GDPNow figure (the gdpnow reader's own feed), since the two models often differ by half a point or more.
//
// Source: the Nowcast page (https://www.newyorkfed.org/research/policy/nowcast) is drawn by a script that loads one
// CSV per quarter from the bank's media library, e.g. .../Interactives/Data/NowCast/data/2026Q4.csv (about 45 KB,
// no key, checked 2026-12-02). Each weekly update is a block of rows (one per data release, with its effect on the
// estimate) closed by a summary row carrying the week's nowcast and its ranges, then sentences such as "The New
// York Fed Staff Nowcast for 2026:Q4 is 3.0%, with the 50% probability interval at [1.6, 4.5]%…".
//
// Context only, never a chance: the model's ranges are its own, and they have not been tested here. Two requests at
// most (the quarter's CSV, and the Atlanta Fed feed); each is kept for three hours, since both update once a week.

import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { matchGdpQuestion, meets, parseGdpNowFeed, parseThreshold, type GdpNow, type Threshold } from "./gdpnow.ts";

const BASE = "https://www.newyorkfed.org/medialibrary/Research/Interactives/Data/NowCast/data";
const PAGE = "https://www.newyorkfed.org/research/policy/nowcast";
const GDPNOW_FEED = "https://www.atlantafed.org/en/rss/GDPNow";
const KEEP_MS = 3 * 3600_000;
const STALE_DAYS = 21;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** One CSV line split into fields (double-quoted fields may hold commas and doubled quotes). */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export type NyNowcast = {
  value: number;
  date: string; // ISO day of the update, e.g. 2026-11-27
  band50: [number, number] | null;
  band80: [number, number] | null;
  previous: number | null;
  previousDate: string | null;
};

/** "27-Nov" and "2026" into "2026-11-27", or null. */
export function updateDay(update: string, year: string): string | null {
  const m = (update ?? "").trim().match(/^(\d{1,2})-([A-Za-z]{3})$/);
  const y = Number(year);
  if (!m || !Number.isInteger(y) || y < 2000) return null;
  const mon = MONTHS.indexOf(m[2].toLowerCase());
  if (mon < 0) return null;
  return `${y}-${String(mon + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

/** The newest weekly estimate in a quarter's CSV (and the one before it), or null when the file is not that shape. */
export function parseNyNowcast(csv: string): NyNowcast | null {
  if (typeof csv !== "string") return null;
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const head = splitCsvLine(lines[0]).map((h) => h.trim());
  const col = (name: string) => head.indexOf(name);
  const iUpdate = col("Update");
  const iNow = col("Nowcast");
  const iYear = col("Year");
  if (iUpdate < 0 || iNow < 0 || iYear < 0) return null;
  const i50l = col("50_lb"), i50u = col("50_ub"), i80l = col("80_lb"), i80u = col("80_ub");
  const num = (s: string | undefined) => (s != null && s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : null);
  // The last row with a nowcast in each update is that week's figure.
  const weeks: Array<{ date: string; value: number; b50: [number, number] | null; b80: [number, number] | null }> = [];
  for (const line of lines.slice(1)) {
    const f = splitCsvLine(line);
    const value = num(f[iNow]);
    if (value == null) continue;
    const date = updateDay(f[iUpdate], f[iYear]);
    if (!date) continue;
    const pair = (a: number, b: number): [number, number] | null => {
      const lo = num(f[a]);
      const hi = num(f[b]);
      return lo != null && hi != null && lo <= hi ? [lo, hi] : null;
    };
    const week = { date, value, b50: i50l >= 0 ? pair(i50l, i50u) : null, b80: i80l >= 0 ? pair(i80l, i80u) : null };
    const last = weeks[weeks.length - 1];
    if (last && last.date === date) weeks[weeks.length - 1] = week;
    else weeks.push(week);
  }
  if (!weeks.length) return null;
  weeks.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const cur = weeks[weeks.length - 1];
  const prev = weeks.length > 1 ? weeks[weeks.length - 2] : null;
  return { value: cur.value, date: cur.date, band50: cur.b50, band80: cur.b80, previous: prev?.value ?? null, previousDate: prev?.date ?? null };
}

const one = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

/** Our outcome labels whose range holds the figure; where the rules send a boundary value to the higher bracket, only that one. */
export function labelsHolding(q: OutsideQuestion, value: number): string[] {
  const parsed = q.outcomes
    .map((o) => ({ label: o.label, t: parseThreshold(o.label) }))
    .filter((o): o is { label: string; t: Threshold } => o.t !== null && meets(value, o.t));
  if (parsed.length > 1 && /higher (range )?bracket/i.test(q.rules)) {
    const lo = (t: Threshold) => (t.op === "range" ? t.lo : t.op === ">=" || t.op === ">" ? t.x : -Infinity);
    const best = parsed.reduce((a, b) => (lo(b.t) > lo(a.t) ? b : a));
    return [best.label];
  }
  return parsed.map((o) => o.label);
}

export function buildNyRead(q: OutsideQuestion, want: { quarter: number; year: number }, ny: NyNowcast, gdpNow: GdpNow | null, now: number): OutsideRead[] {
  const updated = Date.parse(`${ny.date}T16:00:00Z`);
  if (!Number.isFinite(updated) || now - updated > STALE_DAYS * 86400_000) return [];
  const inside = labelsHolding(q, ny.value);
  const change =
    ny.previous != null && ny.previousDate
      ? ` (${ny.value > ny.previous ? "up" : ny.value < ny.previous ? "down" : "unchanged"} from ${one(ny.previous)}% on ${ny.previousDate})`
      : "";
  const sameQuarter = gdpNow && gdpNow.quarter === want.quarter && gdpNow.year === want.year;
  const beside = sameQuarter
    ? ` For comparison, the Atlanta Fed's GDPNow model says ${gdpNow!.value}% (as of ${gdpNow!.onDate}).`
    : "";
  const band = ny.band50 ? ` The model puts a 50% chance on the figure landing between ${one(ny.band50[0])}% and ${one(ny.band50[1])}%${ny.band80 ? `, and 80% between ${one(ny.band80[0])}% and ${one(ny.band80[1])}%` : ""}: wide ranges, because a quarter's growth is hard to pin down early.` : "";
  return [{
    id: "nyfed-nowcast",
    source: "Federal Reserve Bank of New York (Staff Nowcast)",
    url: PAGE,
    label: `New York Fed Staff Nowcast of Q${want.quarter} ${want.year} US real GDP growth`,
    value: `${one(ny.value)}% at an annual rate, as of ${ny.date}${change}`,
    detail:
      `The New York Fed's staff model updates its estimate of the quarter's growth each Friday as new data come out; "annual rate" means the quarter's growth scaled up to a full year, the way the official figure is reported. ` +
      (inside.length ? `That figure falls in ${inside.map((l) => `"${l}"`).join(", ")}.` : "") +
      band +
      beside +
      ` It is a model estimate, not the official figure, and early in a quarter it can miss by a couple of points.`,
    asOf: new Date(Math.min(updated, now)).toISOString(), // a file put out early for a holiday carries the coming day: never later than the reading
  }];
}

// ---- fetching ----

const csvCache = new Map<string, { at: number; ny: NyNowcast | null }>();
let feedCache: { at: number; g: GdpNow | null } | null = null;

/** Clears the kept files (for tests). */
export function resetCache(): void {
  csvCache.clear();
  feedCache = null;
}

async function getText(url: string, accept: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "PulseDesk/1.0", Accept: accept }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    const text = await res.text();
    return /^\s*</.test(text) && accept.includes("csv") ? null : text;
  } catch {
    return null;
  }
}

/**
 * The quarter a question asks about, from the gdpnow matcher plus two guards of its own: the title itself must name
 * the quarter (a full-year question whose rules mention "the Q4 advance estimate" is not about the Q4 rate), and
 * full-year, negative-growth and recession wordings are refused.
 */
export function matchQuarterQuestion(q: OutsideQuestion): { quarter: number; year: number } | null {
  const ORD = ["first", "second", "third", "fourth"];
  const named = new Set<number>();
  for (const m of q.title.matchAll(/\bq([1-4])\b|\b([1-4])q\b|\b(first|second|third|fourth)[- ]quarter\b|\b20\d\d\s*q([1-4])\b/gi)) {
    named.add(Number(m[1] ?? m[2] ?? m[4] ?? ORD.indexOf((m[3] ?? "").toLowerCase()) + 1));
  }
  // Exactly one quarter in the title (a "Q4 vs Q3" comparison is another question).
  if (named.size !== 1) return null;
  if (/\bfull[- ]year\b|\bannual\b|\bnegative\b|\brecession\b|\bany quarter\b|\bconsecutive\b|\brevis|\bvs\.?\b|\bversus\b|\bthan q/i.test(q.title)) return null;
  if (/\bfull[- ]year\b/i.test(q.rules.slice(0, 400))) return null;
  const want = matchGdpQuestion(q);
  // The quarter must be the one the title names, not one the rules mention first.
  return want && named.has(want.quarter) ? want : null;
}

export const readNyNowcast: OutsideReader = async (question, now) => {
  try {
    const want = matchQuarterQuestion(question);
    if (!want) return [];
    const key = `${want.year}Q${want.quarter}`;
    let kept = csvCache.get(key);
    if (!kept || now - kept.at > KEEP_MS) {
      const csv = await getText(`${BASE}/${key}.csv`, "text/csv, text/plain");
      kept = { at: now, ny: csv ? parseNyNowcast(csv) : null };
      csvCache.set(key, kept);
    }
    if (!kept.ny) return [];
    if (!feedCache || now - feedCache.at > KEEP_MS) {
      const xml = await getText(GDPNOW_FEED, "application/rss+xml, application/xml, text/xml");
      feedCache = { at: now, g: xml ? parseGdpNowFeed(xml) : null };
    }
    return buildNyRead(question, want, kept.ny, feedCache.g, now);
  } catch {
    return [];
  }
};

export default readNyNowcast;
