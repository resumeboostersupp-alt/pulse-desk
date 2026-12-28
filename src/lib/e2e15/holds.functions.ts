import { createServerFn } from "@tanstack/react-start";
import type { SourceHold } from "./holds.ts";

/** e2e15: whether the site is leaving the SEC alone after a refusal (store read only; asks the SEC nothing). */
export const loadSecHold = createServerFn({ method: "GET" }).handler(async (): Promise<{ sec: SourceHold | null }> => {
  try {
    const { getSql } = await import("@/lib/db");
    const { secHoldOf } = await import("./holds.server.ts");
    return { sec: await secHoldOf(await getSql(), Date.now()) };
  } catch {
    return { sec: null };
  }
});
