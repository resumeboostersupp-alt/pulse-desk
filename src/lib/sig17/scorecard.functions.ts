// sig17: the Track record tab's weekly progress scorecard (register 2026-12-27-sig17-weekly-scorecard-read). Store and
// register reads only, one read an hour per server (scorecard.server.ts); the page gets the newest weeks only.
import { createServerFn } from "@tanstack/react-start";
import { plainUnavailable } from "../plain-unavailable.ts";
import type { ScorecardPage } from "./scorecard.ts";

export type { ScorecardPage } from "./scorecard.ts";

export const loadWeeklyScorecard = createServerFn({ method: "GET" }).handler(async (): Promise<{ card: ScorecardPage | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { weeklyScorecardCached }, { pageSlice }] = await Promise.all([import("@/lib/db"), import("./scorecard.server.ts"), import("./scorecard.ts")]);
    return { card: pageSlice(await weeklyScorecardCached(await getSql())), unavailable: null };
  } catch (error) {
    return { card: null, unavailable: plainUnavailable(error, "The database did not answer.", "sig17/scorecard.functions.ts") };
  }
});
