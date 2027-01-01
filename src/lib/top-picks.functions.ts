import { createServerFn } from "@tanstack/react-start";
import type { TopPicksView } from "@/lib/top-picks.server";
import type { RiskItem } from "@/lib/top-picks";
import { heldSets } from "./best-bets.ts";
import { plainUnavailable } from "./plain-unavailable.ts";

/**
 * The "What to buy and bet on" page (picks round 2026-12-08): one read of the picture the collector's picks step keeps.
 * Stored data only: a page view asks no exchange and no outside source anything, and writes nothing.
 */
export type TopPicksLoad = { view: TopPicksView | null; unavailable: string | null };

export const loadTopPicks = createServerFn({ method: "GET" }).handler(async (): Promise<TopPicksLoad> => {
  try {
    const [{ getSql }, { readTopPicksTimed, picksTimingHeader }] = await Promise.all([import("@/lib/db"), import("@/lib/top-picks.server")]);
    const t0 = performance.now();
    const sql = await getSql();
    const dbMs = performance.now() - t0;
    const read = await readTopPicksTimed(sql);
    // tabs35: how the read went (kept picture or a rebuild, and the time of each step), in a Server-Timing header the
    // live check keeps per request. No figure on the page changes.
    try {
      const { setResponseHeader } = await import("@tanstack/react-start/server");
      setResponseHeader("Server-Timing", picksTimingHeader(read, dbMs));
    } catch {
      /* no response to add a header to (a test calling the handler) */
    }
    // kpm2: a set kept by an older rule or checked too long ago, and a bet whose exchange has said it is not trading, are
    // not listed; the kept picture is not changed.
    const [{ readShut }, { openPicks }] = await Promise.all([import("@/lib/shut-markets.server"), import("@/lib/shut-markets")]);
    // kpm156: version 2 of the outside view, in version 1's place, only while its switch is on. The kept picture, and the
    // record written from it, stay version 1's.
    // kpm164: these are read at once, and one row a bet at the newest prices held is made from version 2's list, only while
    // that switch is on too. The stored list stays as it is: the record of the leans shown (kpm157) reads that one.
    // kpm196: version 3 in version 2's place, from its start day and only while its switch is on.
    const [{ two, added }, shut, easy] = await Promise.all([
      import("@/lib/kpm196/view3.server").then((m) => m.shownView(sql)).catch(() => ({ two: null, added: null })),
      readShut(sql),
      // card20: the easier words, only while their switch is on. No row, price or place changes with it.
      import("@/lib/card20/easy.server").then((m) => m.easyOn(sql)).catch(() => false),
    ]);
    const best = two ? { ...two, records: read.view.best?.records } : read.view.best;
    const held = best ? heldSets(best, Date.now()) : null;
    const shown = held && two && added ? await import("@/lib/kpm164/one.server").then((m) => m.oneShown(sql, held, added, shut)).catch(() => held) : held;
    // kpm177: a row of several bets held together says what their rules hold on a call-off; the list as it was while that switch is off.
    const told = shown?.one ? await import("@/lib/kpm177/whole.server").then((m) => m.withCallOffs(sql, shown, added?.sets, added?.setListings)).catch(() => shown) : shown;
    return { view: openPicks(told ? { ...read.view, best: easy && told.one ? { ...told, easy: true as const } : told } : read.view, shut), unavailable: null };
  } catch (error) {
    return { view: null, unavailable: plainUnavailable(error, "The database did not answer.", "top-picks.functions.ts") };
  }
});

/** The "before you buy" strip for one stock on its market page, from the same stored facts. */
export const loadRiskStrip = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => input)
  .handler(async ({ data }): Promise<{ items: RiskItem[]; unavailable: string | null }> => {
    try {
      const [{ getSql }, { riskStripFor }] = await Promise.all([import("@/lib/db"), import("@/lib/top-picks.server")]);
      return { items: await riskStripFor(await getSql(), String(data?.symbol ?? "")), unavailable: null };
    } catch (error) {
      return { items: [], unavailable: plainUnavailable(error, "The database did not answer.", "top-picks.functions.ts") };
    }
  });
