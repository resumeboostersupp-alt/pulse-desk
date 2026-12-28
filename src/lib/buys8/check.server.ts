// buys8: /api/jobs?mode=buys8-check. Reads only: what is kept of the listings that left, why they left, and how many of
// them each stock forward record had named. Counts, never a return. No outside host.
import type { Sql } from "../db.ts";
import { sessionAfter } from "../signals/forward.ts";
import * as K from "./stopped.ts";
import { countStopped, RECORDS, type Naming, type RecordCount } from "./records.ts";

const day10 = (v: unknown) => String(v).slice(0, 10);

export async function stoppedCheck(sql: Sql, until: number): Promise<Record<string, unknown>> {
  const events = await sql<{ event: string; kind: string | null; n: number; first: string; last: string }>`select event, detail->>'kind' as kind, count(*)::int as n, min(day)::text as first, max(day)::text as last from listing_events group by 1, 2 order by 1, 2`;
  const rows = await sql<{ symbol: string; page: string; name: string; kind: string; left_on: string; last_day: string | null; last_close: number | null; stopped_on: string | null; back_on: string | null; settled: boolean; ending: K.Ending; ending_form: string | null; ending_filed: string | null; reads: number; cik: string | null; bars: number | null }>`
    select symbol, page_symbol as page, name, kind, left_on::text as left_on, last_day::text as last_day, last_close, stopped_on::text as stopped_on, back_on::text as back_on, settled, ending, ending_form, ending_filed::text as ending_filed, filings_reads as reads, cik,
      jsonb_array_length(closes->'d') as bars from stopped_listings order by left_on, symbol`;
  const gone = rows.filter((r) => r.back_on == null), companies = gone.filter((r) => r.kind === "s" || r.kind === "a");
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  let records: RecordCount[] = [];
  const notRead: string[] = [];
  if (gone.length && latest?.day) {
    const pages = [...new Set(gone.map((r) => r.page))];
    const spelled = new Map(pages.flatMap((p) => [[p, p], [p.replace(/-/g, "."), p]] as const));
    // Tickers are A to Z, digits, dots and dashes; anything else is not put into the pattern.
    const ok = [...spelled.keys()].filter((s) => /^[A-Z0-9.-]+$/.test(s));
    const pattern = `"(${ok.map((s) => s.replace(/[.]/g, "[.]")).join("|")})"`;
    const last = gone.reduce((a, r) => (r.left_on > a ? r.left_on : a), gone[0].left_on);
    const namings: Naming[] = [];
    for (const { kind } of RECORDS) {
      if (Date.now() > until) { notRead.push(kind); continue; }
      const got = await sql<{ day: string; symbol: string }>`
        select distinct x.day, x.symbol from (
          select (e.made_at at time zone 'America/New_York')::date::text as day, m.v[1] as symbol from estimates e cross join lateral regexp_matches(e.detail::text, ${pattern}, 'g') as m(v) where e.kind = ${kind} and e.made_at < ${last}::date + 1
          union all select (e.made_at at time zone 'America/New_York')::date::text, e.subject from estimates e where e.kind = ${kind} and e.subject = any(${ok}::text[]) and e.made_at < ${last}::date + 1) x`;
      for (const g of got) namings.push({ kind, day: day10(g.day), symbol: spelled.get(g.symbol) ?? g.symbol });
    }
    records = countStopped(namings, gone.map((r) => ({ page: r.page, leftOn: r.left_on, lastDay: r.last_day })), sessionAfter, day10(latest.day));
  }
  const [twin] = await sql<{ value: unknown }>`select value from kv where key = 'buys8-strict-stopped-card'`;
  return {
    ok: true,
    note: "Counts only, no return. A record's names are read anywhere in its stored row (picks and comparison names alike).",
    events,
    kept: { listings: rows.length, back: rows.length - gone.length, withLastClose: gone.filter((r) => r.last_close != null).length, stopped: gone.filter((r) => r.stopped_on != null).length, watched: gone.filter((r) => !r.settled).length, withSecNumber: companies.filter((r) => r.cik).length, companies: companies.length, listsRead: companies.filter((r) => r.reads > 0).length },
    why: { registerId: K.ENDINGS_ID, words: K.ENDING_WORDS, ...K.mixOf(companies.map((r) => r.ending)) },
    records: records.filter((r) => r.named), notNamed: records.filter((r) => !r.named).map((r) => r.kind), notRead,
    strictTwin: twin ? (typeof twin.value === "string" ? JSON.parse(twin.value) : twin.value) : null,
    listings: gone.slice(0, 400).map((r) => ({ symbol: r.symbol, name: r.name, kind: r.kind, leftOn: r.left_on, lastDay: r.last_day, lastClose: r.last_close, stoppedOn: r.stopped_on, closes: r.bars ?? 0, why: r.ending, form: r.ending_form, filed: r.ending_filed })),
  };
}
