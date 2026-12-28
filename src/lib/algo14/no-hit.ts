// algo14: the two records whose own entries say that, while the test is open, their reading is "not tested yet" and
// "never a hit rate". Read by the Best buys rule lines and by the rating report card. Pure.
export const NO_HIT_WHILE_OPEN: ReadonlySet<string> = new Set(["2026-12-14-signals1-indicator-rule-forward", "2026-12-20-screener2-wide-indicator-forward"]);

/** True while this record may show no hit rate: its entry says never, and no verdict is written. */
export const hitHidden = (registerId: string, verdict: string | null | undefined): boolean => NO_HIT_WHILE_OPEN.has(registerId) && (verdict == null || verdict === "running");
export const NO_HIT_WORDS = "not tested yet, so no hit rate is shown until it is judged";
