import { createServerFn } from "@tanstack/react-start";
import type { ScreenBoard } from "@/lib/ledger.server";
import type { PremarketScan } from "@/lib/premarket";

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
};

export const loadScreener = createServerFn({ method: "GET" }).handler(async (): Promise<ScreenerResult> => {
  const { universe } = await import("@/lib/universe-data");
  const size = { markets: universe.markets.length, listed: universe.listed, builtAt: universe.builtAt };
  try {
    const { screenBoard } = await import("@/lib/ledger.server");
    const board = await screenBoard();
    const premarket = await (await import("@/lib/premarket.server")).loadPremarket().catch(() => ({ scan: null, connected: false }));
    const wanted = new Set([...board.rows.map((row) => row.symbol), ...(premarket.scan?.rows ?? []).map((row) => row.symbol)]);
    const names: Record<string, Found> = {};
    for (const market of universe.markets) if (wanted.has(market.s)) names[market.s] = market;
    return { board, unavailable: null, names, universe: size, premarket };
  } catch (error) {
    return { board: null, unavailable: error instanceof Error ? error.message : "The database did not answer.", names: {}, universe: size, premarket: { scan: null, connected: false } };
  }
});

/**
 * Finds markets by symbol or name: the $1B+ stock list first (largest first), then every market on the board (coins,
 * currencies, futures, world stock indexes, Treasury yields, the board's stocks and funds) and every other coin
 * Coinbase trades against the dollar, then every US-listed stock and fund. Exact symbols lead,
 * then symbols or names that start with the text, then names that contain it.
 */
export const searchUniverse = createServerFn({ method: "POST" })
  .validator((input: { q: string }) => ({ q: typeof input?.q === "string" ? input.q : "" }))
  .handler(async ({ data }): Promise<Found[]> => {
    const q = data.q.trim().toLowerCase().slice(0, 40);
    if (!q) return [];
    const [{ universe }, { BOARD_MARKETS }, { listedDirectory }, { searchEverything }] = await Promise.all([
      import("@/lib/universe-data"),
      import("@/lib/market.functions"),
      import("@/lib/listed-directory-data"),
      import("@/lib/listed-directory"),
    ]);
    // Every coin Coinbase trades against the dollar is searchable and opens its own page (its daily candles come from
    // Coinbase). The list is the live monitor's once-a-day product read; a search waits at most three seconds for it.
    const onBoard = new Set(BOARD_MARKETS.map((m) => m.id));
    const coins = await Promise.race([
      import("@/lib/live-monitor.functions").then((m) => m.everyCoinbaseCoin()).catch(() => []),
      new Promise<[]>((resolve) => setTimeout(() => resolve([]), 3000)),
    ]);
    const more = coins.filter((c) => !onBoard.has(c.id)).map((c) => ({ id: c.id, symbol: c.symbol, name: c.name, kind: "crypto" as const, group: "Coinbase" }));
    return searchEverything(q, universe.markets, [...BOARD_MARKETS, ...more], listedDirectory.rows, 15);
  });
