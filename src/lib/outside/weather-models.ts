// Open-Meteo (api.open-meteo.com, ensemble-api.open-meteo.com): what several separate weather models forecast for
// the station a temperature question settles on, and how the members of two ensembles (the same model run many
// times with small changes) spread across the question's temperature ranges.
//
// The question matching and range parsing are shared with the NWS reader so both read exactly the same questions.
import { politeFetch } from "../polite-fetch.ts";
import type { OutsideRead, OutsideReader } from "./types.ts";
import { localDate, matchTempQuestion, parseRange, rangeHolding, type TempKind } from "./nws.ts";

/** Open-Meteo's model codes and the names a reader would know. */
export const MODELS: Array<[string, string]> = [
  ["ncep_hrrr_conus", "HRRR (US short-range)"],
  ["ncep_nbm_conus", "NBM (US National Blend)"],
  ["gfs_seamless", "GFS (US global)"],
  ["ecmwf_ifs025", "ECMWF (European)"],
  ["ecmwf_aifs025", "ECMWF AI model"],
  ["icon_seamless", "ICON (German)"],
];

export const ENSEMBLES = ["gfs025", "ecmwf_ifs025"];

const field = (kind: TempKind) => (kind === "high" ? "temperature_2m_max" : "temperature_2m_min");

/** Each model's forecast (°F) for one date from a /v1/forecast body, in the order of MODELS, skipping models with no figure. */
export function modelValues(body: unknown, kind: TempKind, date: string): Array<{ model: string; name: string; f: number }> {
  const daily = (body as { daily?: Record<string, unknown> } | null)?.daily;
  const times = daily?.time;
  if (!Array.isArray(times)) return [];
  const at = times.indexOf(date);
  if (at < 0) return [];
  const out: Array<{ model: string; name: string; f: number }> = [];
  for (const [model, name] of MODELS) {
    const series = daily?.[`${field(kind)}_${model}`];
    const value = Array.isArray(series) ? series[at] : null;
    if (typeof value === "number" && Number.isFinite(value)) out.push({ model, name, f: value });
  }
  return out;
}

/** Every ensemble member's figure (°F) for one date, the control runs included, from an /v1/ensemble body. */
export function ensembleMembers(body: unknown, kind: TempKind, date: string): number[] {
  const daily = (body as { daily?: Record<string, unknown> } | null)?.daily;
  const times = daily?.time;
  if (!Array.isArray(times) || !daily) return [];
  const at = times.indexOf(date);
  if (at < 0) return [];
  const prefix = `${field(kind)}_`;
  const out: number[] = [];
  for (const [key, series] of Object.entries(daily)) {
    if (!key.startsWith(prefix) || !Array.isArray(series)) continue;
    const value = series[at];
    if (typeof value === "number" && Number.isFinite(value)) out.push(value);
  }
  return out;
}

/**
 * Share of members, each rounded to a whole degree as the station reports, inside each outcome's range. Outcomes
 * whose labels are not temperature ranges are left out. The shares are over all members, so they add up to less
 * than 1 when the ranges do not cover every member.
 */
export function rangeShares(outcomes: Array<{ label: string }>, members: number[]): Array<{ label: string; share: number; count: number }> {
  if (!members.length) return [];
  const out: Array<{ label: string; share: number; count: number }> = [];
  for (const o of outcomes) {
    const r = parseRange(o.label);
    if (!r) continue;
    const count = members.filter((m) => {
      const t = Math.round(m);
      return t >= r.lo && t <= r.hi;
    }).length;
    out.push({ label: o.label, share: count / members.length, count });
  }
  return out;
}

/** The range holding the most members; on a tie, the one the question lists first. Null when no range holds any. */
export function topRange(shares: Array<{ label: string; share: number; count: number }>): { label: string; share: number; count: number } | null {
  let best: { label: string; share: number; count: number } | null = null;
  for (const s of shares) if (s.count > 0 && (!best || s.count > best.count)) best = s;
  return best;
}

/**
 * The fixed standard-time zone of a US station, as an IANA "Etc/GMT+N" name (the sign is reversed by convention:
 * New York is Etc/GMT+5). The Weather Service's daily climate report, which settles these questions, runs midnight to
 * midnight local STANDARD time all year, so in summer its day starts at 1 a.m. daylight time; the models' daily high
 * and low are asked for over that same day.
 */
export function standardZone(tz: string): string {
  // Mid-January is standard time at every station in the table.
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(new Date(Date.UTC(2026, 0, 15, 12)));
  const off = parts.find((p) => p.type === "timeZoneName")?.value ?? "";
  const m = off.match(/^GMT([+-])(\d{1,2})$/);
  if (!m) return off === "GMT" ? "Etc/GMT" : tz;
  return `Etc/GMT${m[1] === "-" ? "+" : "-"}${Number(m[2])}`;
}

