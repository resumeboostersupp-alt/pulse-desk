// tests3-e: the sharp-rise studies run again with every price level read on prices as they traded: the $1 lines, the older
// score's own price condition, and the cost by price band. Every figure from round3e-results.ts; no older verdict moves here.
import { round3eResults as T } from "./round3e-results.ts";

type Out = { registerId: string; verdict: "descriptive record"; said: string };
type Model = { target: string; verdict: string; top: number; top1: number; all: number; down: number; down1: number };
type Part = { up: number; down: number };
/** The parts of a run the words read, as plain types: the results file is one exact constant, which no comparison may lean on. */
type Run = {
  v1: Record<"shorted" | "gaps" | "bigday", { verdict: string; effect: number }>;
  v2: { targets: readonly Model[] }; v3: { targets: readonly Model[] }; downside: { verdict: string };
  exits: { hold: number; holdAll: number; rules: Readonly<Record<string, { passes: boolean }>> };
  score: { picks: Part; all: Part }; header: { passed: number }; matched: { jump: string; rise: number; first: number; second: number };
};
const P: Run = T.plain, N: Run = T.traded;
const t1 = (x: number) => (x < 0 ? `−${Math.abs(x).toFixed(1)}` : x.toFixed(1)), pc = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const signed = (x: number, d = 2) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(d)}%`, whole = (x: number) => x.toLocaleString("en-US");
const AGAIN = "Run again on prices as they really traded";
const at = (m: Run, v: "v2" | "v3", target: string): Model => m[v].targets.find((x) => x.target === target)!;

/** The three stock tests of the first round, by their name on the page. */
export const HYPOTHESIS_TRADED: Record<string, string> = Object.fromEntries(([["H1", "shorted"], ["H5", "gaps"], ["H6", "bigday"]] as const).map(([h, k]) => [h, `${AGAIN}: ${signed(N.v1[k].effect)} (was ${signed(P.v1[k].effect)}). It ${N.v1[k].verdict === "holds" ? "holds" : "still fails"}.`]));
/** Explosive v2 beside v1, the +25% chance. */
export const V2_TRADED = (() => { const a = at(P, "v2", "UP25_10"), b = at(N, "v2", "UP25_10"); return `${AGAIN}: v1's 20 highest rose 25% within 10 sessions ${pc(b.top1)} of the time (was ${pc(a.top1)}) and fell 25% ${pc(b.down1)} (was ${pc(a.down1)}). ${N.v2.targets.some((x) => x.verdict === "PASSED") ? "v2 clears its bars for one chance, on months judged before, so it is no new pass." : "v2 is still no better than v1."}`; })();
/** Explosive v3's +25% chance, the one that passed. */
export const V3_TRADED = (() => { const a = at(P, "v3", "UP25_10"), b = at(N, "v3", "UP25_10"); return `${AGAIN}: v3's 20 highest rose 25% within 10 sessions ${pc(b.top)} of the time (was ${pc(a.top)}; any stock ${pc(b.all)}) and fell 25% ${pc(b.down)} (was ${pc(a.down)}). Its +25% chance ${b.verdict === "PASSED" ? "still passes" : "no longer passes"}, and ${N.downside.verdict === "NO FILTER" ? "still nothing tells the coming rises from the coming falls" : "a filter now tells some rises from falls"}.`; })();
export const EXITS_TRADED = `${AGAIN}: holding the later half's picks made ${signed(N.exits.hold, 1)} on average (was ${signed(P.exits.hold, 1)}), and all stocks ${signed(N.exits.holdAll, 1)}. ${Object.values(N.exits.rules).some((x) => x.passes) ? "One selling rule clears its bar, on years judged before, so it is no new pass." : "None of the four selling rules did better than holding."}`;
/** The sharp-rise score: one of its conditions is the price itself. */
export const SCORE_TRADED = `One part of this score is the share price, and saved prices are changed by share splits that come later. Read on prices as they really traded, the top tenth rose 50% within 60 sessions ${pc(N.score.picks.up)} of the time (was ${pc(P.score.picks.up)}; all stocks ${pc(N.score.all.up)}) and fell 40% ${pc(N.score.picks.down)} (was ${pc(P.score.picks.down)}; all stocks ${pc(N.score.all.down)}).`;
export const HEADER_TRADED = `${AGAIN}, ${N.header.passed ? `${N.header.passed} of the 20 readings clear the bar, on days judged before, so it is no new pass` : "still none of the 20 readings passed"}.`;
export const MATCHED_TRADED = `${AGAIN}, the extra rise over stocks that swing as much was ${signed(N.matched.rise)} (was ${signed(P.matched.rise)}): t ${t1(N.matched.first)} in the first half and ${t1(N.matched.second)} in the second, with 2.3 needed in both. ${N.matched.jump === "NO EDGE" ? "It still does not pass." : "It clears its bar, on dates judged before, so it is no new pass."}`;

export const sharpRiseLedger = (): Out => {
  const n: number = T.differ.plain.length + T.differ.traded.length, left: number = T.calendar.plain.length + T.calendar.traded.length;
  return { registerId: T.registerId, verdict: "descriptive record", said: `${whole(T.rows.leave)} of ${whole(T.rows.before)} stock-days leave the lists and ${whole(T.rows.join)} join. Heavily shorted stocks. ${HYPOTHESIS_TRADED.H1} Gaps up on heavy volume. ${HYPOTHESIS_TRADED.H5} The biggest one-day jumps. ${HYPOTHESIS_TRADED.H6} Explosive v2. ${V2_TRADED} Explosive v3. ${V3_TRADED} The selling rules. ${EXITS_TRADED} The sharp-rise score. ${SCORE_TRADED} The figures at the top of a stock page. ${HEADER_TRADED} The squeeze score. ${MATCHED_TRADED}${n ? ` Two programs written apart reach the same answer on every test both work out, but differ on ${n} smaller figures: ${n - left} of them come from one date, which our calendar sets a day early (the market was closed on 9 January 2025); the note names each.` : " Two programs written apart agree."} Months judged before, so nothing here is a new pass.` };
};
