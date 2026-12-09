// What the store holds about splits over a swing record's days (rule and reasons: swing-grade.ts). Store only.
import type { Sql } from "./db.ts";
import type { SplitFacts } from "./swing-grade.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

/**
 * Per symbol: the recorded splits (price_adjustments), the stored basis factors (closes_daily.adj_factor) and the
 * jumps the "price adjustments" step found to be real moves (kv price-adjust:state), for days in [from, to].
 * A failed read throws: a grader that could not look must not grade as if there were no split.
 */
export async function splitFactsFor(sql: Sql, symbols: readonly string[], from: string, to: string): Promise<Map<string, SplitFacts>> {
  const out = new Map<string, { effective: string[]; factor: Map<string, number>; realMove: Set<string> }>();
  const at = (s: string) => {
    let f = out.get(s);
    if (!f) out.set(s, (f = { effective: [], factor: new Map(), realMove: new Set() }));
    return f;
  };
  if (!symbols.length) return out;
  const syms = [...symbols];
  const adj = await sql<{ symbol: string; effective: string }>`select symbol, effective::text as effective from price_adjustments where symbol = any(${syms}::text[]) and effective > ${from}::date and effective <= ${to}::date`;
  for (const r of adj) at(r.symbol).effective.push(String(r.effective).slice(0, 10));
  const fac = await sql<{ symbol: string; day: string; f: number }>`select symbol, day::text as day, adj_factor as f from closes_daily where symbol = any(${syms}::text[]) and day >= ${from}::date and day <= ${to}::date`;
  for (const r of fac) at(r.symbol).factor.set(String(r.day).slice(0, 10), Number(r.f));
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = 'price-adjust:state'`;
  const checked = kept ? asJson<{ checked?: Record<string, string> } | null>(kept.value)?.checked ?? {} : {};
  const wanted = new Set(syms);
  for (const [k, v] of Object.entries(checked)) {
    const [s, day] = k.split("|");
    if (v === "no split" && wanted.has(s) && day) at(s).realMove.add(day);
  }
  return out;
}
