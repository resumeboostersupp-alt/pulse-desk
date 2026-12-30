// The Kalshi reading plan (register 2026-12-30-kpm2-reading-plan). The half-hourly re-read asks Kalshi about up to 200
// markets in two requests; at 06:33 UTC on 2026-12-30, 75 of them were games already over, which Kalshi answers with no
// price. While the plan is on, a market last said to be over is asked again after six hours, and its place goes to the
// open market where a fresh price matters most. No request is added. Off until its switch is on. The added quotes are
// for the lists visitors see only: the caller keeps them out of bet_snaps and out of the board registered tests read.
// Pure. IMPORTS: relative ".ts" paths, so the node test runs this file.
import { shutNow, type ShutStore, type ShutWhy } from "./shut-markets.ts";

/** kv: {on, since}. Absent or on: false = off. */
export const PLAN_SWITCH_KEY = "bets-reading-plan";
/** kv: the added quotes, in pair-quotes.ts's shape. */
export const PLAN_QUOTES_KEY = "bets-plan-quotes";

export const PLAN = {
  /** A market said to be over is asked again after this long. */
  recheckHours: 6,
  /** A price read this recently is not asked for. */
  freshMin: 25,
  /** Past this many minutes a price is simply old: being older earns no more. */
  ageCapMin: 360,
  /** Tickers in one request, and the live reader's cap in one call. */
  perRequest: 100,
  most: 200,
  /** How long an added quote is kept. */
  keepHours: 6,
} as const;

const OVER: ReadonlySet<ShutWhy> = new Set<ShutWhy>(["waiting", "settled", "ended"]);

/** One open stored Kalshi market. `place` is its position in the board's order, from 1. */
export type PlanRow = { id: string; seenAt: string | null; closesAt: string | null; place: number; change: number | null; matched: boolean; /** kpm156: an outside source gives a chance for it; set only while that switch is on. */ chance?: boolean };

/** How much a fresh read of this market is worth now; 0 = do not ask. A product, so a market that is closing soon AND near the top comes first. */
export function planWeight(r: PlanRow, now: number): number {
  const seen = r.seenAt ? Date.parse(r.seenAt) : NaN;
  const age = Number.isFinite(seen) ? (now - seen) / 60_000 : PLAN.ageCapMin;
  if (age < PLAN.freshMin) return 0;
  const hours = r.closesAt ? (Date.parse(r.closesAt) - now) / 3600_000 : Infinity;
  if (hours <= 0) return 0;
  const place = r.place <= 30 ? 4 : r.place <= 100 ? 3 : r.place <= 300 ? 2 : 1;
  const close = hours <= 3 ? 4 : hours <= 24 ? 3 : hours <= 168 ? 1.5 : 1;
  const moved = Math.abs(r.change ?? 0);
  const move = moved >= 0.05 ? 2 : moved >= 0.02 ? 1.5 : 1;
  return Math.min(age, PLAN.ageCapMin) * place * close * move * (r.matched ? 2 : 1) * (r.chance ? 3 : 1);
}

/** The usual picks less the markets known to be over, and what fills their places, never past the hundreds the usual picks would have used. */
export function planReads(picks: ReadonlyArray<{ id: string; seenAt: string | null }>, rows: readonly PlanRow[], store: ShutStore, now: number): { keep: string[]; fill: string[]; skipped: number } {
  const known = (r: { id: string; seenAt: string | null }) => shutNow(store, { venue: "kalshi", id: r.id, seenAt: r.seenAt });
  const keep = picks
    .filter((p) => {
      const e = known(p);
      return !(e && OVER.has(e.why) && now - Date.parse(e.at) < PLAN.recheckHours * 3600_000);
    })
    .map((p) => p.id);
  const places = Math.min(PLAN.most, Math.ceil(picks.length / PLAN.perRequest) * PLAN.perRequest) - keep.length;
  const taken = new Set(picks.map((p) => p.id));
  const fill = rows
    .filter((r) => !taken.has(r.id) && /^[A-Za-z0-9._-]{1,80}$/.test(r.id) && !known(r))
    .map((r) => ({ r, w: planWeight(r, now) }))
    .filter((x) => x.w > 0)
    .sort((a, b) => b.w - a.w || a.r.place - b.r.place)
    .slice(0, Math.max(0, places))
    .map((x) => x.r.id);
  return { keep, fill, skipped: picks.length - keep.length };
}
