// bets11 item 2: learn7's mark-fill study re-read as a NEW described-only read (register
// 2026-12-21-bets11-mark-fill-floored-read). learn7's entry (2026-12-21-learn7-bets-mark-fill-study), its trigger and
// its words are untouched: this read takes the same fills (bets-mark-fill.ts markFills, the same cells, the same maker
// fee) and gives each cell an honest error when every market in it settled the same way, where the cluster standard
// error has no outcome variance in it (bets10's finding: Polymarket 90-98¢, t 38.5 with every fill won).
// Pure: no database, no network, nothing can place an order.
import { bandOf, VALUE_BANDS } from "./bet-value.ts";
import { clusteredMean, halves, type Stat, type TapeTrade, type Tick } from "./bets-strategy.ts";
import { MARK_FILL, markFills, markResult } from "./bets-mark-fill.ts";

export const MARK_FILL_FLOOR_ID = "2026-12-21-bets11-mark-fill-floored-read";

/** Fixed in the register entry: learn7's trigger, unchanged, and a t bar on the (floored) error. */
export const MARK_FILL_FLOOR = { trigger: MARK_FILL.trigger, t: 2 } as const;

export type FlooredCell = {
  venue: string;
  band: string;
  fills: number;
  markets: number;
  /** Mean after the maker fee and its error, cents a share; se is floored and `oneWay` set when every market settled one way. */
  all: Stat;
  early: Stat;
  late: Stat;
  /** learn7's own cluster error for the same cell (cents), for comparison. */
  learn7Se: number | null;
  /** Mean price paid at the mark (cents). */
  priceC: number;
  clears: boolean;
  words: string;
};

const cents = (x: number | null | undefined) => (x == null ? null : Math.round(x * 10000) / 100);
const statC = (s: Stat): Stat => ({ ...s, mean: cents(s.mean), se: cents(s.se), floor: s.floor == null ? undefined : cents(s.floor) ?? undefined });

/** The floored read: same cells as learn7's table, each with an honest error, and the registered rule. Decides only whether a forward test may be registered. */
export function markFillFloorRead(ticks: readonly Tick[], trades: readonly TapeTrade[], results: ReadonlyMap<string, boolean>) {
  const { fills } = markFills(ticks, trades, MARK_FILL);
  const settled = fills.filter((f) => results.has(`${f.venue}|${f.id}`));
  const cells: FlooredCell[] = [];
  for (const venue of [...new Set(settled.map((f) => f.venue))].sort()) {
    for (let b = 0; b < VALUE_BANDS.length; b++) {
      const these = settled.filter((f) => f.venue === venue && bandOf(f.price) === b);
      if (!these.length) continue;
      const rows = these.map((f) => {
        const yes = results.get(`${f.venue}|${f.id}`) as boolean;
        return { cluster: `${f.venue}|${f.id}`, x: markResult(f, yes), won: f.side === "yes" ? yes : !yes, p: f.price, at: f.at };
      });
      const [e, l] = halves(rows);
      const all = clusteredMean(rows);
      const early = clusteredMean(e);
      const late = clusteredMean(l);
      const plain = clusteredMean(rows.map(({ cluster, x }) => ({ cluster, x })));
      const markets = new Set(rows.map((r) => r.cluster)).size;
      const clears =
        all.mean != null && all.mean > 0 && rows.length >= MARK_FILL_FLOOR.trigger.minFills && markets >= MARK_FILL_FLOOR.trigger.minMarkets && (early.mean ?? -1) > 0 && (late.mean ?? -1) > 0 && all.t != null && all.t >= MARK_FILL_FLOOR.t;
      const [lo, hi] = VALUE_BANDS[b];
      const band = `${Math.round(lo * 100)}-${Math.round(hi * 100)}¢`;
      const t = all.t == null ? "no t" : `t ${all.t.toFixed(2)}`;
      const words = all.oneWay
        ? `Every market settled one way (every fill ${all.oneWay === "won" ? "won" : "lost"}, ${markets} markets): the error is the coin-flip floor at the price paid, ${t}.`
        : `${t} over ${markets} markets.`;
      cells.push({ venue, band, fills: rows.length, markets, all: statC(all), early: statC(early), late: statC(late), learn7Se: cents(plain.se), priceC: cents(rows.reduce((s, r) => s + r.p, 0) / rows.length) as number, clears, words });
    }
  }
  const cleared = cells.filter((c) => c.clears).map((c) => `${c.venue} ${c.band}`);
  return {
    registerId: MARK_FILL_FLOOR_ID,
    learn7: "2026-12-21-learn7-bets-mark-fill-study",
    rule: MARK_FILL_FLOOR,
    fills: fills.length,
    settled: settled.length,
    cells,
    oneWay: cells.filter((c) => c.all.oneWay).map((c) => `${c.venue} ${c.band}`),
    verdict: cleared.length
      ? { met: true, bands: cleared, words: `A band clears learn7's trigger with t at least ${MARK_FILL_FLOOR.t} on an honest error (${cleared.join(", ")}): a forward test of quotes at the mark may be registered (a new entry; no orders).` }
      : { met: false, bands: [], words: `No band clears learn7's trigger with t at least ${MARK_FILL_FLOOR.t} once a cell where every market settled one way carries the coin-flip floor: no forward test of quotes at the mark is registered.` },
  };
}
export type MarkFillFloorRead = ReturnType<typeof markFillFloorRead>;
