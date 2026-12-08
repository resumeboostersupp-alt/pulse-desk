import { createServerFn } from "@tanstack/react-start";
import type { InjuryView } from "@/lib/nfl-injury.server";

export type { InjuryView } from "@/lib/nfl-injury.server";
export type { BenefitCase, Estimate, InjuryRow, InjuryTally, Shares, TeamInjuries, TrailStep } from "@/lib/nfl-injury";

/**
 * The NFL tab's "Injury news and who gains": this week's injury report per team with each listed starter's teammates
 * and their estimated share with him out, and the forward record's tally. Reads the site's own store only; asks no
 * host. Null on failure.
 */
export const loadInjuryView = createServerFn({ method: "GET" }).handler(async (): Promise<InjuryView | null> => {
  try {
    const [{ getSql }, { loadInjuryView: load }] = await Promise.all([import("@/lib/db"), import("@/lib/nfl-injury.server")]);
    return await load(await getSql());
  } catch {
    return null;
  }
});
