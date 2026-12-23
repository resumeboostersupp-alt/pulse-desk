import { createServerFn } from "@tanstack/react-start";
import type { AlertsView, BoardStore } from "@/lib/board.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { AlertsView, BoardSignal, BoardStore, Firing } from "@/lib/board.server";
export type { AlertEvent, ForwardRecord, ScoreRow } from "@/lib/board";

export type BoardLoad = { board: BoardStore | null; unavailable: string | null };

/**
 * Today's board and the forward-test scoreboard, as the collector's "board" step last kept them (kv "board-today").
 * One read of one row; nothing is worked out per view.
 */
export const loadBoardView = createServerFn({ method: "GET" }).handler(async (): Promise<BoardLoad> => {
  try {
    const [{ getSql }, { loadBoardToday }] = await Promise.all([import("@/lib/db"), import("@/lib/board.server")]);
    return { board: await loadBoardToday(await getSql()), unavailable: null };
  } catch (error) {
    return { board: null, unavailable: plainUnavailable(error, "The database did not answer.", "board.functions.ts") };
  }
});

/**
 * Today's alert events for the visitor's watched symbols (sent from the browser's own list, never stored), and the
 * first of the rest. One read of one row (kv "alerts-today"), filtered in the database.
 */
export const loadAlertsView = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const raw = (input as { symbols?: unknown; others?: unknown } | null)?.symbols;
    const others = Number((input as { others?: unknown } | null)?.others);
    return {
      symbols: Array.isArray(raw) ? raw.slice(0, 300).map((s) => String(s ?? "").trim().toUpperCase().slice(0, 20)).filter(Boolean) : [],
      others: Number.isFinite(others) ? Math.max(0, Math.min(200, Math.trunc(others))) : 60,
    };
  })
  .handler(async ({ data }): Promise<AlertsView | null> => {
    try {
      const [{ getSql }, { loadAlertsFor }] = await Promise.all([import("@/lib/db"), import("@/lib/board.server")]);
      return await loadAlertsFor(await getSql(), data.symbols, data.others);
    } catch {
      return null;
    }
  });
