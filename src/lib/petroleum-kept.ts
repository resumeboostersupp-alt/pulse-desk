// commodities4 (2026-12-20): the Commodities tab's weekly petroleum while EIA's own history pages refuse the site.
//
// What was wrong: the tab read EIA's history pages (www.eia.gov LeafHandler), which have refused the deployed server on
// every read, and its backup (sources3, outside/petroleum-fred.ts) asked FRED for WCESTUS1, WGTSTUS1, WDISTUS1 and
// WPULEUS3. FRED carries none of the four: the server's own FRED key answered GASREGW and DCOILWTICO and "missing" for
// all four (/api/jobs?macro=fred, 2026-12-20 23:40Z), and /api/feeds showed that feed failing 42 reads in a row. The
// weekly petroleum block was empty.
//
// What this does: the Macro tab already reads EIA's own weekly stocks from EIA's API (macro-extra.server.ts, one
// request for the three series, kept in kv "macro-extra:stocks" with the week before each). That kept copy is EIA's
// own figure, so the Commodities tab shows it (one kv read, no outside request, no other host asked), with its read
// time, EIA's usual publication time for that week, and a plain note of what it lacks: the five years before and the
// year ago (the copy holds two weeks), Cushing and refinery use (not in that request). Pure.
import type { WeeklyStat } from "./outside/commodity-supply.ts";

export const MACRO_STOCKS_KEY = "macro-extra:stocks";
export const MACRO_EIA_PAUSE_KEY = "macro-extra:pause:api.eia.gov";
export const KEPT_SOURCE = "US Energy Information Administration (weekly petroleum, the Macro tab's kept copy of EIA's API)";

const DAY = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

type Point = { period: string; value: number };
const point = (p: unknown): Point | null => {
  const v = p as { period?: unknown; value?: unknown } | null;
  return v && typeof v.period === "string" && ISO_DAY.test(v.period) && finite(v.value) && v.value > 0 ? { period: v.period, value: v.value } : null;
};

/**
 * EIA publishes the week ending Friday D on the Wednesday after (D + 5) at 10:30 a.m. ET, a day later in a week with a
 * federal holiday before it (EIA's schedule page). The usual day, as YYYY-MM-DD. Pure.
 */
export function wpsrUsualDay(weekEnding: string): string | null {
  if (!ISO_DAY.test(weekEnding)) return null;
  return new Date(Date.parse(`${weekEnding}T00:00:00Z`) + 5 * DAY).toISOString().slice(0, 10);
}

export type KeptPetroleum = {
  data: Partial<Record<"crude" | "gasoline" | "distillate", WeeklyStat>>;
  /** When the Macro reader stored it (ISO): the last time EIA's API answered that request. */
  readAt: string;
  week: string;
};

/**
 * The Macro tab's kept copy ({ v: 1, readAt, data: { lines: [{ id, latest, prior }] } }) as the Commodities tab's
 * weekly stats: the newest week and its change on the week before (only when that week is 7 days earlier). Columns
 * the copy cannot fill stay null. Null for any other shape, a FRED copy (`via`), or no figures. Pure.
 */
export function petroleumFromMacro(raw: unknown): KeptPetroleum | null {
  const kept = (typeof raw === "string" ? safeParse(raw) : raw) as { v?: unknown; readAt?: unknown; data?: { lines?: unknown; via?: unknown } } | null;
  if (!kept || kept.v !== 1 || typeof kept.readAt !== "string" || !Number.isFinite(Date.parse(kept.readAt))) return null;
  if (!kept.data || kept.data.via != null || !Array.isArray(kept.data.lines)) return null;
  const data: KeptPetroleum["data"] = {};
  let week = "";
  for (const line of kept.data.lines as Array<{ id?: unknown; latest?: unknown; prior?: unknown }>) {
    const id = line?.id;
    if (id !== "crude" && id !== "gasoline" && id !== "distillate") continue;
    const latest = point(line.latest);
    if (!latest) continue;
    const prior = point(line.prior);
    const weekApart = prior != null && Date.parse(`${latest.period}T00:00:00Z`) - Date.parse(`${prior.period}T00:00:00Z`) === 7 * DAY;
    data[id] = {
      date: latest.period,
      value: latest.value,
      weekChange: weekApart ? Math.round((latest.value - prior!.value) * 1000) / 1000 : null,
      yearAgo: null,
      avg5: null,
      min5: null,
      max5: null,
      years5: "",
      vsAvg5: null,
      vsYear: null,
      fourWeekChange: null,
      recent: weekApart ? [{ date: prior!.period, value: prior!.value }, { date: latest.period, value: latest.value }] : [{ date: latest.period, value: latest.value }],
    };
    if (latest.period > week) week = latest.period;
  }
  return week ? { data, readAt: kept.readAt, week } : null;
}

const shortDay = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const utcMinute = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

/**
 * The note shown with the kept copy: whose figures, the week and its usual publication time, when the site last got
 * them, since when EIA's history pages have refused (feed-cache refusedSince; null when not recorded), whether EIA's
 * API is refusing too (the Macro reader's pause), and what the copy lacks. Pure.
 */
export function keptNote(k: KeptPetroleum, o: { pagesRefusedSince: string | null; apiPausedUntil: string | null }): string {
  const pub = wpsrUsualDay(k.week);
  return [
    `EIA's own weekly figures for the week ending ${shortDay(k.week)}${pub ? ` (EIA publishes that week on ${shortDay(pub)}, 10:30 a.m. ET)` : ""}, as the site's Macro reader got them from EIA's API at ${utcMinute(k.readAt)}.`,
    `EIA's history pages have refused the site${o.pagesRefusedSince ? ` since ${utcMinute(o.pagesRefusedSince)}` : ""}, so the five-year range, the year-ago figure, Cushing and refinery use are empty.`,
    o.apiPausedUntil ? `EIA's API is refusing too (not asked again before ${utcMinute(o.apiPausedUntil)}), so this is the newest week the site holds.` : "",
    "FRED does not republish these weekly series, so there is no other copy.",
  ].filter(Boolean).join(" ");
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
