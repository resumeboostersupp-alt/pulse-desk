// audit14 item 6 (data, not the model): the weather board's slow inputs are kept between reads.
//
// The bet cards' own Weather chance is made of three inputs read on every board refresh (about 100 a day): the
// three-model forecast (api.open-meteo.com), the station's recent misses from the forecasts made the day before
// (previous-runs-api.open-meteo.com, 21 days back), Kalshi's list of the series' open events and the Weather Service's
// own figure for the day (api.weather.gov, 14 grid reads a refresh). None of them changes
// that often: the models publish new runs a few times a day, the misses change once a day (only finished days count)
// and a new event is listed once a day. Read every time, Open-Meteo answered 429 to 67 of 732 forecast reads and 78 of
// 721 previous-runs reads in a day (/api/health?detail=1 network, 2026-12-23 06:00Z). A refused forecast left the
// card's chance empty; a refused previous-runs read silently swapped the corrected model for the raw three-model
// average (ours == oursRaw): 18 of 756 written Weather rows since oursRaw was recorded, and 14 of the 84 rows of
// 2026-12-22 were empty or uncorrected (models8 estimates read, 2026-12-23 04:38Z).
//
// Now each input is kept with the time it was read: used as it is while young (KEEP_MS), read again when older, and
// when that read fails the kept copy is used up to STALE_MS so the card keeps the model it is scored as. A 403 or 429
// stops the board asking that host for COOL_MS (kept copies meanwhile): it never asks harder after a refusal. The
// model, its spread and its correction rule are unchanged. Pure: the clock, the store and the reads are passed in.

import type { CorrectionDays, ModelVoices } from "../bp11/correction.ts";

export type Kept<T> = { at: number; value: T };

/** How long each input is used without asking again, and how long a kept copy may stand in for a failed read. */
export const KEEP_MS = { forecast: 60 * 60_000, misses: 6 * 3600_000, events: 60 * 60_000, nws: 60 * 60_000 } as const;
export const STALE_MS = { forecast: 6 * 3600_000, misses: 48 * 3600_000, events: 3 * 3600_000, nws: 6 * 3600_000 } as const;
/** After a 403 or 429, the board leaves that host alone this long. */
export const COOL_MS = 30 * 60_000;

export type InputName = keyof typeof KEEP_MS;

/** A read that a host refused (403 or 429): the caller stops asking that host for a while. */
export class InputRefused extends Error {
  readonly host: string;
  readonly status: number;
  constructor(host: string, status: number) {
    super(`${host} refused (${status})`);
    this.host = host;
    this.status = status;
  }
}

export type KeptRead<T> = {
  value: T | null;
  /** When the value used was read (ms), or null when there is none. */
  at: number | null;
  /** "kept": young enough, not asked; "read": asked now; "stale": the read failed or the host is cooling, an older copy stood in; "none": nothing to use. */
  source: "kept" | "read" | "stale" | "none";
  /** What to keep for next time (unchanged unless read now). */
  next: Kept<T> | undefined;
  /** Set when the host refused just now: the time until which it is left alone. */
  coolUntil?: number;
  error?: string;
};

/**
 * One input: the kept copy while it is young, else a fresh read; a failed read (or a host cooling off) falls back to
 * a copy up to the stale limit. `ok` says whether a read is worth keeping (an empty answer is not kept).
 */
