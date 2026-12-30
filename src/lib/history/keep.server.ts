// Copies of stores that drop their own history (datafound stage C; migration 0089). Store reads only, no request.
// The collector step "history keep":
//   halts                    the trading halts in estimates (kind "halt"), which halts.server.ts deletes 60 days
//                            after it first saw them, copied into the table halts with their restart times;
//   short_interest_reports   each FINRA report in kv "short-interest:<date>" (short-interest.server.ts keeps the
//                            newest six) copied row by row, so a report outlives its kv key.
// And the step "filing reactions" (J1, register 2026-12-13-datafound-j1-filing-reaction): each 8-K with item 2.02 whose
// reaction session has a stored close, with that session's split-basis return and SPY's.
import { trueAcceptedSql } from "../filings/clock.ts";
import { previousSession, reactionSession } from "./digest.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

export async function copyHalts(sql: Sql): Promise<number> {
  const rows = await sql<{ n: number }>`
    with src as (
      select subject as symbol, slot as halt_at, coalesce(detail->>'code', '') as code, coalesce(detail->>'market', '') as market,
        left(coalesce(detail->>'name', ''), 200) as name,
        nullif(concat_ws('T', detail->'resumption'->>'date', detail->'resumption'->>'quoteTime'), '') as resume_quote,
        nullif(concat_ws('T', detail->'resumption'->>'date', detail->'resumption'->>'tradeTime'), '') as resume_trade,
        coalesce((detail->>'firstSeen')::timestamptz, made_at) as first_seen
      from estimates where kind = 'halt'
    ), up as (
      insert into halts (symbol, halt_at, code, market, name, resume_quote, resume_trade, first_seen)
      select * from src
      on conflict (symbol, halt_at) do update set resume_quote = excluded.resume_quote, resume_trade = excluded.resume_trade, copied_at = now()
        where (halts.resume_quote, halts.resume_trade) is distinct from (excluded.resume_quote, excluded.resume_trade)
      returning 1
    ) select count(*)::int as n from up`;
  return Number(rows[0]?.n ?? 0);
}

export async function copyShortInterest(sql: Sql): Promise<{ reports: number; rows: number }> {
  // screener4: also the other US listings' rows of the same reports (kv short-interest-wide:<date>).
  const keys = await sql<{ key: string; n: number }>`select key, (select count(*) from jsonb_object_keys(value))::int as n from kv where key ~ '^short-interest(-wide)?:\\d{4}-\\d{2}-\\d{2}$'`;
  let reports = 0;
  let rows = 0;
  for (const k of keys) {
    const date = k.key.slice(k.key.indexOf(":") + 1);
    // Counted over this key's own symbols: the date's two keys (site list, other listings) share the date's rows.
    const [have] = await sql<{ n: number }>`select count(*)::int as n from short_interest_reports where settle_date = ${date}::date and symbol in (select jsonb_object_keys(value) from kv where key = ${k.key})`;
    if (Number(have?.n ?? 0) >= k.n) continue;
    const got = await sql<{ n: number }>`
      with up as (
        insert into short_interest_reports (settle_date, symbol, short_shares, previous_shares, avg_daily_volume, days_to_cover, first_seen)
        select ${date}::date, e.key, (e.value->>0)::float8, (e.value->>1)::float8, (e.value->>2)::float8, (e.value->>3)::float8,
          case when (e.value->>4) ~ '^\\d+$' then to_timestamp((e.value->>4)::bigint) end
        from kv, jsonb_each(kv.value) e where kv.key = ${k.key} and jsonb_typeof(e.value) = 'array'
        on conflict (settle_date, symbol) do nothing returning 1
      ) select count(*)::int as n from up`;
    reports++;
    rows += Number(got[0]?.n ?? 0);
  }
  return { reports, rows };
}

export async function runHistoryKeep(sql: Sql): Promise<string> {
  const halts = await copyHalts(sql).catch((e) => `not copied (${String(e instanceof Error ? e.message : e).slice(0, 60)})`);
  const si = await copyShortInterest(sql).catch((e) => `not copied (${String(e instanceof Error ? e.message : e).slice(0, 60)})`);
  return `history keep: halts ${typeof halts === "number" ? `${halts} new or updated` : halts}; short interest ${typeof si === "string" ? si : `${si.rows} rows from ${si.reports} reports`}`;
}

/** The collector step "filing reactions": at most `max` results filings a run. */
export async function runFilingReactions(sql: Sql, until: number, max = 400): Promise<string> {
  const [newest] = await sql<{ d: unknown }>`select max(day) as d from closes_daily`;
  if (newest?.d == null) return "filing reactions wait: closes_daily is empty";
  const lastDay = dayOf(newest.d);
  // earn3: a row written from here on carries clock 2 (its session worked out from the SEC's time read right). The rows of
  // clock 1 stay as J1 was registered to read them, and J1 reads those alone (studies.server.ts).
  const at$ = trueAcceptedSql("f");
  const todo = await sql.query<{ accession: string; cik: string; accepted_at: unknown }>(`
    select f.accession, f.cik, ${at$} as accepted_at from sec_filings f
    where f.form in ('8-K', '8-K/A') and f.items ~ '(^|,)\\s*2\\.02' and f.accepted_at is not null
      and not exists (select 1 from filing_reactions r where r.accession = f.accession)
      and ${at$} < $1::date
    order by f.accepted_at limit $2`, [lastDay, max]);
  if (!todo.length) return "filing reactions: none due";
  let done = 0;
  let noSymbol = 0;
  let noClose = 0;
  const closeAt = async (symbol: string, day: string): Promise<number | null> => {
    const [r] = await sql<{ c: number }>`select close * adj_factor as c from closes_daily where symbol = ${symbol} and day = ${day}::date`;
    return r ? Number(r.c) : null;
  };
  for (const f of todo) {
    if (until - Date.now() < 2_000) break;
    const at = f.accepted_at instanceof Date ? f.accepted_at.getTime() : Date.parse(String(f.accepted_at));
    const session = reactionSession(at);
    if (session > lastDay) continue;
    const before = previousSession(session);
    // The security the CIK named on the session day, spelled as the scan spells it.
    const [sym] = await sql<{ value: string }>`
      select i.value from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo'
      where s.cik = ${f.cik} and s.kind in ('s', 'a') and i.valid_from <= ${session}::date and (i.valid_to is null or i.valid_to > ${session}::date)
      order by s.security_id limit 1`;
    if (!sym) {
      noSymbol++;
      await sql`insert into filing_reactions (accession, symbol, accepted_at, session, ret, spy_ret, clock) values (${f.accession}, '', ${new Date(at).toISOString()}::timestamptz, ${session}::date, null, null, 2) on conflict do nothing`;
      continue;
    }
    const [c1, c0, s1, s0] = await Promise.all([closeAt(sym.value, session), closeAt(sym.value, before), closeAt("SPY", session), closeAt("SPY", before)]);
    const ret = c1 != null && c0 ? c1 / c0 - 1 : null;
    const spy = s1 != null && s0 ? s1 / s0 - 1 : null;
    if (ret == null) noClose++;
    await sql`insert into filing_reactions (accession, symbol, accepted_at, session, ret, spy_ret, clock) values (${f.accession}, ${sym.value}, ${new Date(at).toISOString()}::timestamptz, ${session}::date, ${ret}, ${spy}, 2) on conflict do nothing`;
    done++;
  }
  return `filing reactions: ${done} results filings joined to a session (${noClose} without both closes), ${noSymbol} with no listed security`;
}
