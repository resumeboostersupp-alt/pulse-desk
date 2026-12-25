// sig13: the read-only check of the trust-band rule (register 2026-12-25-sig13-blank-check-trust-band). Store reads only:
// no outside host is asked and nothing is written. Reached through the secret-guarded /api/collect
// (?only=audit1&family=sig12&step=trust-band[&day=YYYY-MM-DD]) and run by a person inside the database window.
// Prints who the rule removes on the session (newest Screener session by default) under each record's own filters, and
// for each record's newest written row: whether it was written under the rule, what it left out, and which of the
// session's marked listings it holds.
import type { Sql } from "../db.ts";
import { OUTSIDE_RECORD_NOTE } from "../screener-scan.ts";
import { symbolsIn } from "../sig12/hand.ts";
import { trustRemoved, type TrustRow } from "./check.ts";
import { trustBandListing } from "./trust-band.ts";

const RECORD_KINDS = { opportunities: "screener3-opps-day", "best-buys": "screener4-best-day", "wide-forward": "screener2-wide-day" } as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const asJson = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

export async function trustBandCheck(sql: Sql, dayIn: string | null, keep = 80): Promise<Record<string, unknown>> {
  if (dayIn != null && !DAY.test(dayIn)) return { ok: false, error: "day must be YYYY-MM-DD" };
  const [meta] = dayIn ? [{ day: dayIn }] : await sql<{ day: string | null }>`select max(day)::text as day from screener_rows where kind in ('stock', 'adr')`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return { ok: false, error: "the Screener holds no row" };
  const raw = await sql<Record<string, unknown>>`select symbol, name, close, verdict, kind, in_scan, liquidity, reason, ret20 from screener_rows
    where day = ${day}::date and kind in ('stock', 'adr')`;
  const rows: TrustRow[] = raw.map((r) => ({
    symbol: String(r.symbol), name: String(r.name ?? ""), close: num(r.close), verdict: num(r.verdict), kind: String(r.kind ?? ""), inScan: Boolean(r.in_scan),
    liquidity: (r.liquidity as string | null) ?? null, outside: String(r.reason ?? "").includes(OUTSIDE_RECORD_NOTE), ret20: num(r.ret20),
  }));
  const now = trustRemoved(day, rows, keep);
  const marked = new Set(rows.filter(trustBandListing).map((r) => r.symbol));
  const records: Record<string, unknown> = {};
  for (const [label, kind] of Object.entries(RECORD_KINDS)) {
    const [rec] = await sql<{ slot: string | null; detail: unknown }>`select slot::text as slot, detail from estimates where kind = ${kind} and subject = 'stocks' order by slot desc limit 1`;
    const d = (asJson(rec?.detail) ?? null) as Record<string, unknown> | null;
    const under = Array.isArray(d?.trustBand);
    const wc = (asJson(d?.writeCounts) ?? null) as Record<string, unknown> | null;
    records[label] = {
      slot: rec?.slot ? String(rec.slot).slice(0, 10) : null,
      writtenUnderRule: rec ? under : null,
      leftOut: under ? (d!.trustBand as unknown[]).map(String) : null,
      countAtWrite: wc && typeof wc.trustBand === "number" ? wc.trustBand : null,
      // Which of the session's marked listings the row holds (a row written before the rule keeps its names; the row can be
      // of an earlier session than `day`, as sig12's step=spac compares).
      holdsMarked: rec ? [...symbolsIn(label === "best-buys" ? { top: d?.top, pool: d?.pool } : d?.rows, marked)].sort() : [],
    };
  }
  return { at: new Date().toISOString(), rule: "name marks a blank-check company and close $9.50 to $12.50 (register 2026-12-25-sig13-blank-check-trust-band)", ...now, records };
}
