// weak4 W3 (owner 2026-12-24 "Yes on everything": our own gas forecast from the stored RBOB future, price-free):
// register 2026-12-24-weak4-gas-rbob-forward, version gas-rbob-v1. The site's frozen weekly gas model (gas-model.ts,
// fit 2026-12-02-gas-weekly-3day) needs AAA's daily figure and EIA's spot page, and both refuse the site (AAA's page
// challenges it; EIA is paused by the owner), so it has been silent since 2026-12-06. This runs the same frozen fit on
// inputs the site already stores:
//   - the anchor: EIA's weekly US retail figure (FRED GASREGW) from the stored macro copy (macro.yml writes it daily
//     through /api/jobs; saved-snapshots.server.ts macroCopy), with the week before it;
//   - the wholesale change: the stored RBOB front-month future (kv feed:commod-prices, Yahoo through the Commodities
//     tab's own read): its price and its one-week change, as dollars a gallon.
// Baseline (the comparison the register entry judges against): the same error table centred on the anchor alone, so
// the test asks whether the drift and RBOB terms add anything. Pure. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { GAS_FIT } from "../gas-fit.ts";
import { daysAhead, errorCdf, gasCentre, type GasInput } from "../gas-model.ts";
import { weak4ChallengerParams } from "./challengers-params.ts";

const P = weak4ChallengerParams.gas;
const DAY = 86_400_000;

export type WeekPoint = { d: string; v: number };
export type RbobRead = { price: number | null; w1: number | null; lastAt: number | null };
export type GasOut = { oursGas: number; baseGas: number; gasCentre: number; gasAnchor: number; gasAnchorDate: string; rbobWeek: number };
export type GasResult = { byLevel: Map<number, GasOut>; why: string | null };

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** The newest weekly point dated on or before the write, and the one before it. */
function anchorOf(points: WeekPoint[], writeAt: number): { last: WeekPoint; prior: WeekPoint } | null {
  const ok = points.filter((p) => p && typeof p.d === "string" && Number.isFinite(p.v) && p.v > 0 && Date.parse(`${p.d}T00:00:00Z`) <= writeAt).sort((a, b) => a.d.localeCompare(b.d));
  const last = ok.at(-1);
  const prior = ok.at(-2);
  return last && prior ? { last, prior } : null;
}

/**
 * Chances that the settle-day figure is above each level, for the challenger and the baseline, or why it is silent.
 * `settleDate` is the day the question settles on (YYYY-MM-DD). Nothing dated after `writeAt` is used.
 */
export function gasChallenger(levels: number[], settleDate: string, weekly: WeekPoint[], rbob: RbobRead | null, writeAt: number, params = P): GasResult {
  const none = (why: string): GasResult => ({ byLevel: new Map(), why });
  const a = anchorOf(weekly, writeAt);
  if (!a) return none("no stored weekly retail figure");
  if ((writeAt - Date.parse(`${a.last.d}T00:00:00Z`)) / DAY > params.maxAnchorAgeDays) return none("the weekly retail figure is too old");
  if (!rbob || rbob.price == null || rbob.w1 == null || rbob.lastAt == null || !(rbob.price > 0) || !(rbob.w1 > -1)) return none("no stored RBOB read");
  if (rbob.lastAt > writeAt || writeAt - rbob.lastAt > params.maxRbobAgeHours * 3600_000) return none("the RBOB read is too old or after the write");
  const rbobWeek = rbob.price - rbob.price / (1 + rbob.w1);
  const input: GasInput = { aaaToday: a.last.v + params.surveyOffset, aaaAsOf: a.last.d, aaaWeekAgo: a.prior.v + params.surveyOffset, wholesaleChange: rbobWeek, settleDate };
  const centre = gasCentre(input, GAS_FIT);
  if (centre == null) return none("the settle day is not 1 to 7 days after the weekly figure");
  const h = daysAhead(input);
  const byLevel = new Map<number, GasOut>();
  for (const level of levels) {
    if (!Number.isFinite(level)) continue;
    const ours = 1 - errorCdf(level - centre, h, GAS_FIT);
    const base = 1 - errorCdf(level - input.aaaToday, h, GAS_FIT);
    if (!Number.isFinite(ours) || !Number.isFinite(base)) continue;
    byLevel.set(level, { oursGas: round(ours, 6), baseGas: round(base, 6), gasCentre: round(centre, 4), gasAnchor: a.last.v, gasAnchorDate: a.last.d, rbobWeek: round(rbobWeek, 4) });
  }
  return { byLevel, why: byLevel.size ? null : "no usable level" };
}

/** The level a rung's label names ("Above $3.05", "$3.050 or more"), if it is one of the event's strikes. */
export function levelOfLabel(label: string, strikes: number[]): number | null {
  const nums = [...label.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  for (const n of nums) {
    const hit = strikes.find((s) => Math.abs(s - n) < 0.0005);
    if (hit != null) return hit;
  }
  return null;
}

/** The stored RBOB row of the Commodities prices feed (kv feed:commod-prices: { at, data: { rows: [{ id, changes }] } }). */
export function storedRbob(value: unknown): RbobRead | null {
  const v = (typeof value === "string" ? safeJson(value) : value) as { data?: { rows?: Array<{ id?: unknown; changes?: { price?: unknown; w1?: unknown; lastAt?: unknown } }> } } | null;
  const row = v?.data?.rows?.find((r) => r?.id === "RB" || r?.id === "RB=F");
  if (!row?.changes) return null;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return { price: n(row.changes.price), w1: n(row.changes.w1), lastAt: n(row.changes.lastAt) };
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
