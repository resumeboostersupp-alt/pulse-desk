// Coins, commodities, currencies, stock-index and rate futures on the Explosive tab (owner 2026-12-07: "I only see
// stocks in the explosive stocks and assets tab. I can't see assets or crypto. Fix this and upgrade it"). Pure; display
// only. Every figure comes from a loader the site already runs:
//   coins       the Crypto tab's exchange board (Coinbase 24-hour stats, Binance where Coinbase has none) and the coin
//               driver strip (the daily snapshot of flows, network, liquidity, funding, macro and mood);
//   futures     the Futures tab's "in context" loader (a year of Yahoo daily closes, 20-day realized volatility);
//   currencies  the Currencies tab's same loader;
//   tested      the breakout radar's after-close check (register 2026-12-05-breakout-rules-history): for futures the
//               trend template PASSED on history; for coins no rule did.
// Nothing here ranks for a list that is graded, and nothing is a forecast.
import type { ExtraRow } from "./tab-extras.server.ts";
import type { BoardRow } from "./outside/exchange-board.ts";
import type { AssetLiveRow } from "./explosive-v3.ts";
import { liveInputs, tallyOf, votesOf, type DirInputs, type Tally, type Votes } from "./explosive-direction.ts";

export type AssetClass = "coin" | "commodity" | "currency" | "index" | "rates";
export const CLASS_WORDS: Record<AssetClass, string> = { coin: "Coins", commodity: "Commodities", currency: "Currencies", index: "Stock indexes", rates: "Interest rates" };
export const CLASS_ONE: Record<AssetClass, string> = { coin: "coin", commodity: "commodity", currency: "currency", index: "stock index", rates: "rates" };

export type AssetRow = {
  key: string;
  cls: AssetClass;
  /** Display symbol and name. */
  symbol: string;
  name: string;
  /** The Yahoo feed of a future or currency ("CL=F"), the key the breakout collector reads it under. */
  feed?: string | null;
  /** How to open its chart: a coin id ("SOL-USD") or the price board's id. */
  open: { kind: "crypto"; id: string } | { kind: "board"; id: string };
  price: number | null;
  /** Change over the last day (coins: 24 hours), week and month. */
  d1: number | null;
  w1: number | null;
  m1: number | null;
  /** Where the price sits in its year, 0 (low) to 1 (high). */
  place52: number | null;
  /** How unusual today is, as a multiple: the day's move in typical daily moves (futures, currencies), or the 24-hour
   *  trading volume against the 30-day daily average (coins). */
  unusual: number | null;
  unusualKind: "move" | "volume" | null;
  /** The site's untested signals for it: coins only (the driver strip). */
  lean: "up" | "down" | "mixed" | null;
  leanWhy: string | null;
  /** The futures trend template (passed on history) at the last radar check: true, false, or null when not checked. */
  tested: boolean | null;
  /** Explosive round 3's readings at the last close (breakout collector), or null when not read. */
  x3?: AssetLiveRow | null;
};

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** The class of a future by its group on the Futures tab. */
export function futuresClass(group: string): AssetClass {
  if (group === "Stock indexes") return "index";
  if (group === "Interest rates") return "rates";
  if (group === "Currencies") return "currency";
  if (group === "Crypto") return "coin";
  return "commodity";
}

/** Today's move in typical daily moves (20-day realized volatility, annualised, over the square root of 252). */
export function moveMultiple(d1: number | null, vol20: number | null | undefined): number | null {
  if (!fin(d1) || !fin(vol20) || !(vol20 > 0)) return null;
  return Math.abs(d1) / (vol20 / Math.sqrt(252));
}

export function fromExtra(rows: readonly ExtraRow[], cls: ((r: ExtraRow) => AssetClass) | AssetClass, tested: ReadonlyMap<string, boolean> | null): AssetRow[] {
  return rows
    .filter((r) => r && r.changes && fin(r.changes.price))
    .map((r) => {
      const c = typeof cls === "function" ? cls(r) : cls;
      const unusual = moveMultiple(r.changes.d1, r.vol20 ?? null);
      return {
        key: `x:${r.id}`,
        cls: c,
        symbol: r.symbol,
        name: r.name,
        feed: r.feed ?? null,
        open: { kind: "board", id: r.id },
        price: r.changes.price,
        d1: r.changes.d1,
        w1: r.changes.w1,
        m1: r.changes.m1,
        place52: r.changes.place52,
        unusual,
        unusualKind: unusual == null ? null : "move",
        lean: null,
        leanWhy: null,
        tested: tested && tested.has(r.feed.toUpperCase()) ? (tested.get(r.feed.toUpperCase()) as boolean) : null,
      } satisfies AssetRow;
    });
}

export type StripLike = Record<string, Array<{ label: string; tone: "up" | "down" | "flat" | "missing" }>>;

/** The coin driver strip read as a lean: more groups pointing up than down, or the other way, or mixed. */
export function stripLean(items: StripLike[string] | undefined): { lean: AssetRow["lean"]; why: string | null } {
  if (!items?.length) return { lean: null, why: null };
  const up = items.filter((i) => i.tone === "up").map((i) => i.label);
  const down = items.filter((i) => i.tone === "down").map((i) => i.label);
  if (!up.length && !down.length) return { lean: null, why: null };
  const why = `${up.length ? `up: ${up.join(", ")}` : ""}${up.length && down.length ? "; " : ""}${down.length ? `down: ${down.join(", ")}` : ""}`;
  if (up.length > down.length) return { lean: "up", why };
  if (down.length > up.length) return { lean: "down", why };
  return { lean: "mixed", why };
}

/** Coins traded for at least this many dollars in 24 hours; thinner ones print wild moves on a few trades. */
export const MIN_COIN_TRADED = 1_000_000;

