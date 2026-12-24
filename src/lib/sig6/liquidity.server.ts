// sig6 (break-it: the 2026-12-23 Best buys pool fell from 269 to 59 and the Opportunities record's liquid rows from 268
// to 58, while sig2 expected about 65 fewer, from names outside the $1B+ scan): a read-only count of the newest
// session's stock BUYs in screener_rows by what their liquidity was read from (dv_basis: "usual" = median of 5 to 20
// stored session volumes, "session" = fewer than 5, "marketstack" = no pack volume, the Marketstack figure) and the
// reading itself, inside and outside the nightly scan. A "liquid" reading needs the "usual" basis
// (screener-every.ts liquidityFor, 2026-12-23-sig2-liquid-five-volumes), so a session whose BUYs read mostly
// "session" or "marketstack" has a small tradable pool. /api/jobs?mode=sig6-liquidity (database window). Nothing written.
import type { Sql } from "../db.ts";
import { lastClosedSession } from "../nyse-calendar.ts";

export type BasisRow = { in_scan: boolean | null; dv_basis: string | null; liquidity: string | null; n: number };

/** Pure: counts by basis and liquidity, and how many BUYs read $1M a day or more on a basis that cannot be "liquid". */
export function basisSummary(rows: readonly BasisRow[]) {
  const by = (pick: (r: BasisRow) => string) => {
    const out: Record<string, number> = {};
    for (const r of rows) out[pick(r)] = (out[pick(r)] ?? 0) + Number(r.n);
    return out;
  };
  const total = rows.reduce((a, r) => a + Number(r.n), 0);
  const liquid = rows.filter((r) => r.liquidity === "liquid").reduce((a, r) => a + Number(r.n), 0);
  // liquidityFor turns a $1M-a-day reading on any basis but "usual" into null (unknown): those are the names lost.
  const unknown = rows.filter((r) => r.liquidity == null).reduce((a, r) => a + Number(r.n), 0);
  return { total, liquid, unknown, byBasis: by((r) => r.dv_basis ?? "none"), byLiquidity: by((r) => r.liquidity ?? "unknown"), inScanUnknown: rows.filter((r) => r.in_scan && r.liquidity == null).reduce((a, r) => a + Number(r.n), 0) };
}

export async function liquidityCheck(sql: Sql, now: number = Date.now()) {
  const last = lastClosedSession(now, 15);
  const rows = await sql<BasisRow>`
    select in_scan, dv_basis, liquidity, count(*)::int as n from screener_rows
    where day >= ${last}::date and verdict in (1, 2) and kind in ('stock', 'adr') group by 1, 2, 3`;
  const s = basisSummary(rows);
  return {
    ok: true as const, session: last, ...s, rows,
    note: `${s.total} stock BUYs on ${last}: ${s.liquid} liquid (the Best buys pool), ${s.unknown} unknown (${s.inScanUnknown} of them in the nightly scan). By basis: ${Object.entries(s.byBasis).map(([k, v]) => `${k} ${v}`).join(", ")}. Read-only.`,
  };
}
