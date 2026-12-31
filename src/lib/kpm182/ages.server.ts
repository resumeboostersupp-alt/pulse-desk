// kpm182: counts of how old the stored Kalshi prices are, by the half hour they were last read in, beside the half hours that were lost
// and Kalshi's refusals of the last day. Stored rows only: nobody is asked, and no price or result is given out.
import type { Sql } from "../db.ts";
import { REFUSAL_LOG_KEY, type LoggedRefusal } from "../exchange-queue.ts";
import { HALF_HOUR, readNote } from "../kpm174/half-hours.ts";
import { countHalfHours, LIST_JOB } from "../kpm174/late.server.ts";
import { ageSays } from "./ages.ts";

const HOST = "api.elections.kalshi.com", DAY = 48 * HALF_HOUR, iso = (t: number) => new Date(t).toISOString();
type Row = Record<string, unknown>;

export async function priceAges(sql: Sql, now = Date.now()) {
  const at = iso(now);
  const [lap, slots, halves, notes, log] = await Promise.all([
    sql.query(`select count(*)::int as n, percentile_cont(0.5) within group (order by extract(epoch from $1::timestamptz - seen_at) / 60) as half, percentile_cont(0.9) within group (order by extract(epoch from $1::timestamptz - seen_at) / 60) as nine from bets where venue = 'kalshi' and volume_day > 0`, [at]) as Promise<unknown>,
    sql.query(`select floor(extract(epoch from seen_at) / 1800)::float8 as slot, count(*)::int as n from bets where venue = 'kalshi' and volume_day > 0 and seen_at > $1::timestamptz - interval '12 hours' group by 1 order by 1 desc`, [at]) as Promise<unknown>,
    countHalfHours(sql, 1, now),
    sql.query(`select slot, note from job_runs where job = $1 and slot > $2::timestamptz order by slot desc`, [LIST_JOB, iso(now - DAY)]) as Promise<unknown>,
    sql.query(`select value from kv where key = $1`, [REFUSAL_LOG_KEY]) as Promise<unknown>,
  ]);
  const all = (lap as Row[])[0] ?? {}, traded = Number(all.n ?? 0), kept = (log as Row[])[0]?.value, refusals = (Array.isArray(kept) ? (kept as LoggedRefusal[]) : []).filter((r) => r?.host === HOST && now - Date.parse(r.at) < DAY && Date.parse(r.at) <= now);
  const pages = (notes as Row[]).map((r) => ({ slot: new Date(r.slot as string).toISOString(), pages: readNote(String(r.note ?? ""))?.pages ?? null }));
  const full = pages.map((p) => p.pages).filter((p): p is number => p != null && p > 0).sort((a, b) => a - b);
  return {
    ok: true, at, traded,
    half: traded ? ageSays(Number(all.half), halves, now) : null,
    nineInTen: traded ? ageSays(Number(all.nine), halves, now) : null,
    lastReadIn: (slots as Row[]).map((r) => ({ slot: iso(Number(r.slot) * HALF_HOUR), prices: Number(r.n) })),
    pagesARun: { runs: full.length, median: full.length ? full[Math.floor((full.length - 1) / 2)] : null, last: pages.slice(0, 16) },
    lostToday: halves.filter((h) => h.how === "without a read" || h.how === "read by name").reverse(),
    refusals: refusals.map((r) => ({ at: r.at, status: r.status, by: r.route, path: r.path, sentIn10s: r.before ? Object.values(r.before).reduce((s, n) => s + (Number(n) || 0), 0) : null })).reverse(),
    note: "Counts only, from stored rows. half and nineInTen: the age that half and nine in ten of the traded Kalshi questions are within, and how much of it is half hours without a read of the list. A price is several runs old even when none is lost: each run reads a part of the list.",
  };
}
