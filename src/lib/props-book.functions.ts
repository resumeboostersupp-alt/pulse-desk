import { createServerFn } from "@tanstack/react-start";
import type { PropsBookView } from "@/lib/props-book-line.server";
import type { PropsGateView } from "@/lib/props-gate.server";

export type { PropsBookPair, PropsBookTallyRow, PropsBookView } from "@/lib/props-book-line.server";
export type { PropsGateUnit, PropsGateView } from "@/lib/props-gate.server";

/** What the site has stored for the two player-prop tests. Each half is null when its rows could not be read. */
export type PropsStored = { book: PropsBookView | null; gate: PropsGateView | null; asOf: string };

/**
 * The stored sportsbook lines beside the exchange's price (register 2026-12-02-props-sportsbook-line) and the frozen
 * quotes of the props model gate (register 2026-12-02-props-model-gate). Reads the site's own store only: no outside
 * source is asked and nothing is written. Null when the store did not answer at all.
 */
export const loadPropsStored = createServerFn({ method: "GET" }).handler(async (): Promise<PropsStored | null> => {
  try {
    const [{ getSql }, { loadPropsBookView }, { loadPropsGateView }] = await Promise.all([import("@/lib/db"), import("@/lib/props-book-line.server"), import("@/lib/props-gate.server")]);
    const sql = await getSql();
    const [book, gate] = await Promise.all([loadPropsBookView(sql).catch(() => null), loadPropsGateView(sql).catch(() => null)]);
    return { book, gate, asOf: new Date().toISOString() };
  } catch {
    return null;
  }
});
