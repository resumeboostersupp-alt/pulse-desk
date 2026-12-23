// learn1 -> signals1: the ONE interface through which the research pipeline feeds the BUY / NOT A BUY verdict.
//
// It returns the active tested rules that fire for a stock, as FiringRule entries (the card's existing shape). A rule is
// listed only when its FORWARD record (registered before any outcome) has been judged and passed; until then it
// returns nothing, and the verdict is exactly what it was. No manual edits: when a forward record passes, its rule
// starts counting on the next read.
//
// Rules fed here today:
//   - the winners and losers model (register 2026-12-14-learn1-wl-model-forward): fires for a stock whose latest raw
//     call is BUY or STRONG BUY, once ARM BUY of that record passed.
import type { Sql } from "../db.ts";
import type { FiringRule, RuleRecord } from "./asset-signal.ts";

export const WL_RULE_ID = "learn1-wl-model";
export const WL_RULE_NAME = "Winners and losers model (BUY-side rating)";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

type Verdict = { judgedOn: string; arms: { buy: { verdict: string; names: number; sessions: number; mean: number | null } } };

/** The model's record as a RuleRecord, or null unless its forward ARM BUY passed. Pure. */
export function wlRuleRecord(v: Verdict | null, registerId: string): RuleRecord | null {
  if (!v || v.arms?.buy?.verdict !== "passed") return null;
  const b = v.arms.buy;
  return {
    registerId,
    tested: true,
    verdict: "passed",
    hit: null,
    baseHit: null,
    cases: `${b.names.toLocaleString("en-US")} rated names over ${b.sessions} sessions, live`,
    effect: b.mean != null ? `average ${(b.mean * 100).toFixed(2)}% over SPY after costs` : null,
    horizon: "20 trading days",
    judged: v.judgedOn,
  };
}

/** Every active tested rule's firings, by symbol (one read each of the verdict and the ratings). */
export async function testedRulesFiring(sql: Sql): Promise<Map<string, FiringRule[]>> {
  const out = new Map<string, FiringRule[]>();
  const [{ WL_VERDICT_KEY }, { RATINGS_KEY }, { WL_FORWARD_ID }] = await Promise.all([import("../learn/wl-grade.server.ts"), import("../learn/ratings.server.ts"), import("../learn/wl-model.ts")]);
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${[WL_VERDICT_KEY, RATINGS_KEY]}::text[])`.catch(() => []);
  const verdict = rows.find((r) => r.key === WL_VERDICT_KEY);
  const record = wlRuleRecord(verdict ? asJson<Verdict>(verdict.value) : null, WL_FORWARD_ID);
  const ratings = rows.find((r) => r.key === RATINGS_KEY);
  if (record && ratings) {
    const view = asJson<{ day?: string; rows: Record<string, [number, number, number, number | null]> }>(ratings.value);
    const day = typeof view.day === "string" ? view.day.slice(0, 10) : undefined;
    for (const [s, r] of Object.entries(view.rows ?? {})) if (r[2] > 0) out.set(s, [...(out.get(s) ?? []), { id: WL_RULE_ID, name: WL_RULE_NAME, record, ...(day ? { day } : {}) }]);
  }
  return out;
}
