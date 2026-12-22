import { createServerFn } from "@tanstack/react-start";
import type { MacroExtra } from "@/lib/macro-extra.server";
import type { KeptCryptoMood } from "@/lib/crypto-mood.server";

export type { KeptCryptoMood, MoodMeta } from "@/lib/crypto-mood.server";
export type { BankLine, BlsLine, CryptoMood, EiaLine, KeyState, MacroExtra, NowcastRow, SectionKey, SectionMeta, StockLine, YieldLine } from "@/lib/macro-extra.server";
export type { Auction, AuctionsView } from "@/lib/outside/treasury-auctions";
export type { ClaimsRelease, ReleaseLine } from "@/lib/outside/release-times";

/** Outside figures for the Macro tab: published facts and other markets' prices, each from a reader the site already has. Null only if the gathering itself broke. */
export const loadMacroExtraFn = createServerFn({ method: "GET" }).handler(async (): Promise<MacroExtra | null> => {
  try {
    const { loadMacroExtraPage } = await import("@/lib/macro-extra.server");
    return await loadMacroExtraPage(Date.now());
  } catch {
    return null;
  }
});

/** Outside readings for the Crypto tab: the fear and greed index and the US bitcoin funds' daily flows. */
// pipeline13: from the kept copies the collector writes (crypto-mood.server.ts); a page view asks neither host.
export const loadCryptoMoodFn = createServerFn({ method: "GET" }).handler(async (): Promise<KeptCryptoMood | null> => {
  try {
    const { loadCryptoMoodKept } = await import("@/lib/crypto-mood.server");
    return await loadCryptoMoodKept(Date.now());
  } catch {
    return null;
  }
});
