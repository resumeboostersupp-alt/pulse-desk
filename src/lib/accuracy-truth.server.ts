// GET /api/jobs?accuracy=truth (dataaudit4): the accuracy check's second sources, gathered on the deployed server from
// what the site already holds. The rules are in accuracy-truth.ts. Asks no outside host of its own: the board comes
// from wideBoard (the same cached read every page uses), the rest from the database (marketstack_eod, kv). One
// indexed query for the stored closes, two kv reads.
import type { Sql } from "./db.ts";
import { auditTruth, eodSymbolOf, eodTruth, marketstackTruth, vacuousTruth, type DayEvents, type TruthQuote, type TruthResult } from "./accuracy-truth.ts";

export async function runTruth(sql: Sql, now: number = Date.now()): Promise<TruthResult> {
  const notes: string[] = [];
  const byRule: Record<string, number> = {};
  const findings: TruthResult["findings"] = [];

  let quotes: TruthQuote[] = [];
  let auditFresh = false;
  try {
    const { wideBoard } = await import("./market.functions.ts");
    quotes = (await wideBoard("equity")) as TruthQuote[];
  } catch (error) {
    notes.push(`board not read: ${error instanceof Error ? error.message.slice(0, 120) : "error"}`);
  }
  const symbols = [...new Set(quotes.map(eodSymbolOf).filter((s): s is string => !!s))];
  if (symbols.length) {
    try {
      const rows = await sql<{ symbol: string; day: string; close: number; dividend: number | null; split_factor: number | null }>`
        select symbol, day::text as day, close, dividend, split_factor from marketstack_eod
        where symbol = any(${symbols}::text[]) and day >= (now() at time zone 'America/New_York')::date - 10 and close > 0`;
      const eod = new Map<string, Map<string, number>>();
      // dataaudit5 D1: each session's dividend and split, so an ex-day's adjusted reference close is compared like
      // with like. Marketstack's own row first; its event tables and the Dividends tab's Yahoo events fill a day the
      // row does not carry (or a row not stored yet).
      const events = new Map<string, Map<string, DayEvents>>();
      const put = (sym: string, day: string, e: Partial<DayEvents>) => {
        const m = events.get(sym) ?? new Map<string, DayEvents>();
        const cur = m.get(day) ?? { dividend: 0, split: 1 };
        if (e.dividend != null && e.dividend > 0 && !(cur.dividend > 0)) cur.dividend = e.dividend;
        if (e.split != null && e.split > 0 && e.split !== 1 && cur.split === 1) cur.split = e.split;
        m.set(day, cur);
        events.set(sym, m);
      };
      for (const r of rows) {
        const m = eod.get(r.symbol) ?? new Map<string, number>();
        m.set(r.day, Number(r.close));
        eod.set(r.symbol, m);
        if (Number(r.dividend) > 0 || (Number(r.split_factor) > 0 && Number(r.split_factor) !== 1)) put(r.symbol, r.day, { dividend: Number(r.dividend) || 0, split: Number(r.split_factor) || 1 });
      }
      try {
        const ev = await sql<{ symbol: string; day: string; dividend: number | null; split: number | null }>`
          select symbol, ex_day::text as day, amount as dividend, null::float8 as split from marketstack_dividends_once
            where repeat_of is null and symbol = any(${symbols}::text[]) and ex_day >= (now() at time zone 'America/New_York')::date - 10
          union all
          select symbol, day::text as day, null::float8, factor from marketstack_splits
            where symbol = any(${symbols}::text[]) and day >= (now() at time zone 'America/New_York')::date - 10`;
        for (const r of ev) put(r.symbol, r.day, { dividend: r.dividend == null ? undefined : Number(r.dividend), split: r.split == null ? undefined : Number(r.split) });
      } catch (error) {
        notes.push(`Marketstack's stored dividends and splits not read: ${error instanceof Error ? error.message.slice(0, 120) : "error"}`);
      }
      try {
        const yahooSyms = [...new Set(quotes.filter((q) => eodSymbolOf(q)).map((q) => q.symbol || q.id))];
        const dp = await sql<{ symbol: string; day: string; dividend: number | null; split: number | null }>`
          select p.symbol, e->>'day' as day, (e->>'amount')::float8 as dividend, null::float8 as split
            from dividend_profiles p, jsonb_array_elements(case when jsonb_typeof(p.events) = 'array' then p.events else '[]'::jsonb end) e
            where p.symbol = any(${yahooSyms}::text[]) and e->>'day' >= to_char(now() - interval '10 days', 'YYYY-MM-DD')
          union all
          select p.symbol, e->>'day', null::float8, (e->>'ratio')::float8
            from dividend_profiles p, jsonb_array_elements(case when jsonb_typeof(p.splits) = 'array' then p.splits else '[]'::jsonb end) e
            where p.symbol = any(${yahooSyms}::text[]) and e->>'day' >= to_char(now() - interval '10 days', 'YYYY-MM-DD')`;
        for (const r of dp) put(r.symbol.replace("-", "."), String(r.day).slice(0, 10), { dividend: r.dividend == null ? undefined : Number(r.dividend), split: r.split == null ? undefined : Number(r.split) });
      } catch (error) {
        notes.push(`the Dividends tab's stored events not read: ${error instanceof Error ? error.message.slice(0, 120) : "error"}`);
      }
      // The usual dividend (the newest stored payment) for a gap no stored event explains.
      const usual = new Map<string, number>();
      try {
        const yahooSyms = [...new Set(quotes.filter((q) => eodSymbolOf(q)).map((q) => q.symbol || q.id))];
        const last = await sql<{ symbol: string; amount: number | null }>`
          select p.symbol, (p.events -> -1 ->> 'amount')::float8 as amount from dividend_profiles p
          where p.symbol = any(${yahooSyms}::text[]) and jsonb_typeof(p.events) = 'array' and jsonb_array_length(p.events) > 0`;
        for (const r of last) if (Number(r.amount) > 0) usual.set(r.symbol.replace("-", "."), Number(r.amount));
      } catch {
        // no usual dividends: an unexplained gap is judged as before
      }
      const evDays = [...events.values()].reduce((s, m) => s + m.size, 0);
      notes.push(`${quotes.length} board stocks and funds; ${eod.size} with stored Marketstack closes in the last 10 days; ${evDays} ex-dividend or split days among them`);
      findings.push(...eodTruth(quotes, eod, now, byRule, events, usual));
    } catch (error) {
      notes.push(`stored closes not read: ${error instanceof Error ? error.message.slice(0, 120) : "error"}`);
    }
  }

  try {
    const [pa] = await sql<{ value: unknown }>`select value from kv where key = 'price-audit'`;
    const a = auditTruth((pa?.value ?? null) as never, now, byRule);
    auditFresh = a.note !== "stale" && a.note !== "the daily price audit is not stored";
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

  findings.push(...vacuousTruth(byRule, quotes.filter((q) => eodSymbolOf(q)).length, auditFresh));
  const checked = Object.values(byRule).reduce((s, x) => s + x, 0);
  return { at: new Date(now).toISOString(), checked, byRule, findings: findings.slice(0, 500), notes };
}
