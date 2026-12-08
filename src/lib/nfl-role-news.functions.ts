import { createServerFn } from "@tanstack/react-start";
import type { RoleNewsView } from "@/lib/nfl-role-news.server";

export type { ForwardTally, RoleNewsView, UsageLine } from "@/lib/nfl-role-news.server";

/**
 * The NFL tab's "This week's role news": the stored items (CBS Sports' fantasy news, Google News) with each player's
 * recent usage from the stored nflverse share, the source counts and the forward record's tally. Reads the site's own
 * store only; asks no host. Null on failure.
 */
export const loadRoleNewsView = createServerFn({ method: "GET" }).handler(async (): Promise<RoleNewsView | null> => {
  try {
    const [{ getSql }, { loadRoleNewsView: load }] = await Promise.all([import("@/lib/db"), import("@/lib/nfl-role-news.server")]);
    return await load(await getSql());
  } catch {
    return null;
  }
});
