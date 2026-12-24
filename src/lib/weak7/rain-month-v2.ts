// weak7 (owner yes 2026-12-24, item A): rain-month-v2, register 2026-12-24-weak7-rain-month-normals-forward. weak4's
// rain-month-v1 (src/lib/weak4/rain-month.ts) speaks only in a month's last 7 days, because the forecast grid covers
// about a week and nothing stored covered the days past it. v2 adds NOAA's 1991-2020 normal rain for those days:
// rest of the month ~ Gamma(k, mean = max(grid + normal, floor)), with k the shape of the sum of two independent
// Gamma(0.6) parts matched by mean and variance. With the grid reaching the month's end the normal part is 0 and v2's
// chance equals v1's. The exchange price is never read. Pure. Not advice.
import { daysLeft, gammaP, rainStrike } from "../weak4/rain-month.ts";
import { normalRainBetween, type RainNormals } from "./rain-normals.ts";
import { rainV2Params } from "./rain-v2-params.ts";

export type RainV2Inputs = { soFar: number; through: string | null; extra: number; gridLast: string | null; nextMonth: string };
export type RainV2Out = { oursRain2: number; rainNormal: number; rainGridLast: string; rainShape2: number; rainDaysLeft: number };

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** The shape of grid + normal as one gamma: mean and variance of two independent gammas, matched. */
export function sumShape(grid: number, normal: number, kGrid: number, kNormal: number): number {
  const v = (grid * grid) / kGrid + (normal * normal) / kNormal;
  if (!(v > 0)) return kGrid;
  return ((grid + normal) * (grid + normal)) / v;
}

/** The normal rain for the month's days after both the grid's last day and the last day counted. */
export function normalPart(inputs: RainV2Inputs, normals: RainNormals): number | null {
  if (!inputs.gridLast) return null;
  const monthEnd = isoDay(dayMs(inputs.nextMonth) - DAY);
  const monthStart = `${monthEnd.slice(0, 7)}-01`;
  const after = [inputs.gridLast, inputs.through ?? ""].sort().at(-1)!;
  const first = after < monthStart ? monthStart : isoDay(dayMs(after) + DAY);
  return normalRainBetween(normals, first, monthEnd);
}

/** The challenger's chance for each labelled contract, or why it is silent. */
export function rainChallengerV2(rows: Array<{ ticker: string; label: string }>, inputs: RainV2Inputs | null, normals: RainNormals | null, params = rainV2Params): { byTicker: Map<string, RainV2Out>; why: string | null } {
  const byTicker = new Map<string, RainV2Out>();
  if (!inputs || !Number.isFinite(inputs.soFar) || !Number.isFinite(inputs.extra) || inputs.soFar < 0 || inputs.extra < 0) return { byTicker, why: "no rain so far or no grid figure" };
  if (!inputs.gridLast) return { byTicker, why: "the grid's last day is not known" };
  if (!normals) return { byTicker, why: "no rain normals stored for this station" };
  const normal = normalPart(inputs, normals);
  if (normal == null) return { byTicker, why: "a needed day's normal is missing" };
  const left = daysLeft(inputs.through, inputs.nextMonth);
  const mean = Math.max(inputs.extra + normal, params.minMean);
  const k = sumShape(inputs.extra, normal, params.gridShape, params.normalShape);
  const scale = mean / k;
  for (const row of rows) {
    const s = rainStrike(row.label);
    if (!s) continue;
    const need = s.x - inputs.soFar;
    const pAbove = need <= 0 ? 1 : 1 - gammaP(k, need / scale);
    const p = Math.min(0.99, Math.max(0.01, s.above ? pAbove : 1 - pAbove));
    byTicker.set(row.ticker, { oursRain2: Math.round(p * 1e6) / 1e6, rainNormal: Math.round(normal * 1e4) / 1e4, rainGridLast: inputs.gridLast, rainShape2: Math.round(k * 1e4) / 1e4, rainDaysLeft: left });
  }
  return { byTicker, why: byTicker.size ? null : "no contract with a threshold" };
}
