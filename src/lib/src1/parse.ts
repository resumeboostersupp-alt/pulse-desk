// Free sources, round 1 of 10 (owner 2026-12-24: "10 rounds of trying to add as many free sources as possible").
// Pure parsers and addresses for the round's three readers. No request, no clock, no key anywhere here.
//
//   Chicago Fed Labor Market Indicators (api.data.chicagofed.org/CFLMI, already-read host): the bank's real-time
//     forecast of the BLS unemployment rate, published twice a month ahead of the jobs report.
//   Sleeper (api.sleeper.app): the NFL players fantasy managers add and drop most in the last 24 hours, and each
//     player's injury status, a second source beside nflverse's injury report.
//   RocketLaunch.Live (fdo.rocketlaunch.live): the next five launches it lists, a second schedule beside Launch
//     Library 2 for the launch questions.
//
// Formats. Sleeper's two answers are as its own docs show them (docs.sleeper.com, read 2026-12-24). The Chicago Fed's
// table.csv head was printed by the src1 dry probe (2026-12-25T06:01Z; layout 3 below, src2). RocketLaunch.Live's
// next-five feed was not seen from a builder's machine (data is read only by the
// deployed site): the parsers find fields and columns by name, and a shape they do not know parses to nothing (the
// kept copy stays, the dry probe route prints what came), never to a wrong figure.

// ------------------------------------------------------------------ Chicago Fed Labor Market Indicators
export const CFLMI_HOST = "api.data.chicagofed.org";
/** The download centre's table (listed by data.chicagofed.org/cfed-drm-chicago/CFLMI). */
export const CFLMI_CSV = "https://api.data.chicagofed.org/CFLMI/table.csv";
export const CFLMI_PAGE = "https://www.chicagofed.org/research/data/chicago-fed-labor-market-indicators/latest-release";

/**
 * One month of the indicators: the forecast of the BLS unemployment rate and the two flow rates beside it, in %.
 * The release fields are set only by the long layout (one row per release and month, src2 2026-12-25): which release
 * the figures come from (Advance or Final), the month it estimated, the week its data end, and the bank's
 * flow-consistent unemployment rate.
 */
