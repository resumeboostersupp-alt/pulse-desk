import { createServerFn } from "@tanstack/react-start";
import type { ModelHealthView } from "@/lib/model-health.server";

export type { ModelHealthView } from "@/lib/model-health.server";
export type { HealthRow } from "@/lib/model-health";

/** Data status's Model health (dataaudit10): store reads only, no outside request; null on any failure. */
export const loadModelHealth = createServerFn({ method: "GET" }).handler(async (): Promise<ModelHealthView | null> => {
  try {
    const { getSql } = await import("@/lib/db");
    return await (await import("@/lib/model-health.server")).modelHealthView(await getSql());
  } catch {
    return null;
  }
});