export function fromCoins(rows: readonly BoardRow[], strip: StripLike | null): AssetRow[] {
  const out: AssetRow[] = [];
  for (const r of rows) {
    if (!r || !(fin(r.traded) && r.traded >= MIN_COIN_TRADED)) continue;
    const side = r.coinbase ?? r.binance;
    if (!side) continue;
    const d1 = r.changeCoinbase ?? r.changeBinance;
    // Coinbase alone gives a 30-day volume: today's coins traded against the 30-day daily average.
    const cb = r.coinbase;
    const today = cb && fin(cb.traded) && cb.last > 0 ? cb.traded / cb.last : null;
    const avg = cb && fin(cb.volume30d) && cb.volume30d > 0 ? cb.volume30d / 30 : null;
    const unusual = today != null && avg != null ? today / avg : null;
    const s = stripLean(strip?.[r.id] ?? strip?.[r.coin]);
    out.push({
      key: `c:${r.id}`,
      cls: "coin",
      symbol: r.coin,
      name: r.coin,
      open: { kind: "crypto", id: r.id },
      price: side.last,
      d1: fin(d1) ? d1 : null,
      w1: null,
      m1: null,
      place52: null,
      unusual,
      unusualKind: unusual == null ? null : "volume",
      lean: s.lean,
      leanWhy: s.why,
      tested: null,
    });
  }
  return out;
}

/** Most unusual first; rows with no measure last, by the size of the day's move. */
export function sortAssets(rows: readonly AssetRow[]): AssetRow[] {
  return [...rows].sort((a, b) => {
    if (a.unusual != null && b.unusual != null && a.unusual !== b.unusual) return b.unusual - a.unusual;
    if (a.unusual != null && b.unusual == null) return -1;
    if (a.unusual == null && b.unusual != null) return 1;
    return Math.abs(b.d1 ?? 0) - Math.abs(a.d1 ?? 0);
  });
}

const pct = (x: number, d = 1) => `${Math.abs(x * 100).toFixed(d)}%`;

/** One sentence: what it did and how unusual that is ("Up 8.2% today, 3.4 times its usual daily move; near its high for the year."). */
export function assetSentence(r: AssetRow): string {
  const parts: string[] = [];
  const span = r.cls === "coin" ? "in 24 hours" : "on the day";
  if (fin(r.d1)) parts.push(`${r.d1 >= 0 ? "Up" : "Down"} ${pct(r.d1)} ${span}`);
  if (r.unusual != null && r.unusualKind === "move" && r.unusual >= 1.5) parts.push(`${r.unusual.toFixed(1)} times its usual daily move`);
  if (r.unusual != null && r.unusualKind === "volume" && r.unusual >= 1.5) parts.push(`on ${r.unusual.toFixed(1)} times its usual trading volume`);
  let s = parts.join(", ");
  if (fin(r.place52)) {
    const where = r.place52 >= 0.95 ? "at or near its high for the year" : r.place52 <= 0.05 ? "at or near its low for the year" : null;
    if (where) s += `${s ? "; " : ""}${where}`;
  }
  if (!s) return "No move to report.";
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}

/** Rows that look unusual right now: at least twice the usual move or volume, or at the year's edge. */
export function isUnusual(r: AssetRow): boolean {
  return (r.unusual != null && r.unusual >= 2) || (fin(r.place52) && (r.place52 >= 0.98 || r.place52 <= 0.02));
}

/** Joins the collector's round-3 readings onto the rows: coins by id ("SOL-USD"), futures by feed ("CL=F"). */
export function withReadings(rows: readonly AssetRow[], live: readonly AssetLiveRow[] | null | undefined): AssetRow[] {
  if (!live?.length) return [...rows];
  const by = new Map(live.map((x) => [x.id.toUpperCase(), x]));
  return rows.map((r) => {
    const id = r.open.id.toUpperCase();
    const hit = by.get(id) ?? (r.feed ? by.get(r.feed.toUpperCase()) : undefined) ?? null;
    return hit ? { ...r, x3: hit } : r;
  });
}

/** A row with a reading that passed its test, or the futures trend template: shown even when the day is quiet. */
export function hasTestedSignal(r: AssetRow, passed: (id: string, row: AssetRow) => boolean): boolean {
  if (r.tested === true) return true;
  const f = r.x3?.flags;
  if (!f) return false;
  return Object.entries(f).some(([id, on]) => on === true && passed(id, r));
}

// ------------------------------------------------------------------ up or down after an unusual move

/** One row's direction readings (2026-12-07-explosive-direction-*): its inputs, each reading's vote and the tally. */
export function directionOf(r: AssetRow, vixPct: number | null): { x: DirInputs; votes: Votes; tally: Tally; isEvent: boolean } {
  const x = liveInputs(r.cls, r.d1, r.place52, r.x3?.reading ?? null, vixPct);
  const votes = votesOf(x);
  return { x, votes, tally: tallyOf(votes, r.cls), isEvent: isUnusual(r) && fin(r.d1) && r.d1 !== 0 };
}

/** The readings agree: at least two point one way and none the other. */
export function readingsAgree(t: Tally): boolean {
  return (t.up >= 2 && t.down === 0) || (t.down >= 2 && t.up === 0);
}

/** By the tally, most up first (up minus down), then the most unusual. */
export function sortByTally(rows: readonly AssetRow[], tallyFor: (r: AssetRow) => Tally): AssetRow[] {
  return [...rows].sort((a, b) => {
    const ta = tallyFor(a);
    const tb = tallyFor(b);
    return tb.up - tb.down - (ta.up - ta.down) || (b.unusual ?? 0) - (a.unusual ?? 0);
  });
}
