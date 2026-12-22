// pipeline7: stored splits into price_adjustments (the scan store's adjusted view, screen_days_adj) and into
// closes_daily's adj_factor where the long store never applied them (EMBJ's 4-for-1 of 2026-11-16 read as a 76% fall).
// Rules: splits.ts. Store reads and writes only; no outside request. Without apply nothing is written.
import type { Sql } from "../db.ts";
import { adjustmentOf, around, basisOf, confirmedSplits, effectiveDay, jumpSays, LARGE_SPLIT, type Row, type Split } from "./splits.ts";
import type { Adjustment } from "../price-adjustments.ts";

/** Calendar days of splits looked at: closes_daily's readers' window (two years and a little). */
export const SPLIT_WINDOW_DAYS = 800;
/**
 * The long store's own step re-bases a stock from the chart while the split is in its last 12 days (closes-daily.ts
 * basisChange); a factor written here in those days could be undone by a chart still on the old basis. So a split is
 * applied to closes_daily here only once it is this many calendar days old.
 */
export const CLOSES_WAIT_DAYS = 14;
/** pipeline11: Marketstack history packs (about 150 kB each) read at most this many a run. */
export const HISTORY_READS = 60;
const addDaysIso = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const asJson = <T,>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};

export type SplitRun = {
  at: string;
  apply: boolean;
  msSplits: number;
  confirmed: number;
  unconfirmed: Record<string, number>;
  /** pipeline11: every split not recorded, by name (symbol, listed day, Marketstack's ratio, Yahoo's ratios near it). */
  notRecorded: Array<{ symbol: string; day: string; ratio: number; yahoo: number[]; why: string }>;
  /** pipeline11: yearly stock dividends Yahoo's list lacks this year, confirmed by its earlier years (rule 5). */
  yearly: Array<{ symbol: string; day: string; ratio: number; how: string }>;
  /** pipeline11: splits whose basis needed Marketstack's stored history for the session before, and stocks read. */
  historyRead: number;
  scan: { recorded: number; already: number; newBasis: number; noRowBefore: number; unclear: number; written: number };
  closes: { recent: number; applied: number; already: number; unclear: number; rowsChanged: number };
  /** Every split a run applies (or would), to closes_daily or the scan store: read by hand before the first write. */
  applied: Array<{ symbol: string; store: string; effective: string; ratio: number; how: string }>;
  examples: unknown[];
};

