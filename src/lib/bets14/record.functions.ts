import { createServerFn } from "@tanstack/react-start";
import type { StanceRecordView } from "@/lib/bets14/stance-edge";

/** The bet-stance trade's record line for the bet cards' news row: the kept history figures and the forward tally. */
export const loadStanceRecord = createServerFn({ method: "GET" }).handler(async (): Promise<StanceRecordView | null> => {
  try {
    const [{ getSql }, { stanceRecordRead }, R, { bets14History, bets14Forward }] = await Promise.all([import("@/lib/db"), import("@/lib/bets14/stance-edge.server"), import("@/lib/bets14/stance-edge"), import("@/lib/bets14/results")]);
    const { history, tally } = await stanceRecordRead(await getSql());
    return R.recordView(history, tally, bets14History, bets14Forward);
  } catch {
    return null;
  }
});
