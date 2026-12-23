import { createServerFn } from "@tanstack/react-start";
import type { OpensSummary } from "@/lib/tab-opens";
import { plainUnavailable } from "./plain-unavailable.ts";

// The tab-open counter's two calls (nextlevel bet 5 part 1). Counts only; see src/lib/tab-opens.ts.

/** Adds a browser's queued counts to tab_opens. Every row is checked again here; nothing else is stored. */
export const postTabOpens = createServerFn({ method: "POST" })
  .validator((input: { opens: Record<string, number> }) => ({ opens: input && typeof input.opens === "object" && !Array.isArray(input.opens) ? input.opens : {} }))
  .handler(async ({ data }): Promise<{ stored: number; unavailable: string | null }> => {
    const { cleanBatch } = await import("@/lib/tab-opens");
    const rows = cleanBatch(data.opens, Date.now());
    if (!rows.length) return { stored: 0, unavailable: null };
    try {
      const sql = await (await import("@/lib/db")).getSql();
      await sql.query(
        `insert into tab_opens (day, tab, view, opens)
         select * from unnest($1::date[], $2::text[], $3::text[], $4::int[])
         on conflict (day, tab, view) do update set opens = tab_opens.opens + excluded.opens`,
        [rows.map((r) => r.day), rows.map((r) => r.tab), rows.map((r) => r.view), rows.map((r) => r.n)],
      );
      return { stored: rows.length, unavailable: null };
    } catch (error) {
      // The database did not answer: the browser keeps its counts and sends them again later.
      return { stored: 0, unavailable: plainUnavailable(error, "The database did not answer.", "tab-opens.functions.ts") };
    }
  });

export type TabOpensView = { summary: OpensSummary | null; unavailable: string | null };

/** The last 28 days of opens, for Sources › Data status. Store only. */
export const loadTabOpens = createServerFn({ method: "GET" }).handler(async (): Promise<TabOpensView> => {
  const { summarizeOpens, OPENS_KEEP_DAYS } = await import("@/lib/tab-opens");
  try {
    const sql = await (await import("@/lib/db")).getSql();
    const rows = (await sql.query(`select to_char(day, 'YYYY-MM-DD') as day, tab, view, opens::int as n from tab_opens where day >= current_date - $1::int`, [OPENS_KEEP_DAYS + 1])) as unknown as Array<{ day: string; tab: string; view: string; n: number }>;
    return { summary: summarizeOpens(rows.map((r) => ({ ...r, n: Number(r.n) })), Date.now()), unavailable: null };
  } catch (error) {
    return { summary: null, unavailable: plainUnavailable(error, "The database did not answer.", "tab-opens.functions.ts") };
  }
});
