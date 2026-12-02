import { createServerFn } from "@tanstack/react-start";
import type { ScreenBoard } from "@/lib/ledger.server";
import type { PremarketScan } from "@/lib/premarket";

export type { ScreenBoard, ScreenRow, ScreenTally } from "@/lib/ledger.server";

export type Found = { s: string; n: string; sec: string; ind: string; cap: number };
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

/** Finds markets by symbol or name across the whole universe. */
export const searchUniverse = createServerFn({ method: "POST" })
  .validator((input: { q: string }) => input)
  .handler(async ({ data }): Promise<Found[]> => {
    const q = data.q.trim().toLowerCase().slice(0, 40);
    if (!q) return [];
    const { universe } = await import("@/lib/universe-data");
    const exact: Found[] = [];
    const starts: Found[] = [];
    const within: Found[] = [];
    // The list is sorted largest first, so each group comes out largest first too.
    for (const market of universe.markets) {
      const symbol = market.s.toLowerCase();
      if (symbol === q) exact.push(market);
      else if (symbol.startsWith(q) || market.n.toLowerCase().startsWith(q)) starts.push(market);
      else if (q.length >= 3 && market.n.toLowerCase().includes(q)) within.push(market);
    }
    return [...exact, ...starts, ...within].slice(0, 12);
  });
