// algo21 item 1: the judge of the Bitcoin 15-minute chance against Kalshi's own quote, on the one looks route. Until 500
// pairs have the exchange's result it counts them: whether there is a result, never which. Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { keptLook, type Counts } from "../algo7/looks.server.ts";
import { num, obj, once } from "../algo11/eight.server.ts";
import type { OnceEntry } from "../algo11/once.server.ts";
import { algo11Params } from "../algo11/params.ts";
import type { Kx } from "../bp4/btc-quote.ts";
import { quoteAlso, quoteCell, quoteLine, quotePairs, quoteTest as Q, type QuoteLine, type QuoteLook, type QuoteRow } from "./btc-quote.ts";
import { judgesOn } from "./switch.server.ts";

const END = `${Q.endsOn}T00:00:00Z`;
async function quoteRows(sql: Sql): Promise<QuoteRow[]> {
  const rows = await sql<{ slot: string; made: string; p: unknown; kx: unknown }>`
    select slot, made_at as made, detail->'pAbove' as p, detail->'kx' as kx from estimates where kind = 'btc15' and detail->>'kxV' = ${Q.version} and due_at < ${END}::timestamptz order by due_at, made_at`;
  return rows.map((r) => ({ slot: new Date(r.slot).toISOString(), made: new Date(r.made).getTime(), pAbove: num(typeof r.p === "string" ? Number(r.p) : r.p), kx: r.kx == null ? null : (obj(r.kx) as Partial<Kx>) }));
}

/** The markets with a result, from a later row's list of settled markets or the exchange's stored results. Which way is not selected. */
async function withResult(sql: Sql): Promise<Set<string>> {
  // A market is on a row's list only once it has closed, so that row is always later than the one that quoted it.
  const rows = await sql<{ t: string }>`
    select distinct p->>'ticker' as t from estimates l, jsonb_array_elements(case when jsonb_typeof(l.detail->'kxPast') = 'array' then l.detail->'kxPast' else '[]'::jsonb end) p
    where l.kind = 'btc15' and l.detail->>'kxV' = ${Q.version} and p->>'result' in ('yes', 'no')
    union select id as t from bet_results where venue = 'kalshi' and id like 'KXBTC15M-%' and yes is not null`;
  return new Set(rows.map((r) => r.t));
}

/** Read only by an open look: how each window ended, by the exchange (a later row first, else its stored result) and by the site. */
async function settledQuotes(sql: Sql): Promise<QuoteRow[]> {
  const past = await sql<{ t: string; result: string; at: string }>`
    select p->>'ticker' as t, p->>'result' as result, min(l.made_at) as at from estimates l, jsonb_array_elements(case when jsonb_typeof(l.detail->'kxPast') = 'array' then l.detail->'kxPast' else '[]'::jsonb end) p
    where l.kind = 'btc15' and l.detail->>'kxV' = ${Q.version} and p->>'result' in ('yes', 'no') group by 1, 2 order by 3 desc`;
  const stored = await sql<{ t: string; yes: boolean }>`select id as t, yes from bet_results where venue = 'kalshi' and id like 'KXBTC15M-%' and yes is not null`;
  const site = await sql<{ slot: string; above: string | null }>`select slot, outcome->>'above' as above from estimates where kind = 'btc15' and detail->>'kxV' = ${Q.version} and hit is not null`;
  // The earliest later row wins: the list comes newest first, so it is written last.
  const said = new Map<string, boolean>([...stored.map((r) => [r.t, r.yes] as const), ...past.map((r) => [r.t, r.result === "yes"] as const)]);
  const ours = new Map(site.map((r) => [new Date(r.slot).toISOString(), r.above === "true" ? true : r.above === "false" ? false : null]));
  return (await quoteRows(sql)).map((r) => ({ ...r, yes: typeof r.kx?.ticker === "string" ? (said.get(r.kx.ticker) ?? null) : null, siteAbove: ours.get(r.slot) ?? null }));
}
async function requestFailures(sql: Sql): Promise<Record<string, number>> {
  const rows = await sql<{ why: string; n: number }>`select detail->>'kxWhy' as why, count(*)::int as n from estimates where kind = 'btc15' and detail->>'kxV' = ${Q.version} and detail ? 'kxWhy' and due_at < ${END}::timestamptz group by 1 order by 1`;
  return Object.fromEntries(rows.map((r) => [r.why, Number(r.n)]));
}

export async function quoteCounts(sql: Sql): Promise<Counts> {
  const { pairs, leftOut } = quotePairs(await quoteRows(sql)), done = await withResult(sql);
  const graded = pairs.filter((p) => done.has(p.ticker));
  return { units: pairs.length, graded: graded.length, dueDays: new Set(graded.map((p) => p.slot.slice(0, 10))).size, note: `left out: ${Object.entries(leftOut).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}` };
}

export function quoteJudge(sql: Sql, now: number): OnceEntry {
  const read = once(async () => quotePairs(await settledQuotes(sql)));
  return {
    id: Q.registerId, date: Q.endsOn, bar: "register", count: { needs: Q.readAt, unit: "pairs with a result" },
    counts: () => quoteCounts(sql), early: (c) => c.graded >= Q.readAt, on: async () => (await judgesOn(sql)).has(Q.registerId),
    cell: async () => {
      const cell = quoteCell((await read()).pairs);
      // A short read is an answer only once the entry's last day is over. Before that it is a fault, and nothing is kept.
      if (!cell.enough && now < Date.parse(END)) throw new Error(`${cell.rows} pairs where ${Q.readAt} were counted: not read`);
      return cell;
    },
    also: async () => { const r = await read(); return quoteAlso(r.pairs, r.leftOut, await requestFailures(sql)); },
  };
}

/** The Bitcoin card's line: a count until the read, then the kept answer. It never works anything out itself. */
export async function readQuoteLine(sql: Sql, verdict: () => Promise<string | null>): Promise<QuoteLine> {
  const look = await keptLook<QuoteLook>(sql, `${algo11Params.keyPrefix}${Q.registerId}:0`);
  return look ? quoteLine(look.cell.rows, look, await verdict()) : quoteLine((await quoteCounts(sql)).graded, null, null);
}
