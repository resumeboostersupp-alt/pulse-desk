// Freshness end to end (pipeline3, owner 2026-12-19: "upgrading our data from end to end"). For each tab, the chain
// source → store → page, with a figure at each hop:
//
//   source → store   MEASURED at each collector write (freshness_hops, migration 0287): how old the source's own
//                    newest figure was when it was stored. A price: now less the quote's time (quotes over six hours
//                    old are a closed market's last price, not a delay, and are left out; a feed that stopped is the
//                    store's age below). A session's closes: now less that session's close. A bet list: now less
//                    the start of its read.
//   store age        MEASURED now by /api/health (tab-freshness.ts): how long since the store was last written.
//   store → page     DECLARED: the longest the page's own read path may hold a copy (server read caches and the
//                    page's refresh timer), from the constants in the code. Never a guess at a measurement.
//
// Pure: tested in freshness-chain.test.ts.
import { TAB_SOURCES, type FreshSource } from "./tab-freshness.ts";
import type { Tab } from "./nav.ts";

const MIN = 60_000;

/** The sources a collector writes with a measured source → store lag. */
export type HopSource = "prices" | "bets-kalshi" | "bets-polymarket" | "scan" | "closes-daily";

/** A quote older than this when stored is a closed market's last price: left out of the lag. */
export const STALE_QUOTE_MS = 6 * 60 * MIN;

export type HopSample = { lagMs: number; maxMs: number; n: number };

/** The median and the largest lag of a batch, from the source's own times; null when nothing counts. */
export function batchLag(sourceTimes: ReadonlyArray<number | null | undefined>, storedAt: number, staleMs: number = Infinity): HopSample | null {
  const lags = sourceTimes
    .filter((t): t is number => typeof t === "number" && Number.isFinite(t))
    .map((t) => Math.max(0, storedAt - t))
    .filter((l) => l <= staleMs)
    .sort((a, b) => a - b);
  if (!lags.length) return null;
  return { lagMs: lags[Math.floor((lags.length - 1) / 2)], maxMs: lags[lags.length - 1], n: lags.length };
}

/** Which hop source stands behind a tab source, when its source → store lag is measured. */
export function hopOf(s: FreshSource): HopSource | null {
  if (s.kind === "prices") return "prices";
  if (s.kind === "bets") return s.venue === "kalshi" ? "bets-kalshi" : "bets-polymarket";
  if (s.kind === "scan") return "scan";
  return null;
}

/**
 * The store → page ceiling a tab's figures can add, declared from the code: the page's refresh timer and the server
 * caches on its read path. Tabs not listed read the stored copy on each open (ceiling: the page timer only).
 */
const BET_QUESTIONS = { ms: 60_000, why: "the bet questions are kept 60 seconds per server (bets.functions.ts loadQuestions)" };
export const PAGE_HOLD: Readonly<Partial<Record<Tab, { ms: number; why: string }>>> = {
  bets: BET_QUESTIONS,
  kalshi: BET_QUESTIONS,
  polymarket: BET_QUESTIONS,
};

export type HopStat = { source: HopSource; lagMs: number | null; maxMs: number | null; samples: number; newest: string | null };

export type ChainSource = {
  label: string;
  /** Measured source → store: the median of the last day's writes (null when not measured for this source). */
  toStoreMs: number | null;
  toStoreMaxMs: number | null;
  /** Measured now: the store's age, as /api/health reads it (null when unknown). */
  storeAgeMs: number | null;
};

export type TabChain = { tab: Tab; sources: ChainSource[]; pageHoldMs: number; pageWhy: string; /** The slower of the two delay hops (the store's age is shown beside them, but a once-a-session store is old by design). */
  slowest: { hop: "source → store" | "store → page"; label: string; ms: number } | null };

/** Each tab's chain from the measured hop stats and the store ages by source label. Pure. */
export function tabChains(hops: readonly HopStat[], storeAges: Readonly<Record<string, number | null>>): TabChain[] {
  const byHop = new Map(hops.map((h) => [h.source, h]));
  const out: TabChain[] = [];
  for (const [tab, sources] of Object.entries(TAB_SOURCES) as Array<[Tab, readonly FreshSource[]]>) {
    const hold = PAGE_HOLD[tab] ?? { ms: 0, why: "read from the store on each open" };
    const rows: ChainSource[] = sources.map((s) => {
      const h = hopOf(s);
      const stat = h ? byHop.get(h) : undefined;
      return { label: s.label, toStoreMs: stat?.lagMs ?? null, toStoreMaxMs: stat?.maxMs ?? null, storeAgeMs: storeAges[s.label] ?? null };
    });
    let slowest: TabChain["slowest"] = hold.ms ? { hop: "store → page", label: hold.why, ms: hold.ms } : null;
    for (const r of rows) {
      if (r.toStoreMs != null && (!slowest || r.toStoreMs > slowest.ms)) slowest = { hop: "source → store", label: r.label, ms: r.toStoreMs };
    }
    out.push({ tab, sources: rows, pageHoldMs: hold.ms, pageWhy: hold.why, slowest });
  }
  return out;
}

export const msText = (ms: number | null): string =>
  ms == null ? "not measured" : ms < MIN ? `${Math.round(ms / 1000)} s` : ms < 120 * MIN ? `${Math.round(ms / MIN)} min` : `${(ms / (60 * MIN)).toFixed(1)} h`;
