// bets11 item 3: a second closing line for the NFL desk's two forward figures, from the exchanges the site already
// stores (register entry 2026-12-21-bets11-nfl-exchange-closing-line, written before any close was captured). Pure: the collector's capture step, the owner route and the tests call the same code.
//
// WRITTEN: the Kalshi and Polymarket home chance carried on each kv 'nfl-game-forward' row (ForwardRow.kalshi and
// .polymarket, the stored bets price when the row was last written, at least an hour before kickoff). The anchored
// figure's rows carry no exchange price, so it is judged against the same game's forward row.
// CLOSE: the newest stored quote of the same market at or before kickoff, from bet_snaps (the stored list's copies and
// the hot job's re-reads) or the stored list itself, no older than EXCHANGE_CLOSE_RULE.maxAgeMs before kickoff.
// bet_snaps is kept 30 hours, so the collector copies each close into kv 'nfl-exchange-close' while it can.
//
// Described only (owner route /api/jobs?nfl=clv, `exchange`); nothing here re-grades a row or changes a figure, a pass
// bar or a verdict of either forward record or of 2026-12-21-accuracy2-nfl-closing-line-value.
import { CLV_RULE } from "./nfl-clv.ts";
import { seeded } from "./nfl-game-model.ts";

export const EXCHANGE_CLV_ID = "2026-12-21-bets11-nfl-exchange-closing-line";
export const EXCHANGE_CLOSE_KEY = "nfl-exchange-close";
export const EXCHANGE_VENUES = ["kalshi", "polymarket"] as const;
export type ExchangeVenue = (typeof EXCHANGE_VENUES)[number];

/** Registered constants (fixed in the register entry before any close was captured). */
export const EXCHANGE_CLOSE_RULE = {
  /** A quote older than this before kickoff is no closing line (the game waits, then never joins). */
  maxAgeMs: 3 * 3600_000,
  /** The close is re-read until this long after kickoff, then frozen (a stored copy is written within 40 minutes of its read). */
  freezeAfterMs: 2 * 3600_000,
  /** bet_snaps keeps 30 hours: a game whose kickoff is further back than this is not looked for. */
  lookBackMs: 30 * 3600_000,
  /** The market ids are learnt from the stored list for games kicking off within this long. */
  aheadMs: 7 * 86400_000,
  lean: CLV_RULE.lean,
  unmoved: CLV_RULE.unmoved,
  t: CLV_RULE.t,
  minGames: CLV_RULE.minGames,
  minWeeks: CLV_RULE.minWeeks,
  shuffles: CLV_RULE.shuffles,
  placeboMax: CLV_RULE.placeboMax,
  judgeDate: CLV_RULE.judgeDate,
} as const;

/** A game's market on one exchange: its id and which team its price is for. */
export type ExchangeMarket = { id: string; side: string };
export type ExchangeQuote = { home: number; at: number };
export type ExchangeCloseGame = {
  id: string;
  season: number;
  week: number;
  kickoff: number;
  home: string;
  markets: Partial<Record<ExchangeVenue, ExchangeMarket>>;
  close: Partial<Record<ExchangeVenue, ExchangeQuote>>;
  /** Set once the close can no longer change (EXCHANGE_CLOSE_RULE.freezeAfterMs past kickoff). */
  frozen?: boolean;
};
export type ExchangeCloseStore = { games: Record<string, ExchangeCloseGame>; at?: number };

type GameLike = { id: string; season: number; week: number; kickoff: number | null; played?: boolean; home: { team: string } };
type PriceLike = { id?: string; side: string } | null | undefined;

/**
 * Learns each upcoming game's market ids from the stored list (exchangePrices) until kickoff. Never touches a game
 * that has kicked off. Returns the games changed.
 */
