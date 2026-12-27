// sig12: the round's read-only checks (hand.ts holds the arithmetic). Store reads only: no outside host is asked and
// nothing is written. Reached through the secret-guarded /api/collect (?only=audit1&family=sig12&step=...), and run by a
// person inside the database window.
//
//   step=closes&s=A,B   (at most 5) each stock's history as Screen everything reads it (the long store's closes on
//                       today's share basis, or the scan's split-adjusted closes), the scan's day moves, the confirmed
//                       spikes, the kept copy's row (kv "screen-all-history") and the five fields worked out by hand.
//   step=spac           the Screener's BUYs on the newest session that are blank-check listings priced like trust
//                       shares, by record status, and which of them the newest Best buys, Opportunities and wide forward
//                       records hold.
//   step=trust-band[&day=YYYY-MM-DD]  sig13: who the trust-band rule removes from each record on the session, and the
//                       newest written rows' own counts (sig13/check.server.ts).
//   step=corpus[&keep=N] sig15: the near-$10 corpus (stock and ADR rows closing $9.50 to $12.50) with its SEC labels,
//                       the listed directory's sibling kinds and the registered rules' held-out scores (sig15/corpus.server.ts).
//   step=corpus-forms    sig18: the same corpus labelled from its stored SEC form history instead of the industry code;
//                       counts only until its three gates pass (sig18/form-corpus.server.ts).
import type { Sql } from "../db.ts";
import { compareFields, countBlankChecks, historyByHand, symbolsIn, blankCheckName, inTrustBand, type BlankRow, type HistBar } from "./hand.ts";

const OUTSIDE_TEXT = "not in the registered forward record";
const RECORD_KINDS = { "best-buys": "screener4-best-day", opportunities: "screener3-opps-day", "wide-forward": "screener2-wide-day" } as const;
const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const asJson = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

export function cleanList(raw: string | null | undefined, max = 5): string[] {
  return [...new Set(String(raw ?? "").split(",").map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9.^=-]{1,15}$/.test(s)))].slice(0, max);
}

export async function closesCheck(sql: Sql, symbols: readonly string[]): Promise<Record<string, unknown>> {
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  const newest = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!newest) return { ok: false, error: "the nightly scan's store holds no session" };
  const [kept] = await sql<{ day: string | null; rule: string | null; built: string | null }>`select value->>'day' as day, value->>'rule' as rule, value->>'builtAt' as built from kv where key = 'screen-all-history'`;
  const stocks: Record<string, unknown> = {};
  for (const s of symbols) {
    const long = await sql<{ day: string; close: number; adj: number; source: string }>`select day::text as day, close, adj_factor as adj, source from closes_daily
      where symbol = ${s} and day > ${newest}::date - 380 and day <= ${newest}::date order by day`;
    const complete = long.length > 0 && String(long[long.length - 1].day).slice(0, 10) === newest;
    const scanAdj = complete ? [] : await sql<{ day: string; close: number }>`select day::text as day, close_adj as close from screen_days_adj
      where symbol = ${s} and day > ${newest}::date - 380 and day <= ${newest}::date order by day`;
    const bars: HistBar[] = complete ? long.map((r) => ({ day: String(r.day).slice(0, 10), close: Number(r.close) * Number(r.adj) })) : scanAdj.map((r) => ({ day: String(r.day).slice(0, 10), close: Number(r.close) }));
    const moves = await sql<{ day: string; ret1: number | null }>`select day::text as day, ret1 from screen_days where symbol = ${s} and day > ${newest}::date - 40 and day <= ${newest}::date order by day desc`;
    const [conf] = await sql<{ days: unknown }>`select value->'spikesConfirmed'->${s} as days from kv where key = 'pipeline13-price-checks'`;
    const confirmed = Array.isArray(asJson(conf?.days)) ? (asJson(conf?.days) as unknown[]).map(String) : [];
    const [row] = await sql<{ fields: unknown }>`select value->'rows'->${s} as fields from kv where key = 'screen-all-history'`;
    const shown = (asJson(row?.fields) ?? null) as Partial<Record<string, number>> | null;
    const scanned = moves.some((m) => String(m.day).slice(0, 10) === newest);
    const hand = historyByHand({ newest, bars, scanMoves: moves.map((m) => ({ day: String(m.day).slice(0, 10), ret1: num(m.ret1) })), confirmed });
    const checks = compareFields(shown, hand);
    stocks[s] = {
      basis: complete ? "long store (close x adj_factor)" : bars.length ? "the scan's closes with recorded splits" : "none",
      scannedOnNewest: scanned,
      closes: complete ? long.map((r) => [String(r.day).slice(0, 10), Number(r.close), Number(r.adj), r.source]) : bars.map((b) => [b.day, b.close]),
      scanMoves: moves.map((m) => [String(m.day).slice(0, 10), num(m.ret1)]),
      confirmedSpikes: confirmed,
      shown,
      hand,
      checks,
      // A stock the scan did not read on the newest session has no kept row by design (computeHistory reads only those).
      differs: scanned && kept?.day === newest ? checks.filter((c) => c.state === "differs" || c.state === "shown only" || c.state === "hand only").map((c) => c.field) : [],
      note: !scanned ? "not in the nightly scan on the newest session, so Screen everything keeps no history row for it" : kept?.day !== newest ? "the kept copy is of an older session; compare after the next build" : null,
    };
  }
  return { at: new Date().toISOString(), newest, keptCopy: { day: kept?.day ?? null, rule: num(kept?.rule), builtAt: kept?.built ?? null, current: kept?.day === newest }, stocks };
}

