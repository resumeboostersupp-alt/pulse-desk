import { createServerFn } from "@tanstack/react-start";
import type { WhereRow } from "@/lib/voices/where";
import { plainUnavailable } from "../plain-unavailable.ts";

/** "Where our sentiment comes from": the store's own times, no outside host. */
export const loadSentimentWhere = createServerFn({ method: "GET" }).handler(async (): Promise<{ rows: WhereRow[]; unavailable: string | null }> => {
  try {
    const [{ getSql }, { loadWhere }] = await Promise.all([import("@/lib/db"), import("@/lib/voices/where.server")]);
    return { rows: await loadWhere(await getSql()), unavailable: null };
  } catch (error) {
    return { rows: [], unavailable: plainUnavailable(error, "The database did not answer.", "voices/where.functions.ts") };
  }
});
