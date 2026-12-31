import { createServerFn } from "@tanstack/react-start";
import type { ValueBoard, ValueQuery } from "@/lib/bet-value.server";

export type Failed = { failed: string };

/**
 * The decision page at the top of the Kalshi, Polymarket and Both-exchanges tabs: today's opportunities and one card per
 * event. Reads the database only (the stored list, the kept record and checks, the site's own price path); it never
 * asks either exchange anything on a page view.
 */
export const loadValueBoard = createServerFn({ method: "POST" })
  .validator((input: ValueQuery) => input)
  .handler(async ({ data }): Promise<ValueBoard | Failed> => {
    try {
      const { getSql } = await import("@/lib/db");
      const m = await import("@/lib/bet-value.server");
      const sql = await getSql();
      // kpm182: a card whose BUY is two bets says what both rules hold on a call-off, as the boards do; the board as it was while that switch is off.
      const told = (b: ValueBoard) => import("@/lib/kpm177/whole.server").then((w) => w.valueWithCallOffs(sql, b)).catch(() => b);
      const query = { venue: String(data?.venue ?? ""), subject: String(data?.subject ?? ""), offset: Number(data?.offset ?? 0), sort: String(data?.sort ?? ""), hasView: data?.hasView === true, hasMedia: data?.hasMedia === true, beyond: data?.beyond === true, coverage: String(data?.coverage ?? ""), bets: data?.bets === true };
      // tabs16: the plain board a page opens with is kept (one kv read); a stale copy is shown and the page asks again
      // with fresh, which works the board out and keeps it for the next visitor.
      const plain = m.isPlainQuery(query);
      if (plain && data?.fresh !== true) {
        const kept = await m.readKeptBoard(sql, query.venue).catch(() => null);
        if (kept) return { ...(await told(kept.board)), kept: { at: kept.at, stale: kept.stale } };
      }
      const timings: Record<string, number> = {};
      const board = await m.valueBoard(sql, query, Date.now(), timings);
      if (plain) await m.keepBoard(sql, query.venue, board, timings);
      // The server log names the slow reads of any full read past two seconds (the timing job returns the same).
      if ((timings.total ?? 0) > 2000) console.warn(`value board ${board.venue}${plain ? "" : " (filtered)"} ${timings.total} ms: ${JSON.stringify(timings)}`);
      return await told(board);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      return { failed: /timeout|timed out|abort/i.test(message) ? "The event cards took too long to answer." : "The event cards could not be read just now." };
    }
  });
