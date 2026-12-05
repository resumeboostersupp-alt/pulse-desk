import { createServerFn } from "@tanstack/react-start";
import type { BitcoinPanel } from "@/lib/bitcoin-network.server";

export type { BitcoinPanel } from "@/lib/bitcoin-network.server";

/** US spot Bitcoin ETF flows (TFTC) and the Bitcoin network (mempool.space). Null when it could not be read. */
export const loadBitcoinPanelView = createServerFn({ method: "GET" }).handler(async (): Promise<BitcoinPanel | null> => {
  try {
    const { loadBitcoinPanel } = await import("@/lib/bitcoin-network.server");
    return await loadBitcoinPanel();
  } catch {
    return null;
  }
});
