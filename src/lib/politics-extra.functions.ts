import { createServerFn } from "@tanstack/react-start";
import type { PoliticsExtra } from "@/lib/politics-extra.server";

export type { PoliticsExtra, PoliticsHistory, PollsView } from "@/lib/politics-extra.server";

/** Polymarket price history of the leading names and VoteHub's recent polls, each from its kv-kept feed. Null when it could not be read. */
export const loadPoliticsExtraFn = createServerFn({ method: "GET" }).handler(async (): Promise<PoliticsExtra | null> => {
  try {
    const { loadPoliticsExtra } = await import("@/lib/politics-extra.server");
    return await loadPoliticsExtra();
  } catch {
    return null;
  }
});
