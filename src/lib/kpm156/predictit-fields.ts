// kpm156: every PredictIt market of the hourly read the site already makes, with each choice's figure and how it was made
// (the middle of a two-sided quote, or a last trade). crowd_markets keeps only the figure; version 1 reads that, unchanged.
import { contractChance, parseFeed, type PredictItMarket } from "../outside/predictit.ts";
import type { PredictItFields } from "./newest.ts";

export function predictItFields(markets: readonly PredictItMarket[], now: number): PredictItFields {
  const at = new Date(now).toISOString(), out: PredictItFields = {};
  for (const m of markets) {
    if (!m.contracts.length) continue;
    out[m.url] = { at, choices: m.contracts.map((c) => { const p = contractChance(c); return { name: c.name.slice(0, 160), chance: p ? Math.round(p.chance * 10000) / 10000 : null, how: p?.how ?? null }; }) };
  }
  return out;
}

/** From the feed's own answer. */
export const fieldsOfFeed = (json: unknown, now: number): PredictItFields => predictItFields(parseFeed(json), now);
