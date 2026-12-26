// sig15 (register 2026-12-26-sig15-blank-check-corpus): the near-$10 corpus read, store reads only (no outside host,
// nothing written). Reached through the secret-guarded /api/collect (?only=audit1&family=sig12&step=corpus[&keep=N]), run
// by a person inside the database window. Rows: the newest session's Screener rows of kind stock or ADR closing from
// $9.50 to $12.50; labels from the SEC data the site already keeps (corpus.ts); siblings from the listed directory.
import type { Sql } from "../db.ts";
import { TRUST_HIGH, TRUST_LOW } from "../sig12/hand.ts";
import { halfOf, judge, labelOf, siblingIndex, RULES, type CorpusRow, type RuleId } from "./corpus.ts";

const num = (x: unknown): number | null => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));
const asJson = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

/** The largest revenue above zero in a kept SEC figures value (its trailing twelve months and stored fiscal years), else null. */
export function keptRevenue(ttm: unknown, years: unknown): number | null {
  const vals = [num(ttm), ...(Array.isArray(asJson(years)) ? (asJson(years) as Array<{ revenue?: unknown }>).map((y) => num(y?.revenue)) : [])].filter((v): v is number => v != null && v > 0);
  return vals.length ? Math.max(...vals) : null;
}

export async function corpusRead(sql: Sql, keep = 1000, deps: { directory?: ReadonlyArray<readonly [string, string, string, string, 0 | 1]> } = {}): Promise<Record<string, unknown>> {
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screener_rows where kind in ('stock', 'adr')`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return { ok: false, error: "the Screener holds no row" };
  const raw = await sql<Record<string, unknown>>`select symbol, name, kind, close, ret20, verdict from screener_rows
    where day = ${day}::date and kind in ('stock', 'adr') and close >= ${TRUST_LOW} and close <= ${TRUST_HIGH} order by symbol`;
  const symbols = raw.map((r) => String(r.symbol));
  const sic = new Map<string, string | null>();
  const revenue = new Map<string, number | null>();
  if (symbols.length) {
    for (const r of await sql<{ key: string; sic: string | null; ok: boolean | null }>`select key, value->>'sic' as sic, (value->>'ok')::boolean as ok from kv
      where key = any(${symbols.map((s) => `sec-form4:${s}`)}::text[])`) if (r.ok) sic.set(String(r.key).slice("sec-form4:".length), r.sic ?? null);
    for (const r of await sql<{ key: string; ttm: unknown; years: unknown }>`select key, value->'data'->'ttm'->>'revenue' as ttm, value->'data'->'years' as years from kv
      where key = any(${symbols.map((s) => `sec-fundamentals:${s}`)}::text[])`) revenue.set(String(r.key).slice("sec-fundamentals:".length), keptRevenue(r.ttm, r.years));
  }
  const [{ listedDirectory }, { pageSymbol }] = await Promise.all([import("../listed-directory-data.ts"), import("../listed-directory.ts")]);
  const directory = deps.directory ?? listedDirectory.rows;
  const sibs = siblingIndex(directory, pageSymbol);
  const rows: CorpusRow[] = raw.map((r) => {
    const s = String(r.symbol);
    return { symbol: s, name: String(r.name ?? ""), kind: String(r.kind ?? ""), close: num(r.close), ret20: num(r.ret20), verdict: num(r.verdict), siblings: sibs.has(s) ? sibs.get(s)! : null, sic: sic.get(s) ?? null, revenue: revenue.get(s) ?? null };
  });
  const j = judge(rows);
  const ids = Object.keys(RULES) as RuleId[];
  return {
    at: new Date().toISOString(),
    day,
    band: [TRUST_LOW, TRUST_HIGH],
    reads: { sicKept: sic.size, sic6770: [...sic.values()].filter((v) => v === "6770").length, figuresKept: revenue.size, inDirectory: rows.filter((r) => r.siblings != null).length },
    ...j,
    // The corpus itself, so a later round can re-read it as of this session: [symbol, name, close, ret20, verdict,
    // siblings, sic, revenue, label, label source, half, the rules that mark it].
    columns: ["symbol", "name", "close", "ret20", "verdict", "siblings", "sic", "revenue", "label", "source", "half", "marked"],
    rows: rows.slice(0, keep).map((r) => {
      const l = labelOf(r);
      return [r.symbol, r.name, r.close, r.ret20, r.verdict, r.siblings, r.sic, r.revenue, l?.label ?? null, l?.source ?? null, halfOf(r.symbol), ids.filter((id) => RULES[id](r)).join(" ")];
    }),
    more: Math.max(0, rows.length - keep),
  };
}
