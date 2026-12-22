// bets12 item 5: read-only. Every open Kalshi-Polymarket pair the stored lists make (bets.match_key), each pair's flags
// (bets12-pairs.ts) and a fixed sample of 50 for the hand check (the same 50 on every read while the pairs stand:
// ordered by md5 of the two ids). Plus what the lists leave out by rule. Reached only through the secret-guarded
// /api/collect?only=bets12-pairs, inside the database window. No outside request, no write.
import type { Sql } from "@/lib/db";
import { pairFlags, pairSummary, type PairRow } from "./bets12-pairs.ts";

export const PAIRS_SQL = `
  with k as (select id, event, outcome, closes_at, price, match_key from bets where venue = 'kalshi' and match_key <> '' and (closes_at is null or closes_at > now())),
       p as (select id, event, outcome, closes_at, price, match_key from bets where venue = 'polymarket' and match_key <> '' and (closes_at is null or closes_at > now())),
       kn as (select match_key, count(*)::int as n from k group by 1),
       pn as (select match_key, count(*)::int as n from p group by 1)
  select k.id as kalshi, p.id as polymarket, k.match_key as key, k.event as "kEvent", k.outcome as "kOutcome", p.event as "pEvent", p.outcome as "pOutcome",
    to_char(k.closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "kCloses", to_char(p.closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "pCloses",
    k.price as "kPrice", p.price as "pPrice", kn.n as "kSame", pn.n as "pSame", md5(k.id || '|' || p.id) as draw
  from k join p on p.match_key = k.match_key join kn on kn.match_key = k.match_key join pn on pn.match_key = k.match_key
  order by draw limit 5000`;

export async function readPairs(sql: Sql): Promise<Record<string, unknown>> {
  const raw = (await sql.query(PAIRS_SQL)) as unknown as Array<PairRow & { draw: string }>;
  const rows: PairRow[] = raw.map((r) => ({ ...r, kPrice: r.kPrice == null ? null : Number(r.kPrice), pPrice: r.pPrice == null ? null : Number(r.pPrice), kSame: Number(r.kSame), pSame: Number(r.pSame) }));
  const [open] = (await sql.query(
    `select count(*) filter (where venue = 'kalshi')::int as kalshi, count(*) filter (where venue = 'polymarket')::int as polymarket,
       count(*) filter (where venue = 'kalshi' and match_key <> '')::int as "kalshiKeyed", count(*) filter (where venue = 'polymarket' and match_key <> '')::int as "polymarketKeyed",
       count(*) filter (where venue = 'polymarket' and seen_at < now() - interval '2 hours')::int as "polymarketNotReadIn2h"
     from bets where closes_at is null or closes_at > now()`,
  )) as unknown as Array<Record<string, number>>;
  return {
    ok: true,
    readAt: new Date().toISOString(),
    capped: rows.length >= 5000,
    summary: pairSummary(rows),
    open,
    rules: {
      kalshi: "every open event, 200 a page, up to 120 pages a refresh; the list comes round in parts (bets.server.ts kalshiBets)",
      polymarket: "the 600 events most traded in the last day, each refresh (12 pages of 50, bets.server.ts polymarketBets); an event outside them is listed only while a past read stored it",
      pairing: "every word of question and outcome equal (bets.ts matchKey); games and named-side matches left out",
    },
    sample: rows.slice(0, 50).map((r) => ({ ...r, flags: pairFlags(r) })),
  };
}
