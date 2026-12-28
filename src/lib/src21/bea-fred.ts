// src21 (2026-12-28): the Bureau of Economic Analysis's release dates and headline figures from FRED, in place of
// apps.bea.gov, whose robots.txt asks every program to stay out (owner stop, 2026-12-28). FRED (api.stlouisfed.org, the
// owner's existing key) is the route already used for the Bureau of Labor Statistics' dates (outside/bls-dates-fred.ts).
//
//   GET /fred/release?release_id=<id>                    -> { releases: [{ id, name, ... }] }
//   GET /fred/release/dates?release_id=<id>&...          -> { release_dates: [{ release_id, date }] }
//   GET /fred/series?series_id=<id>                      -> { seriess: [{ id, title, units, frequency_short, last_updated }] }
//   GET /fred/series/observations?series_id=<id>&...     -> { observations: [{ date, value }] }
//
// A release's dates are kept only when the API itself gives that release id the name written here, and a series' figures
// only when the API gives it the title and units written here. A wrong id can therefore show nothing, never another
// report's date. FRED gives a date without a time: 8:30 a.m. Eastern is BEA's standing time for these three, and the
// page says so. Dates and published figures only: no forecast, no chance. Pure.
import { easternToUtc } from "../outside/release-calendar.ts";
import { fredDatesAnswered, fredDatesUrl, parseFredDates } from "../outside/bls-dates-fred.ts";

const FRED = "https://api.stlouisfed.org/fred";
export const BEA_FRED_SOURCE = "FRED (BEA release dates and figures)";
export const BEA_FRED_KEY = "feed:bea-fred";

export type BeaReleaseName = "Gross Domestic Product" | "Personal Income and Outlays" | "U.S. International Trade in Goods and Services";
export const BEA_FRED_RELEASES: ReadonlyArray<{ id: number; name: BeaReleaseName }> = [
  { id: 53, name: "Gross Domestic Product" },
  { id: 54, name: "Personal Income and Outlays" },
  { id: 51, name: "U.S. International Trade in Goods and Services" },
];
export const releasePage = (name: string): string => {
  const r = BEA_FRED_RELEASES.find((x) => x.name === name);
  return r ? `https://fred.stlouisfed.org/release?rid=${r.id}` : "https://fred.stlouisfed.org/releases/calendar";
};
export const seriesPage = (id: string) => `https://fred.stlouisfed.org/series/${id}`;

export type FigureKey = "gdp" | "pce" | "corePce";
export const BEA_FRED_SERIES: ReadonlyArray<{ key: FigureKey; id: string; title: RegExp; units: RegExp; freq: "Q" | "M"; keep: number }> = [
  { key: "gdp", id: "A191RL1Q225SBEA", title: /^real gross domestic product$/i, units: /^percent change from preceding period$/i, freq: "Q", keep: 6 },
  { key: "pce", id: "PCEPI", title: /^personal consumption expenditures: chain-type price index$/i, units: /^index /i, freq: "M", keep: 26 },
  { key: "corePce", id: "PCEPILFE", title: /^personal consumption expenditures excluding food and energy \(chain-type price index\)$/i, units: /^index /i, freq: "M", keep: 26 },
];

export type BeaFigure = { id: string; title: string; units: string; /** The day FRED last changed its copy. */ updated: string | null; points: Array<{ d: string; v: number }> };
export type BeaKept = {
  /** Release name to the days still to come (YYYY-MM-DD), as FRED lists them. */
  days: Partial<Record<BeaReleaseName, string[]>>;
  figures: Partial<Record<FigureKey, BeaFigure>>;
  /** What was asked and left out, in words (a name or title that did not match, no answer). */
  left: string[];
};

/** The requests without the key (the reader adds it inside the server's own request). */
export const releaseUrl = (id: number) => `${FRED}/release?release_id=${id}&file_type=json`;
export const datesUrl = fredDatesUrl;
/** The latest days FRED holds for a release, past or to come (the dry read only): whether its schedule ends already. */
export const latestDatesUrl = (id: number) => `${FRED}/release/dates?release_id=${id}&file_type=json&include_release_dates_with_no_data=true&sort_order=desc&limit=3`;
export const seriesUrl = (id: string) => `${FRED}/series?series_id=${id}&file_type=json`;
export const observationsUrl = (id: string, keep: number) => `${FRED}/series/observations?series_id=${id}&file_type=json&sort_order=desc&limit=${keep}`;