export async function blankCheckCount(sql: Sql, keep = 80): Promise<Record<string, unknown>> {
  const [meta] = await sql<{ day: string | null }>`select max(day)::text as day from screener_rows where kind in ('stock', 'adr')`;
  const day = meta?.day ? String(meta.day).slice(0, 10) : null;
  if (!day) return { ok: false, error: "the Screener holds no row" };
  const raw = await sql<Record<string, unknown>>`select symbol, name, close, verdict, kind, in_scan, liquidity, reason, ret20, z from screener_rows where day = ${day}::date`;
  const rows: BlankRow[] = raw.map((r) => ({
    symbol: String(r.symbol), name: String(r.name ?? ""), close: num(r.close), verdict: num(r.verdict), kind: String(r.kind ?? ""), inScan: Boolean(r.in_scan), liquidity: (r.liquidity as string | null) ?? null,
    outside: String(r.reason ?? "").includes(OUTSIDE_TEXT), ret20: num(r.ret20), z: num(r.z),
  }));
  const wanted = new Set(rows.filter((r) => (r.verdict === 1 || r.verdict === 2) && blankCheckName(r.name) && inTrustBand(r.close)).map((r) => r.symbol));
  const records: Record<string, { slot: string | null; symbols: Set<string> }> = {};
  for (const [label, kind] of Object.entries(RECORD_KINDS)) {
    const [rec] = await sql<{ slot: string | null; detail: unknown }>`select slot::text as slot, detail from estimates where kind = ${kind} and subject = 'stocks' order by slot desc limit 1`;
    const detail = asJson(rec?.detail) as Record<string, unknown> | null;
    if (label === "best-buys") {
      records["best-buys top"] = { slot: rec?.slot ?? null, symbols: symbolsIn(detail?.top ?? null, wanted) };
      records["best-buys pool"] = { slot: rec?.slot ?? null, symbols: symbolsIn(detail?.pool ?? null, wanted) };
    } else records[label] = { slot: rec?.slot ?? null, symbols: symbolsIn(detail?.rows ?? null, wanted) };
  }
  return { at: new Date().toISOString(), ...countBlankChecks(day, rows, records, keep) };
}

export async function runSig12(sql: Sql, params: URLSearchParams, now: Date = new Date()): Promise<unknown> {
  const step = params.get("step") ?? "";
  if (step === "closes") {
    const list = cleanList(params.get("s"));
    if (!list.length) return { ok: false, error: "s is a comma-separated list of up to 5 symbols" };
    return closesCheck(sql, list);
  }
  if (step === "spac") return blankCheckCount(sql, Math.max(1, Math.min(400, Number(params.get("keep") ?? 80) || 80)));
  // sig13 (2026-12-25-sig13-blank-check-trust-band): who the trust-band rule removes, by each record's own filters.
  if (step === "trust-band") return (await import("../sig13/check.server.ts")).trustBandCheck(sql, params.get("day"), Math.max(1, Math.min(400, Number(params.get("keep") ?? 80) || 80)));
  // sig15 (2026-12-26-sig15-blank-check-corpus): the near-$10 corpus, labelled from the SEC data the site keeps.
  if (step === "corpus") return (await import("../sig15/corpus.server.ts")).corpusRead(sql, Math.max(1, Math.min(2000, Number(params.get("keep") ?? 1000) || 1000)));
  // sig18 (2026-12-27-sig18-blank-check-form-label): the corpus labelled from stored SEC forms and 8-K item numbers.
  if (step === "corpus-forms") {
    // Its entry allows the read inside the database window only; outside it nothing is asked of the store.
    if (!(await import("../tick-window.ts")).tickWindowOpen(now)) return { ok: false, error: "outside the database window (minutes 0 to 9 and 30 to 39)" };
    return (await import("../sig18/form-corpus.server.ts")).corpusForms(sql);
  }
  return { ok: false, error: "step is one of closes, spac, trust-band, corpus, corpus-forms" };
}