export function learnMarkets(store: ExchangeCloseStore, matchups: readonly GameLike[], prices: Record<string, Partial<Record<ExchangeVenue, PriceLike>>>, now: number): number {
  let changed = 0;
  for (const m of matchups) {
    if (m.played || m.kickoff == null || now >= m.kickoff || m.kickoff - now > EXCHANGE_CLOSE_RULE.aheadMs) continue;
    const g: ExchangeCloseGame = store.games[m.id] ?? { id: m.id, season: m.season, week: m.week, kickoff: m.kickoff, home: m.home.team, markets: {}, close: {} };
    let moved = g.kickoff !== m.kickoff;
    g.kickoff = m.kickoff;
    for (const v of EXCHANGE_VENUES) {
      const p = prices[m.id]?.[v];
      if (!p?.id) continue;
      if (g.markets[v]?.id !== p.id || g.markets[v]?.side !== p.side) moved = true;
      g.markets[v] = { id: p.id, side: p.side };
    }
    if (!Object.keys(g.markets).length) continue;
    if (moved || !store.games[m.id]) changed++;
    store.games[m.id] = g;
  }
  return changed;
}

/** Games whose close is still being looked for: kicked off (or within maxAge of it), not frozen, inside bet_snaps' keep. */
export function closesDue(store: ExchangeCloseStore, now: number): ExchangeCloseGame[] {
  return Object.values(store.games).filter((g) => !g.frozen && now >= g.kickoff - EXCHANGE_CLOSE_RULE.maxAgeMs && now - g.kickoff <= EXCHANGE_CLOSE_RULE.lookBackMs);
}

export type StoredQuote = { venue: string; id: string; at: number; price: number | null };

/**
 * The closing quote of each due game from the stored quotes (bet_snaps rows and the stored list's own row): the newest
 * priced quote at or before kickoff and no older than maxAge, as the home side's chance. Freezes games far enough past
 * kickoff, and games that fell out of bet_snaps' keep. Returns the games changed.
 */
export function applyCloses(store: ExchangeCloseStore, quotes: readonly StoredQuote[], now: number): number {
  let changed = 0;
  for (const g of Object.values(store.games)) {
    if (g.frozen) continue;
    if (now - g.kickoff > EXCHANGE_CLOSE_RULE.lookBackMs) {
      g.frozen = true;
      changed++;
      continue;
    }
    if (now < g.kickoff - EXCHANGE_CLOSE_RULE.maxAgeMs) continue;
    for (const v of EXCHANGE_VENUES) {
      const mk = g.markets[v];
      if (!mk) continue;
      let best: StoredQuote | null = null;
      for (const q of quotes) {
        if (q.venue !== v || q.id !== mk.id || q.price == null || !(q.price > 0 && q.price < 1)) continue;
        if (q.at > g.kickoff || g.kickoff - q.at > EXCHANGE_CLOSE_RULE.maxAgeMs) continue;
        if (!best || q.at > best.at) best = q;
      }
      if (!best) continue;
      const home = mk.side === g.home ? best.price! : 1 - best.price!;
      const was = g.close[v];
      if (!was || was.at !== best.at || was.home !== home) {
        g.close[v] = { home, at: best.at };
        changed++;
      }
    }
    if (now - g.kickoff > EXCHANGE_CLOSE_RULE.freezeAfterMs) {
      g.frozen = true;
      changed++;
    }
  }
  return changed;
}

export type ExchangeClvRow = { id: string; season: number; week: number; written: number | null; figure: number | null };

export type ExchangeClvSummary = {
  figure: "model" | "anchored";
  venue: ExchangeVenue;
  joined: number;
  leaned: number;
  toward: number;
  against: number;
  unmoved: number;
  /** Mean closing-line value of the leaned rows (chance) and its t clustered by season-week with the G/(G-1) correction. */
  mean: number | null;
  t: number | null;
  weeks: number;
  meanMove: number | null;
  /** Mean minutes from the closing quote to kickoff, joined rows. */
  closeAgeMin: number | null;
  /** Written rows whose game has no captured close (not played yet, or no quote within the rule). */
  waiting: number;
};

type Lean = { v: number; key: string; side: 1 | -1; move: number };

