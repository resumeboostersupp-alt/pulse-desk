// e2e15 item 4: the collector stores outside the shared loaders (feed-cache, feed-store, the Macro tab), and what a fixed
// parser means for each. e2e14 gave every loader's copy a version; these parse and store in one step on their own
// schedule. Where a store can be read again whole, or entry by entry, it now carries its parser's version in the same
// table (parser-versions.ts) and the same test guards it. Where it cannot, the reason is here. Node only.

/** Read again after a parser change: the reader treats an entry of an older version as due, inside its own pause and pace. */
export const STORE_PARSERS: ReadonlyArray<{ keys: readonly string[]; file: string; names: readonly string[] }> = [
  // 30-year normals, kept 90 days a station: the longest any outside reading is kept.
  { keys: ["weather-normals"], file: "src/lib/outside/nbm-normals.ts", names: ["fetchNormals"] },
  { keys: ["weather-normals-nbm"], file: "src/lib/outside/nbm-normals.ts", names: ["fetchNbm"] },
  // One reading an index a session, so a weekend for Friday's.
  { keys: ["signals1-world"], file: "src/lib/signals/world-indexes.server.ts", names: ["realCloses"] },
  // House members and their committees: three files once a day, stored whole.
  { keys: ["feed:congress-legislators"], file: "src/lib/congress-committees.ts", names: ["legislatorsFrom", "seatsFrom"] },
];

/**
 * can: whether a parser change can leave an old reading on a page. "versioned" above; "short" = replaced whole within the
 * time given; "history" = one row a day or session that is the record of what was read then, which one version for the
 * store would throw away or mix; "stopped" = its source refused the site, so nothing is read again whatever the version;
 * "waits" = it can, and why it is not versioned yet.
 */
export type StoreCase = "versioned" | "short" | "history" | "stopped" | "waits";
export const COLLECTOR_STORES: ReadonlyArray<{ store: string; file: string; case: StoreCase; why: string }> = [
  { store: "Weather normals and blend", file: "src/lib/weather-normals.server.ts", case: "versioned", why: "a station's normals were kept 90 days" },
  { store: "World stock indexes", file: "src/lib/signals/world-indexes.server.ts", case: "versioned", why: "one reading an index a session" },
  { store: "House members and committees", file: "src/lib/congress-trades.server.ts", case: "versioned", why: "once a day, whole" },
  { store: "Weather boards", file: "src/lib/weather-live.server.ts", case: "versioned", why: "its sections were in e2e14's table already" },
  { store: "Weather outlooks", file: "src/lib/weather-outlooks.server.ts", case: "versioned", why: "its feeds were in e2e14's table already" },
  { store: "Central-bank rates for Currencies", file: "src/lib/tab-extras.server.ts", case: "short", why: "every server reads them afresh when it starts; the kept set only stands in for the first seconds" },
  { store: "Economy odds", file: "src/lib/odds.functions.ts", case: "short", why: "15 minutes" },
  { store: "Props book lines", file: "src/lib/props-book-line.server.ts", case: "short", why: "10 minutes" },
  { store: "Stock scan snapshot", file: "src/lib/screen-all.server.ts", case: "short", why: "20 minutes" },
  { store: "Big options trades", file: "src/lib/options-big.server.ts", case: "short", why: "each symbol is read again every two hours while the market is open; a closed session's stay as read" },
  { store: "Attention", file: "src/lib/attention.server.ts", case: "stopped", why: "Wikimedia refused the site" },
  { store: "Analyst forecasts and insider lists", file: "src/lib/analyst-insider.server.ts", case: "stopped", why: "Nasdaq refused the site on 2026-12-08" },
  { store: "Company growth, any stock", file: "src/lib/growth-any.server.ts", case: "stopped", why: "Nasdaq refused the site on 2026-12-08" },
  { store: "Day sentiment", file: "src/lib/sentiment3-day.server.ts", case: "history", why: "one record a day" },
  { store: "Options activity", file: "src/lib/options-activity.server.ts", case: "history", why: "one row a session; its tests' rows are fixed when written" },
  { store: "Day listing", file: "src/lib/day-listing.server.ts", case: "history", why: "one close a listing a session" },
  { store: "Stock packs", file: "src/lib/screener-every.server.ts", case: "history", why: "daily closes added to; a pack marked reseed is read again on the long range, which is its own way back" },
  { store: "Revenue history", file: "src/lib/revgrowth-history.server.ts", case: "history", why: "quarterly files read once each" },
  { store: "Symbol directory", file: "src/lib/symbol-master.server.ts", case: "waits", why: "read whole each day, but each read is compared with the one before to record listings and delistings: a changed parser would record false ones, so it needs a read that skips the comparison" },
  { store: "Crypto developer activity", file: "src/lib/crypto-dev.server.ts", case: "waits", why: "each part of a project has its own age (half a day to a week) and an hourly cap; it needs a version for each part" },
  { store: "Revenue against price", file: "src/lib/revenue-lag.server.ts", case: "waits", why: "a day for each company; another round is changing this file" },
  { store: "Growth figures under $10", file: "src/lib/cheap-growth.server.ts", case: "waits", why: "from SEC filings, which another round is changing" },
];
