import { createServerFn } from "@tanstack/react-start";
import type { MediaRead } from "@/lib/bet-media/read";
import type { OutsideView } from "@/lib/bet-outside/outside-view";
import type { Voices } from "@/lib/bet-outside/voices";

/** `field`: set when the event is a one-winner question whose stored outcomes are only part of it (audit M4). */
export type BestBetDrawer = { title: string; label: string; view: OutsideView | null; voices: Voices | null; media: MediaRead | null; field: string | null };

/**
 * The bet drawer for one row of "Best bets right now": the outside view of THAT outcome (not the event's leading one),
 * experts beside public and media, and the stored coverage, from the same stored rows the event cards read
 * (bet_outside, bet_media, bets). Reads the database only; asks no exchange and no news host.
 */
export const loadBestBetDrawer = createServerFn({ method: "POST" })
  .validator((input: { venue: string; id: string }) => input)
  .handler(async ({ data }): Promise<BestBetDrawer | null> => {
    try {
      const [{ getSql }, { drawerEvent }, { outsideForEvents }, { voicesFor }, { outsideView }, { subjectOf }] = await Promise.all([import("@/lib/db"), import("@/lib/best-bets.server"), import("@/lib/bet-outside/outside.server"), import("@/lib/bet-media/media.server"), import("@/lib/bet-outside/outside-view"), import("@/lib/bets-board")]);
      const { fieldCoverage } = await import("@/lib/bet-value");
      const sql = await getSql();
      const venue = data?.venue === "polymarket" ? "polymarket" : "kalshi";
      const id = String(data?.id ?? "").slice(0, 200);
      if (!id) return null;
      const e = await drawerEvent(sql, venue, id);
      const focus = e?.outcomes.find((o) => o.id === id);
      if (!e || !focus) return null;
      const now = Date.now();
      const subject = subjectOf(e.category, e.title);
      const [outside, stored] = await Promise.all([
        outsideForEvents(sql, [{ venue, eventId: e.eventId, title: e.title, subject, closesAt: e.closesAt, outcomes: e.outcomes.map((o) => ({ id: o.id, label: o.label })) }], now).then((m) => m[`${venue}|${e.eventId}`] ?? null),
        sql.query(`select read from bet_media where venue = $1 and event_id = $2`, [venue, e.eventId]).catch(() => []) as Promise<Array<{ read: unknown }>>,
      ]);
      const read = stored[0] ? ((typeof stored[0].read === "string" ? JSON.parse(stored[0].read) : stored[0].read) as MediaRead) : null;
      const media = read && read.v === 1 ? read : null;
      const balance = media?.state === "coverage" ? (media.stance?.find((x) => x.outcomeId === id)?.balance ?? null) : null;
      const view = outsideView(venue, { id: focus.id, label: focus.label, price: focus.price, bid: focus.bid, ask: focus.ask }, outside, balance, now);
      const card = { venue, title: e.title, subject, closesAt: e.closesAt, outcomes: e.outcomes };
      // The drawer reads at most 40 outcomes; a one-winner question whose stored outcomes total well under 100% is partial.
      const cover = fieldCoverage(e.outcomes);
      return { title: e.title, label: focus.label, view, voices: voicesFor(card, media, view, now) ?? null, media, field: cover && !cover.whole ? cover.line : null };
    } catch {
      return null;
    }
  });
