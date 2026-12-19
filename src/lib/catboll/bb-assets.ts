/**
 * Bollinger readings for every market the breakout reader charts (coins, futures, funds and the large stocks on its
 * frozen list; catboll coverage, owner 2026-12-14: "upgrade the ... bollinger bands fields"). Pure: no I/O. The reader
 * (breakout-forward.server.ts) keeps one compact reading per market as it reads each chart, and SPY's closes; when the
 * session is finished the rows get the trend filter against SPY over the same dates and the row's verdict, and are
 * stored in kv "bb-assets" beside the stocks' view. Display only: nothing here is a forecast or a graded record.
 */
import { sma } from "../indicators.ts";
import { BB, bbVerdict, readingOf, type BbKind, type BbReading, type BbRow } from "../bb-squeeze.ts";
import type { RuleRecord } from "../signals/asset-signal.ts";

/** What the reader keeps per market: the reading without the trend, and the three facts the trend needs. */
export type BbKept = { r: BbReading; day: string; vol20: number | null; /** At the break: close > its 50-session average; its 63-session return; the session 63 back. */ trendIn: { above50: boolean; ret63: number; d63: string } | null };

/** A chart's reading (no SPY yet). `kind` "equity" reads with the $5 floor; coins and futures read at any price. */
export function bbKeptOf(chart: { days: readonly string[]; close: readonly number[]; volume?: readonly (number | null)[] | null }, kind: "equity" | "crypto" | "futures"): BbKept | null {
  const d: string[] = [], c: number[] = [], v: (number | null)[] = [];
  chart.days.forEach((day, i) => {
    const x = chart.close[i];
    if (x != null && Number.isFinite(x) && x > 0) {
      d.push(day);
      c.push(x);
      v.push(chart.volume?.[i] ?? null);
    }
  });
  if (!d.length) return null;
  const day = d[d.length - 1];
  const got = readingOf({ d, c }, day, { vol: chart.volume ? { d, v } : null }, kind === "equity" ? BB.minPrice : 0);
  if (!got.ok) return null;
  let trendIn: BbKept["trendIn"] = null;
  const b = got.r.brk;
  if (b) {
    const i = d.indexOf(b.day);
    const s50 = sma(c, 50)[i];
    if (i >= 63 && s50 != null) trendIn = { above50: c[i] > s50, ret63: c[i] / c[i - 63] - 1, d63: d[i - 63] };
  }
  const last = v.slice(-20).filter((x): x is number => x != null && Number.isFinite(x) && x >= 0);
  return { r: got.r, day, vol20: last.length === 20 && v.length >= 20 ? Math.round(last.reduce((a, x) => a + x, 0) / 20) : null, trendIn };
}

/** SPY's close on `day` or the nearest stored session up to 5 days before. */
function at(spy: ReadonlyMap<string, number>, day: string): number | null {
  const t = Date.parse(`${day}T00:00:00Z`);
  for (let k = 0; k <= 5; k++) {
    const x = spy.get(new Date(t - k * 86400_000).toISOString().slice(0, 10));
    if (x != null && x > 0) return x;
  }
  return null;
}

/** The kind a breakout-list market is shown as. */
export function kindOf(id: string, kind: string, isFund: (s: string) => boolean): BbKind {
  if (kind === "crypto") return "crypto";
  if (kind === "futures") return "futures";
  return isFund(id) ? "etf" : "stock";
}

/** The stored rows: each kept reading with the trend against SPY over its own dates, and its verdict. */
export function bbAssetRows(reads: ReadonlyArray<{ id: string; name: string; kind: string; bb?: BbKept | null }>, spy: { d: readonly string[]; c: readonly number[] } | null, record: RuleRecord, isFund: (s: string) => boolean): BbRow[] {
  const map = spy ? new Map(spy.d.map((d, i) => [d, spy.c[i]])) : null;
  const out: BbRow[] = [];
  for (const m of reads) {
    if (!m.bb) continue;
    const r: BbReading = { ...m.bb.r, brk: m.bb.r.brk ? { ...m.bb.r.brk } : m.bb.r.brk };
    if (r.brk && m.bb.trendIn && map) {
      const s0 = at(map, r.brk.day);
      const s63 = at(map, m.bb.trendIn.d63);
      r.brk.trend = s0 != null && s63 != null ? m.bb.trendIn.above50 && m.bb.trendIn.ret63 - (s0 / s63 - 1) > 0 : null;
    }
    const k = kindOf(m.id, m.kind, isFund);
    const v = bbVerdict(r, record, k);
    out.push({ s: m.id, n: m.name, sec: k === "crypto" ? "Coins" : k === "futures" ? "Futures" : k === "etf" ? "Funds (ETFs)" : "", k, ...r, v: v.v, why: v.why, vol20: m.bb.vol20 });
  }
  return out;
}

export type BbAssetsStore = { day: string; at: string; listed: number; read: number; rows: BbRow[]; spy: { d: string[]; c: number[] } | null };
