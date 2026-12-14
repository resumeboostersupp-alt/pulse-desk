// GET /api/jobs?accuracy=truth (dataaudit4): the accuracy check's second sources, gathered on the deployed server from
// what the site already holds. The rules are in accuracy-truth.ts. Asks no outside host of its own: the board comes
// from wideBoard (the same cached read every page uses), the rest from the database (marketstack_eod, kv). One
// indexed query for the stored closes, two kv reads.
import type { Sql } from "./db.ts";
import { auditTruth, eodSymbolOf, eodTruth, marketstackTruth, type TruthQuote, type TruthResult } from "./accuracy-truth.ts";

export async function runTruth(sql: Sql, now: number = Date.now()): Promise<TruthResult> {
  const notes: string[] = [];
  const byRule: Record<string, number> = {};
  const findings: TruthResult["findings"] = [];

  let quotes: TruthQuote[] = [];
  try {
    const { wideBoard } = await import("./market.functions.ts");
    quotes = (await wideBoard("equity")) as TruthQuote[];
  } catch (error) {
    notes.push(`board not read: ${error instanceof Error ? error.message.slice(0, 120) : "error"}`);
  }
  const symbols = [...new Set(quotes.map(eodSymbolOf).filter((s): s is string => !!s))];
  if (symbols.length) {
    try {
      const rows = await sql<{ symbol: string; day: string; close: number }>`
        select symbol, day::text as day, close from marketstack_eod
        where symbol = any(${symbols}::text[]) and day >= (now() at time zone 'America/New_York')::date - 10 and close > 0`;
      const eod = new Map<string, Map<string, number>>();
      for (const r of rows) {
        const m = eod.get(r.symbol) ?? new Map<string, number>();
        m.set(r.day, Number(r.close));
        eod.set(r.symbol, m);
      }
      notes.push(`${quotes.length} board stocks and funds; ${eod.size} with stored Marketstack closes in the last 10 days`);
      findings.push(...eodTruth(quotes, eod, now, byRule));
    } catch (error) {
      notes.push(`stored closes not read: ${error instanceof Error ? error.message.slice(0, 120) : "error"}`);
    }
  }

  try {
    const [pa] = await sql<{ value: unknown }>`select value from kv where key = 'price-audit'`;
    const a = auditTruth((pa?.value ?? null) as never, now, byRule);
    findings.push(...a.findings);
    notes.push(a.note);
  } catch {
    notes.push("price audit not read");
  }
  try {
    const [ma] = await sql<{ value: unknown }>`select value from kv where key = 'marketstack-accuracy'`;
    findings.push(...marketstackTruth((ma?.value ?? null) as never, byRule));
  } catch {
    notes.push("Marketstack comparison not read");
  }

  const checked = Object.values(byRule).reduce((s, x) => s + x, 0);
  return { at: new Date(now).toISOString(), checked, byRule, findings: findings.slice(0, 500), notes };
}
