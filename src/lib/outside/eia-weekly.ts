// US Energy Information Administration API v2 (api.eia.gov, free key EIA_API_KEY): two weekly series the site does
// not read yet, beside the crude, gasoline and distillate stocks (macro-extra.server.ts) and the prices
// (eia-energy.ts): working natural gas in underground storage in the Lower 48 (Weekly Natural Gas Storage Report,
// billion cubic feet) and the share of US refinery capacity in use (Weekly Petroleum Status Report, percent).
// Pure: no request is made here; the key is added to the address only inside the loader and never returned or kept.
//
// NOT YET TRIED LIVE: no key was set on the machine this was written on. Routes and series ids are from EIA's API
// browser naming (natural-gas/stor/wkly NW2_EPG0_SWO_R48_BCF; petroleum/pnp/wiup WPULEUS3); the row shape
// ({ response: { data: [ { period, series, value, units } ] } }, value as a number or numeric string) is the one the
// stocks reader relies on. A route that answers differently gives no rows and the block says it could not be read.
// EIA data is public domain; EIA is named as the source. Context only; not used in any score.

export const EIA_WEEKLY = {
  storage: { route: "natural-gas/stor/wkly", series: "NW2_EPG0_SWO_R48_BCF", name: "Working gas in storage, Lower 48", unit: "Bcf", page: "https://ir.eia.gov/ngs/ngs.html" },
  refinery: { route: "petroleum/pnp/wiup", series: "WPULEUS3", name: "Refinery capacity in use, US", unit: "%", page: "https://www.eia.gov/petroleum/supply/weekly/" },
} as const;
export type EiaWeeklyId = keyof typeof EIA_WEEKLY;
export const EIA_WEEKLY_IDS: EiaWeeklyId[] = ["storage", "refinery"];
export const EIA_SIGNUP = "https://www.eia.gov/opendata/register.php";

/** The request address with the key; built and used only inside the loader. */
export function eiaWeeklyUrl(id: EiaWeeklyId, key: string, length = 60): string {
  const s = EIA_WEEKLY[id];
  const p = new URLSearchParams();
  p.set("api_key", key);
  p.set("frequency", "weekly");
  p.append("data[0]", "value");
  p.append("facets[series][]", s.series);
  p.set("sort[0][column]", "period");
  p.set("sort[0][direction]", "desc");
  p.set("offset", "0");
  p.set("length", String(length));
  return `https://api.eia.gov/v2/${s.route}/data/?${p.toString()}`;
}

export type WeeklyPoint = { period: string; value: number };
export type WeeklySeries = { id: EiaWeeklyId; latest: WeeklyPoint; weekAgo: WeeklyPoint | null; yearAgo: WeeklyPoint | null; change: number | null; points: WeeklyPoint[] };

/** One weekly series, newest first, with the change on the week and the same week a year back (nearest within 4 days). Pure. */
export function parseEiaWeekly(json: unknown, id: EiaWeeklyId): WeeklySeries | null {
  const data = (json as { response?: { data?: unknown } } | null)?.response?.data;
  if (!Array.isArray(data)) return null;
  const want = EIA_WEEKLY[id].series;
  const pts: WeeklyPoint[] = [];
  for (const raw of data) {
    const r = raw as { period?: unknown; value?: unknown; series?: unknown } | null;
    if (!r || (r.series != null && r.series !== want)) continue;
    if (typeof r.period !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.period)) continue;
    const v = typeof r.value === "number" ? r.value : typeof r.value === "string" && r.value.trim() !== "" ? Number(r.value) : NaN;
    if (!Number.isFinite(v)) continue;
    pts.push({ period: r.period, value: v });
  }
  if (!pts.length) return null;
  pts.sort((a, b) => b.period.localeCompare(a.period));
  const latest = pts[0];
  const weekAgo = pts[1] ?? null;
  const target = Date.parse(`${latest.period}T00:00:00Z`) - 364 * 86400_000;
  const yearAgo = pts.find((p) => Math.abs(Date.parse(`${p.period}T00:00:00Z`) - target) <= 4 * 86400_000) ?? null;
  return { id, latest, weekAgo, yearAgo, change: weekAgo ? Math.round((latest.value - weekAgo.value) * 100) / 100 : null, points: pts.slice(0, 12) };
}
