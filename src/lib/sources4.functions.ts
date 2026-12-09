import { createServerFn } from "@tanstack/react-start";
import type { DataUseRow } from "@/lib/sources4/catalog";

// Sources round 4 (2026-12-08): the Sources page's "Data use" table. One read of the point-in-time store's coverage;
// no outside request. Null when the store cannot be read.
export type DataUseView = { rows: DataUseRow[]; unused: number; total: number; features: number; featuresReadByAModel: number; at: string };
export const loadDataUseView = createServerFn({ method: "GET" }).handler(async (): Promise<DataUseView | null> => {
  try {
    return await (await import("@/lib/sources4.server")).loadDataUse();
  } catch {
    return null;
  }
});

// Unlock round (2026-12-09): the Sources page's personal-use sentence and the sources it covers. The switch lives on
// the server (site-terms.ts reads the environment), so the page asks for it. No outside request; null on any failure.
export type PersonalUseView = { nonCommercial: boolean; sentence: string; sources: string[]; storageLimits: Record<string, number> };
export const loadPersonalUseView = createServerFn({ method: "GET" }).handler(async (): Promise<PersonalUseView | null> => {
  try {
    return (await import("@/lib/sources4.server")).personalUseView();
  } catch {
    return null;
  }
});