/** Cluster-robust mean (CR1: the G/(G-1) correction), clustered by key. */
export function cr1(values: ReadonlyArray<{ v: number; key: string }>): { mean: number; se: number; t: number | null; clusters: number } {
  const n = values.length;
  const mean = n ? values.reduce((s, x) => s + x.v, 0) / n : 0;
  const sums = new Map<string, number>();
  for (const x of values) sums.set(x.key, (sums.get(x.key) ?? 0) + (x.v - mean));
  const G = sums.size;
  if (G < 2) return { mean, se: 0, t: null, clusters: G };
  let ss = 0;
  for (const s of sums.values()) ss += s * s;
  const se = Math.sqrt((G / (G - 1)) * ss) / n;
  return { mean, se, t: se > 0 ? mean / se : null, clusters: G };
}

function joinRows(rows: readonly ExchangeClvRow[], store: ExchangeCloseStore, venue: ExchangeVenue) {
  const joined: Array<{ row: ExchangeClvRow; move: number; age: number }> = [];
  let waiting = 0;
  for (const row of rows) {
    if (row.written == null || !Number.isFinite(row.written) || row.figure == null || !Number.isFinite(row.figure)) continue;
    const g = store.games[row.id];
    const c = g?.close[venue];
    if (!g || !c || !Number.isFinite(c.home)) {
      waiting++;
      continue;
    }
    joined.push({ row, move: c.home - row.written, age: g.kickoff - c.at });
  }
  return { joined, waiting };
}

function leans(joined: ReadonlyArray<{ row: ExchangeClvRow; move: number }>): Lean[] {
  const out: Lean[] = [];
  for (const { row, move } of joined) {
    const d = row.figure! - row.written!;
    if (Math.abs(d) < EXCHANGE_CLOSE_RULE.lean - 1e-12) continue;
    const side = d > 0 ? 1 : -1;
    out.push({ v: side * move, key: `${row.season}-${row.week}`, side, move });
  }
  return out;
}

/** One figure against one exchange's own written price and close. Decides nothing. */
export function exchangeClvSummary(figure: ExchangeClvSummary["figure"], venue: ExchangeVenue, rows: readonly ExchangeClvRow[], store: ExchangeCloseStore): ExchangeClvSummary {
  const { joined, waiting } = joinRows(rows, store, venue);
  const l = leans(joined);
  const c = l.length ? cr1(l.map(({ v, key }) => ({ v, key }))) : null;
  return {
    figure,
    venue,
    joined: joined.length,
    leaned: l.length,
    toward: l.filter((x) => x.v >= EXCHANGE_CLOSE_RULE.unmoved).length,
    against: l.filter((x) => x.v <= -EXCHANGE_CLOSE_RULE.unmoved).length,
    unmoved: l.filter((x) => Math.abs(x.v) < EXCHANGE_CLOSE_RULE.unmoved).length,
    mean: c ? c.mean : null,
    t: c ? c.t : null,
    weeks: new Set(l.map((x) => x.key)).size,
    meanMove: joined.length ? joined.reduce((s, x) => s + Math.abs(x.move), 0) / joined.length : null,
    closeAgeMin: joined.length ? Math.round(joined.reduce((s, x) => s + x.age, 0) / joined.length / 60_000) : null,
    waiting,
  };
}

/** The registered placebo: sides shuffled within each season-week (seeds 1..shuffles); the share that would pass the bar. */
export function exchangeClvPlacebo(rows: readonly ExchangeClvRow[], store: ExchangeCloseStore, venue: ExchangeVenue, shuffles: number = EXCHANGE_CLOSE_RULE.shuffles): number {
  const l = leans(joinRows(rows, store, venue).joined);
  if (!l.length) return 0;
  const byWeek = new Map<string, number[]>();
  l.forEach((x, i) => byWeek.set(x.key, [...(byWeek.get(x.key) ?? []), i]));
  let passes = 0;
  for (let s = 1; s <= shuffles; s++) {
    const rand = seeded(s);
    const sides = l.map((x) => x.side);
    for (const idx of byWeek.values()) {
      const perm = [...idx];
      for (let i = perm.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
      }
      const orig = idx.map((k) => l[k].side);
      perm.forEach((to, k) => (sides[to] = orig[k]));
    }
    const c = cr1(l.map((x, i) => ({ v: sides[i] * x.move, key: x.key })));
    if (c.mean > 0 && c.t != null && c.t >= EXCHANGE_CLOSE_RULE.t) passes++;
  }
  return passes / shuffles;
}
