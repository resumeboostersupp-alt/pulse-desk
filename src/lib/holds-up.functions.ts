import { createServerFn } from "@tanstack/react-start";
import type { HoldsUpView } from "@/lib/holds-up";

export type { HoldsUpView, HoldsUpLine, RetiredSignal } from "@/lib/holds-up";

/** "What holds up" (Proof's first view and Today's strip): stored verdicts and the Track record's live records only. */
export const loadHoldsUp = createServerFn({ method: "GET" }).handler(async (): Promise<{ view: HoldsUpView | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, { holdsUp }] = await Promise.all([import("@/lib/db"), import("@/lib/holds-up.server")]);
    return { view: await holdsUp(await getSql()), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});

/** The weekly digests (newest first, at most 12), behind the family lock like every server function. */
export const loadDigests = createServerFn({ method: "GET" }).handler(async (): Promise<{ digests: import("@/lib/proof-digest").Digest[]; unavailable: string | null }> => {
  try {
    const [{ getSql }, { readDigests }] = await Promise.all([import("@/lib/db"), import("@/lib/proof-digest.server")]);
    return { digests: await readDigests(await getSql()), unavailable: null };
  } catch (error) {
    return { digests: [], unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
