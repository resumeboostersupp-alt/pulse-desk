import { createServerFn } from "@tanstack/react-start";
import type { Src1View } from "@/lib/src1.server";

export type { Src1View } from "@/lib/src1.server";

// Free sources round 1 (2026-12-24): the kept copies of the round's three readers, for the Economy tab's Chicago Fed
// card and the NFL tab's injury section. Kept copies only: no outside request. Null when the read itself broke.
export const loadSrc1View = createServerFn({ method: "GET" }).handler(async (): Promise<Src1View | null> => {
  try {
    return await (await import("@/lib/src1.server")).src1View();
  } catch {
    return null;
  }
});
