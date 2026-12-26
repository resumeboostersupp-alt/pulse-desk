// e2e8 (register 2026-12-25-e2e8-gap-spell-two-missed): the store half of spell-rule.ts. The cut a sighting is judged
// against (the second-newest check row of its source), and the rule's start per source (kv, written once, at the first
// check written under the rule). Selects, plus that one kv insert.
import type { Sql } from "../db.ts";
import { GAP_RULES, type GapRule } from "../audit23/gap-eras.ts";
import { MISSED_TO_CLOSE, RULE_START_KEY, withTwoMissedRule, type RuleStarts } from "./spell-rule.ts";

const iso = (v: unknown): string | null => {
  if (v == null) return null;
  const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** The MISSED_TO_CLOSE-th newest check of the source (gap_checks, or arb_checks for "related"), ISO, or null. */
export async function closeCutOf(sql: Sql, source: "gaps" | "related"): Promise<string | null> {
  const rows = (source === "gaps"
    ? await sql.query(`select at from gap_checks order by at desc offset $1 limit 1`, [MISSED_TO_CLOSE - 1])
    : await sql.query(`select at from arb_checks where source = 'related' order by at desc offset $1 limit 1`, [MISSED_TO_CLOSE - 1])) as Array<{ at: unknown }>;
  return iso(rows[0]?.at);
}

/** Notes the rule's start for a source, once: the time of the first check written under it. Never moves it later. */
export async function markRuleStart(sql: Sql, source: "gaps" | "related"): Promise<void> {
  await sql.query(`insert into kv (key, value, at) values ($1, jsonb_build_object('at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), now()) on conflict (key) do nothing`, [RULE_START_KEY(source)]);
}

/** The rule's start per source, from kv (null before its first check). */
export async function ruleStarts(sql: Sql): Promise<RuleStarts> {
  const rows = (await sql.query(`select key, value from kv where key in ($1, $2)`, [RULE_START_KEY("gaps"), RULE_START_KEY("related")])) as Array<{ key: string; value: unknown }>;
  const at = (key: string) => {
    const v = rows.find((r) => r.key === key)?.value as { at?: unknown } | string | null | undefined;
    const raw = typeof v === "string" ? (() => { try { return (JSON.parse(v) as { at?: unknown }).at; } catch { return null; } })() : v?.at;
    const t = iso(raw);
    return t ? t.slice(0, 19) + "Z" : null;
  };
  return { gaps: at(RULE_START_KEY("gaps")), related: at(RULE_START_KEY("related")) };
}

/** audit23's rules with this one added from its kv starts (unchanged when kv cannot be read). */
export async function gapRulesNow(sql: Sql): Promise<GapRule[]> {
  const starts = await ruleStarts(sql).catch(() => ({}) as RuleStarts);
  return withTwoMissedRule(GAP_RULES, starts);
}
