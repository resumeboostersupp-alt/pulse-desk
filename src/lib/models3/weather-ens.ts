// models3: the Weather challenger "three voices in the centre" (register 2026-12-25-models3-weather-voices-ensemble-
// forward, version wx-ens-v1). Our own range chances with the centre replaced by the plain mean of three price-free
// figures the forward weather log already stored for the station-day the evening before: the NBM and HRRR voices as
// station-shifted by wx-fwd-shift-v1 (each one's own 21-day miss added) and the Weather Service's own figure. Same
// station spread and range rule as the stored chance (events.ts bucketChance). Inputs are only stored rows written
// before the write; the exchange price is never read. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { bucketChance } from "../events.ts";
import { addDays, WRITE_HOUR_UTC } from "../weather-forward.ts";
import { models3Params } from "./params.ts";

const P = models3Params.weather;

export type EnsCity = { shift: number | null; spread: number | null; readAt: string };
export type EnsDay = { /** The climate day; only the silence's reason reads it. */ day?: string; rows: Array<{ ticker: string; strike?: { type: string | null; floor: number | null; cap: number | null } }> };
/** The forward log's stored rows for the station-day: voice -> { figure used, when the row was written }. */
export type EnsVoices = Partial<Record<"nbm" | "hrrr" | "nws", { figure: number | null; madeAt: string }>>;
export type EnsRow = { oursEns: number; centreEns: number; ensVoices: { nbm: number; hrrr: number; nws: number } };
export type EnsResult = { rows: Map<string, EnsRow>; why: string | null };

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** The figure a stored forward-log row gives: the shifted centre for nbm and hrrr (wx-fwd-shift-v1), the raw figure for nws. */
export function voiceFigure(voice: string, detail: { center?: unknown; shifted?: { v?: unknown; center?: unknown } | null } | null): number | null {
  if (!detail) return null;
  if (voice === "nws") return typeof detail.center === "number" && Number.isFinite(detail.center) ? detail.center : null;
  const s = detail.shifted;
  return s && s.v === P.shiftVersion && typeof s.center === "number" && Number.isFinite(s.center) ? s.center : null;
}

/**
 * Why a voice has no figure. The forward log writes a climate day's voices from WRITE_HOUR_UTC the day before, so the
 * 15 to 16 UTC ledger write always comes first and the version is silent there by its registered design (bp10: the old
 * words read as a missing input, and algo2 took them for the NBM switch). From that hour on a missing figure is a fault.
 */
function missingVoice(voice: string, climateDay: string | undefined, writeAt: number): string {
  const opens = climateDay ? Date.parse(`${addDays(climateDay, -1)}T00:00:00Z`) + WRITE_HOUR_UTC * 3600_000 : NaN;
  return writeAt < opens
    ? `no ${voice} figure stored yet (by design: the forward log writes this day's voices from ${WRITE_HOUR_UTC}:00 UTC the day before, after this write)`
    : `no ${voice} figure stored`;
}

/** The challenger's chance per ticker for one board day, or why it does not speak. Nothing written after `writeAt` is used. */
export function ensChallenger(city: EnsCity, day: EnsDay, voices: EnsVoices, writeAt: number): EnsResult {
  const none = (why: string): EnsResult => ({ rows: new Map(), why });
  if (city.shift == null || city.spread == null || !(city.spread > 0)) return none("no station correction");
  if (!(Date.parse(city.readAt) <= writeAt)) return none("board read after the write");
  const figs: number[] = [];
  for (const v of P.voices) {
    const x = voices[v];
    if (!x || x.figure == null || !Number.isFinite(x.figure)) return none(missingVoice(v, day.day, writeAt));
    if (!(Date.parse(x.madeAt) <= writeAt)) return none(`${v} row written after the write`);
    figs.push(x.figure);
  }
  if (Math.max(...figs) - Math.min(...figs) > P.maxApartF) return none("the voices too far apart");
  const centre = figs.reduce((a, b) => a + b, 0) / figs.length;
  const rows = new Map<string, EnsRow>();
  for (const row of day.rows) {
    if (!row.strike) continue;
    const p = bucketChance(row.strike, [centre], city.spread);
    if (p == null) continue;
    rows.set(row.ticker, { oursEns: round(p, 6), centreEns: round(centre, 3), ensVoices: { nbm: figs[0], hrrr: figs[1], nws: figs[2] } });
  }
  return { rows, why: rows.size ? null : "no range" };
}

/** The fields one Weather ledger row stores: the chance and its parts, or null with the reason; always the version. */
export function ensFields(res: EnsResult, ticker: string): Record<string, unknown> {
  const r = res.rows.get(ticker);
  return r ? { ...r, ensV: P.version } : { oursEns: null, oursEnsWhy: res.why ?? "no range", ensV: P.version };
}

/** The voices of one station-day from the forward log's stored rows (subject '<station>|<voice>', slot the day). */
export function ensVoicesOf(rows: ReadonlyArray<{ subject: string; slot: string; made_at: string; detail: unknown }>, station: string, date: string): EnsVoices {
  const out: EnsVoices = {};
  for (const v of P.voices) {
    const r = rows.find((x) => x.subject === `${station}|${v}` && String(x.slot).slice(0, 10) === date);
    if (r) out[v] = { figure: voiceFigure(v, (typeof r.detail === "string" ? JSON.parse(r.detail) : r.detail) as never), madeAt: r.made_at };
  }
  return out;
}
