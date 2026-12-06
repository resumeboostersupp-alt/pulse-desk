import { createServerFn } from "@tanstack/react-start";
import type { CryptoSweep2, EconomySweep2, FuturesSweep2, LiveSweep2, MacroSweep2, NflSweep2, PoliticsSweep2, StocksSweep2, TodaySweep2, TrialsSweep2, WeatherSweep2 } from "@/lib/free-sweep-2.server";

export type { CryptoSweep2, EconomySweep2, FuturesSweep2, LiveSweep2, MacroSweep2, NflSweep2, PoliticsSweep2, StocksSweep2, TodaySweep2, TrialsSweep2, WeatherSweep2 } from "@/lib/free-sweep-2.server";

// One GET per card of free-data sweep 2 (2026-12-06). Each returns null when it could not be read at all; a single
// source that fails shows its own note inside the card.

const sv = () => import("@/lib/free-sweep-2.server");

/** Today: headline figures from the sweep's feeds. */
export const loadTodaySweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<TodaySweep2 | null> => {
  try {
    return await (await sv()).loadTodaySweep2();
  } catch {
    return null;
  }
});

/** Economy: University of Michigan sentiment and inflation expectations. */
export const loadEconomySweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<EconomySweep2 | null> => {
  try {
    return await (await sv()).loadEconomySweep2();
  } catch {
    return null;
  }
});

/** Macro: what the Treasury pays in interest. */
export const loadMacroSweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<MacroSweep2 | null> => {
  try {
    return await (await sv()).loadMacroSweep2();
  } catch {
    return null;
  }
});

/** Weather: AO and NAO with forecasts, US snow cover. */
export const loadWeatherSweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<WeatherSweep2 | null> => {
  try {
    return await (await sv()).loadWeatherSweep2();
  } catch {
    return null;
  }
});

/** Futures, Currencies and Options: CFTC TFF positions and the Deribit basis curve. */
export const loadFuturesSweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<FuturesSweep2 | null> => {
  try {
    return await (await sv()).loadFuturesSweep2();
  } catch {
    return null;
  }
});

/** Crypto: DefiLlama stablecoins, chains and DEX volume. */
export const loadCryptoSweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<CryptoSweep2 | null> => {
  try {
    return await (await sv()).loadCryptoSweep2();
  } catch {
    return null;
  }
});

/** Live: OKX liquidations. */
export const loadLiveSweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<LiveSweep2 | null> => {
  try {
    return await (await sv()).loadLiveSweep2();
  } catch {
    return null;
  }
});

/** Politics: the House floor schedule. */
export const loadPoliticsSweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<PoliticsSweep2 | null> => {
  try {
    return await (await sv()).loadPoliticsSweep2();
  } catch {
    return null;
  }
});

/** NFL: ESPN FPI and playoff chances. */
export const loadNflSweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<NflSweep2 | null> => {
  try {
    return await (await sv()).loadNflSweep2();
  } catch {
    return null;
  }
});

/** Under $10 and Before a sharp rise: phase 3 trials completing soon. */
export const loadTrialsSweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<TrialsSweep2 | null> => {
  try {
    return await (await sv()).loadTrialsSweep2();
  } catch {
    return null;
  }
});

/** Stocks: the largest new federal contracts. */
export const loadStocksSweep2View = createServerFn({ method: "GET" }).handler(async (): Promise<StocksSweep2 | null> => {
  try {
    return await (await sv()).loadStocksSweep2();
  } catch {
    return null;
  }
});
