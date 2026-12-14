import { createServerFn } from "@tanstack/react-start";
import type { DataStatusView } from "@/lib/data-status/run.server";
import type { SystemView } from "@/lib/system-view.server";

export type { DataStatusView, StatusViewRow } from "@/lib/data-status/run.server";
export type { SystemView } from "@/lib/system-view.server";

/** The Sources tab's Data status view (datafound stage A): store reads only, no outside request; null on any failure. */
export const loadDataStatusView = createServerFn({ method: "GET" }).handler(async (): Promise<DataStatusView | null> => {
  try {
    const { getSql } = await import("@/lib/db");
    return await (await import("@/lib/data-status/run.server")).dataStatusView(await getSql());
  } catch {
    return null;
  }
});

/** The System section (infra-b, 2026-12-14): database, request load with its callers, quotas, Marketstack, every stock. Store reads only; null on any failure. */
export const loadSystemView = createServerFn({ method: "GET" }).handler(async (): Promise<SystemView | null> => {
  try {
    const { getSql } = await import("@/lib/db");
    return await (await import("@/lib/system-view.server")).systemView(await getSql());
  } catch {
    return null;
  }
});
