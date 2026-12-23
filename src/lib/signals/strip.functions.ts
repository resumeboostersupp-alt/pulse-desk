import { createServerFn } from "@tanstack/react-start";
import type { StripView } from "@/lib/signals/strip.server";
import { isStripTab } from "@/lib/signals/registry";
import { plainUnavailable } from "../plain-unavailable.ts";

export type { StripRow, StripView } from "@/lib/signals/strip.server";

export type StripLoad = { view: StripView | null; unavailable: string | null };

/** The "Signals firing" strip of one tab: the registry's signals for it, their after-cost verdicts and today's board lists. One kv read. */
export const loadSignalsStrip = createServerFn({ method: "GET" })
  .validator((input: { tab: string }) => ({ tab: typeof input?.tab === "string" && isStripTab(input.tab) ? input.tab : null }))
  .handler(async ({ data }): Promise<StripLoad> => {
    if (!data.tab) return { view: null, unavailable: "Not a tab that lists markets." };
    try {
      const [{ getSql }, { stripFor, readBoardLite }] = await Promise.all([import("@/lib/db"), import("@/lib/signals/strip.server")]);
      const sql = await getSql();
      const register = async () => {
        const raw = (await import("../../../research/register.json?raw")).default as string;
        return ((JSON.parse(raw) as { entries?: Array<{ id: string }> }).entries ?? []).filter((e) => typeof e?.id === "string");
      };
      return { view: await stripFor(data.tab, { readBoard: () => readBoardLite(sql), register }), unavailable: null };
    } catch (error) {
      return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "strip.functions.ts") };
    }
  });
