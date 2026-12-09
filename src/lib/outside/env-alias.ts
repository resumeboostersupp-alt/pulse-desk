// The owner saved some keys in the host's settings under names of their own. Rather than have them renamed by
// hand, this copies each one to the name the readers look for, once, the first time a key is read. Names only: no value
// is logged or returned. A value already saved under the proper name always wins.
export const ENV_ALIASES: Record<string, string[]> = {
  FRED_API_KEY: ["Fred_Saintlouis_Key"],
  THE_ODDS_API_KEY: ["Oddsbetting_API"],
  EIA_API_KEY: ["EIA_API_Key"],
  BEA_API_KEY: ["BEA_Data_API"],
  BLS_API_KEY: ["BLS_DATA_KEY"],
  ALPHA_VANTAGE_API_KEY: ["Alphaadvantage_API_Key"],
  COINGECKO_DEMO_API_KEY: ["Coingecko_Test_API"],
  GNEWS_API_KEY: ["Gnews_API_Key"],
  ALPACA_KEY_ID: ["Alpaca_Key_Marketdata"],
  ALPACA_SECRET_KEY: ["Alpaca_secret_key"],
  SEC_CONTACT: ["SEC_DATA"],
  DATA_GOV_API_KEY: ["GovInfo_DATA_KEY"],
  TMDB_API_KEY: ["MOVIEDB_DATA"],
  CFBD_API_KEY: ["COLLEGESPORTS_DATA"],
  NASS_API_KEY: ["Quickstats_DATA"],
  // Tiingo round (2026-12-09): the host's integration may have saved the key under any of these (the research step's
  // own lookup, tiingo-research.ts TIINGO_KEY_NAMES, holds the same list and reports only "key found: yes/no").
  TIINGO_API_TOKEN: ["Tiingo_MARKETDATA", "TIINGO_API_KEY", "TIINGO_TOKEN", "TIINGO_KEY", "TIINGO_DATA"],
  // Sources round 4 (2026-12-08). The owner said the basketball and airport-weather keys are already saved, under
  // names not known here, so each reader looks under its documented names and the owner's usual "<thing>_DATA" style.
  // The health block (sources4/catalog.ts keyHealth) says only which names were looked for and "key found: yes/no".
  BALLDONTLIE_API_KEY: ["BALLDONTLIE_KEY", "BDL_API_KEY", "BALLDONTLIE_DATA", "BASKETBALL_DATA", "BASKETBALL_API_KEY"],
  SYNOPTIC_TOKEN: ["SYNOPTIC_API_TOKEN", "SYNOPTIC_API_KEY", "SYNOPTIC_DATA", "AIRPORTWEATHER_DATA", "AIRPORT_WEATHER_DATA", "AIRPORT_WEATHER_API_KEY"],
  OPENWEATHERMAP_API_KEY: ["OPENWEATHER_API_KEY"],
  WEATHERAPI_KEY: ["WEATHERAPI_API_KEY"],
  VISUALCROSSING_API_KEY: ["VISUAL_CROSSING_API_KEY"],
  // The owner saved a paid-plan key as "MARKETSTACK_DATA" (2026-12-09).
  MARKETSTACK_API_KEY: ["MARKETSTACK_ACCESS_KEY", "MARKETSTACK_DATA"],
  // Unlock round (2026-12-09): the owner's Tomorrow.io key is saved as "Tomorrow_DATA" (names are matched without
  // regard to case).
  TOMORROW_API_KEY: ["TOMORROWIO_API_KEY", "Tomorrow_DATA"],
  // Names reserved for sources on hold: no reader uses them until an owner decision.
  OILPRICEAPI_KEY: ["OIL_PRICE_API_KEY"],
  MASSIVE_API_KEY: ["POLYGON_API_KEY"],
  SIFTING_API_KEY: ["SIFTINGIO_API_KEY"],
  TRADIER_API_TOKEN: ["TRADIER_SANDBOX_TOKEN"],
  USDA_FAS_API_KEY: ["API_DATA_GOV_KEY"],
};

export function applyEnvAliases(env: Record<string, string | undefined>): void {
  const lower = new Map<string, string>();
  for (const k of Object.keys(env)) if (!lower.has(k.toLowerCase())) lower.set(k.toLowerCase(), k);
  for (const [proper, others] of Object.entries(ENV_ALIASES)) {
    if (env[proper]?.trim()) continue;
    // Names are matched without regard to case (the owner's saved names mix cases: "Tiingo_MARKETDATA").
    const found = others.map((o) => env[o]?.trim() || env[lower.get(o.toLowerCase()) ?? ""]?.trim()).find((v) => v) ?? env[lower.get(proper.toLowerCase()) ?? ""]?.trim();
    if (found) env[proper] = found;
  }
}

let done = false;
/** Called by every place that reads a key. A bare import would be dropped by the bundler (sideEffects: false). */
export function ensureEnvAliases(): void {
  if (done) return;
  done = true;
  if (typeof process !== "undefined" && process.env) applyEnvAliases(process.env);
}
