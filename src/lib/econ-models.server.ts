// This site's own two models for weekly Economy questions, turned into reads the Economy cards can show and score:
// the 30-year mortgage rate from this week's Treasury move (register: 2026-12-02-mortgage-treasury-conditional) and
// the national gas price from last week's drift (register: 2026-12-02-gas-weekly-3day). Both fits are frozen files;
// nothing here refits. Each returns [] when an input is missing, so the card then says we have no view of our own.
import type { OutsideRead } from "./outside/types.ts";
import { MORTGAGE_FIT } from "./mortgage-fit.ts";
import { mortgageRungChances } from "./mortgage-model.ts";
import { GAS_FIT } from "./gas-fit.ts";
import { gasCentre, rungChances, wholesaleChange, type SpotPoint } from "./gas-model.ts";
import { fetchPmms } from "./outside/mortgage-rates.ts";
import { fetchYieldYear, nyDay } from "./outside/treasury-yields.ts";
import { loadAaa } from "./outside/gas-prices.ts";
import { signedFixed } from "./signed-text.ts";

export type Rung = { label: string; level: number | null };

const pc = (p: number) => `about ${Math.round(p * 100)}%`;

async function mortgageReads(rungs: Rung[], closesAt: string | null, now: number): Promise<OutsideRead[]> {
  const usable = rungs.filter((r): r is { label: string; level: number } => r.level != null && Number.isFinite(r.level));
  if (!usable.length) return [];
  const year = new Date(now).getUTCFullYear();
  const [pmms, thisYear, lastYear] = await Promise.all([fetchPmms(), fetchYieldYear(year), new Date(now).getUTCMonth() === 0 ? fetchYieldYear(year - 1) : Promise.resolve(null)]);
  const last = pmms?.[pmms.length - 1];
  if (!last || !thisYear) return [];
  const closes = [...(lastYear ?? []), ...thisYear].map((r) => ({ date: r.date, y10: r.values["10"] as number })).filter((c) => Number.isFinite(c.y10));
  const res = mortgageRungChances({ lastPmms: last, closes, rungs: usable.map((r) => ({ level: r.level })), now, closesAt: closesAt ? Date.parse(closesAt) : null });
  if (!res.ok) return [];
  const base = { id: "site-mortgage-model", source: "our mortgage model", url: "https://www.freddiemac.com/pmms", asOf: new Date(now).toISOString() };
  const method = `Last week's published rate (${last.rate30.toFixed(2)}%) plus ${MORTGAGE_FIT.beta.toFixed(2)} times the change in the 10-year Treasury yield from last week's Monday-to-Wednesday average to this week's Monday and Tuesday closes (${signedFixed(res.dT, 3)} points), with the spread of past misses from ${MORTGAGE_FIT.n} weeks. Fit frozen before any crowd price was read.`;
  return [
    { ...base, label: "Our forecast of this week's 30-year mortgage rate", value: `${res.predicted.toFixed(2)}%`, detail: `${method} Not yet shown to beat the crowd; it is being scored week by week.` },
    ...res.rungs.map((r, i) => ({ ...base, label: `Our chance: ${usable[i].label}`, value: pc(r.chance), detail: method, chance: r.chance, chanceFor: usable[i].label, method })),
  ];
}

const SPOT_PAGE = "https://www.eia.gov/dnav/pet/hist/EER_EPMRU_PF4_Y35NY_DPGD.htm";
const MON: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
let spotKept: { at: number; spot: SpotPoint[] } | null = null;

/** EIA's public history page of the New York Harbor gasoline spot price: one row a week, one cell a weekday. */
export function parseSpotPage(html: string): SpotPoint[] {
  const out: SpotPoint[] = [];
  for (const m of html.matchAll(/<td class='B6'>&nbsp;&nbsp;(\d{4}) ([A-Z][a-z]{2})-\s*(\d{1,2}) to [^<]*<\/td>([\s\S]*?)<\/tr>/g)) {
    const start = Date.UTC(Number(m[1]), MON[m[2]], Number(m[3]));
    [...m[4].matchAll(/<td class='B3'>([^<]*)<\/td>/g)].forEach((c, i) => {
      const v = Number(c[1].trim());
      if (c[1].trim() && Number.isFinite(v) && v > 0) out.push({ date: new Date(start + i * 86400000).toISOString().slice(0, 10), price: v });
    });
  }
  return out;
}

async function loadSpot(now: number): Promise<SpotPoint[] | null> {
  if (spotKept && now - spotKept.at < 24 * 3600_000) return spotKept.spot;
  try {
    const res = await fetch(SPOT_PAGE, { headers: { "User-Agent": "PulseDesk/1.0 (personal research)", Accept: "text/html" }, signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) return null;
    const spot = parseSpotPage(await res.text());
    if (spot.length < 20) return null;
    spotKept = { at: now, spot };
    return spot;
  } catch {
    return null;
  }
}

async function gasReads(rungs: Rung[], closesAt: string | null, now: number): Promise<OutsideRead[]> {
  const usable = rungs.filter((r): r is { label: string; level: number } => r.level != null && Number.isFinite(r.level));
  if (!usable.length || !closesAt) return [];
  const [aaa, spot] = await Promise.all([loadAaa(now), loadSpot(now)]);
  if (!aaa || aaa.weekAgo == null || !aaa.asOf || !spot) return [];
  const dW = wholesaleChange(spot, aaa.asOf);
  if (dW == null) return [];
  const input = { aaaToday: aaa.current, aaaAsOf: aaa.asOf, aaaWeekAgo: aaa.weekAgo, wholesaleChange: dW, settleDate: nyDay(Date.parse(closesAt)) };
  const centre = gasCentre(input, GAS_FIT);
  if (centre == null) return [];
  const chances = rungChances(usable.map((r) => r.level), input, GAS_FIT);
  if (chances.some((c) => c.chance == null)) return [];
  const base = { id: "site-gas-model", source: "our gas model", url: "https://gasprices.aaa.com/", asOf: new Date(now).toISOString() };
  const method = `Today's AAA national average ($${aaa.current.toFixed(3)}) carried forward by part of the last seven days' change and of last week's change in wholesale gasoline (EIA, New York Harbor), with the spread of past misses from ${GAS_FIT.n} weeks. Fitted on EIA's survey, run on AAA's figure; the short-horizon spread is scaled from the 7-day one.`;
  return [
    { ...base, label: "Our forecast of the national gas price on the settle day", value: `$${centre.toFixed(3)} a gallon`, detail: `${method} Not yet shown to beat the crowd; it is being scored week by week.` },
    ...chances.map((c, i) => ({ ...base, label: `Our chance: ${usable[i].label}`, value: pc(c.chance as number), detail: method, chance: c.chance as number, chanceFor: usable[i].label, method })),
  ];
}

/** The site's own model reads for one Economy series, or [] when it has no model for it or an input is missing. Never throws. */
export async function modelReads(series: string, rungs: Rung[], closesAt: string | null, now: number): Promise<OutsideRead[]> {
  try {
    const job = series === "KXFRM" ? mortgageReads(rungs, closesAt, now) : series === "KXAAAGASW" ? gasReads(rungs, closesAt, now) : null;
    if (!job) return [];
    return await Promise.race([job, new Promise<OutsideRead[]>((resolve) => setTimeout(() => resolve([]), 12000))]);
  } catch {
    return [];
  }
}
