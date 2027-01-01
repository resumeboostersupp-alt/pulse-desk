import { createServerFn } from "@tanstack/react-start";
import type { OneLine } from "@/lib/sent8/one";
import { plainUnavailable } from "../plain-unavailable.ts";

/** One short reading a market. Null while the switch is off. Store reads only. */
export const loadOne = createServerFn({ method: "GET" }).handler(async (): Promise<{ lines: OneLine[] | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { pageOne }] = await Promise.all([import("@/lib/db"), import("@/lib/sent8/one.server")]);
    return { lines: await pageOne(await getSql()), unavailable: null };
  } catch (error) {
    return { lines: null, unavailable: plainUnavailable(error, "The database did not answer.", "sent8/one.functions.ts") };
  }
});
