// models2: the forward log's NBM and HRRR voices with each voice's own recent miss at the station added (register
// 2026-12-24-models2-weather-voices-station-shift-forward, version wx-fwd-shift-v1). Written beside the frozen voice
// (2026-12-02-weather-forward-nbm), whose figure, 2.5 F spread, pick and quoted chance are unchanged. Inputs are only
// that voice's own earlier rows at the station, settled before the write; the exchange price is never read. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { rangeChances } from "../weather-forward.ts";
import { models2Params } from "./params.ts";

const P = models2Params.voices;

/** One of the voice's own earlier rows at the station: its climate date, its figure, the reading and when it was settled. */
export type VoiceMiss = { slot: string; center: number; reading: number; gradedAt: string };
export type ShiftedVoice = { v: string; shift: number; sd: number; spread: number; n: number; center: number; pick: string | null; chances: number[] };
export type ShiftResult = { shifted: ShiftedVoice | null; why: string | null };

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
const dayMs = 86400_000;

/** Whole days from climate date `a` to `b` (YYYY-MM-DD). */
const daysApart = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / dayMs);

/** The misses that may count for climate date `date` written at `writeAt`: slots D-22 to D-2, settled before the write. */
export function missesFor(date: string, writeAt: number, rows: VoiceMiss[]): number[] {
  return rows
    .filter((r) => {
      const k = daysApart(r.slot, date);
      return k >= 2 && k <= P.windowDays + 1 && Number.isFinite(r.center) && Number.isFinite(r.reading) && Date.parse(r.gradedAt) < writeAt;
    })
    .map((r) => r.reading - r.center);
}

/** The shifted voice for one station-day, or why it does not speak. */
export function shiftedVoice(voice: string, ranges: Array<{ label: string; lo: number; hi: number }>, figure: number, date: string, writeAt: number, rows: VoiceMiss[]): ShiftResult {
  if (!(P.voices as readonly string[]).includes(voice)) return { shifted: null, why: "voice not shifted" };
  if (!Number.isFinite(figure) || !ranges.length) return { shifted: null, why: "no figure or ranges" };
  const misses = missesFor(date, writeAt, rows);
  if (misses.length < P.minMisses) return { shifted: null, why: `${misses.length} misses at the station (fewer than ${P.minMisses})` };
  const mean = misses.reduce((a, b) => a + b, 0) / misses.length;
  const sd = Math.sqrt(misses.reduce((a, b) => a + (b - mean) ** 2, 0) / (misses.length - 1));
  const spread = Math.min(P.maxSpread, Math.max(P.minSpread, sd));
  const center = figure + mean;
  const chances = rangeChances(ranges, center, spread);
  const best = Math.max(...chances);
  const at = chances.flatMap((c, i) => (c === best ? [i] : []));
  return {
    shifted: { v: P.version, shift: round(mean, 3), sd: round(sd, 3), spread: round(spread, 3), n: misses.length, center: round(center, 2), pick: at.length === 1 ? ranges[at[0]].label : null, chances: chances.map((c) => round(c, 6)) },
    why: null,
  };
}
