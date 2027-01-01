import { createServerFn } from "@tanstack/react-start";
import type { Said } from "@/lib/sent7/said.server";
import { plainUnavailable } from "../plain-unavailable.ts";

/** What central banks said, one line a currency. Null while the switch is off. Store reads only. */
export const loadSaid = createServerFn({ method: "GET" }).handler(async (): Promise<{ said: Said | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { pageSaid }] = await Promise.all([import("@/lib/db"), import("@/lib/sent7/said.server")]);
    return { said: await pageSaid(await getSql()), unavailable: null };
  } catch (error) {
    return { said: null, unavailable: plainUnavailable(error, "The database did not answer.", "sent7/said.functions.ts") };
  }
});
