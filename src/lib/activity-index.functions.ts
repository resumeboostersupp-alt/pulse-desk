import { createServerFn } from "@tanstack/react-start";
import type { ActivityIndexView } from "@/lib/activity-index.server";

export type * from "@/lib/activity-index.server";

/** Context figures only (untested, used in no score). Null when the gathering itself broke. */
export const loadActivityIndexView = createServerFn({ method: "GET" }).handler(async (): Promise<ActivityIndexView | null> => {
  try {
    const { loadActivityIndex } = await import("@/lib/activity-index.server");
    return await loadActivityIndex(Date.now());
  } catch {
    return null;
  }
});
