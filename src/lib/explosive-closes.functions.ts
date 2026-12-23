import { createServerFn } from "@tanstack/react-start";
import type { ClosesView } from "@/lib/explosive-closes";
import { plainUnavailable } from "./plain-unavailable.ts";

/** The closes-only version's stored view (register 2026-12-14-explosive-closes-only). Store only; one kv read. */
export type ClosesLoad = { view: ClosesView | null; unavailable: string | null };

export const loadExplosiveCloses = createServerFn({ method: "GET" }).handler(async (): Promise<ClosesLoad> => {
  try {
    const [{ getSql }, { readExplosiveCloses }] = await Promise.all([import("@/lib/db"), import("@/lib/explosive-closes.server")]);
    return { view: await readExplosiveCloses(await getSql()), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "explosive-closes.functions.ts") };
  }
});
