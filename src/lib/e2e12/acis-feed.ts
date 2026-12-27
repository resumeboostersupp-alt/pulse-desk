// e2e12 (owner 2026-12-27: "If we get rejected, try to find an alternative free source that gets the same or similar
// data"; register 2026-12-27-e2e12-climate-store-acis-feed). api.weather.gov stays refused to the climate-report store.
// The candidates, in the owner's order:
//   1. NOAA NCEI daily summaries (www.ncei.noaa.gov, declared): free, no key, robots allows /access/services, but its
//      newest day was 10-11 days behind on 2026-12-27 (KLAX 12-16, KPVD 12-15), so it cannot carry the month so far
//      (register 2026-12-27-e2e12-climate-store-ncei-feed: its switch never goes on).
//   2. ACIS (data.rcc-acis.org, the NOAA Regional Climate Centers' archive, declared: connections.ts "acis", the Weather
//      page's station history): free, no key, no rule in robots, its documentation bars nothing; yesterday's figures.
// ACIS is not the document Kalshi settles on (the NWS climate report), so the dry read shows how often it agrees with
// the stored reports on history before its switch goes on. Pure: no request, no database, no clock.

/** The stations the feed stores (the rain stations: the amended records read only these). */
export const ACIS_FEED_STATIONS = ["KLAX", "KPVD"] as const;
export const ACIS_SWITCH_KEY = "climate-acis-feed";
export const ACIS_HOST = "data.rcc-acis.org";
/** The feed asks at most this often (all its stations in one run). */
export const ACIS_EVERY_MS = 6 * 3600_000;
/** Days asked per station: the 35 before the UTC day. */
export const ACIS_DAYS = 35;

export type AcisDay = { day: string; high: number | null; low: number | null; precip: number | null; trace: boolean };

const whole = (v: unknown): number | null => (typeof v === "string" && /^-?\d{1,3}$/.test(v.trim()) ? Number(v.trim()) : null);

/** One StnData body (elems maxt, mint, pcpn) as days. "M" and flagged values ("0.10A", "S") are no figure; "T" is a trace. */
export function parseAcisDays(body: unknown): AcisDay[] {
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const out: AcisDay[] = [];
  for (const row of data) {
    if (!Array.isArray(row) || typeof row[0] !== "string" || !/^\d{4}-\d\d-\d\d$/.test(row[0])) continue;
    const p = typeof row[3] === "string" ? row[3].trim() : "";
    const trace = p === "T";
    const precip = trace ? 0 : /^\d+(\.\d+)?$/.test(p) ? Math.round(Number(p) * 100) / 100 : null;
    const d: AcisDay = { day: row[0], high: whole(row[1]), low: whole(row[2]), precip, trace };
    if (d.high == null && d.low == null && d.precip == null) continue;
    out.push(d);
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/** The request body for one station. */
export const acisBody = (station: string, start: string, end: string) =>
  JSON.stringify({ sid: station, sdate: start, edate: end, elems: [{ name: "maxt" }, { name: "mint" }, { name: "pcpn" }] });

/** A stored climate report day as the agreement reads it. */
export type ReportDay = { station: string; day: string; high: number | null; low: number | null; precip: number | null; trace: boolean };
export type Agreement = { pairs: number; high: { both: number; exact: number }; low: { both: number; exact: number }; precip: { both: number; exact: number }; differs: Array<{ station: string; day: string; field: "high" | "low" | "precip"; report: number | string; other: number | string }> };

/**
 * How often another source's days agree with the stored climate reports, exactly: whole degrees for the high and low,
 * precipitation to 0.01 inch, a trace equal to a trace or to 0. Only station-days both hold a figure for count.
 */
export function agreement(reports: ReportDay[], other: Array<{ station: string } & AcisDay>, maxListed = 20): Agreement {
  const by = new Map(other.map((o) => [`${o.station}|${o.day}`, o]));
  const a: Agreement = { pairs: 0, high: { both: 0, exact: 0 }, low: { both: 0, exact: 0 }, precip: { both: 0, exact: 0 }, differs: [] };
  const note = (station: string, day: string, field: "high" | "low" | "precip", report: number | string, o: number | string) => {
    if (a.differs.length < maxListed) a.differs.push({ station, day, field, report, other: o });
  };
  for (const r of reports) {
    const o = by.get(`${r.station}|${r.day}`);
    if (!o) continue;
    a.pairs += 1;
    for (const f of ["high", "low"] as const) {
      if (r[f] == null || o[f] == null) continue;
      a[f].both += 1;
      if (r[f] === o[f]) a[f].exact += 1;
      else note(r.station, r.day, f, r[f]!, o[f]!);
    }
    if (r.precip != null && o.precip != null) {
      a.precip.both += 1;
      const same = r.trace || o.trace ? (r.trace || r.precip === 0) && (o.trace || o.precip === 0) : Math.abs(r.precip - o.precip) < 0.005;
      if (same) a.precip.exact += 1;
      else note(r.station, r.day, "precip", r.trace ? "T" : r.precip, o.trace ? "T" : o.precip);
    }
  }
  return a;
}

export const share = (x: { both: number; exact: number }) => (x.both ? Math.round((x.exact / x.both) * 10000) / 10000 : null);

/** The registered bar (expected answer (a)): 95% exact on each figure. */
export function agreementClean(a: Agreement): boolean {
  return [a.high, a.low, a.precip].every((x) => x.both > 0 && x.exact / x.both >= 0.95);
}

export type MonthFigure = { inches: number; trace: boolean; through: string; final: boolean; issuedAt: string | null };

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The amended month so far: the report's month line (or 0 through the day before the 1st), plus ACIS's daily
 * precipitation for each consecutive day after it held with a figure, never past `yesterday` (the station's). Null
 * figure in, null out when nothing is added and there is no report. Returns the report's figure unchanged when no day
 * is added.
 */
export function monthWithAcis(report: MonthFigure | null, days: AcisDay[], year: number, month: number, yesterday: string): (MonthFigure & { addedDays: number }) | null {
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const byDay = new Map(days.map((d) => [d.day, d]));
  let through = report ? report.through : addDays(first, -1);
  let inches = report ? report.inches : 0;
  let anyTrace = report ? report.trace : false;
  let added = 0;
  for (let d = addDays(through, 1); d < next && d <= yesterday; d = addDays(d, 1)) {
    const a = byDay.get(d);
    if (!a || a.precip == null) break;
    inches += a.precip;
    anyTrace = anyTrace || a.trace;
    through = d;
    added += 1;
  }
  if (!added) return report ? { ...report, addedDays: 0 } : null;
  const total = Math.round(inches * 100) / 100;
  return { inches: total, trace: total === 0 && anyTrace, through, final: true, issuedAt: null, addedDays: added };
}
