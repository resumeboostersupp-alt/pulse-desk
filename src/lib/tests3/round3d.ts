// tests3-d: the squeeze, big-move and Bollinger squeeze tests run again: first with a fit that cannot run away
// (steady-fit.ts), then on prices as they traded. Every figure from round3d-results.ts; the older verdicts never move here.
import { round3dResults as T } from "./round3d-results.ts";

type Out = { registerId: string; verdict: "descriptive record"; said: string };
const A = T.squeeze, B = T.bands;
const t1 = (x: number) => (x < 0 ? `−${Math.abs(x).toFixed(1)}` : x.toFixed(1)), pc = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`;
const TARGET: Record<string, string> = { UP10_5: "+10% within 5 sessions", UP25_10: "+25% within 10", UP50_20: "+50% within 20", DOWN10_5: "−10% within 5" };
const still = (was: string, now: string) => (was === now ? (now === "passed" ? "still passes" : "still does not pass") : now === "passed" ? "clears its bars, on months judged before, so it is no new pass" : "no longer passes");
const months = "Months judged before, so nothing here is a new pass.";

/** Squeeze-v2's four chances. The fault: one month of the +25% fit. */
export const V2_STEADY = `In one past month (April 2025) the math behind the +25% chance failed and gave nearly every stock a chance of zero. Worked out again with a steadier method, then on prices as they really traded, the gain over v1 is: ${A.mended.v2.map((x) => { const n = A.traded.v2.find((y) => y.target === x.target)!; return `${TARGET[x.target]}: t ${t1(x.over1.t!)}, then ${t1(n.over1.t!)}, ${still(x.verdict, n.verdict)}`; }).join("; ")}. The chances shown today do not use that month's math.`;
/** Squeeze-v3's +25% chance, the one shown. */
export const V3_STEADY = `Its rival, squeeze-v2, was worked out wrongly for one past month (April 2025). With that mended the gain is t ${t1(A.mended.v3.up.over2.t!)}, and on prices as they really traded t ${t1(A.traded.v3.up.over2.t!)} (2 needed): it ${A.traded.v3.up.pass ? "still passes" : "no longer passes"}. Which way the move goes ${A.traded.v3.direction.pass ? "clears its bars" : "still can not be told"}.`;
export const REBUILT_TRADED = `Run again on prices as they really traded: a "likely" stock rose 25% ${pc(A.traded.rebuilt.up)} of the time (was ${pc(A.mended.rebuilt.up)}) and fell 25% ${pc(A.traded.rebuilt.down)} (was ${pc(A.mended.rebuilt.down)}). Against all stocks it ${still(A.mended.rebuilt.verdict, A.traded.rebuilt.verdict)}.`;
export const COMBINED_STEADY = `One month of its math failed too (April 2025). Mended, its gain is t ${A.mended.combined.over2.t!.toFixed(2)}; on prices as they really traded, t ${A.traded.combined.over2.t!.toFixed(2)}, with 2 needed. It ${still(A.mended.combined.verdict, A.traded.combined.verdict)}, by a very small margin.`;
export const MOVES_STEADY = `The math of this test failed in 31 of its 44 months. Mended, its gain over recent swing is t ${t1(A.mended.moves.overSwing.t!)}, and on prices as they really traded t ${t1(A.traded.moves.overSwing.t!)} (2.24 needed). It ${still("did not pass", A.traded.moves.verdict)}.`;

const held = (m: "plain" | "traded", k: "trend" | "volume") => B[m][k].held;
export const EXPANSION_TRADED = `With its $5 line read on prices as they really traded, moves after a squeeze were ${B.traded.expansion.map((e) => pc(e.held.ratio! - 1, 0)).join(" / ")} larger (was ${B.plain.expansion.map((e) => pc(e.held.ratio! - 1, 0)).join(" / ")}).`;
export const BREAK_TRADED = `With the $5 line read on prices as they really traded, buying these breaks made ${signed(held("traded", "volume").week)} against SPY per 10-day hold after costs (was ${signed(held("plain", "volume").week)}); without the volume rule ${signed(held("traded", "trend").week)} (was ${signed(held("plain", "trend").week)}).`;

const differ = (n: number) => (n ? ` Two programs written apart differ on ${n} of the figures checked; the note names each.` : " Two programs written apart agree.");
export const squeezeSteadyLedger = (): Out => ({ registerId: A.registerId, verdict: "descriptive record", said: `Squeeze-v2. ${V2_STEADY} Squeeze-v3. ${V3_STEADY} The likely / unlikely answer. ${REBUILT_TRADED} The combined chance. ${COMBINED_STEADY} The chance of a 25% move either way. ${MOVES_STEADY}${differ(A.differ.mended.length + A.differ.traded.length)} ${months}` });
export const bandsTradedLedger = (): Out => ({ registerId: B.registerId, verdict: "descriptive record", said: `${EXPANSION_TRADED} ${BREAK_TRADED} Every bar reads as before.${differ(B.differ.plain.length + B.differ.traded.length)} ${months}` });