/** The name the API gives a release id, or null. */
export function releaseName(json: unknown, id: number): string | null {
  const rows = (json as { releases?: unknown } | null)?.releases;
  const r = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>).find((x) => Number(x?.id) === id) : null;
  return typeof r?.name === "string" ? r.name.trim() : null;
}
const sameName = (a: string | null, b: string) => a != null && a.toLowerCase().replace(/\s+/g, " ") === b.toLowerCase();

/** The title, units and last change the API gives a series, or null. */
export function seriesHead(json: unknown, id: string): { title: string; units: string; updated: string | null } | null {
  const rows = (json as { seriess?: unknown } | null)?.seriess;
  const r = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>).find((x) => x?.id === id) : null;
  if (typeof r?.title !== "string" || typeof r.units !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(r.last_updated ?? ""));
  return { title: r.title.trim(), units: r.units.trim(), updated: m ? m[1] : null };
}

/** Observations newest first, holes (".") dropped. */
export function observations(json: unknown): Array<{ d: string; v: number }> {
  const rows = (json as { observations?: unknown } | null)?.observations;
  if (!Array.isArray(rows)) return [];
  return (rows as Array<Record<string, unknown>>)
    .filter((r) => typeof r?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && typeof r.value === "string" && r.value.trim() !== "" && r.value !== ".")
    .map((r) => ({ d: r.date as string, v: Number(r.value) }))
    .filter((p) => Number.isFinite(p.v))
    .sort((a, b) => b.d.localeCompare(a.d));
}

/** How many of the days come after `today`. */
export const daysAhead = (days: readonly string[] | undefined, today: string): number => (days ?? []).filter((d) => d > today).length;

/** `ask` returns the parsed answer or null; a refusal is thrown by it. Twelve requests, one at a time. */
export async function readBeaFred(ask: (url: string) => Promise<unknown>, today: string): Promise<BeaKept | null> {
  const out: BeaKept = { days: {}, figures: {}, left: [] };
  let good = 0;
  for (const r of BEA_FRED_RELEASES) {
    const name = releaseName(await ask(releaseUrl(r.id)), r.id);
    if (!sameName(name, r.name)) {
      out.left.push(`release ${r.id}: ${name == null ? "no answer" : `FRED calls it "${name}", not "${r.name}"`}`);
      continue;
    }
    const json = await ask(datesUrl(r.id, today));
    if (!fredDatesAnswered(json)) {
      out.left.push(`release ${r.id}: its dates did not answer`);
      continue;
    }
    good++;
    // An empty list is a real answer: FRED may not hold next year's schedule yet. It is kept, and said.
    out.days[r.name] = parseFredDates(json, r.id, today);
    if (!daysAhead(out.days[r.name], today)) out.left.push(`release ${r.id}: FRED lists no day ahead for "${r.name}"`);
  }
  for (const s of BEA_FRED_SERIES) {
    const head = seriesHead(await ask(seriesUrl(s.id)), s.id);
    if (!head || !s.title.test(head.title) || !s.units.test(head.units)) {
      out.left.push(`series ${s.id}: ${head ? `FRED calls it "${head.title}" in "${head.units}"` : "no answer"}`);
      continue;
    }
    const points = observations(await ask(observationsUrl(s.id, s.keep)));
    if (!points.length) {
      out.left.push(`series ${s.id}: no figures`);
      continue;
    }
    good++;
    out.figures[s.key] = { id: s.id, ...head, points };
  }
  return good ? out : null;
}

/** The kept days as release moments (ISO, UTC) at BEA's standing 8:30 a.m. Eastern, by release name. */
export function beaMoments(kept: Pick<BeaKept, "days"> | null | undefined): Record<string, string[]> | null {
  const out: Record<string, string[]> = {};
  for (const { name } of BEA_FRED_RELEASES) {
    const list = (Array.isArray(kept?.days?.[name]) ? kept!.days[name]! : []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).map((d) => new Date(easternToUtc(d, 8, 30)).toISOString());
    if (list.length) out[name] = list;
  }
  return Object.keys(out).length ? out : null;
}
