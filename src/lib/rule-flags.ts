// Which of the tested buy and sell rules flag one stock now (register 2026-12-02-rule-sweep). Pure. A stock is
// tested with the same functions the history run used (scripts/rule-sweep-lib.mjs), against the cuts of the last
// month the run saw. Only rules whose verdict is PASS are ever returned: a rule that failed flags nothing.
import { readings, RULES, WINDOW } from "../../scripts/rule-sweep-lib.mjs";
import { ruleSweepResults } from "./rule-sweep-results.ts";
import type { MonthBar } from "./price-target.ts";

export type RuleFlag = { id: string; side: "buy" | "sell"; label: string; gapMonthly: number; hitRate: number; survivorProne: boolean };
export type RuleFlags = { month: string; cutsMonth: string; tested: number; flags: RuleFlag[] };
type Sweep = { rules: readonly { id: string; verdict: string; gap: { whole: number | null }; hitRate: number | null }[]; live: { month: string; cuts: Record<string, Record<string, number>>; sectorR12: Record<string, number> } | null };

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
    if (on) flags.push({ id: rule.id, side: rule.side, label: rule.label, gapMonthly: p.gap.whole ?? 0, hitRate: p.hitRate ?? 0, survivorProne: SURVIVOR_PRONE.has(rule.id) });
  }
  return { month: last[last.length - 1].month, cutsMonth: sweep.live.month, tested: passed.length, flags };
}

export const RULE_CAVEATS = [
  "A flag is a tested pattern in past prices, not advice and not a forecast for this stock. The site places no trades and shows every reader the same thing.",
  "The history holds only companies that are still worth $1 billion or more today. Companies that failed are missing, which flatters every buy rule, and most of all rules that pick fallen or wild stocks.",
] as const;
