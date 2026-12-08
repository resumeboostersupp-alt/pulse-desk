import { createServerFn } from "@tanstack/react-start";
import type { GovInfoDigest } from "@/lib/govinfo";

export type { GovInfoDigest, FrDoc } from "@/lib/govinfo";

/** The Federal Register line on the News tab and the Federal actions list on the Strategic tab. Store only; null when it could not be read. */
export const loadGovInfoFn = createServerFn({ method: "GET" }).handler(async (): Promise<GovInfoDigest | null> => {
  try {
    return await (await import("@/lib/govinfo.server")).loadGovInfoDigest();
  } catch {
    return null;
  }
});
