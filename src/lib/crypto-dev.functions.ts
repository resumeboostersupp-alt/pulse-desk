import { createServerFn } from "@tanstack/react-start";
import type { CryptoDevView, CoinDevRow } from "@/lib/crypto-dev.server";
import type { CryptoGlance } from "@/lib/crypto-glance.server";
import type { PlainVerdict } from "@/lib/crypto-dev";

export type { CryptoDevView, CoinDevRow, HistoryPart } from "@/lib/crypto-dev.server";
export type { CryptoGlance } from "@/lib/crypto-glance.server";

/** Every coin's developer and community figures (one kv read and two news queries; no outside request). */
export const loadCryptoDevView = createServerFn({ method: "GET" }).handler(async (): Promise<CryptoDevView | null> => {
  try {
    const { loadCryptoDev } = await import("@/lib/crypto-dev.server");
    return await loadCryptoDev();
  } catch {
    return null;
  }
});

export type CoinDevView = { row: CoinDevRow; plain: PlainVerdict; history: CryptoDevView["history"]; forward: CryptoDevView["forward"]; notes: string[]; formula: string; ranked: number };

/** One coin's developer card. Null for a coin outside the reviewed table or when it could not be read. */
export const loadCoinDevView = createServerFn({ method: "POST" })
  .validator((input: { id: string }) => ({ id: typeof input?.id === "string" && /^[A-Za-z0-9]{2,10}(-USD)?$/i.test(input.id) ? input.id.toUpperCase() : "" }))
  .handler(async ({ data }): Promise<CoinDevView | null> => {
    if (!data.id) return null;
    try {
      const { loadCoinDev } = await import("@/lib/crypto-dev.server");
      return await loadCoinDev(data.id);
    } catch {
      return null;
    }
  });

/** The whole-market card: kept copies of the readers the site already has. */
export const loadCryptoGlanceView = createServerFn({ method: "GET" }).handler(async (): Promise<CryptoGlance | null> => {
  try {
    const { loadCryptoGlance } = await import("@/lib/crypto-glance.server");
    return await loadCryptoGlance();
  } catch {
    return null;
  }
});
