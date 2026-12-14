// Plain words for the Screener's flagged-stock table (owner 2026-12-07: "make it easier to understand ... with the focus
// being, is the price of a stock or asset going to go down or up"). Pure; display only. Nothing here changes a flag,
// its record, a score or a sort.
//
// The honest answer to "up or down?" comes first and comes from the flags' own history (src/lib/screen-results.ts,
// written by scripts/backtest-screens.mjs): after each flag, how many times in 100 the stock was higher five sessions
// later, against any stock on any day. None of the four flags beat that base rate, so no row is called up or down.
import { screenResults } from "./screen-results.ts";
import type { ScreenFlag, ScreenLine } from "./daily-tabs.ts";

const FLAG_TO_SCREEN: Record<ScreenFlag, string> = { surge: "surge", plunge: "plunge", high63: "high", low63: "low" };

export type FlagHistory = {
  flag: ScreenFlag;
  /** Times in 100 the stock was higher `horizon` sessions after the flag. */
  upAfter: number;
  /** Times in 100 any stock was higher over the same span on any day. */
  upAny: number;
  cases: number;
  horizon: number;
  verdict: string;
};

/** The flag's tested record, or null when the results file has no row for it. */
export function flagHistory(flag: ScreenFlag): FlagHistory | null {
  const r = screenResults.rows.find((x) => x.id === FLAG_TO_SCREEN[flag]);
  if (!r) return null;
  const hits = r.first.hits + r.second.hits;
  const n = r.first.n + r.second.n;
  const baseHits = r.first.baseHits + r.second.baseHits;
  const baseN = r.first.baseN + r.second.baseN;
  if (!(n > 0) || !(baseN > 0)) return null;
  return { flag, upAfter: Math.round((hits / n) * 100), upAny: Math.round((baseHits / baseN) * 100), cases: n, horizon: screenResults.horizon, verdict: r.verdict };
}

const SESSIONS_WORD = (h: number) => (h === 5 ? "a week" : `${h} trading days`);

/** "Higher a week later 55 times in 100 — the same as any stock (55)". */
export function flagHistoryWords(h: FlagHistory): string {
  const gap = h.upAfter - h.upAny;
  const cmp = Math.abs(gap) <= 2 ? `about the same as any stock (${h.upAny})` : `${gap > 0 ? "a little more" : "a little less"} often than any stock (${h.upAny}), not enough to count`;
  return `higher ${SESSIONS_WORD(h.horizon)} later ${h.upAfter} times in 100, ${cmp}`;
}

const pct = (x: number, d = 0) => `${Math.abs(x * 100).toFixed(d)}%`;

/** What happened to the stock, in one sentence ("Jumped 6.1% today, 3.2 times its usual daily move"). */
export function whatHappened(l: Pick<ScreenLine, "flags" | "ret1" | "z">): string {
  const parts: string[] = [];
  const big = l.flags.includes("surge") || l.flags.includes("plunge");
  const z = l.z != null && Number.isFinite(l.z) ? Math.abs(l.z) : null;
  if (Number.isFinite(l.ret1)) {
    const move = `${l.ret1 >= 0 ? (big ? "Jumped" : "Rose") : big ? "Dropped" : "Fell"} ${pct(l.ret1, 1)} on the day`;
    parts.push(big && z != null ? `${move}, ${z.toFixed(1)} times its usual daily move` : move);
  }
  if (l.flags.includes("high63")) parts.push("closed at its highest price in 3 months");
  if (l.flags.includes("low63")) parts.push("closed at its lowest price in 3 months");
  if (!parts.length) return "Flagged by the scan.";
  const s = parts.join(" and ");
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}

/** The site's other signals for the row, in words, with how far to trust them (none has passed a test). */
export function signalsWords(l: Pick<ScreenLine, "driversAgree" | "driversDir">): { text: string; dir: "up" | "down" | "mixed" | null } {
  if (l.driversAgree == null || l.driversDir == null || l.driversDir === "none") return { text: "not scored", dir: null };
  if (l.driversDir === "mixed") return { text: "mixed", dir: "mixed" };
  const up = l.driversDir === "bullish";
  return { text: `${up ? "lean up" : "lean down"} (${l.driversAgree} agree)`, dir: up ? "up" : "down" };
}

/** Days to cover in words: how long short sellers would need to buy back, at normal volume. */
export function shortWords(dtc: number | null): { text: string; heavy: boolean } {
  if (dtc == null || !Number.isFinite(dtc)) return { text: "–", heavy: false };
  const heavy = dtc >= 10;
  return { text: `${dtc.toFixed(1)} day${dtc.toFixed(1) === "1.0" ? "" : "s"}${heavy ? " · many short bets" : ""}`, heavy };
}

/** The company's cash and short-term investments against the quarter before. */
export function cashWords(pile: ScreenLine["pile"], pilePct: number | null): string {
  if (!pile) return "–";
  if (pile === "flat") return "about the same";
  return `${pile === "growing" ? "up" : "down"}${pilePct != null && Number.isFinite(pilePct) ? ` ${pct(pilePct)}` : ""}`;
}

export type FlagCounts = Record<ScreenFlag, number>;

export function flagCounts(lines: ReadonlyArray<Pick<ScreenLine, "flags">>): FlagCounts {
  const c: FlagCounts = { surge: 0, plunge: 0, high63: 0, low63: 0 };
  for (const l of lines) for (const f of l.flags) c[f]++;
  return c;
}

/** The most symbols one request for company cash and short-sale figures carries (loadStockExtras caps at 300). */
export const EXTRAS_CAP = 300;

/**
 * Which symbols to ask company cash and short-sale figures for: the rows on screen (in their order) that have not been
 * asked yet, at most one request's worth. It asked for the first 300 board symbols A-Z, while the table shows the 300
 * biggest moves, so most shown rows read "–" (tabs3, 2026-12-14). Answers are kept and merged, so a new sort or filter
 * asks only for rows it newly shows. `boardSymbols` is kept for callers with nothing shown yet.
 */
export function extrasToFetch(boardSymbols: readonly string[], shown: readonly string[], have: ReadonlySet<string>): string[] {
  const from = shown.length ? shown.slice(0, EXTRAS_CAP) : boardSymbols.slice(0, EXTRAS_CAP);
  return [...new Set(from)].filter((s) => !have.has(s)).sort().slice(0, EXTRAS_CAP);
}
