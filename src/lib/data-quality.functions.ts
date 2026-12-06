import { createServerFn } from "@tanstack/react-start";
import type { QualityReport } from "@/lib/data-quality";

/** The last stored data-quality report (cross-source agreement, split checks, stale financials); null when none or no database. */
export const loadDataQuality = createServerFn({ method: "GET" }).handler(async (): Promise<QualityReport | null> => {
  try {
    const [{ getSql }, { loadQualityReport }] = await Promise.all([import("@/lib/db"), import("@/lib/data-quality.server")]);
    return await loadQualityReport(await getSql());
  } catch {
    return null;
  }
});
