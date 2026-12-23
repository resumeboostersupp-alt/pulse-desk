import { createServerFn } from "@tanstack/react-start";
import type { ScreenBoard } from "@/lib/ledger.server";
import type { PremarketScan } from "@/lib/premarket";
import type { WideScanSummary } from "@/lib/symbol-master";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { ScreenBoard, ScreenRow, ScreenTally } from "@/lib/ledger.server";

/** k: which kind of page the market opens (absent means a stock or fund). cap is 0 where the size is not known. */
export type Found = { s: string; n: string; sec: string; ind: string; cap: number; k?: "equity" | "crypto" | "fx" | "futures" };
export type ScreenerResult = {
  board: ScreenBoard | null;
  unavailable: string | null;
  /** Name, sector and size for every flagged symbol, keyed by symbol. */
  names: Record<string, Found>;
  universe: { markets: number; listed: number; builtAt: string };
  /** The newest before-the-open scan, and whether its data source is connected on this host. */
  premarket: { scan: PremarketScan | null; connected: boolean };
  /** The wider nightly scan of every other listed common stock and ADR (browsing only), with names for its flagged rows. */
  wide: (WideScanSummary & { names: Record<string, string> }) | null;
};

export const loadScreener = createServerFn({ method: "GET" }).handler(async (): Promise<ScreenerResult> => {
  const { universe } = await import("@/lib/universe-data");
  const size = { markets: universe.markets.length, listed: universe.listed, builtAt: universe.builtAt };
  try {
    // The board, the pre-market scan and the wider scan are independent reads, so they go side by side (speed round
    // 2026-12-07; they ran one after another).
    const [board, premarket, wide] = await Promise.all([
      import("@/lib/ledger.server").then((m) => m.screenBoard()),
      import("@/lib/premarket.server").then((m) => m.loadPremarket()).catch(() => ({ scan: null, connected: false })),
      wideWithNames(),
    ]);
    const wanted = new Set([...board.rows.map((row) => row.symbol), ...(premarket.scan?.rows ?? []).map((row) => row.symbol)]);
    const names: Record<string, Found> = {};
    for (const market of universe.markets) if (wanted.has(market.s)) names[market.s] = market;
    return { board, unavailable: null, names, universe: size, premarket, wide };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "screener.functions.ts"), names: {}, universe: size, premarket: { scan: null, connected: false }, wide: null };
  }
});

/** The wider scan's newest state with each flagged symbol's name from the listing directory. Never throws. */
async function wideWithNames(): Promise<ScreenerResult["wide"]> {
  try {
    const master = await import("@/lib/symbol-master.server");
    const wide = await master.readWideScan();
    if (!wide) return null;
    const flagged = new Set(wide.flagged.map((f) => f.symbol));
    const { pageSymbol } = await import("@/lib/listed-directory");
    const names: Record<string, string> = {};
    for (const t of (await master.readDirectory()).rows) {
      const id = pageSymbol(t[0]);
      if (flagged.has(id)) names[id] = t[1];
    }
    return { ...wide, names };
  } catch {
    return null;
  }
}

/**
 * Finds markets by symbol or name: the $1B+ stock list first (largest first), then every market on the board (coins,
 * currencies, futures, world stock indexes, Treasury yields, the board's stocks and funds) and every other coin
 * Coinbase trades against the dollar, then every US-listed stock, ADR, fund, preferred, warrant, unit, right and note. Exact symbols lead,
 * then symbols or names that start with the text, then names that contain it.
 */
export const searchUniverse = createServerFn({ method: "POST" })
  .validator((input: { q: string }) => ({ q: typeof input?.q === "string" ? input.q : "" }))
  .handler(async ({ data }): Promise<Found[]> => {
    const q = data.q.trim().toLowerCase().slice(0, 40);
    if (!q) return [];
    const [{ universe }, { BOARD_MARKETS }, master, { searchEverything }] = await Promise.all([
      import("@/lib/universe-data"),
      import("@/lib/market.functions"),
      import("@/lib/symbol-master.server"),
      import("@/lib/listed-directory"),
    ]);
    // The collector's daily read of every listing, or the built-in copy until one is stored.
    const directory = await master.readDirectory();
    // Every coin Coinbase trades against the dollar is searchable and opens its own page (its daily candles come from
    // Coinbase). The list is the live monitor's once-a-day product read; a search waits at most three seconds for it.
    const onBoard = new Set(BOARD_MARKETS.map((m) => m.id));
    const coins = await Promise.race([
      import("@/lib/live-monitor.functions").then((m) => m.everyCoinbaseCoin()).catch(() => []),
      new Promise<[]>((resolve) => setTimeout(() => resolve([]), 3000)),
    ]);
    const more = coins.filter((c) => !onBoard.has(c.id)).map((c) => ({ id: c.id, symbol: c.symbol, name: c.name, kind: "crypto" as const, group: "Coinbase" }));
    const hits = searchEverything(q, universe.markets, [...BOARD_MARKETS, ...more], directory.rows, 15);
    // stocks6: an exact symbol from the whole universe (an OTC or foreign listing, "SHEL.L") leads even when the site's
    // own lists fill the fifteen places with names that merely start with the text.
    if (hits.length >= 15 && /^[a-z0-9][a-z0-9.\-]{0,23}$/.test(q) && !hits.some((h) => h.s.toLowerCase() === q)) {
      try {
        const [{ getSql }, { listingRow }, { VENUE_LABEL }] = await Promise.all([import("@/lib/db"), import("@/lib/universe-wide.server"), import("@/lib/universe-wide")]);
        const one = await Promise.race([listingRow(await getSql(), q), new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))]);
        if (one && !hits.some((h) => h.s.toUpperCase() === one.symbol.toUpperCase())) {
          return [{ s: one.symbol, n: one.name, sec: VENUE_LABEL[one.venue], ind: one.country && one.country !== "US" ? one.country : "", cap: 0, k: "equity" as const }, ...hits.slice(0, 14)];
        }
      } catch {
        /* the site's own lists only */
      }
    }
    if (hits.length >= 15) return hits;
    // Every other stock (marketstack3 b): US OTC markets and foreign exchanges, from the whole-universe store.
    try {
      const [{ getSql }, { searchWide }, { VENUE_LABEL }] = await Promise.all([import("@/lib/db"), import("@/lib/universe-wide.server"), import("@/lib/universe-wide")]);
      const seen = new Set(hits.map((h) => h.s.toUpperCase()));
      const wide = await Promise.race([searchWide(await getSql(), q, 15), new Promise<[]>((resolve) => setTimeout(() => resolve([]), 3000))]);
      for (const w of wide) {
        if (hits.length >= 15) break;
        if (seen.has(w.symbol.toUpperCase())) continue;
        seen.add(w.symbol.toUpperCase());
        hits.push({ s: w.symbol, n: w.name, sec: VENUE_LABEL[w.venue], ind: w.country && w.country !== "US" ? w.country : "", cap: 0, k: "equity" });
      }
    } catch {
      /* the site's own lists only */
    }
    return hits;
  });
