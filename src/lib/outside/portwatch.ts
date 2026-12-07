// IMF PortWatch daily chokepoint transits (global macro round, 2026-12-07). PortWatch publishes its datasets through
// a public, keyless ArcGIS feature service (services9.arcgis.com, the "Daily_Chokepoints_Data" layer linked from
// portwatch.imf.org); one query a read asks for the chokepoints below over the last few weeks and the same weeks a
// year earlier. Counts are ships crossing the chokepoint's boundary a day, from satellite AIS signals; PortWatch
// updates the layer about once a week, so the newest day is usually a week or more old. Citation the dataset asks
// for: "Sources: UN Global Platform; IMF PortWatch (portwatch.imf.org)". Context only; used in no score.

import { addDaysIso, isoDay, num } from "./feed-parse.ts";

export const PORTWATCH_SOURCE = "IMF PortWatch";
export const PORTWATCH_PAGE = "https://portwatch.imf.org/";
export const PORTWATCH_CREDIT = "Sources: UN Global Platform; IMF PortWatch (portwatch.imf.org).";
const LAYER = "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query";

/** The chokepoints shown, by PortWatch id, in display order. */
export const CHOKEPOINTS: Array<{ id: string; name: string; note: string }> = [
  { id: "chokepoint1", name: "Suez Canal", note: "Europe–Asia, Red Sea" },
  { id: "chokepoint4", name: "Bab el-Mandeb", note: "Red Sea southern gate" },
  { id: "chokepoint7", name: "Cape of Good Hope", note: "the long way round Africa" },
  { id: "chokepoint6", name: "Strait of Hormuz", note: "Gulf oil and gas exports" },
  { id: "chokepoint5", name: "Malacca Strait", note: "Indian Ocean–Pacific" },
  { id: "chokepoint2", name: "Panama Canal", note: "Atlantic–Pacific" },
  { id: "chokepoint3", name: "Bosporus", note: "Black Sea" },
  { id: "chokepoint8", name: "Gibraltar", note: "Atlantic–Mediterranean" },
  { id: "chokepoint11", name: "Taiwan Strait", note: "East Asia" },
];

const DAY = 86400_000;
/** Days back from today the recent window starts (PortWatch runs about one to two weeks behind). */
export const RECENT_DAYS = 24;

/** One query: the chokepoints above, the last RECENT_DAYS days, and the same stretch a year earlier (plus a week either side). */
export function portwatchUrl(now: number): string {
  const today = isoDay(now);
  const recent = addDaysIso(today, -RECENT_DAYS);
  const yaFrom = addDaysIso(today, -RECENT_DAYS - 371);
  const yaTo = addDaysIso(today, -357);
  const ids = CHOKEPOINTS.map((c) => `'${c.id}'`).join(",");
  const where = `portid IN (${ids}) AND (date >= DATE '${recent}' OR (date >= DATE '${yaFrom}' AND date <= DATE '${yaTo}'))`;
  const q = new URLSearchParams({ where, outFields: "date,portid,portname,n_total,n_tanker,capacity", returnGeometry: "false", orderByFields: "date", resultRecordCount: "2000", f: "json" });
  return `${LAYER}?${q.toString()}`;
}

export type Chokepoint = {
  id: string;
  name: string;
  note: string;
  /** The seven days averaged: the newest day PortWatch has and the six before it. */
  from: string;
  to: string;
  /** Ships a day, seven-day average (all types, and tankers). */
  ships: number;
  tankers: number | null;
  /** Estimated cargo, metric tons a day, seven-day average. */
  tons: number | null;
  /** The same seven weekdays 364 days earlier; null when the year-ago days are missing. */
  yearAgoShips: number | null;
  /** ships ÷ yearAgoShips − 1, null without a year-ago figure. */
  vsYear: number | null;
  /** Daily ship counts of the recent window, oldest first, for a sparkline. */
  daily: Array<{ date: string; ships: number }>;
};

export type PortWatchView = { latest: string; points: Chokepoint[] };

type Row = { date: string; id: string; ships: number; tankers: number | null; tons: number | null };

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);

/** The ArcGIS answer → seven-day averages per chokepoint against a year earlier. Null when it holds no usable row. */
export function parsePortwatch(raw: unknown): PortWatchView | null {
  const feats = (raw as { features?: unknown })?.features;
  if (!Array.isArray(feats)) return null;
  const rows: Row[] = [];
  for (const f of feats) {
    const a = (f as { attributes?: Record<string, unknown> })?.attributes;
    if (!a) continue;
    const date = typeof a.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : typeof a.date === "number" ? isoDay(a.date) : null;
    const id = typeof a.portid === "string" ? a.portid : null;
    const ships = num(a.n_total);
    if (!date || !id || ships == null) continue;
    rows.push({ date, id, ships, tankers: num(a.n_tanker), tons: num(a.capacity) });
  }
  if (!rows.length) return null;
  const points: Chokepoint[] = [];
  let latestAll = "";
  for (const c of CHOKEPOINTS) {
    const mine = rows.filter((r) => r.id === c.id);
    if (!mine.length) continue;
    const by = new Map(mine.map((r) => [r.date, r]));
    const latest = mine.reduce((m, r) => (r.date > m ? r.date : m), "");
    const days = Array.from({ length: 7 }, (_, i) => addDaysIso(latest, -i));
    const recent = days.map((d) => by.get(d)).filter((r): r is Row => !!r);
    if (recent.length < 5) continue;
    const yaDays = days.map((d) => addDaysIso(d, -364));
    const ya = yaDays.map((d) => by.get(d)).filter((r): r is Row => !!r);
    const ships = mean(recent.map((r) => r.ships))!;
    const yearAgoShips = ya.length >= 5 ? mean(ya.map((r) => r.ships)) : null;
    const tk = recent.map((r) => r.tankers).filter((x): x is number => x != null);
    const tn = recent.map((r) => r.tons).filter((x): x is number => x != null);
    const cutoff = Date.parse(`${latest}T00:00:00Z`) - (RECENT_DAYS + 7) * DAY;
    points.push({
      id: c.id,
      name: c.name,
      note: c.note,
      from: days[6],
      to: latest,
      ships: r1(ships)!,
      tankers: r1(mean(tk)),
      tons: tn.length ? Math.round(mean(tn)!) : null,
      yearAgoShips: r1(yearAgoShips),
      vsYear: yearAgoShips ? Math.round((ships / yearAgoShips - 1) * 1000) / 1000 : null,
      daily: mine.filter((r) => Date.parse(`${r.date}T00:00:00Z`) > cutoff).sort((a, b) => a.date.localeCompare(b.date)).map((r) => ({ date: r.date, ships: r.ships })),
    });
    if (latest > latestAll) latestAll = latest;
  }
  return points.length ? { latest: latestAll, points } : null;
}
