import { createServerFn } from "@tanstack/react-start";
import type { BbView } from "@/lib/bb-squeeze";
import type { BbAssetsStore } from "@/lib/catboll/bb-assets";
import { plainUnavailable } from "./plain-unavailable.ts";

/**
 * The Swing setups tab's "Tightest Bollinger bands" list: one kv read per page view, precomputed after each stored
 * session by the collector step "bb squeeze" from stored closes. No outside host is asked on a page view.
 */
export type BbLoad = { view: BbView | null; unavailable: string | null; /** catboll: coins, futures and funds from the breakout reader. */ assets?: Omit<BbAssetsStore, "spy"> | null };

let kept: { at: number; value: BbLoad } | null = null;

export const loadBbSqueeze = createServerFn({ method: "GET" }).handler(async (): Promise<BbLoad> => {
  if (kept && Date.now() - kept.at < 5 * 60_000) return kept.value;
  try {
    const [{ getSql }, { readBbSqueeze, readBbAssets }] = await Promise.all([import("@/lib/db"), import("@/lib/bb-squeeze.server")]);
    const sql = await getSql();
    const [view, assets] = await Promise.all([readBbSqueeze(sql), readBbAssets(sql)]);
    const value: BbLoad = { view, assets, unavailable: null };
    kept = { at: Date.now(), value };
    return value;
  } catch (e) {
    return { view: null, unavailable: plainUnavailable(e, "The stored list could not be read.", "bb-squeeze.functions.ts") };
  }
});
