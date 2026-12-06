// The owner's "fuel / spark / confirmation" read of an explosive move (the Explosive Moves research doc), drawn for one
// radar row from what the radar already stores. Display only: these thresholds are descriptions, untested together,
// and nothing here feeds a score or a rule. The rules' own test results stay on the radar's rule pills.
import type { RadarRow } from "./breakout-forward.ts";

export type Ingredient = { part: "fuel" | "spark" | "confirmation"; text: string };

/** Fixed display thresholds (not tested as a set). */
export const INGREDIENT_LINES = Object.freeze({
  daysToCover: 5,
  shortShare: 0.15,
  nearHigh: 0.95,
  rvol: 2,
  rsPercentile: 80,
});

const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Fuel: heavy short interest (days to cover, short share of float) or a tight setup forming.
 * Spark: a breakout day in the last five sessions (with its date), or the price at a new 52-week high.
 * Confirmation: volume well above usual, strength against the list's same-kind markets, buying outweighing selling.
 */
export function ingredientsOf(r: RadarRow): Ingredient[] {
  const out: Ingredient[] = [];
  const L = INGREDIENT_LINES;
  const dtc = r.extras?.daysToCover ?? null;
  if (dtc != null && Number.isFinite(dtc) && dtc >= L.daysToCover) out.push({ part: "fuel", text: `${dtc.toFixed(1)} days to cover` });
  const ss = r.extras?.shortShare ?? null;
  if (ss != null && Number.isFinite(ss) && ss >= L.shortShare) out.push({ part: "fuel", text: `${pct(ss)} of shares sold short` });
  const setups = Object.entries(r.setups ?? {}).filter(([, on]) => on === true).map(([id]) => SETUP_WORDS[id] ?? id);
  if (setups.length) out.push({ part: "fuel", text: `setting up: ${setups.join(", ")}` });

  const fires = Object.values(r.fires ?? {}).filter((f): f is { day: string; pivot: number | null } => !!f && !!f.day);
  const newest = fires.map((f) => f.day).sort().pop();
  if (newest) out.push({ part: "spark", text: `broke out ${newest === r.barDay ? "this session" : `on ${newest}`}` });
  if (r.high252 != null && r.high252 > 0 && r.close >= r.high252 * L.nearHigh) out.push({ part: "spark", text: r.close >= r.high252 ? "at a 52-week high" : "within 5% of its 52-week high" });

  if (r.rvol != null && Number.isFinite(r.rvol) && r.rvol >= L.rvol) out.push({ part: "confirmation", text: `volume ${r.rvol.toFixed(1)}x usual` });
  if (r.rsPercentile != null && r.rsPercentile >= L.rsPercentile) out.push({ part: "confirmation", text: `stronger than ${Math.round(r.rsPercentile)}% of its kind` });
  if (r.acc && r.acc.net > 0 && r.acc.acc > r.acc.dist) out.push({ part: "confirmation", text: "more buying days than selling" });
  return out;
}

const SETUP_WORDS: Record<string, string> = {
  vcp: "tightening base",
  flatBase: "flat base",
  cupHandle: "cup with handle",
  highTightFlag: "high tight flag",
  ascTriangle: "rising triangle",
};

/** How many of the three parts are present (0-3), for ordering the radar by "most ingredients". */
export function partsPresent(list: Ingredient[]): number {
  return new Set(list.map((i) => i.part)).size;
}