export type CflmiMonth = {
  month: string; forecast: number | null; layoffs: number | null; hiring: number | null;
  flow?: number | null; report?: string | null; estimateMonth?: string | null; weekEnding?: string | null;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad2 = (n: number) => String(n).padStart(2, "0");

/** One CSV line into cells: quoted cells may hold commas and doubled quotes. Pure. */
export function csvCells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** A percent cell: "4.4", "4.4%", "+0.1" or "4.4*"; blank, "NA", "–" or anything else is null (never zero). */
export function pctCell(s: string | undefined): number | null {
  if (s == null) return null;
  const t = s.replace(/[%*\s]/g, "");
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  const x = Number(t);
  return Number.isFinite(x) && x > -50 && x < 100 ? x : null;
}

/**
 * A month cell into "YYYY-MM": "2026-11", "2026-11-01", "11/2026", "11/1/2026", "Nov 2026", "November 2026",
 * "Nov `26", "Nov-26". A bare "Nov" takes `yearHint`. Null when it is not a month.
 */
export function monthCell(s: string, yearHint: number | null = null): string | null {
  const t = s.trim().replace(/[`'’]/g, " ").replace(/\s+/g, " ");
  let m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(t);
  if (m && +m[2] >= 1 && +m[2] <= 12) return `${m[1]}-${pad2(+m[2])}`;
  m = /^(\d{1,2})\/(?:\d{1,2}\/)?(\d{4})$/.exec(t);
  if (m && +m[1] >= 1 && +m[1] <= 12) return `${m[2]}-${pad2(+m[1])}`;
  m = /^([A-Za-z]{3,9})\.?[ -]?(\d{2}|\d{4})?$/.exec(t);
  if (m) {
    const i = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    if (i < 0 || (m[1].length > 3 && !"january february march april may june july august september october november december sept".split(" ").some((w) => w.startsWith(m![1].toLowerCase())))) return null;
    const y = m[2] ? (m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2])) : yearHint;
    return y ? `${y}-${pad2(i + 1)}` : null;
  }
  return null;
}

const isForecast = (label: string) => /unemployment/i.test(label) && /forecast/i.test(label);
const isLayoffs = (label: string) => /layoff|separation/i.test(label);
const isHiring = (label: string) => /hiring/i.test(label);

/**
 * The Chicago Fed's table, whichever way round it is laid out:
 *  - months down the first column, one column per indicator (headers name the indicator), or
 *  - one row per indicator (its first cell names it), one column per month (headers are months, newest first or last;
 *    a header with no year takes the year of its neighbour, as the bank's CARTS table writes "Oct `26,Sep,Aug").
 * Months are returned oldest first. Rows with no forecast are kept only when a flow rate is there. Pure.
 */
export function parseCflmiTable(csv: string): CflmiMonth[] {
  const lines = csv.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim().length);
  if (lines.length < 2) return [];
  const rows = lines.map(csvCells);
  const long = parseCflmiLong(rows);
  if (long) return long;
  const byMonth = new Map<string, CflmiMonth>();
  const get = (month: string) => byMonth.get(month) ?? (byMonth.set(month, { month, forecast: null, layoffs: null, hiring: null }), byMonth.get(month)!);
  // Layout 1: a header naming the forecast column.
  const hi = rows.findIndex((r) => r.some((c) => isForecast(c)));
  const headerRowIsLabels = hi >= 0 && rows[hi].findIndex((c) => isForecast(c)) > 0 && rows.slice(hi + 1).some((r) => monthCell(r[0] ?? "") != null);
  if (headerRowIsLabels) {
    const h = rows[hi];
    const fc = h.findIndex((c) => isForecast(c));
    const lc = h.findIndex((c, i) => i > 0 && isLayoffs(c));
    const hc = h.findIndex((c, i) => i > 0 && isHiring(c));
    for (const r of rows.slice(hi + 1)) {
      const month = monthCell(r[0] ?? "");
      if (!month) continue;
      const row = get(month);
      row.forecast = pctCell(r[fc]);
      if (lc > 0) row.layoffs = pctCell(r[lc]);
      if (hc > 0) row.hiring = pctCell(r[hc]);
    }
  } else {
    // Layout 2: a header of months, rows labelled by their first cell.
    const mi = rows.findIndex((r) => r.slice(1).filter((c) => monthCell(c, 2000) != null).length >= 2);
    if (mi < 0) return [];
    const head = rows[mi];
    // Years: carry the nearest written year along, counting months down (newest first) or up.
    const parsed: Array<string | null> = head.map((c, i) => (i === 0 ? null : monthCell(c)));
    const firstYearIdx = parsed.findIndex((m) => m != null);
    if (firstYearIdx < 0) return [];
    const months: Array<string | null> = head.map(() => null);
    const plain = head.map((c, i) => (i === 0 ? -1 : MONTHS.indexOf(c.trim().slice(0, 3).toLowerCase())));
    let [y, mo] = parsed[firstYearIdx]!.split("-").map(Number);
    months[firstYearIdx] = parsed[firstYearIdx];
    const next = plain[firstYearIdx + 1];
    const descending = next >= 0 ? (next + 1 === mo - 1 || (mo === 1 && next === 11)) : true;
    for (let i = firstYearIdx + 1; i < head.length; i++) {
      if (parsed[i]) { months[i] = parsed[i]; [y, mo] = parsed[i]!.split("-").map(Number); continue; }
      if (plain[i] < 0) continue;
      const want = plain[i] + 1;
      if (descending && want > mo) y -= 1;
      if (!descending && want < mo) y += 1;
      mo = want;
      months[i] = `${y}-${pad2(mo)}`;
    }
    for (const r of rows.slice(mi + 1)) {
      const label = r[0] ?? "";
      const field = isForecast(label) ? "forecast" : isLayoffs(label) ? "layoffs" : isHiring(label) ? "hiring" : null;
      if (!field) continue;
      for (let i = 1; i < r.length; i++) {
        const month = months[i];
        if (!month) continue;
        const x = pctCell(r[i]);
        if (x != null) get(month)[field] = x;
      }
    }
  }
  return [...byMonth.values()].filter((r) => r.forecast != null || r.layoffs != null || r.hiring != null).sort((a, b) => a.month.localeCompare(b.month));
}

/** Report types, weakest first: a Final release replaces the Advance one for the same estimate month. */
const REPORT_RANK = (t: string) => (/final/i.test(t) ? 2 : /advance/i.test(t) ? 1 : 0);
const isoDay = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s.trim()) ? s.trim() : null);

/**
 * Layout 3, the table as the bank's download centre serves it (seen by the src1 dry probe, 2026-12-25T06:01Z):
 *   "Report Type","Estimate Month","Reference Week Ending","Period Type","Period Date",
 *   "Real-Time Unemployment Rate Forecast","Layoffs and Other Separations Rate","Hiring Rate for Unemployed Workers",
 *   "Flow-Consistent Unemployment Rate"
 * one row per release (Advance or Final, for an estimate month and a reference week) and period month. Each month
 * keeps the row of its newest release: the latest estimate month, then the latest reference week, then Final over
 * Advance, then a "Latest Release" period type over any other. Null when the header is not this layout. Pure.
 */
function parseCflmiLong(rows: string[][]): CflmiMonth[] | null {
  const hi = rows.findIndex((r) => r.some((c) => /period\s*date/i.test(c)) && r.some((c) => isForecast(c)));
  if (hi < 0) return null;
  const h = rows[hi];
  const col = (re: RegExp) => h.findIndex((c) => re.test(c));
  const pc = col(/period\s*date/i);
  const fc = col(/unemployment.*forecast|forecast.*unemployment/i);
  const lc = col(/layoff|separation/i);
  const hc = col(/hiring/i);
  const flc = col(/flow.?consistent/i);
  const rc = col(/report\s*type/i);
  const ec = col(/estimate\s*month/i);
  const wc = col(/reference\s*week/i);
  const tc = col(/period\s*type/i);
  const at = (r: string[], i: number) => (i >= 0 ? r[i] : undefined);
  const best = new Map<string, { key: string; row: CflmiMonth }>();
  for (const r of rows.slice(hi + 1)) {
    const month = monthCell(at(r, pc) ?? "");
    if (!month) continue;
    const report = at(r, rc)?.trim() || null;
    const estimateMonth = monthCell(at(r, ec) ?? "");
    const weekEnding = isoDay(at(r, wc));
    const latestType = /latest/i.test(at(r, tc) ?? "") ? 1 : 0;
    // Sortable as text: estimate month, reference week, report rank, period type.
    const key = `${estimateMonth ?? "0000-00"}|${weekEnding ?? "0000-00-00"}|${REPORT_RANK(report ?? "")}|${latestType}`;
    const row: CflmiMonth = { month, forecast: pctCell(at(r, fc)), layoffs: pctCell(at(r, lc)), hiring: pctCell(at(r, hc)), flow: pctCell(at(r, flc)), report, estimateMonth, weekEnding };
    if (row.forecast == null && row.layoffs == null && row.hiring == null) continue;
    const had = best.get(month);
    if (!had || key > had.key) best.set(month, { key, row });
  }
  return [...best.values()].map((b) => b.row).sort((a, b) => a.month.localeCompare(b.month));
}

/** The newest month with a forecast, and the month before it. Pure. */
export function cflmiLatest(rows: readonly CflmiMonth[]): { latest: CflmiMonth | null; previous: CflmiMonth | null } {
  const with_ = rows.filter((r) => r.forecast != null);
  return { latest: with_.at(-1) ?? null, previous: with_.at(-2) ?? null };
}

export const monthWords = (ym: string): string => {
  const [y, m] = ym.split("-").map(Number);
  return `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m - 1] ?? "?"} ${y}`;
};

// ------------------------------------------------------------------ Sleeper
export const SLEEPER_HOST = "api.sleeper.app";
export const SLEEPER_PAGE = "https://sleeper.com/";
/** docs.sleeper.com: "Please use this call sparingly, as it is intended only to be used once per day at most". */
export const SLEEPER_PLAYERS = "https://api.sleeper.app/v1/players/nfl";
export const sleeperTrendingUrl = (kind: "add" | "drop", hours = 24, limit = 25) => `https://api.sleeper.app/v1/players/nfl/trending/${kind}?lookback_hours=${hours}&limit=${limit}`;

export type SleeperTrend = { id: string; count: number };
export type SleeperPlayer = { id: string; name: string; team: string | null; position: string | null; injury: string | null; newsAt: string | null };

/** The trending list: [{ player_id, count }]. Pure. */
export function parseSleeperTrending(json: unknown): SleeperTrend[] {
  if (!Array.isArray(json)) return [];
  const out: SleeperTrend[] = [];
  for (const r of json) {
    const id = r && typeof r === "object" ? (r as Record<string, unknown>).player_id : null;
    const count = r && typeof r === "object" ? Number((r as Record<string, unknown>).count) : NaN;
    if ((typeof id === "string" || typeof id === "number") && Number.isFinite(count) && count >= 0) out.push({ id: String(id), count });
  }
  return out;
}

/** The offence positions the props questions ask about. */
export const SLEEPER_POSITIONS = new Set(["QB", "RB", "WR", "TE", "K"]);

/**
 * The players file (an object keyed by Sleeper id), cut to what the site keeps: every listed id in `keep`, plus every
 * active offence player on a team with an injury status. Pure.
 */
export function parseSleeperPlayers(json: unknown, keep: ReadonlySet<string> = new Set()): SleeperPlayer[] {
  if (!json || typeof json !== "object" || Array.isArray(json)) return [];
  const out: SleeperPlayer[] = [];
  for (const [id, raw] of Object.entries(json as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const p = raw as Record<string, unknown>;
    const str = (k: string) => (typeof p[k] === "string" && (p[k] as string).trim() ? (p[k] as string).trim() : null);
    const position = str("position");
    const team = str("team");
    const injury = str("injury_status");
    const wanted = keep.has(id) || (injury != null && team != null && position != null && SLEEPER_POSITIONS.has(position));
    if (!wanted) continue;
    const name = str("full_name") ?? [str("first_name"), str("last_name")].filter(Boolean).join(" ");
    if (!name) continue;
    const news = Number(p.news_updated);
    out.push({ id, name, team, position, injury, newsAt: Number.isFinite(news) && news > 1e12 ? new Date(news).toISOString() : null });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export type SleeperTrendRow = SleeperTrend & { name: string | null; team: string | null; position: string | null; injury: string | null };
/** Names on a trending list from the kept players; an id the players file does not hold keeps a null name. Pure. */
export function nameTrends(trends: readonly SleeperTrend[], players: readonly SleeperPlayer[]): SleeperTrendRow[] {
  const by = new Map(players.map((p) => [p.id, p]));
  return trends.map((t) => {
    const p = by.get(t.id);
    return { ...t, name: p?.name ?? null, team: p?.team ?? null, position: p?.position ?? null, injury: p?.injury ?? null };
  });
}

// ------------------------------------------------------------------ RocketLaunch.Live
export const RLL_HOST = "fdo.rocketlaunch.live";
/** rocketlaunch.live/api: "The next five launches are accessible freely using the following HTTP GET shortcut request". */
export const RLL_NEXT5 = "https://fdo.rocketlaunch.live/json/launches/next/5";
export const RLL_PAGE = "https://www.rocketlaunch.live/";

export type RllLaunch = { id: string; name: string; provider: string | null; vehicle: string | null; location: string | null; /** ISO, when a time is set (t0, else the window's opening). */ at: string | null; /** The day it is listed for (YYYY-MM-DD, UTC), when only a date is known. */ day: string | null; dateText: string | null };

/** The next-five feed: { result: [ ... ] }. Fields found by name; a launch with no name is skipped. Pure. */
export function parseRllNext(json: unknown): RllLaunch[] {
  const list = json && typeof json === "object" ? (json as Record<string, unknown>).result : null;
  if (!Array.isArray(list)) return [];
  const name = (o: unknown) => (o && typeof o === "object" && typeof (o as Record<string, unknown>).name === "string" ? ((o as Record<string, unknown>).name as string) : null);
  const out: RllLaunch[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const title = typeof r.name === "string" ? r.name.trim() : "";
    if (!title) continue;
    const iso = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null);
    const at = iso(r.t0) ?? iso(r.win_open);
    const sort = Number(r.sort_date);
    const est = r.est_date && typeof r.est_date === "object" ? (r.est_date as Record<string, unknown>) : null;
    const estDay = est && Number(est.year) > 2000 && Number(est.month) >= 1 && Number(est.day) >= 1 ? `${Number(est.year)}-${pad2(Number(est.month))}-${pad2(Number(est.day))}` : null;
    const day = at ? at.slice(0, 10) : estDay ?? (Number.isFinite(sort) && sort > 1e9 ? new Date(sort * 1000).toISOString().slice(0, 10) : null);
    const pad = r.pad && typeof r.pad === "object" ? (r.pad as Record<string, unknown>) : null;
    out.push({ id: String(r.id ?? r.slug ?? title), name: title, provider: name(r.provider), vehicle: name(r.vehicle), location: name(pad?.location) ?? name(pad), at, day, dateText: typeof r.date_str === "string" ? r.date_str : null });
  }
  return out;
}

/** The listed launch that a vehicle's name (Launch Library's words, e.g. /\bstarship\b/i) points to, soonest first. Pure. */
export function rllFor(launches: readonly RllLaunch[], words: RegExp): RllLaunch | null {
  return launches.find((l) => words.test(`${l.vehicle ?? ""} ${l.name}`)) ?? null;
}