/**
 * Whether the ensemble's share may be offered as a chance for a question about `date` when the station's local day is
 * `today`. Only for a day still wholly ahead: on the day itself, part of the answer has already been recorded at the
 * station, which the market knows and the model runs do not.
 */
export function chanceAllowed(date: string, today: string): boolean {
  return date > today;
}

const HEADERS = { "User-Agent": "PulseDesk/1.0", Accept: "application/json" };

async function get(url: string): Promise<unknown> {
  const res = await politeFetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000) });
  if (res.status !== 200) throw new Error(`status ${res.status}`);
  return res.json();
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

export const weatherModelsReader: OutsideReader = async (question, now) => {
  try {
    const match = matchTempQuestion(question, now);
    if (!match) return [];
    const { kind, station, date, note } = match;
    const today = localDate(now, station.tz);
    if (date < today) return [];
    // Forecasts reach about two weeks ahead; beyond that there is nothing worth showing.
    if (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`) > 14 * 86400_000) return [];
    const where = `latitude=${station.lat}&longitude=${station.lon}`;
    const common = `${where}&daily=${field(kind)}&temperature_unit=fahrenheit&timezone=${encodeURIComponent(standardZone(station.tz))}&start_date=${date}&end_date=${date}`;
    const word = kind === "high" ? "high" : "low";
    const outcomes = question.outcomes ?? [];
    const reads: OutsideRead[] = [];
    const asOf = new Date(now).toISOString();
    const tail = `${date === today ? " For today, these figures are model forecasts for the whole day and do not include what the station has already recorded." : ""}${note ? ` ${note}` : ""}`;

    const [forecast, ensemble] = await Promise.all([
      get(`https://api.open-meteo.com/v1/forecast?${common}&models=${MODELS.map(([m]) => m).join(",")}`).catch(() => null),
      get(`https://ensemble-api.open-meteo.com/v1/ensemble?${common}&models=${ENSEMBLES.join(",")}`).catch(() => null),
    ]);

    const values = forecast ? modelValues(forecast, kind, date) : [];
    if (values.length) {
      const fs = values.map((v) => v.f);
      const lo = Math.round(Math.min(...fs));
      const hi = Math.round(Math.max(...fs));
      const mid = fs.reduce((a, b) => a + b, 0) / fs.length;
      const holding = rangeHolding(outcomes, mid);
      reads.push({
        id: "open-meteo-models",
        source: "Open-Meteo (weather models)",
        url: `https://open-meteo.com/en/docs?${where}&daily=${field(kind)}&temperature_unit=fahrenheit&timezone=auto`,
        label: `Each weather model's forecast ${word} for ${station.name} on ${date}`,
        value: values.map((v) => `${v.name} ${Math.round(v.f)}°F`).join(", "),
        detail: `The models span ${lo === hi ? `${lo}°F` : `${lo}–${hi}°F`}${holding ? `, and their plain average sits in the "${holding}" range` : ""}. These are raw model figures for the grid square around the station, not corrected for how that station tends to read; this site's own tests found model blends did not beat the market's price.${tail}`,
        asOf,
      });
    }

    const members = ensemble ? ensembleMembers(ensemble, kind, date) : [];
    const shares = rangeShares(outcomes, members);
    const top = topRange(shares);
    if (members.length >= 20 && shares.length >= 2 && top) {
      const listed = [...shares].filter((s) => s.count > 0).sort((a, b) => b.count - a.count).slice(0, 4);
      const chanced = chanceAllowed(date, today);
      reads.push({
        id: "open-meteo-ensemble",
        source: "Open-Meteo (GFS and ECMWF ensembles)",
        url: `https://open-meteo.com/en/docs/ensemble-api?${where}&daily=${field(kind)}&temperature_unit=fahrenheit&timezone=auto`,
        label: `Share of ${members.length} ensemble runs in each range`,
        value: listed.map((s) => `${s.label}: ${pct(s.share)}`).join(", "),
        detail: `An ensemble runs the same model many times with slightly different starting weather to show how sure it is. Ensembles are often too narrow for a single spot and run warm or cold at a given station, so read these shares as rough.${chanced ? "" : " No chance is given for a day already under way: the station has recorded part of the answer, which these runs do not see."}${tail}`,
        ...(chanced
          ? {
              chance: Math.min(0.99, Math.max(0.01, top.share)),
              chanceFor: top.label,
              method: `The raw share of the ${members.length} GFS and ECMWF ensemble members whose forecast ${word}, rounded to a whole degree, falls in this range (held between 1% and 99%, since a few dozen model runs cannot rule an outcome in or out), over the climate report's midnight-to-midnight standard-time day, not corrected for the station's usual bias; this site's own tests found model blends did not beat the crowd.`,
            }
          : {}),
        asOf,
      });
    }
    return reads;
  } catch {
    return [];
  }
};

export default weatherModelsReader;
