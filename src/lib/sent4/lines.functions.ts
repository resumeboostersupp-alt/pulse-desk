import { createServerFn } from "@tanstack/react-start";
import type { Line } from "@/lib/sent4/lines";
import { plainUnavailable } from "../plain-unavailable.ts";

/** Fear and big traders' bets, one line a market. Null while the switch is off. Store reads only. */
export const loadFearLines = createServerFn({ method: "GET" }).handler(async (): Promise<{ lines: Line[] | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { pageLines }] = await Promise.all([import("@/lib/db"), import("@/lib/sent4/lines.server")]);
    return { lines: await pageLines(await getSql()), unavailable: null };
  } catch (error) {
    return { lines: null, unavailable: plainUnavailable(error, "The database did not answer.", "sent4/lines.functions.ts") };
  }
});
