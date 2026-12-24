// sig7: read-only, the newest session's two owner rules as the store holds them (/api/jobs?mode=sig7-check, database
// window; nothing written, no outside host).
// - oneClass (2026-12-24-sig7-one-class-per-company): the SEC ticker list's age and size, how many of the session's
//   stock BUYs it names, and the classes one class per company leaves out of the whole BUY list.
// - scanLiquidity (2026-12-24-sig7-scan-marketstack-liquidity): the $1B+ scan stocks' BUYs by liquidity basis, how many
//   read "marketstack-scan" (the new basis), and how many unknown readings Marketstack's stored figure would settle now
//   (before the next build rewrites the rows): liquid, thin, or still unknown for want of a figure.
import type { Sql } from "../db.ts";
import { lastClosedSession, sessionsBetween } from "../nyse-calendar.ts";
import { liquidityOf } from "../screener-every.ts";
import { oneClassPerCompany } from "./one-class.ts";
import { readCiks } from "./one-class.server.ts";
import { secListAge } from "../sig8/sec-list.ts";

type Buy = { symbol: string; in_scan: boolean | null; liquidity: string | null; dollar_vol: number | null; dv_basis: string | null };
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));

/** Pure: the scan stocks' readings by basis, and what the stored Marketstack figure would make of each unknown one. */
export function scanSummary(buys: readonly Buy[], ms: ReadonlyMap<string, number>) {
  const scan = buys.filter((b) => b.in_scan);
  const byBasis: Record<string, number> = {};
  for (const b of scan) byBasis[b.dv_basis ?? "none"] = (byBasis[b.dv_basis ?? "none"] ?? 0) + 1;
  const unknown = scan.filter((b) => b.liquidity == null);
  const would = { liquid: 0, thin: 0, stillUnknown: 0 };
  for (const b of unknown) {
    const v = ms.get(b.symbol);
    const l = v == null ? null : liquidityOf(v);
    if (l === "liquid") would.liquid++;
    else if (l) would.thin++;
    else would.stillUnknown++;
  }
  return { scanBuys: scan.length, liquid: scan.filter((b) => b.liquidity === "liquid").length, unknown: unknown.length, byBasis, marketstackScan: byBasis["marketstack-scan"] ?? 0, wouldRead: would };
}

export async function sig7Check(sql: Sql, now: number = Date.now()) {
  const session = lastClosedSession(now, 15);
  const rows = await sql<Buy>`
    select symbol, in_scan, liquidity, dollar_vol, dv_basis from screener_rows
    where day >= ${session}::date and verdict in (1, 2) and kind in ('stock', 'adr')`;
  const buys = rows.map((r) => ({ symbol: String(r.symbol), in_scan: Boolean(r.in_scan), liquidity: r.liquidity ?? null, dollar_vol: num(r.dollar_vol), dv_basis: r.dv_basis ?? null }));
  const [meta] = await sql<{ at: string | null; n: number | null }>`select value->>'at' as at, (select count(*) from jsonb_object_keys(value->'map'))::int as n from kv where key = 'sec-tickers'`.catch(() => []);
  const ciks = await readCiks(sql, buys.map((b) => b.symbol));
  const one = oneClassPerCompany(buys.map((b) => ({ symbol: b.symbol, liquidity: b.liquidity, dollarVol: b.dollar_vol })), ciks);
  const unknownScan = buys.filter((b) => b.in_scan && b.liquidity == null).map((b) => b.symbol.replace(/-/g, "."));
  const msRows = unknownScan.length
    ? await sql<{ symbol: string; dv: number | null; day: string | null }>`select symbol, dollar_volume as dv, eod_day::text as day from marketstack_queue where symbol = any(${unknownScan}::text[]) and dollar_volume is not null`.catch(() => [])
    : [];
  // How old Marketstack's figure is: it is one session's close x volume, the last session Marketstack was read for.
  const age = { session: 0, within5: 0, older: 0, noDay: 0 };
  for (const r of msRows) {
    const d = r.day ? String(r.day).slice(0, 10) : null;
    if (!d) age.noDay++;
    else if (d >= session) age.session++;
    else if (sessionsBetween(d, session) <= 5) age.within5++;
    else age.older++;
  }
  const ms = new Map(msRows.map((r) => [String(r.symbol).replace(/\./g, "-"), num(r.dv)]).filter((e): e is [string, number] => e[1] != null));
  const atMs = meta?.at == null ? NaN : Number(meta.at);
  const scan = scanSummary(buys, ms);
  return {
    ok: true as const, session, buys: buys.length,
    oneClass: { secList: meta ? { at: Number.isFinite(atMs) ? new Date(atMs).toISOString() : meta.at, tickers: meta.n ?? 0, ...secListAge(Number.isFinite(atMs) ? atMs : null, now) } : null, named: ciks.size, leftOut: one.dropped.length, dropped: one.dropped.slice(0, 50) },
    scanLiquidity: { ...scan, marketstackAge: age },
    note: `${buys.length} stock BUYs on ${session}. One class per company: the SEC list ${meta ? `holds ${meta.n ?? 0} tickers${Number.isFinite(atMs) ? ` (${secListAge(atMs, now).ageDays} days old)` : ""}` : "is not stored"} and names ${ciks.size} of the BUYs; ${one.dropped.length} other class${one.dropped.length === 1 ? "" : "es"} left out. $1B+ scan BUYs: ${scan.scanBuys}, ${scan.liquid} liquid, ${scan.unknown} unknown (${scan.marketstackScan} read on Marketstack's figure); of the unknown, the stored Marketstack figure reads ${scan.wouldRead.liquid} liquid, ${scan.wouldRead.thin} thin, ${scan.wouldRead.stillUnknown} with no figure (Marketstack's figure is from the session itself for ${age.session}, from up to 5 sessions before for ${age.within5}, older for ${age.older}). Read-only.`,
  };
}
