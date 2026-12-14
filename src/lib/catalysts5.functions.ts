import { createServerFn } from "@tanstack/react-start";
import type { CalendarView, ForwardTally, JustRow, TimelineItem } from "@/lib/catalysts5/calendar.server";

export type { CalendarView, ForwardTally, JustRow, TimelineItem } from "@/lib/catalysts5/calendar.server";

const fail = (error: unknown) => (error instanceof Error ? error.message : "The database did not answer.");

/** The Catalysts tab's Upcoming view: the stored copy the collector builds every 3 hours (built once here if none). */
export const loadCatalysts5CalendarFn = createServerFn({ method: "GET" }).handler(async (): Promise<{ view: CalendarView | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/catalysts5/calendar.server")]);
    const sql = await getSql();
    const view = (await m.readCalendarView(sql)) ?? (await m.buildCalendarView(sql));
    return { view, unavailable: null };
  } catch (error) {
    return { view: null, unavailable: fail(error) };
  }
});

export const loadCatalysts5JustFn = createServerFn({ method: "GET" }).handler(async (): Promise<{ rows: JustRow[] | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/catalysts5/calendar.server")]);
    return { rows: await m.justHappened72(await getSql()), unavailable: null };
  } catch (error) {
    return { rows: null, unavailable: fail(error) };
  }
});

export const loadCatalysts5TimelineFn = createServerFn({ method: "GET" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").slice(0, 12) }))
  .handler(async ({ data }): Promise<{ view: { symbol: string; items: TimelineItem[]; explosions: Array<{ day: string; gain: number }>; notes: string[] } | null; unavailable: string | null }> => {
    try {
      const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/catalysts5/calendar.server")]);
      return { view: await m.tickerTimeline(await getSql(), data.symbol), unavailable: null };
    } catch (error) {
      return { view: null, unavailable: fail(error) };
    }
  });

export const loadCatalysts5TallyFn = createServerFn({ method: "GET" }).handler(async (): Promise<{ tally: ForwardTally | null; unavailable: string | null }> => {
  try {
    const [{ getSql }, m] = await Promise.all([import("@/lib/db"), import("@/lib/catalysts5/calendar.server")]);
    return { tally: await m.forwardTally(await getSql()), unavailable: null };
  } catch (error) {
    return { tally: null, unavailable: fail(error) };
  }
});
