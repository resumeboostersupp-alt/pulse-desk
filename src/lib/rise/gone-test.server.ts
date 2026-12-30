// rise2-d: the server half of the twenty-name test (/api/jobs?rise=gone-test). Dry unless told to go. The answers are kept
// as facts (days, counts, name, exchange, currency, words about the end), never as prices. The cost of reading every
// gone company is worked out from the stored directory and the research list, as totals only: no ticker of that list leaves.
import type { Sql } from "../db.ts";
import { MAX_ROWS, pagination, parseEod, urls } from "../marketstack.ts";
import { namedEod, readState, type MsDeps } from "../marketstack.server.ts";
import { GONE, HISTORY_FROM, judge, MOST_REQUESTS, summary, windowOf, type Verdict } from "./gone-test.ts";

export const GONE_TEST_KEY = "rise2-gone-test";
type Kept = { requests: number; done: Record<string, Verdict>; now: Record<string, { name: string | null; lastDay: string | null }>; at: string };
const read = async (sql: Sql): Promise<Kept> => {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${GONE_TEST_KEY}`, v = typeof r?.value === "string" ? JSON.parse(r.value) : r?.value;
  return (v as Kept | undefined) ?? { requests: 0, done: {}, now: {}, at: "" };
};
const keep = (sql: Sql, k: Kept) => sql`insert into kv (key, value, at) values (${GONE_TEST_KEY}, ${JSON.stringify(k)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
const word = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x.trim().slice(0, 80) : null);
const firstRow = (j: unknown): Record<string, unknown> => ((j as { data?: Array<Record<string, unknown>> } | null)?.data?.[0] ?? {});

/** What the store already says about the twenty: the directory's names and venues, and the filings kept under the company's number. */
async function stored(sql: Sql) {
  const names = GONE.map((x) => x.symbol), ciks = GONE.flatMap((x) => (x.cik ? [x.cik] : []));
  const dir = await sql<{ symbol: string; mic: string; name: string; has_eod: boolean | null }>`select symbol, mic, name, has_eod from marketstack_tickers where symbol = any(${names}::text[]) order by symbol, mic`;
  const fil = await sql<{ cik: string; n: number; a: string; z: string }>`select cik, count(*)::int as n, min(filed)::text as a, max(filed)::text as z from sec_filings where cik = any(${ciks}::text[]) group by cik`;
  return Object.fromEntries(GONE.map((x) => {
    const d = dir.filter((r) => r.symbol === x.symbol), f = fil.find((r) => r.cik === x.cik);
    return [x.symbol, { directory: d.map((r) => ({ venue: r.mic, name: r.name, saysDailyPrices: r.has_eod, sameCompany: x.is.test(r.name) })), filings: f ? { n: Number(f.n), first: f.a, last: f.z } : null }];
  }));
}
/** Totals only. Gone stocks of the research list that traded after our history starts, and how many the directory says have daily prices. */
export async function costOfAll(sql: Sql) {
  const [r] = await sql<Record<string, number>>`
    with gone as (
      select replace(f.ticker, '-', '.') as s, greatest(f.start_day, ${HISTORY_FROM}::date) as a, f.end_day as z from tiingo_frame f where f.delisted and f.end_day >= ${HISTORY_FROM}::date
    ), g as (
      select s, a, z, greatest(1, round((z - a + 1) * 252 / 365.25))::int as days, exists (select 1 from marketstack_tickers t where t.symbol = gone.s and t.us and t.has_eod) as listed,
        exists (select 1 from marketstack_bars b where b.symbol = gone.s) as reused from gone
    )
    select count(*)::int as gone, count(distinct s)::int as tickers, count(*) filter (where listed)::int as listed, count(*) filter (where reused)::int as reused, count(*) filter (where listed and not reused)::int as askable,
      coalesce(sum(ceil(days / ${MAX_ROWS}::float8)), 0)::int as all_requests, coalesce(sum(ceil(days / ${MAX_ROWS}::float8)) filter (where listed and not reused), 0)::int as askable_requests,
      coalesce(sum(days), 0)::int as all_rows, coalesce(sum(days) filter (where listed and not reused), 0)::int as askable_rows
    from g`;
  const [b] = await sql<{ n: number; bytes: number }>`select coalesce(sum(n), 0)::float8 as n, pg_total_relation_size('marketstack_bars')::float8 as bytes from marketstack_bars`;
  const perRow = Number(b.n) > 0 ? Number(b.bytes) / Number(b.n) : null, mb = (rows: number) => (perRow == null ? null : Math.round((rows * perRow) / 1e6));
  return { ...r, bytesPerStoredRow: perRow, allMb: mb(Number(r.all_rows)), askableMb: mb(Number(r.askable_rows)), requestsAre: "one for each 1,000 sessions a company; splits and dividends would add two a company" };
}

export async function goneTest(sql: Sql, o: { go: boolean; until: number; deps?: MsDeps }) {
  const k = await read(sql), state = await readState(sql), left = GONE.filter((x) => !k.done[x.symbol]);
  const plan = { names: GONE.map(({ is: _, ...x }) => ({ ...x, asks: windowOf(x) })), most: MOST_REQUESTS, usedSoFar: k.requests, stillToAsk: left.map((x) => x.symbol), marketstackOn: state?.on ?? false };
  if (!o.go) return { dry: true, plan, stored: await stored(sql), all: await costOfAll(sql), results: Object.values(k.done), nowUnderTheTicker: k.now, summary: summary(Object.values(k.done)) };
  const today = new Date((o.deps?.now ?? Date.now)()).toISOString().slice(0, 10), before = k.requests;
  let made = 0;
  const run = await namedEod(sql, { max: MOST_REQUESTS - before, until: o.until, deps: o.deps }, async (get0) => {
    // the count is kept before each request, so a run that dies still counts against the 80
    const get = async (url: string) => { k.requests = before + ++made; await keep(sql, k); return get0(url); };
    const one = (u: string) => u.replace(`limit=${MAX_ROWS}`, "limit=1");
    for (const x of left) {
      const w = windowOf(x), got = await get(urls.eod([x.symbol], w.from, w.to, 0, "DESC"));
      if (got.stop) return;
      const rows = parseEod(got.json), page = pagination(got.json), total = page?.total ?? rows.length, head = firstRow(got.json);
      let first = rows.length ? rows.map((r) => r.day).sort()[0] : null;
      if (rows.length && total > rows.length) { const old = await get(one(urls.eod([x.symbol], w.from, w.to, total - 1, "DESC"))); if (old.stop) return; first = parseEod(old.json)[0]?.day ?? null; }
      if (x.later && rows.length) { const z = await get(one(urls.eod([x.symbol], "2025-01-02", today, 0, "DESC"))); if (z.stop) return; k.now[x.symbol] = { name: word(firstRow(z.json).name), lastDay: parseEod(z.json)[0]?.day ?? null }; }
      k.done[x.symbol] = judge(x, { rows, total, first, name: word(head.name), exchange: word(head.exchange_code) ?? word(head.exchange), currency: word(head.price_currency), status: got.status });
      await keep(sql, k);
    }
  });
  k.requests = before + run.requests;
  k.at = new Date().toISOString();
  await keep(sql, k);
  return { dry: false, note: run.note, requests: run.requests, countedAs: run.units, usedInAll: k.requests, stillToAsk: GONE.filter((x) => !k.done[x.symbol]).map((x) => x.symbol), stored: await stored(sql), results: Object.values(k.done), nowUnderTheTicker: k.now, summary: summary(Object.values(k.done)) };
}
