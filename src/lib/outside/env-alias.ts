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
  TIINGO_API_TOKEN: ["Tiingo_MARKETDATA"],
};

export function applyEnvAliases(env: Record<string, string | undefined>): void {
  for (const [proper, others] of Object.entries(ENV_ALIASES)) {
    if (env[proper]?.trim()) continue;
    const found = others.map((o) => env[o]?.trim()).find((v) => v);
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
