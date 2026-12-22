import { createServerFn } from "@tanstack/react-start";
import type { SloJudged, SloLevel } from "@/lib/slo";

export type SloView = { level: SloLevel; text: string; slos: SloJudged[]; /** polish1: the newest stored sample's time. */ at?: string | null } | null;

/** The three service levels over 30 days (table slo_samples), for Sources › Data status. Store only; null on failure. */
export const loadSloView = createServerFn({ method: "GET" }).handler(async (): Promise<SloView> => {
  try {
    const sql = await (await import("@/lib/db")).getSql();
    return await (await import("@/lib/slo.server")).sloBlock(sql, Date.now());
  } catch {
    return null;
  }
});
