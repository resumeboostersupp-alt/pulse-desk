import { createServerFn } from "@tanstack/react-start";
import type { CheapSweep, CryptoSweep, EconomySweep, FuturesSweep, FxSweep, NflSweep, OptionsSweep, PoliticsSweep, WeatherSweep } from "@/lib/free-sweep.server";

export type { CheapSweep, CryptoSweep, EconomySweep, FuturesSweep, FxSweep, NflSweep, OptionsSweep, PoliticsSweep, WeatherSweep } from "@/lib/free-sweep.server";

// One GET per tab card of the 2026-12-06 free-data sweep. Each returns null when it could not be read at all; a
// single source that fails shows its own note inside the card.

/** Economy: BLS extras, Treasury tax receipts, NY Fed primary dealer positions, EIA-930 grid demand (keyed). */
export const loadEconomySweepView = createServerFn({ method: "GET" }).handler(async (): Promise<EconomySweep | null> => {
  try {
    return await (await import("@/lib/free-sweep.server")).loadEconomySweep();
  } catch {
    return null;
  }
});

/** Currencies: Fed H.10 rates and dollar indexes, Treasury reporting rates of exchange. */
export const loadFxSweepView = createServerFn({ method: "GET" }).handler(async (): Promise<FxSweep | null> => {
  try {
    return await (await import("@/lib/free-sweep.server")).loadFxSweep();
  } catch {
    return null;
  }
});

/** Weather: CPC weekly Niño temperatures, US Drought Monitor. */
export const loadWeatherSweepView = createServerFn({ method: "GET" }).handler(async (): Promise<WeatherSweep | null> => {
  try {
    return await (await import("@/lib/free-sweep.server")).loadWeatherSweep();
  } catch {
    return null;
  }
});

/** Futures: CFTC managed-money positions in eight commodities. */
export const loadFuturesSweepView = createServerFn({ method: "GET" }).handler(async (): Promise<FuturesSweep | null> => {
  try {
    return await (await import("@/lib/free-sweep.server")).loadFuturesSweep();
  } catch {
    return null;
  }
});

/** Crypto: CoinPaprika global figures, Kraken Futures open-interest history. */
export const loadCryptoSweepView = createServerFn({ method: "GET" }).handler(async (): Promise<CryptoSweep | null> => {
  try {
    return await (await import("@/lib/free-sweep.server")).loadCryptoSweep();
  } catch {
    return null;
  }
});

/** Options: OKX BTC and ETH options put/call ratios. */
export const loadOptionsSweepView = createServerFn({ method: "GET" }).handler(async (): Promise<OptionsSweep | null> => {
  try {
    return await (await import("@/lib/free-sweep.server")).loadOptionsSweep();
  } catch {
    return null;
  }
});

/** Politics: Polymarket's trade tape for its busiest politics events. */
export const loadPoliticsSweepView = createServerFn({ method: "GET" }).handler(async (): Promise<PoliticsSweep | null> => {
  try {
    return await (await import("@/lib/free-sweep.server")).loadPoliticsSweep();
  } catch {
    return null;
  }
});

/** NFL: ESPN Total QBR via nflverse. */
export const loadNflSweepView = createServerFn({ method: "GET" }).handler(async (): Promise<NflSweep | null> => {
  try {
    return await (await import("@/lib/free-sweep.server")).loadNflSweep();
  } catch {
    return null;
  }
});

/** Under $10: Nasdaq's Reg SHO threshold list. */
export const loadCheapSweepView = createServerFn({ method: "GET" }).handler(async (): Promise<CheapSweep | null> => {
  try {
    return await (await import("@/lib/free-sweep.server")).loadCheapSweep();
  } catch {
    return null;
  }
});
