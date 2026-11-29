import { createServerFn } from "@tanstack/react-start";
import type { TrackRecord } from "@/lib/ledger.server";

export type { TrackRecord, RecordRow } from "@/lib/ledger.server";

export const loadRecord = createServerFn({ method: "GET" }).handler(async (): Promise<TrackRecord> => {
  const { trackRecord } = await import("@/lib/ledger.server");
  return trackRecord();
});
