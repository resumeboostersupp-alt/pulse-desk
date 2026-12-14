import { createServerFn } from "@tanstack/react-start";
import type { AccuracyLevel, AccuracySummary } from "@/lib/accuracy-check";

export type AccuracyView = { summary: AccuracySummary | null; level: AccuracyLevel; text: string; stale: boolean; unavailable: string | null };

/** The accuracy check's last stored summary (kv "accuracy-check") and its line, for Sources › Data status. Store only. */
export const loadAccuracyView = createServerFn({ method: "GET" }).handler(async (): Promise<AccuracyView> => {
  const { cleanAccuracy, accuracyLine, ACCURACY_KEY } = await import("@/lib/accuracy-check");
  try {
    const sql = await (await import("@/lib/db")).getSql();
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${ACCURACY_KEY}`;
    const summary = cleanAccuracy(typeof row?.value === "string" ? JSON.parse(row.value) : (row?.value ?? null));
    const line = accuracyLine(summary);
    return { summary, level: line.level, text: line.text, stale: line.stale, unavailable: null };
  } catch (error) {
    return { summary: null, level: "amber", text: "Last accuracy check: the store could not be read just now.", stale: true, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
