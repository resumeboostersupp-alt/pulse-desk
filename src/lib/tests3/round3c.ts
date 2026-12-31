// tests3-c: more past tests run again with their price lines ($1, $5, the price a model reads) on prices as they traded.
// Every figure from round3c-results.ts; the older verdicts never move here. Words for the pages and the test ledger.
import { round3cResults as T } from "./round3c-results.ts";

type Out = { registerId: string; verdict: "descriptive record"; said: string };
const pc = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(2)}%`;
const n0 = (x: number) => x.toLocaleString("en-US");
const A = T.first, B = T.second;

export type BaseRow = (typeof A.bases.traded)[number];
export const baseOf = (mode: "published" | "traded", rating: string, h: number): BaseRow | null => A.bases[mode].find((x) => x.rating === rating && x.h === h) ?? null;

/** Beside the Signal card's older share: the same count on the prices we hold now, as they traded. */
export function cardTraded(rating: string, h = 20): string | null {
  const now = baseOf("traded", rating, h);
  return now && `run again on today's longer list, at prices as they really traded: ${pc(now.hit)}, any stock ${pc(now.base)}`;
}
/** Why the two do not match: the list of stocks differs, not only the prices. */
export const LISTS_DIFFER = "The rerun reads the longer list of stocks and funds we hold today, so its shares are lower. Reading prices as they traded changed no BUY share by more than 0.1 points.";
/** The laggards: the rerun cannot stand for the older figure, and the page says why. */
export function laggardTraded(): string {
  const was = baseOf("published", "likely laggard", 120)!, now = baseOf("traded", "likely laggard", 120)!;
  return `The likely laggards can not be compared with the rerun: today's list holds many bond funds, which nearly always trail SPY. On that list it is ${pc(was.hit)} on the older prices and ${pc(now.hit)} on prices as they traded, so the prices are not what changed it.`;
}

type WlMode = (typeof A.wl)[20]["traded"];
const wl = (m: "plain" | "traded"): WlMode => A.wl[20][m] as WlMode;
/** The model rating's fold: its SELL shares and the whole model's gain, now and before. */
export function modelTraded(rating: string): string[] {
  const now = wl("traded"), was = wl("plain"), b = (now.bands as Record<string, { hit: number; base: number; n: number }>)[rating], o = (was.bands as Record<string, { hit: number }>)[rating];
  return [
    ...(b && o ? [`On prices as they really traded, ${rating} names did so ${pc(b.hit)} of the time (was ${pc(o.hit)}), any stock ${pc(b.base)}, n=${n0(b.n)}.`] : []),
    `The whole model on prices as they really traded: top tenth minus bottom tenth ${signed(now.spread)} per 20 sessions after costs (t ${now.t.toFixed(1)}), was ${signed(was.spread)}. It still did not pass.`,
  ];
}

const f20 = (m: "published" | "traded") => A.formula[m].find((x) => x.h === 20)!;
const f60 = (m: "published" | "traded") => A.formula[m].find((x) => x.h === 60)!;
/** After the formula's past gain on the Best buys page. */
export const FORMULA_TRADED = `On prices as they really traded it is ${signed(f20("traded").mean)} (t ${f20("traded").t.toFixed(1)}), from ${signed(f20("published").mean)} on the older prices. These dates were judged before, so this is no new pass.`;

/** After the big-move test's own line. */
export const MOVES_TRADED = `On prices as they really traded: the top tenth moved 25% ${pc(B.traded.big25.top10Rate)} of the time (was ${pc(B.plain.big25.top10Rate)}), any stock ${pc(B.traded.big25.rate)}. Sorting skill (AUC) ${B.traded.big25.auc.toFixed(3)}, was ${B.plain.big25.auc.toFixed(3)}. ${B.traded.verdict === "passed" ? "Every bar is still met." : "It no longer meets every bar."}`;
const say = (v: string) => (v === "helps" ? "still help" : v === "hurts" ? "now hurt" : "still show no measurable help");
export const INPUTS_TRADED = `Read again on prices as they really traded, the earnings dates ${say(B.traded.inputs.earn.verdict)} (t ${B.traded.inputs.earn.t.toFixed(1)}, was ${B.plain.inputs.earn.t.toFixed(1)}), the tight-range inputs ${say(B.traded.inputs.contraction.verdict)} (t ${B.traded.inputs.contraction.t.toFixed(1)}, was ${B.plain.inputs.contraction.t.toFixed(1)}), and the short-selling inputs ${say(B.traded.inputs.short.verdict)} (t ${B.traded.inputs.short.t.toFixed(1)}, was ${B.plain.inputs.short.t.toFixed(1)}).`;
export const CLOSES_TRADED = `On prices as they really traded, its top tenth moved 25% ${pc(B.traded.closes.top10Rate)} of the time.`;

const TARGET: Record<string, string> = { UP10_5: "+10% within 5 sessions", UP25_10: "+25% within 10", UP50_20: "+50% within 20", DOWN10_5: "−10% within 5" };
const S2 = B.traded.squeeze.targets, S1 = B.plain.squeeze.targets, split = S2.filter((t) => t.differ);
export const SQUEEZE_TRADED = `Run again on prices as they really traded, gain over v1: ${S2.filter((t) => !t.differ).map((t) => `${TARGET[t.target]} t ${t.t.toFixed(1)} (was ${S1.find((x) => x.target === t.target)!.t.toFixed(1)}), ${t.verdict}`).join("; ")}.${split.map((t) => ` For ${TARGET[t.target]} our two programs differ, so we give both. The site's own no longer passes: t ${t.t.toFixed(1)}, slope ${t.slope!.toFixed(2)} (a pass needs 0.80 to 1.25). The other still would: t ${t.second.t.toFixed(1)}, slope ${t.second.slope.toFixed(2)}. The site's fit broke in two months and gave every stock a chance of zero.`).join("")}`;

export const winRateTradedLedger = (): Out => ({
  registerId: A.registerId, verdict: "descriptive record",
  said: `The win-rate model on prices as they traded: top tenth minus bottom tenth ${signed(wl("traded").spread)} per 20 sessions after costs (${signed(wl("plain").spread)} before); it still did not pass. The Signal card's BUYs beat SPY after costs ${pc(baseOf("traded", "Signal card BUY", 20)!.hit)} of the time, any stock ${pc(baseOf("traded", "Signal card BUY", 20)!.base)}: no clear gap, as before. ${laggardTraded()} The best-buy formula, 20 sessions: ${signed(f20("traded").mean)} (${signed(f20("published").mean)} before), t ${f20("traded").t.toFixed(1)}; 60 sessions: ${signed(f60("traded").mean)}, t ${f60("traded").t.toFixed(1)}, still not clear. Days judged before, so nothing here is a new pass.`,
});
export const movesTradedLedger = (): Out => ({ registerId: B.registerId, verdict: "descriptive record", said: `${MOVES_TRADED} ${INPUTS_TRADED} ${SQUEEZE_TRADED} Months judged before, so nothing here is a new pass.` });
