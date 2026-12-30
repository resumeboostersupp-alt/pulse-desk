// rise1: the checked reader over the store, a page at a time, for the project's own studies (/api/jobs?rise=status|bars,
// CRON_SECRET, database window). Store reads only: no request to Marketstack or anyone else, nothing written. The rows
// are the provider's: they go to the study's own machine and are never put in the repository or an artifact.
//
// Paged by symbol, not by part number: the history download adds listings every day, which moves numbered parts under a
// reader that stops and goes on; "the next listings after X" cannot skip or repeat one.
import { gunzipSync, gzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { foreignListing } from "../catalysts5/export.server.ts";
import type { Pack } from "../marketstack.ts";
import { checkedBars, READER_VERSION, type Field, type Input } from "./bars.ts";

/** Days a page carries: about 60 listings with their whole history, well under the platform's answer limit. */
export const PAGE_DAYS = 200_000;
const PAGE_LISTINGS = 400;
const ALL: readonly Field[] = ["open", "high", "low", "volume"];
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
const r6 = (x: number | null) => (x == null ? null : Number(x.toPrecision(7)));

type EodRow = { symbol: string; day: string; open: number | null; high: number | null; low: number | null; close: number; volume: number | null; split_factor: number | null };

/** A pack with the daily rows stored after its last day. */
export function joined(p: Pack, rows: readonly EodRow[]): Input {
  const out = { d: [...p.d], o: [...p.o], h: [...p.h], l: [...p.l], c: [...p.c], vol: [...p.vol], sf: [...p.sf] };
  let last = out.d.at(-1) ?? "";
  for (const r of rows.slice().sort((a, b) => (a.day < b.day ? -1 : 1))) {
    const day = String(r.day).slice(0, 10);
    if (day <= last || !(Number(r.close) > 0)) continue;
    const n = (x: number | null) => (x == null ? null : Number(x));
    out.d.push(day); out.o.push(n(r.open)); out.h.push(n(r.high)); out.l.push(n(r.low)); out.c.push(Number(r.close)); out.vol.push(n(r.volume)); out.sf.push(Number(r.split_factor) || 1);
    last = day;
  }
  return out;
}

/** The next listings after `after` (US only), with every field, checked or not: the check itself reads this. `raw`: the rows as stored too. */
export async function barsPage(sql: Sql, after: string, opts: { symbols?: readonly string[]; raw?: boolean } = {}): Promise<Buffer> {
  const list = opts.symbols
    ? await sql<{ symbol: string; n: number }>`select symbol, n from marketstack_bars where symbol = any(${[...opts.symbols].slice(0, 40)}::text[]) order by symbol collate "C"`
    : await sql<{ symbol: string; n: number }>`select symbol, n from marketstack_bars where symbol collate "C" > ${after} and n > 0 order by symbol collate "C" limit ${PAGE_LISTINGS}`;
  const take: string[] = [];
  let days = 0;
  for (const r of list) {
    if (take.length && days + Number(r.n) > PAGE_DAYS) break;
    take.push(r.symbol);
    days += Number(r.n);
  }
  const next = opts.symbols ? null : take.length < list.length || list.length === PAGE_LISTINGS ? take.at(-1) ?? null : null;
  const us = take.filter((s) => !foreignListing(s));
  const symbols: unknown[] = [];
  if (us.length) {
    const [packs, kinds] = await Promise.all([
      sql<{ symbol: string; body: unknown; last: string }>`select symbol, body, last_day::text as last from marketstack_bars where symbol = any(${us}::text[]) order by symbol collate "C"`,
      sql<{ symbol: string; kind: string; etf: boolean; scope: string }>`select symbol, kind, etf, scope from marketstack_queue where symbol = any(${us}::text[])`,
    ]);
    const from = packs.map((p) => p.last).sort()[0];
    const eod = await sql<EodRow>`select symbol, day::text as day, open, high, low, close, volume, split_factor from marketstack_eod where symbol = any(${us}::text[]) and day > ${from}::date`;
    const by = new Map<string, EodRow[]>();
    for (const r of eod) by.set(r.symbol, [...(by.get(r.symbol) ?? []), r]);
    const kind = new Map(kinds.map((k) => [k.symbol, k]));
    for (const r of packs) {
      const input = joined(JSON.parse(gunzipSync(Buffer.from(r.body as Uint8Array)).toString("utf8")) as Pack, by.get(r.symbol) ?? []);
      const b = checkedBars(r.symbol, input, ALL), k = kind.get(r.symbol);
      symbols.push({
        s: r.symbol, k: k ? (k.etf ? "etf" : k.kind) : null, stored: input.d.length,
        d: b.d.map(dayNo), o: b.o.map(r6), h: b.h.map(r6), l: b.l.map(r6), c: b.c, v: b.vol.map(r6), t: b.traded,
        refused: b.refused, doubts: b.doubts, dropped: b.dropped, ...(opts.raw ? { raw: input } : {}),
      });
    }
  }
  return gzipSync(Buffer.from(JSON.stringify({ reader: READER_VERSION, after, next, foreignLeftOut: take.length - us.length, symbols }), "utf8"));
}

/** What the store holds, counted in the database: listings and days by first year, and the work list's state. */
export async function barsStatus(sql: Sql) {
  const [packs, queue, stopped] = await Promise.all([
    sql<{ first_year: number; last_month: string; n: number; days: number; bytes: number }>`select extract(year from first_day)::int as first_year, to_char(last_day, 'YYYY-MM') as last_month, count(*)::int as n, sum(n)::bigint::float8 as days, sum(length(body))::bigint::float8 as bytes from marketstack_bars group by 1, 2 order by 1, 2`,
    sql<{ scope: string; kind: string; etf: boolean; hist_status: string; n: number }>`select scope, kind, etf, hist_status, count(*)::int as n from marketstack_queue group by 1, 2, 3, 4 order by 5 desc`,
    sql<{ ending: string; n: number; with_closes: number; in_history: number }>`select s.ending, count(*)::int as n, count(*) filter (where s.closes is not null)::int as with_closes, count(*) filter (where exists (select 1 from marketstack_bars b where b.symbol in (s.symbol, s.page_symbol)))::int as in_history from stopped_listings s group by 1 order by 2 desc`,
  ]);
  return { reader: READER_VERSION, packs, queue, stopped };
}
