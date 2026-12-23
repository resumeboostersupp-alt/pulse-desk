import { createServerFn } from "@tanstack/react-start";
import type { ExamRecord } from "@/lib/exam-ledger.server";
import { plainUnavailable } from "./plain-unavailable.ts";

export type { ExamRecord } from "@/lib/exam-ledger.server";
export type { ExamSummary } from "@/lib/exam-ledger";

/** The two weekly Economy exams, scored as registered, for the Model page. Empty with a reason when there is no database. */
export const loadExams = createServerFn({ method: "GET" }).handler(async (): Promise<ExamRecord> => {
  try {
    const { loadExamRecord } = await import("@/lib/exam-ledger.server");
    return await loadExamRecord();
  } catch (error) {
    return { summaries: [], unavailable: plainUnavailable(error, "The database did not answer.", "exam-ledger.functions.ts") };
  }
});
