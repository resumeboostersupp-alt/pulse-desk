// buys1: "Has each BUY beaten its base?" on Sources › Research, read when the reader opens it. Past records come from the
// stored results files; the live columns from the one stored report card.
import { createServerFn } from "@tanstack/react-start";
import type { TruthRow } from "./truth-table.ts";
import type { ReportCard } from "../learn/report-card.ts";

export type TruthAnswer = { rows: TruthRow[]; cardAt: string | null };

export const loadBuyTruth = createServerFn({ method: "GET" }).handler(async (): Promise<TruthAnswer> => {
  const { truthTable } = await import("./truth-table.ts");
  let card: ReportCard | null = null;
  try {
    const [{ getSql }, { readReportCard }] = await Promise.all([import("../db.ts"), import("../learn/report-card.server.ts")]);
    card = await readReportCard(await getSql());
  } catch {
    card = null;
  }
  return { rows: await truthTable(card), cardAt: card?.at ?? null };
});