export async function keptRead<T>(
  name: InputName,
  kept: Kept<T> | undefined,
  now: number,
  opts: { coolingUntil?: number | null; ok?: (v: T) => boolean; /** audit20: how long this copy is used without asking (default KEEP_MS[name]). */ keepMs?: number },
  read: () => Promise<T>,
): Promise<KeptRead<T>> {
  const young = kept && now - kept.at >= 0 && now - kept.at < (opts.keepMs ?? KEEP_MS[name]);
  if (young) return { value: kept.value, at: kept.at, source: "kept", next: kept };
  const fallback = (error?: string, coolUntil?: number): KeptRead<T> =>
    kept && now - kept.at < STALE_MS[name]
      ? { value: kept.value, at: kept.at, source: "stale", next: kept, coolUntil, error }
      : { value: null, at: null, source: "none", next: kept, coolUntil, error };
  if (opts.coolingUntil != null && opts.coolingUntil > now) return fallback("cooling off after a refusal");
  try {
    const value = await read();
    // A thin answer (an empty forecast, too few finished days for the correction) is not kept; a kept copy inside the
    // stale limit stands in for it, else the thin answer is used as it is (what the board did before).
    if (opts.ok && !opts.ok(value)) {
      const f = fallback("thin answer");
      return f.source === "stale" ? f : { value, at: now, source: "read", next: kept };
    }
    return { value, at: now, source: "read", next: { at: now, value } };
  } catch (e) {
    if (e instanceof InputRefused) return fallback(e.message, now + COOL_MS);
    return fallback(e instanceof Error ? e.message : "read failed");
  }
}

/** The board's kept inputs, one kv row: per series, the three inputs; per host, until when it is left alone. */
export type BoardInputs = {
  cities: Record<string, { forecast?: Kept<Record<string, number[]>>; misses?: Kept<number[]>; /** bp11: where the kept misses' days came from, stamped with their read time. */ missDays?: Kept<CorrectionDays>; /** algo5: the three models' own record over the same days, stamped the same way. */ missVoices?: Kept<ModelVoices>; events?: Kept<string[]>; /** The Weather Service's figure, by station day. */ nws?: Record<string, Kept<number>> }>;
  cool: Record<string, number>;
};

export const BOARD_INPUTS_KEY = "weather-board-inputs";

export const emptyInputs = (): BoardInputs => ({ cities: {}, cool: {} });

/** A stored copy read back, with anything malformed dropped. Pure. */
export function reviveInputs(raw: unknown): BoardInputs {
  const out = emptyInputs();
  if (!raw || typeof raw !== "object") return out;
  const r = raw as { cities?: unknown; cool?: unknown };
  const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
  const kept = (k: unknown): k is Kept<unknown> => !!k && typeof k === "object" && fin((k as Kept<unknown>).at) && (k as Kept<unknown>).value != null;
  if (r.cool && typeof r.cool === "object") for (const [h, t] of Object.entries(r.cool as Record<string, unknown>)) if (fin(t)) out.cool[h] = t;
  if (r.cities && typeof r.cities === "object") {
    for (const [s, c] of Object.entries(r.cities as Record<string, unknown>)) {
      if (!c || typeof c !== "object") continue;
      const city = c as Record<string, unknown>;
      const v: BoardInputs["cities"][string] = {};
      if (kept(city.forecast) && typeof city.forecast.value === "object") v.forecast = city.forecast as Kept<Record<string, number[]>>;
      if (kept(city.misses) && Array.isArray(city.misses.value)) v.misses = city.misses as Kept<number[]>;
      if (kept(city.missDays) && typeof city.missDays.value === "object") v.missDays = city.missDays as Kept<CorrectionDays>;
      if (kept(city.missVoices) && typeof city.missVoices.value === "object") v.missVoices = city.missVoices as Kept<ModelVoices>;
      if (kept(city.events) && Array.isArray(city.events.value)) v.events = city.events as Kept<string[]>;
      if (city.nws && typeof city.nws === "object") {
        const byDay = Object.entries(city.nws as Record<string, unknown>).filter((e): e is [string, Kept<number>] => kept(e[1]) && fin((e[1] as Kept<unknown>).value));
        // Only the six newest station days are kept, so the row does not grow.
        const recent = byDay.filter(([d]) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, 6);
        if (recent.length) v.nws = Object.fromEntries(recent);
      }
      out.cities[s] = v;
    }
  }
  return out;
}

/** Hosts whose cooling-off has passed are dropped. Pure. */
export function pruneCool(cool: Record<string, number>, now: number): Record<string, number> {
  return Object.fromEntries(Object.entries(cool).filter(([, t]) => t > now));
}
