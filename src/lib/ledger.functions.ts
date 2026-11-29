import { createServerFn } from "@tanstack/react-start";
import type { TrackRecord } from "@/lib/ledger.server";

export type { TrackRecord, RecordRow } from "@/lib/ledger.server";

/** The record, or the reason there is none (a host with no database attached). */
export type RecordResult = { record: TrackRecord; unavailable: null } | { record: null; unavailable: string };

export const loadRecord = createServerFn({ method: "GET" }).handler(async (): Promise<RecordResult> => {
  try {
    const { trackRecord } = await import("@/lib/ledger.server");
    return { record: await trackRecord(), unavailable: null };
  } catch (error) {
    return { record: null, unavailable: error instanceof Error ? error.message : "The database did not answer." };
  }
});
