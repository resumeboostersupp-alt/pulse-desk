import { createServerFn } from "@tanstack/react-start";
import type { HoldsUpView } from "@/lib/holds-up";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { HoldsUpView, HoldsUpLine, RetiredSignal } from "@/lib/holds-up";

/**
 * tabs12: the answer is kept in kv for every server instance (stored-answer.server.ts), ten minutes like the scorecard's
 * own cache. A cold instance used to parse the 2 MB register and group the estimates table while Today waited (0.7 s at
 * the median in the live check of f9861f49, Today's second slowest read). Only a read with the scorecard in it is kept;
 * no prices are in it. A copy older than six hours is not served (read inline instead).
 */
export const holdsUpAnswer = {
  name: "holds-up",
  refreshMs: 10 * 60_000,
  maxServeMs: 6 * 3600_000,
  compute: async (): Promise<{ view: HoldsUpView; full: boolean; at?: string }> => {
    const at = new Date().toISOString();
    const [{ getSql }, { holdsUpFrom }, { callScorecardCached }] = await Promise.all([import("@/lib/db"), import("@/lib/holds-up.server"), import("@/lib/call-scorecard.server")]);
    const card = await callScorecardCached(await getSql()).catch(() => null);
    return { view: await holdsUpFrom(card), full: !!card && !card.notes.length, at };
  },
  keep: (d: { full: boolean }) => d.full,
};

/** "What holds up" (Proof's first view and Today's strip): stored verdicts and the Track record's live records only. */
export const loadHoldsUp = createServerFn({ method: "GET" }).handler(async (): Promise<{ view: HoldsUpView | null; unavailable: string | null; /** tabs29: when the records were read. */ at?: string | null }> => {
  try {
    const { storedAnswer } = await import("@/lib/stored-answer.server");
    const kept = await storedAnswer(holdsUpAnswer);
    return { view: kept.view, unavailable: null, at: kept.at ?? null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "holds-up.functions.ts") };
  }
});

/** The weekly digests (newest first, at most 12), behind the family lock like every server function. */
export const loadDigests = createServerFn({ method: "GET" }).handler(async (): Promise<{ digests: import("@/lib/proof-digest").Digest[]; unavailable: string | null }> => {
  try {
    const [{ getSql }, { readDigests }] = await Promise.all([import("@/lib/db"), import("@/lib/proof-digest.server")]);
    return { digests: await readDigests(await getSql()), unavailable: null };
  } catch (error) {
    return { digests: [], unavailable: plainUnavailable(error, "The database did not answer.", "holds-up.functions.ts") };
  }
});
