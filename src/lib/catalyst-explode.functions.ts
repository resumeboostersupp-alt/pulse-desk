import { createServerFn } from "@tanstack/react-start";
import type { ExplodeView } from "@/lib/catalyst-explode.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { ExplodeView, ExplodeTally } from "@/lib/catalyst-explode.server";

/** "Most likely to explode next" and "Just happened", with the forward record's live tally. Reads stores only. */
export const loadExplodeViewFn = createServerFn({ method: "GET" }).handler(async (): Promise<{ view: ExplodeView | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { explodeView }] = await Promise.all([import("@/lib/db"), import("@/lib/catalyst-explode.server")]);
    return { view: await explodeView(await getSql()), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "catalyst-explode.functions.ts") };
  }
});
