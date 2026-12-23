import { createServerFn } from "@tanstack/react-start";
import type { CallScorecard } from "@/lib/call-scorecard.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { CallScorecard, AfterCost, CollectorLite } from "@/lib/call-scorecard.server";

/** "How our calls are doing": stored estimates, grades, run notes and pauses only. */
export const loadCallScorecard = createServerFn({ method: "GET" }).handler(async (): Promise<{ card: CallScorecard | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { callScorecardCached }] = await Promise.all([import("@/lib/db"), import("@/lib/call-scorecard.server")]);
    return { card: await callScorecardCached(await getSql()), unavailable: null };
  } catch (error) {
    return { card: null, unavailable: plainUnavailable(error, "The database did not answer.", "call-scorecard.functions.ts") };
  }
});
