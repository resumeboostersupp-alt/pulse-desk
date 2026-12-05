import { createServerFn } from "@tanstack/react-start";
import type { CryptoDerivatives } from "@/lib/crypto-derivatives.server";

export type { CryptoDerivatives } from "@/lib/crypto-derivatives.server";

/** Deribit, Hyperliquid, OKX, Kraken Futures, Bybit and Bitfinex derivatives reads for the Crypto tab. Null when it could not be read. */
export const loadCryptoDerivativesView = createServerFn({ method: "GET" }).handler(async (): Promise<CryptoDerivatives | null> => {
  try {
    const { loadCryptoDerivatives } = await import("@/lib/crypto-derivatives.server");
    return await loadCryptoDerivatives();
  } catch {
    return null;
  }
});
