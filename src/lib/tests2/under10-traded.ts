// tests2 (registers 2026-12-29-tests2-under-ten-band-on-traded-prices and -under-ten-same-close-on-traded-prices): the
// Under $10 history figures every page shows. The registered tests chose the $1 to $10 group on prices later splits had
// changed; these are the same scripts with the group chosen on the prices of the day. The figures are the rerun's, the
// VERDICTS are the registered tests' own and never move here. The registered files stay as they were, for the Tests list.
import { cheapStocksResults, type CheapStocksResults } from "../cheap-stocks-results.ts";
import { m6NextOpenResults } from "../m6-next-open-results.ts";
import { m7VolMatchedResults } from "../m7-vol-matched-results.ts";
import { under10TradedResults as T } from "./under10-traded-results.ts";

type M6 = typeof m6NextOpenResults;
type M7 = typeof m7VolMatchedResults;
const byId = <A extends { id: string }>(arms: readonly A[], id: string): A => arms.find((a) => a.id === id)!;

const close = T.sameClose as unknown as CheapStocksResults;
export const under10History: CheapStocksResults = {
  ...close, registerId: cheapStocksResults.registerId, source: `${close.source}; the $1 to $10 group chosen on prices as they traded`,
  arms: close.arms.map((a) => ({ ...a, verdict: byId(cheapStocksResults.arms, a.id).verdict })),
};
const open = T.nextOpen as unknown as M6;
const registered = <A extends { id: string; verdict: string }>(arms: readonly A[], reg: ReadonlyArray<{ id: string; verdict: string }>): A[] => arms.map((a) => ({ ...a, verdict: byId(reg, a.id).verdict }));
export const under10NextOpen: M6 = { ...open, registerId: m6NextOpenResults.registerId, oneX: { ...open.oneX, arms: registered(open.oneX.arms, m6NextOpenResults.oneX.arms) }, twoX: { ...open.twoX, arms: registered(open.twoX.arms, m6NextOpenResults.twoX.arms) } };
const matched = T.volMatched as unknown as M7;
export const under10VolMatched: M7 = {
  ...matched, registerId: m7VolMatchedResults.registerId,
  arms: matched.arms.map((a) => { const reg = byId(m7VolMatchedResults.arms, a.id); return { ...a, jumpVerdict: reg.jumpVerdict, returnVerdict: reg.returnVerdict }; }),
};

const p = (x: number | null) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
const lead = (a: { whole: { excess: number | null } }) => (a.whole.excess == null ? "–" : (a.whole.excess * 100).toFixed(1));
/** One plain line under a list's figures: what the page used to say, and why it changed. */
export function earlierLine(id: "A" | "B"): string {
  const s = byId(cheapStocksResults.arms, id), n = byId(m6NextOpenResults.oneX.arms, id);
  return `These figures use prices as they really traded. Before 2026-12-29 this page said an average gain of ${p(n.summary.flagged.avg)}, against ${p(m6NextOpenResults.oneX.base.whole.avg)} for any cheap stock, when bought at the next open (${p(s.summary.flagged.avg)} against ${p(cheapStocksResults.base.whole.avg)} at the close before). Those prices had been changed by later share splits and merges.`;
}
/** The same for a page that shows both lists. */
export const EARLIER_BOTH = `Averages use prices as they really traded. Before 2026-12-29 this page said ${p(byId(m6NextOpenResults.oneX.arms, "A").whole.avg)} for list A, ${p(byId(m6NextOpenResults.oneX.arms, "B").whole.avg)} for list B and ${p(m6NextOpenResults.oneX.base.whole.avg)} for any cheap stock. Those prices had been changed by later share splits and merges.`;
/** What the Tests list adds to the registered results. */
export const TRADED_NOTE = `Run again on prices as they really traded (${T.band.registerId}): from the next open after costs, list A averages ${p(byId(under10NextOpen.oneX.arms, "A").whole.avg)}, list B ${p(byId(under10NextOpen.oneX.arms, "B").whole.avg)} and any cheap stock ${p(under10NextOpen.oneX.base.whole.avg)}, and the leads on 30% rises are ${lead(byId(under10NextOpen.oneX.arms, "A"))} and ${lead(byId(under10NextOpen.oneX.arms, "B"))} points. The verdict stands.`;
/** In place of the old caveat that the test could not undo later splits. */
export const TRADED_CAVEAT = `The $1 to $10 group is chosen on prices as they traded. To get them, we undo later splits in the saved prices. ${T.band.notInExport.toLocaleString("en-US")} of ${T.band.stocks.toLocaleString("en-US")} stocks have no split dates on file, so they keep the saved price.`;
