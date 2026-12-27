// algo2 (the learning engine, round 2): why a registered challenger is silent, from the rows themselves. Pure.
//
// algo1's drift watch flagged every silent challenger the same way. On the 12-27 00:30Z scan two of its three flags
// were silences by rule: weak4's injury v1 (oursInj) on 0 of 311 Props rows while its registered successor oursInj2 spoke
// on 300 (models5: v1's league-wide week test drops every report from a week's first game to the next report), and
// bp5's oursNbm on 0 of 42 Weather rows, each saying "off until the dry read and mode=bp5-nbm-on". A flag that is
// always there teaches the reader to skip flags. Now a silence is "info" when its registered successor (SUCCESSORS)
// speaks on at least explainedShare of the silent rows, or its own stated reason (WHY_KEYS) on that share says it is
// switched off on purpose; any other silence stays a flag and carries the commonest stated reason. Nothing is paused
// and no value is compared with an outcome: only whether fields hold a number, and the reason text.
//
// IMPORTS: relative ".ts" paths only, so the node test runs this file.
import { algo2Params as P, SUCCESSORS, WHY_KEYS } from "./params.ts";

export type SilentRow = { speaks: Record<string, boolean>; whys?: Record<string, string | null> };
export type Explained = { level: "info" | "flag"; reason: string | null; share: number };

/** A stated reason that means the version is switched off on purpose (an owner or integrator step) or silent by its registered design (bp10), not broken. */
export const BY_DESIGN_WHY = /\b(off until|switched off|is off|by design)\b/i;

/**
 * Whether `field`'s silence on `rows` (each a row where it is silent) is explained. "info" when its registered successor
 * speaks on explainedShare of them, or when its own stated reason on that share says it is switched off on purpose;
 * otherwise a flag, with the commonest stated reason (if any) so the flag says where to look.
 */
export function explainSilence(field: string, rows: SilentRow[]): Explained {
  if (!rows.length) return { level: "flag", reason: null, share: 0 };
  const whyKey = WHY_KEYS[field];
  const succ = SUCCESSORS.find((s) => s.field === field);
  const reasons = new Map<string, number>();
  let bySucc = 0;
  for (const r of rows) {
    const why = whyKey ? r.whys?.[whyKey] ?? null : null;
    if (why) reasons.set(why, (reasons.get(why) ?? 0) + 1);
    if (succ && r.speaks[succ.successor] === true) bySucc += 1;
  }
  const top = [...reasons.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  const n = rows.length;
  const succShare = bySucc / n;
  const designShare = top && BY_DESIGN_WHY.test(top[0]) ? top[1] / n : 0;
  const parts: string[] = [];
  if (top) parts.push(`its rows say why: ${top[0]} (${top[1]} of ${n})`);
  if (succ && bySucc) parts.push(`its registered successor ${succ.successor} (${succ.registerId}) speaks on ${bySucc} of the ${n}`);
  const share = Math.max(succShare, designShare);
  return { level: share >= P.explainedShare ? "info" : "flag", reason: parts.length ? parts.join("; ") : null, share: Math.round(share * 1000) / 1000 };
}
