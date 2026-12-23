import { createServerFn } from "@tanstack/react-start";
import type { BreakoutRadarView, ChecklistView } from "@/lib/breakout-forward.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { BreakoutRadarView, ChecklistView, RadarStore } from "@/lib/breakout-forward.server";

/**
 * The Explosion radar and the Breakout watchlist (register 2026-12-05-breakout-rules-forward): the newest stored
 * session's rows, the forward tally and the read's progress. Read from the site's own store only; the price reads
 * happen in the collector. No database on this host: the reason is returned.
 */
export type RadarLoad = { view: BreakoutRadarView; unavailable: null } | { view: null; unavailable: string };

export const loadBreakoutRadarBoard = createServerFn({ method: "GET" }).handler(async (): Promise<RadarLoad> => {
  try {
    const { loadBreakoutRadar } = await import("@/lib/breakout-forward.server");
    return { view: await loadBreakoutRadar(), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "breakout.functions.ts") };
  }
});

export type ChecklistLoad = { view: ChecklistView; unavailable: null } | { view: null; unavailable: string };

const KINDS = new Set(["equity", "crypto", "futures"]);

/**
 * The Breakout checklist for one market page: the stored session's row when the market is on the radar's list,
 * otherwise one daily chart read for the page (kept for the day; the collector's refusal pause applies).
 */
export const loadBreakoutChecklistFor = createServerFn({ method: "POST" })
  .validator((input: { id: string; kind: string; name: string }) => ({
    id: String(input?.id ?? "").slice(0, 24),
    kind: String(input?.kind ?? ""),
    name: String(input?.name ?? "").slice(0, 80),
  }))
  .handler(async ({ data }): Promise<ChecklistLoad> => {
    if (!/^[A-Za-z0-9.^=-]{1,24}$/.test(data.id) || !KINDS.has(data.kind)) return { view: null, unavailable: "Breakout rules are read for stocks, coins and futures only." };
    try {
      const { loadBreakoutChecklist } = await import("@/lib/breakout-forward.server");
      return { view: await loadBreakoutChecklist(data.id, data.kind as "equity" | "crypto" | "futures", data.name), unavailable: null };
    } catch (error) {
      return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "breakout.functions.ts") };
    }
  });