export async function fillSplits(sql: Sql, opts: { apply: boolean; now?: () => number; /** pipeline11: stop reading history packs past this time. */ until?: number } = { apply: false }): Promise<SplitRun> {
  const now = opts.now ?? Date.now;
  const out: SplitRun = { at: new Date(now()).toISOString(), apply: opts.apply, msSplits: 0, confirmed: 0, unconfirmed: {}, notRecorded: [], yearly: [], historyRead: 0, scan: { recorded: 0, already: 0, newBasis: 0, noRowBefore: 0, unclear: 0, written: 0 }, closes: { recent: 0, applied: 0, already: 0, unclear: 0, rowsChanged: 0 }, applied: [], examples: [] };
  const ms = await sql.query<{ symbol: string; ms_symbol: string; day: string; factor: number }>(
    `select q.symbol, q.ms_symbol, s.day::text as day, s.factor from marketstack_queue q join marketstack_splits s on s.symbol = q.ms_symbol
     where q.scope = 'us' and s.day > $1::date order by q.symbol, s.day desc`,
    [new Date(now() - SPLIT_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)],
  );
  out.msSplits = ms.length;
  if (!ms.length) return out;
  const site = (s: string) => String(s).replace(/\./g, "-");
  const bySym = new Map<string, { ms: string; splits: Split[] }>();
  for (const r of ms) {
    const k = site(r.symbol);
    const e = bySym.get(k) ?? { ms: String(r.ms_symbol), splits: [] };
    e.splits.push({ day: String(r.day).slice(0, 10), ratio: Number(r.factor) });
    bySym.set(k, e);
  }
  const symbols = [...bySym.keys()];
  const yahoo = new Map((await sql.query<{ symbol: string; splits: unknown }>("select symbol, splits from dividend_profiles where symbol = any($1::text[])", [symbols])).map((r) => [String(r.symbol), asJson<Split[]>(r.splits, [])]));
  const have = new Set((await sql.query<{ symbol: string; effective: string }>("select symbol, effective::text as effective from price_adjustments where symbol = any($1::text[])", [symbols])).map((r) => `${r.symbol}|${String(r.effective).slice(0, 10)}`));
  const waitUntil = new Date(now() - CLOSES_WAIT_DAYS * 86_400_000).toISOString().slice(0, 10);
  const adds: Adjustment[] = [];
  const closeFixes: Array<{ symbol: string; before: string; factor: number }> = [];
  for (const [symbol, e] of bySym) {
    const c = confirmedSplits(e.splits, yahoo.get(symbol) ?? [], { listStored: yahoo.has(symbol) });
    for (const u of c.unconfirmed) {
      out.unconfirmed[u.why] = (out.unconfirmed[u.why] ?? 0) + 1;
      const near = (yahoo.get(symbol) ?? []).filter((y) => Math.abs(Date.parse(`${y.day}T00:00:00Z`) - Date.parse(`${u.day}T00:00:00Z`)) <= 4 * 86_400_000).map((y) => Number(y.ratio));
      out.notRecorded.push({ symbol, day: u.day, ratio: u.ratio, yahoo: near, why: u.why });
    }
    for (const y of c.confirmed) if (y.how) out.yearly.push({ symbol, day: y.day, ratio: y.ratio, how: y.how });
    if (!c.confirmed.length) continue;
    out.confirmed += c.confirmed.length;
    const days = c.confirmed.map((s) => s.day);
    const lo = days.reduce((a, b) => (a < b ? a : b));
    const hi = days.reduce((a, b) => (a > b ? a : b));
    const [scanRows, closeRows, msRows] = await Promise.all([
      sql.query<{ day: string; close: number }>("select day::text as day, close from screen_days where symbol = $1 and day between $2::date - 14 and $3::date + 14 order by day", [symbol, lo, hi]),
      sql.query<{ day: string; close: number; adj_factor: number }>("select day::text as day, close, adj_factor from closes_daily where symbol = $1 and day between $2::date - 14 and $3::date + 14 order by day", [symbol, lo, hi]),
      sql.query<{ day: string; close: number }>("select day::text as day, close from marketstack_eod where symbol = $1 and day between $2::date - 14 and $3::date + 14", [e.ms, lo, hi]),
    ]);
    const msAt = new Map(msRows.map((r) => [String(r.day).slice(0, 10), Number(r.close)]));
    const scan: Row[] = scanRows.map((r) => ({ day: String(r.day).slice(0, 10), close: Number(r.close) }));
    // closes_daily as its readers take it (close * adj_factor), kept in step as splits are applied newest first.
    const closes = closeRows.map((r) => ({ day: String(r.day).slice(0, 10), close: Number(r.close) * Number(r.adj_factor) }));
    // pipeline11 rule 6: the as-traded close of the session before a split, from Marketstack's stored history when its
    // daily bars do not hold it (most of the splits left "unclear": no bar for the session before).
    const lacks = c.confirmed.some((s) => {
      return [scan, closes].some((rows) => {
        const a = around(rows, s.day);
        // Only where the stored jump cannot settle it: a small split, or a jump that is clearly neither reading.
        return a.before != null && !msAt.has(a.before.day) && (Math.abs(Math.log(s.ratio)) < LARGE_SPLIT || !a.after || jumpSays(a.after.close / a.before.close, s.ratio) == null);
      });
    });
    if (lacks && out.historyRead < HISTORY_READS && now() < (opts.until ?? Infinity)) {
      const { msHistory } = await import("../pipeline10/report.server.ts");
      const h = await msHistory(sql, [symbol], new Date(Date.parse(`${lo}T00:00:00Z`) - 15 * 86_400_000).toISOString().slice(0, 10));
      out.historyRead++;
      for (const [d, c2] of h.closes.get(symbol) ?? []) if (!msAt.has(d) && d <= addDaysIso(hi, 14)) msAt.set(d, c2);
    }
    let later = 1;
    for (const s of [...c.confirmed].sort((a, b) => (a.day > b.day ? -1 : 1))) {
      // The scan store: raw rows; the reader applies every recorded factor after a row's day (screen_days_adj).
      const eff = effectiveDay(scan, s);
      if (have.has(`${symbol}|${eff}`) || have.has(`${symbol}|${s.day}`)) out.scan.already++;
      else {
        const a = around(scan, eff);
        if (!a.before) out.scan.noRowBefore++;
        else {
          const v = basisOf(s, a.before, 1, msAt.get(a.before.day) ?? null, a.after);
          const adj = adjustmentOf(symbol, s, v, eff);
          if (adj) {
            adds.push(adj);
            out.applied.push({ symbol, store: "screen_days", effective: eff, ratio: s.ratio, how: v.how });
            out.scan.recorded++;
          } else if (v.verdict === "new") out.scan.newBasis++;
          else out.scan.unclear++;
          if (out.examples.length < 60) out.examples.push({ symbol, store: "screen_days", listed: s.day, effective: eff, ratio: s.ratio, verdict: v.verdict, how: v.how });
        }
      }
      // The long store: its rows before the split must read on today's basis through adj_factor.
      const cEff = effectiveDay(closes, s);
      const b = around(closes, cEff);
      if (b.before) {
        const v = basisOf(s, b.before, later, msAt.get(b.before.day) ?? null, b.after);
        if (v.verdict === "old" && cEff > waitUntil) out.closes.recent++;
        else if (v.verdict === "old") {
          closeFixes.push({ symbol, before: cEff, factor: 1 / s.ratio });
          out.applied.push({ symbol, store: "closes_daily", effective: cEff, ratio: s.ratio, how: v.how });
          out.closes.applied++;
          for (const r of closes) if (r.day < cEff) r.close *= 1 / s.ratio;
        } else if (v.verdict === "new") out.closes.already++;
        else out.closes.unclear++;
        if (out.examples.length < 60) out.examples.push({ symbol, store: "closes_daily", listed: s.day, effective: cEff, ratio: s.ratio, verdict: v.verdict, how: v.how });
      }
      later *= 1 / s.ratio;
    }
  }
  if (opts.apply && adds.length) {
    const got = await sql.query<{ symbol: string }>(
      `insert into price_adjustments (symbol, effective, factor, kind, ratio, source)
       select x.symbol, x.effective::date, x.factor, x.kind, x.ratio, x.source from jsonb_to_recordset($1::jsonb) as x(symbol text, effective text, factor float8, kind text, ratio text, source text)
       on conflict (symbol, effective, kind) do nothing returning symbol`,
      [JSON.stringify(adds)],
    );
    out.scan.written = got.length;
  }
  if (opts.apply) {
    for (const f of closeFixes) {
      const got = await sql.query<{ n: number }>("with u as (update closes_daily set adj_factor = adj_factor * $3::float8 where symbol = $1 and day < $2::date returning 1) select count(*)::int as n from u", [f.symbol, f.before, f.factor]);
      out.closes.rowsChanged += Number(got[0]?.n ?? 0);
    }
  }
  return out;
}
