// rise2-d: the server half of the twenty-name test (/api/jobs?rise=gone-test). Dry unless told to go. The answers are kept
// as facts (days, counts, name, exchange, currency, words about the end), never as prices. The cost of reading every
// gone company is counted in held.server.ts, as totals only.
import type { Sql } from "../db.ts";
import { MAX_ROWS, pagination, parseEod, urls } from "../marketstack.ts";
import { namedEod, readState, type MsDeps } from "../marketstack.server.ts";
import { GONE, judge, MOST_REQUESTS, summary, windowOf, type Verdict } from "./gone-test.ts";
import { costOfAll } from "./held.server.ts";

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
