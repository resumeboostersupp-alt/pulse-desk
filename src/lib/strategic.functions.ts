import { createServerFn } from "@tanstack/react-start";
import type { StrategicView } from "@/lib/strategic.server";

export type { StrategicView } from "@/lib/strategic.server";

/** The Strategic materials tab's stored figures (first-action closes, new awards, market values). Store only; null when it could not be read. */
export const loadStrategicFn = createServerFn({ method: "GET" }).handler(async (): Promise<StrategicView | null> => {
  try {
    return await (await import("@/lib/strategic.server")).loadStrategicView();
  } catch {
    return null;
  }
});
