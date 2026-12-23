import { createServerFn } from "@tanstack/react-start";
import type { ValueFor, ValuePage } from "@/lib/value/view.server";
import type { ValueQuery } from "@/lib/value/view";
import { plainUnavailable } from "../plain-unavailable.ts";

export type { ValueFor, ValuePage, ValuePrevious, ValueTest, ValueViewMeta } from "@/lib/value/view.server";
export type { ValueListRow, ValueQuery, Verdict } from "@/lib/value/view";

/** The registered tests the tab reports beside its score: what earlier cheap-stock tests found, from the test ledger. */
export const PAST_TESTS = [
  "2026-12-14-value1-value-score-forward",
  "2026-12-02-cheap-growth-forward",
  "2026-12-07-cheap-accel-forward",
  "2026-12-14-m7-cheap-arms-vol-matched",
  "2026-12-14-m7-cheap-arms-survivor-free",
  "2026-12-14-filings-c1-fundamental-sorts",
  "2026-11-30-published-signals",
] as const;
export type PastTest = { id: string; name: string | null; verdict: string; said: string | null };
export type ValueLoad = { page: ValuePage | null; tests: PastTest[]; unavailable: string | null };

/** A page of the Undervalued list (store only; no host is contacted), with the related tests' verdicts. */
export const loadValue = createServerFn({ method: "POST" })
  .validator((input: Partial<Record<keyof ValueQuery, unknown>> | undefined) => input ?? {})
  .handler(async ({ data }): Promise<ValueLoad> => {
    const tests: PastTest[] = [];
    try {
      const { verdictFor } = await import("@/lib/test-ledger");
      for (const id of PAST_TESTS) {
        const o = await verdictFor(id, []).catch(() => null);
        if (o) tests.push({ id, name: o.name ?? null, verdict: o.verdict, said: o.said ?? null });
      }
    } catch {
      /* the list still loads */
    }
    try {
      const [{ getSql }, { loadValuePage }, { cleanQuery }] = await Promise.all([import("@/lib/db"), import("@/lib/value/view.server"), import("@/lib/value/view")]);
      return { page: await loadValuePage(await getSql(), cleanQuery(data)), tests, unavailable: null };
    } catch (error) {
      return { page: null, tests, unavailable: plainUnavailable(error, "The database did not answer.", "value.functions.ts") };
    }
  });

/** One stock's Value block: its row, or why it is not on the list. Store only. */
export const loadValueForSymbol = createServerFn({ method: "POST" })
  .validator((input: { symbol: string }) => ({ symbol: String(input?.symbol ?? "").trim().toUpperCase().slice(0, 20) }))
  .handler(async ({ data }): Promise<ValueFor | null> => {
    try {
      const [{ getSql }, { loadValueFor }] = await Promise.all([import("@/lib/db"), import("@/lib/value/view.server")]);
      return await loadValueFor(await getSql(), data.symbol);
    } catch {
      return null;
    }
  });
