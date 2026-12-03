import { createServerFn } from "@tanstack/react-start";
import type { ExchangeBoard } from "@/lib/outside/exchange-board";

export type { ExchangeBoard, BoardRow } from "@/lib/outside/exchange-board";

/** Every coin Coinbase and Binance trade against the dollar, for the Crypto tab. Null when it could not be read. */
export const loadExchangeBoard = createServerFn({ method: "GET" }).handler(async (): Promise<ExchangeBoard | null> => {
  try {
    const { exchangeBoard } = await import("@/lib/outside/exchange-board");
    return await exchangeBoard();
  } catch {
    return null;
  }
});
