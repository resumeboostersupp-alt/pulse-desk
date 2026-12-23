import { createServerFn } from "@tanstack/react-start";
import type { ReportCard } from "./report-card.ts";
import { plainUnavailable } from "../plain-unavailable.ts";

/**
 * learn5 item 1: the report card of every BUY and SELL rating, one kv row (learn5-report-card) kept by the
 * learn5-card job after the nightly grades. No outside host and no grading on a page view.
 */
export type ReportCardAnswer = { card: ReportCard | null; unavailable: string | null };

export const loadReportCard = createServerFn({ method: "GET" }).handler(async (): Promise<ReportCardAnswer> => {
  try {
    const [{ getSql }, { readReportCard }] = await Promise.all([import("@/lib/db"), import("@/lib/learn/report-card.server")]);
    const card = await readReportCard(await getSql());
    return { card, unavailable: card ? null : "The report card has not been written yet: the nightly ratings job writes it after the grades." };
  } catch (e) {
    return { card: null, unavailable: plainUnavailable(e, "Could not be read.", "report-card.functions.ts") };
  }
});
