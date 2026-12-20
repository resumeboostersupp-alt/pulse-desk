// commodities4 (2026-12-20): NO LONGER READ. FRED carries none of the four series below (the server's own FRED key
// answered "missing" for WCESTUS1, WGTSTUS1, WDISTUS1 and WPULEUS3), so this backup failed every read; the tab now
// shows the Macro tab's kept copy of EIA's API (petroleum-kept.ts). eiaOwnCurrent is still used.
//
// EIA's weekly petroleum figures read through FRED (sources3, 2026-12-20). The Commodities tab's "Weekly petroleum"
// block reads EIA's own history pages (www.eia.gov LeafHandler); from the deployed server those pages have answered
// with a refusal on every read (/api/feeds 2026-12-20: feed:commod-eia-petroleum paused, never read), and EIA's API
// host refused too from 2026-12-18. The site never asks a refusing host again or works round it through another of
// that publisher's hosts. FRED, a separate publisher the site already reads with the owner's key (it is how the site
// read EIA's weekly gasoline price, GASREGW, before 2026-12-08), republishes the same EIA weekly series under EIA's own
// series ids. This is that backup, used only while EIA's own copy is missing or more than ten days old.
//
//   GET https://api.stlouisfed.org/fred/series/observations?series_id=<id>&file_type=json&observation_start=<6 y back>
//       -> { observations: [{ date: "YYYY-MM-DD", value: "430123" | "." }, …] }
//
// Cushing has no FRED copy the site knows of, so it is left out rather than guessed. The figures pass range checks
// before they are kept (a reading outside the series' plain bounds turns the whole series away). Pure.
import type { EiaSeriesId, WeekPoint } from "./commodity-supply.ts";

export const FRED_OBSERVATIONS = "https://api.stlouisfed.org/fred/series/observations";
export const PETROLEUM_FRED_SOURCE = "EIA weekly petroleum, read through FRED";
export const PETROLEUM_FRED_NOTE =
  "EIA's own page turns the site's reader away, so these are EIA's weekly figures as FRED republishes them (same EIA series). This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.";

/** The EIA series FRED carries under EIA's own id, with plain bounds a weekly reading must fall within. */
export const PETROLEUM_FRED: ReadonlyArray<{ id: Exclude<EiaSeriesId, "cushing">; series: string; min: number; max: number }> = [
  { id: "crude", series: "WCESTUS1", min: 150_000, max: 800_000 },
  { id: "gasoline", series: "WGTSTUS1", min: 120_000, max: 350_000 },
  { id: "distillate", series: "WDISTUS1", min: 60_000, max: 250_000 },
  { id: "refinery", series: "WPULEUS3", min: 30, max: 105 },
];

/** EIA's copy is used while it holds figures for a week ending within this many days. */
export const EIA_OWN_MAX_AGE_DAYS = 10;

const DAY = 86_400_000;

/** The request without the key (the loader adds it inside the server's own request). */
export function fredObservationsUrl(series: string, now: number): string {
  const start = new Date(now - (6 * 365 + 30) * DAY).toISOString().slice(0, 10);
  const q = new URLSearchParams({ series_id: series, file_type: "json", observation_start: start, sort_order: "asc" });
  return `${FRED_OBSERVATIONS}?${q.toString()}`;
}

/**
 * The weekly points of one FRED answer, oldest first; null when the answer is not FRED's observations shape, or any
 * reading falls outside the series' bounds (the series is turned away, not trimmed). FRED's "." (no value) is skipped.
 */
export function parseFredWeekly(json: unknown, bounds: { min: number; max: number }): WeekPoint[] | null {
  const rows = (json as { observations?: unknown } | null)?.observations;
  if (!Array.isArray(rows)) return null;
  const out: WeekPoint[] = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const date = typeof r?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null;
    const raw = typeof r?.value === "string" ? r.value.trim() : typeof r?.value === "number" ? String(r.value) : "";
    if (!date || raw === "" || raw === ".") continue;
    const v = Number(raw);
    if (!Number.isFinite(v)) continue;
    if (v < bounds.min || v > bounds.max) return null;
    out.push({ date, value: v });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out.length ? out : null;
}

/** Whether EIA's own copy is current: it holds a week ending within EIA_OWN_MAX_AGE_DAYS of `now`. */
export function eiaOwnCurrent(data: Partial<Record<EiaSeriesId, { date: string }>> | null | undefined, now: number): boolean {
  if (!data) return false;
  const newest = Object.values(data).reduce<string | null>((m, s) => (s?.date && (!m || s.date > m) ? s.date : m), null);
  return newest != null && now - Date.parse(`${newest}T00:00:00Z`) <= EIA_OWN_MAX_AGE_DAYS * DAY;
}
