// Which of the tested buy and sell rules flag one stock now (register 2026-12-02-rule-sweep). Pure. A stock is
// tested with the same functions the history run used (scripts/rule-sweep-lib.mjs), against the cuts of the last
// month the run saw. Only rules whose verdict is PASS are ever returned: a rule that failed flags nothing.
import { readings, RULES, WINDOW } from "../../scripts/rule-sweep-lib.mjs";
import { ruleSweepResults } from "./rule-sweep-results.ts";
import type { MonthBar } from "./price-target.ts";
import { signedFixed } from "./signed-text.ts";

export type RuleFlag = { id: string; side: "buy" | "sell"; label: string; gapMonthly: number; hitRate: number; survivorProne: boolean; /** The weaker half's t, stored. */ t?: number | null };
/** One price reading of the stock, in plain words, with where it sits among other stocks when the run kept cuts for it. */
export type ReadingLine = { label: string; value: string; place: string | null };
export type RuleFlags = { month: string; cutsMonth: string; tested: number; flags: RuleFlag[]; readings?: ReadingLine[] };
type Sweep = { rules: readonly { id: string; verdict: string; gap: { whole: number | null }; hitRate: number | null; t?: { min: number | null } }[]; live: { month: string; cuts: Record<string, Record<string, number>>; sectorR12: Record<string, number> } | null };

/** Note written AFTER the run, on reading its result: rules that pick fallen or wild stocks are the ones a file of
 *  today's survivors flatters most, because the ones that went on to fail are not in it. */
export const SURVIVOR_PRONE = new Set(["B5", "B6", "B12", "B13", "B14", "B17"]);

const before = (m: string) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7); };

/** The passed rules that flag this stock at its last finished month-end, or null when it lacks 37 unbroken months or nothing passed its test. */
export function ruleFlags(bars: MonthBar[], sector: string | null, sweep: Sweep = ruleSweepResults as unknown as Sweep): RuleFlags | null {
  const passed = sweep.rules.filter((r) => r.verdict === "PASS");
  if (!sweep.live || !passed.length) return null;
  const last = bars.slice(-WINDOW);
  if (last.length !== WINDOW) return null;
  for (let i = 1; i < last.length; i++) if (before(last[i].month) !== last[i - 1].month) return null;
  const rd = readings(last.map((b) => b.close));
  if (!rd) return null;
  const sec = sector && sector.trim() ? sector : "Other";
  const base = sweep.live.sectorR12[sec];
  rd.rel = typeof base === "number" ? rd.r12 - base : null;
  const flags: RuleFlag[] = [];
  for (const p of passed) {
    const rule = RULES.find((r) => r.id === p.id);
    if (!rule) continue;
    let on = false;
    try { on = rule.test(rd, sweep.live.cuts as never) === true; } catch { on = false; }
    if (on) flags.push({ id: rule.id, side: rule.side, label: rule.label, gapMonthly: p.gap.whole ?? 0, hitRate: p.hitRate ?? 0, survivorProne: SURVIVOR_PRONE.has(rule.id), t: p.t?.min ?? null });
  }
  return { month: last[last.length - 1].month, cutsMonth: sweep.live.month, tested: passed.length, flags, readings: readingLines(rd, sweep.live.cuts) };
}

const pct = (x: number) => `${signedFixed(x * 100, 1)}%`;
/** Every reading the rules use, for display. Facts about past prices: none is a flag. */
export function readingLines(rd: NonNullable<ReturnType<typeof readings>>, cuts: Record<string, Record<string, number>>): ReadingLine[] {
  const place = (k: string, v: number | null): string | null => {
    const q = cuts[k];
    if (!q || v == null) return null;
    return v >= q.p90 ? "top tenth of stocks" : v >= q.p67 ? "top third" : v <= q.p10 ? "bottom tenth of stocks" : v <= q.p33 ? "bottom third" : "middle third";
  };
  const row = (label: string, k: string, v: number | null, value: string): ReadingLine => ({ label, value, place: place(k, v) });
  return [
    row("Return, last month", "r1", rd.r1, pct(rd.r1)),
    row("Return, last 3 months", "r3", rd.r3, pct(rd.r3)),
    row("Return, last 6 months", "r6", rd.r6, pct(rd.r6)),
    row("Return, last 12 months", "r12", rd.r12, pct(rd.r12)),
    row("Return, 12 months to a month ago", "m12_1", rd.m12_1, pct(rd.m12_1)),
    row("Return, the two years before last", "lt", rd.lt, pct(rd.lt)),
    ...(rd.rel == null ? [] : [row("12-month return against its sector's average", "rel", rd.rel, pct(rd.rel))]),
    row("Against its 12-month high", "hi", rd.hi, rd.hi >= 1 ? "at the high" : `${((1 - rd.hi) * 100).toFixed(1)}% below`),
    row("Against its 12-month low", "lo", rd.lo, rd.lo <= 1 ? "at the low" : `${((rd.lo - 1) * 100).toFixed(1)}% above`),
    row("Against its 10-month average price", "ma10", rd.ma10, `${pct(rd.ma10 - 1)}`),
    row("Months up, of the last 12", "ups", rd.ups, String(rd.ups)),
    row("Typical monthly swing, last 12 months", "vol", rd.vol, `±${(rd.vol * 100).toFixed(1)}%`),
  ];
}

export const RULE_CAVEATS = [
  "A flag is a tested pattern in past prices, not advice and not a forecast for this stock. The site places no trades and shows every reader the same thing.",
  "The history holds only companies that are still worth $1 billion or more today. Companies that failed are missing, which flatters every buy rule, and most of all rules that pick fallen or wild stocks.",
] as const;
