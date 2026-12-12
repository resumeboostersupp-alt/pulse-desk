/**
 * The Swing tab's reference lines in full: what the stop and target lines are in dollars and as a share of the price,
 * and what the registered trade would keep at each line once its 0.5% round trip is paid (model audit, 2026-12-12).
 *
 * Why this exists: the ranking drawer showed MKTX with a stop 0.4% under and a target 0.6% over a $165.87 close. The
 * arithmetic was right (ATR(14, Wilder) really was $0.33: after a 29% one-session jump on 2026-07-30 the stock has
 * traded in a range of 20 to 30 cents a day, the pattern of an agreed cash takeover), but the page gave no ATR, said "Reward to risk 1.5 to 1" with no costs, and so read as a broken figure.
 * Nothing here changes a tested computation: the ATR, the 2 / 3 multiples and the 0.5% cost are the registered ones
 * (swing-rules.ts RULES; register 2026-12-08-sw2-*), read, never re-derived.
 */
import { RULES } from "./swing-rules.ts";

export type Lines = {
  close: number;
  /** ATR(14) in dollars a share, as the registered trade uses it. */
  atr: number;
  /** ATR as a share of the close. */
  atrPct: number;
  stop: number;
  target: number;
  /** The lines' distances from the close, as positive shares of it. */
  stopPct: number;
  targetPct: number;
  /** Target distance over stop distance, before costs (3 / 2 by the registered rule). */
  rr: number;
  /** The registered round trip. */
  cost: number;
  /** What a trade ending exactly on each line keeps after the round trip (the stop's is negative). */
  netAtTarget: number;
  netAtStop: number;
  /** netAtTarget / |netAtStop|; at or under 0 when the round trip eats the whole target. */
  rrNet: number;
  /** True when, after costs, the target line pays less than the stop line loses. */
  narrow: boolean;
};

/**
 * ATR as a share of price under which the after-cost reward is smaller than the after-cost risk:
 * targetAtr x a - cost < stopAtr x a + cost  <=>  a < 2 x cost / (targetAtr - stopAtr) = 1% with the registered 3, 2
 * and 0.5%. Derived from the registered rule, not tuned.
 */
export const NARROW_ATR_PCT = (2 * RULES.cost) / (RULES.targetAtr - RULES.stopAtr);

/** The lines for a close and an ATR in dollars; null when either is not a positive number. */
export function referenceLines(close: number, atr: number): Lines | null {
  if (!Number.isFinite(close) || !Number.isFinite(atr) || !(close > 0) || !(atr > 0)) return null;
  const stopPct = (RULES.stopAtr * atr) / close;
  const targetPct = (RULES.targetAtr * atr) / close;
  const netAtTarget = targetPct - RULES.cost;
  const netAtStop = -stopPct - RULES.cost;
  return {
    close,
    atr,
    atrPct: atr / close,
    stop: close - RULES.stopAtr * atr,
    target: close + RULES.targetAtr * atr,
    stopPct,
    targetPct,
    rr: RULES.targetAtr / RULES.stopAtr,
    cost: RULES.cost,
    netAtTarget,
    netAtStop,
    rrNet: netAtTarget / -netAtStop,
    narrow: atr / close < NARROW_ATR_PCT,
  };
}

/** A row's lines from the ATR it was written with (the row's own stop and target are the same numbers). */
export const linesOf = (row: { close: number; atr: number }): Lines | null => referenceLines(row.close, row.atr);

/** How many rows trade in a range this narrow. */
export const narrowCount = (rows: ReadonlyArray<{ close: number; atr: number }>): number => rows.filter((r) => linesOf(r)?.narrow).length;

const p = (x: number, d: number) => `${(Math.abs(x) * 100).toFixed(d)}%`;
const sp = (x: number, d: number) => `${x < 0 ? "−" : "+"}${p(x, d)}`;
const usd = (x: number) => `$${x.toFixed(x < 1 ? 3 : 2)}`;

/** "1.5 to 1 before costs; 1.3 to 1 after the 0.5% round trip". */
export function rewardToRiskWords(l: Lines): string {
  const net = l.rrNet <= 0 ? "nothing left" : l.rrNet < 0.05 ? "under 0.1 to 1" : `${l.rrNet.toFixed(1)} to 1`;
  return `${l.rr.toFixed(1)} to 1 before costs; ${net} after the ${p(l.cost, 1)} round trip`;
}

/** "ATR $0.33 a share (0.20% of the price)". */
export const atrWords = (l: Lines): string => `${usd(l.atr)} a share (${p(l.atrPct, 2)} of the price)`;

/**
 * The plain-words caution for a narrow-range row; null for an ordinary one. `quietCounted` says the model listed
 * "a quiet stock" among this row's reasons, so the sentence about the ranking is only shown when it is true.
 */
export function narrowNote(l: Lines, quietCounted = false): string | null {
  if (!l.narrow) return null;
  return (
    `This stock is trading in a very narrow range: its average daily range (ATR) is ${atrWords(l).replace(" a share", "")}, so the stop line is only ${p(l.stopPct, 1)} under the close and the target line ${p(l.targetPct, 1)} over it. ` +
    `The tested trade pays a ${p(l.cost, 1)} round trip: ending on the target line would keep about ${sp(l.netAtTarget, 2)}, ending on the stop line about ${sp(l.netAtStop, 2)}. ` +
    "A stock that moves this little is often under an agreed takeover at a fixed price, or its bars are stale. " +
    (quietCounted ? "The ranking counts \"a quiet stock\" in a stock's favour, which is how one like this reaches the top. " : "") +
    "The chance, expected return and swing shown for it were fitted on ordinary stocks and should not be read as a forecast for this one."
  );
}

/** The one line above the table when any listed row is narrow; null when none is. */
export function narrowSummary(rows: ReadonlyArray<{ s: string; close: number; atr: number }>, of: string): string | null {
  const hit = rows.filter((r) => linesOf(r)?.narrow);
  if (!hit.length) return null;
  const names = hit.slice(0, 8).map((r) => r.s).join(", ");
  return (
    `${hit.length} of ${of} ${hit.length === 1 ? "trades" : "trade"} in a very narrow range (ATR under ${p(NARROW_ATR_PCT, 0)} of the price): ${names}${hit.length > 8 ? " and others" : ""}. ` +
    `For these the target line is so close that, after the ${p(RULES.cost, 1)} round trip the test charges, reaching it pays less than reaching the stop line loses. They are marked "narrow range"; such stocks are often takeover targets held near a deal price.`
  );
}
