import { createServerFn } from "@tanstack/react-start";
import type { Sources5View } from "@/lib/sources5.server";

export type { Sources5View } from "@/lib/sources5.server";

// Sources round 5 (2026-12-20): the kept copies of the four new readers, for the Hazards block, the Catalysts tab's
// Just happened panel and the Sources page. Kept copies only: no outside request. Null when the read itself broke.
export const loadSources5View = createServerFn({ method: "GET" }).handler(async (): Promise<Sources5View | null> => {
  try {
    return await (await import("@/lib/sources5.server")).sources5View();
  } catch {
    return null;
  }
});
