import { createServerFn } from "@tanstack/react-start";
import type { BbView } from "@/lib/bb-squeeze";

/**
 * The Swing setups tab's "Tightest Bollinger bands" list: one kv read per page view, precomputed after each stored
 * session by the collector step "bb squeeze" from stored closes. No outside host is asked on a page view.
 */
export type BbLoad = { view: BbView | null; unavailable: string | null };

let kept: { at: number; value: BbLoad } | null = null;

export const loadBbSqueeze = createServerFn({ method: "GET" }).handler(async (): Promise<BbLoad> => {
  if (kept && Date.now() - kept.at < 5 * 60_000) return kept.value;
  try {
    const [{ getSql }, { readBbSqueeze }] = await Promise.all([import("@/lib/db"), import("@/lib/bb-squeeze.server")]);
    const value: BbLoad = { view: await readBbSqueeze(await getSql()), unavailable: null };
    kept = { at: Date.now(), value };
    return value;
  } catch (e) {
    return { view: null, unavailable: `The stored list could not be read (${e instanceof Error ? e.message.slice(0, 80) : "error"}).` };
  }
});
