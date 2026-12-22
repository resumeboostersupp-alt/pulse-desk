// datacheck2 item 8, read only: every Marketstack split pipeline7's splits step leaves unrecorded, a sample of at
// least 300 drawn by hash judged by each stock's own closes (split-census.ts). Nothing is written.
//   GET /api/collect?only=pipeline7&step=split-census[&n=300]
import type { Sql } from "../db.ts";
import { confirmedSplits, NO_YAHOO_LIST, NOT_IN_YAHOO_LIST, type Split } from "../pipeline7/splits.ts";
import { SPLIT_WINDOW_DAYS } from "../pipeline7/splits.server.ts";
import { judgeSplit, sampleByHash, SAMPLE_MIN, type Close, type Label } from "./split-census.ts";

const asJson = <T,>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export async function splitCensus(sql: Sql, opts: { now: () => number; n?: number; until?: number }): Promise<Record<string, unknown>> {
  const n = Math.max(SAMPLE_MIN, Math.min(2000, Math.floor(opts.n ?? SAMPLE_MIN)));
  const ms = await sql.query<{ symbol: string; ms_symbol: string; day: string; factor: number }>(
    `select q.symbol, q.ms_symbol, s.day::text as day, s.factor from marketstack_queue q join marketstack_splits s on s.symbol = q.ms_symbol
     where q.scope = 'us' and s.day > $1::date order by q.symbol, s.day desc`,
    [new Date(opts.now() - SPLIT_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10)],
  );
  const site = (s: string) => String(s).replace(/\./g, "-");
  const bySym = new Map<string, { ms: string; splits: Split[] }>();
  for (const r of ms) {
    const k = site(r.symbol);
    const e = bySym.get(k) ?? { ms: String(r.ms_symbol), splits: [] };
    e.splits.push({ day: String(r.day).slice(0, 10), ratio: Number(r.factor) });
    bySym.set(k, e);
  }
  const profiles = new Map((await sql.query<{ symbol: string; splits: unknown }>("select symbol, splits from dividend_profiles where symbol = any($1::text[])", [[...bySym.keys()]])).map((r) => [String(r.symbol), asJson<Split[]>(r.splits, [])]));
  const unlisted: Array<{ symbol: string; ms: string; day: string; ratio: number; why: string; yahooList: boolean }> = [];
  for (const [symbol, e] of bySym) {
    for (const u of confirmedSplits(e.splits, profiles.get(symbol) ?? [], { listStored: profiles.has(symbol) }).unconfirmed) unlisted.push({ symbol, ms: e.ms, day: u.day, ratio: u.ratio, why: u.why, yahooList: profiles.has(symbol) });
  }
  // The 436 the splits step called "not in Yahoo's split list" on 2026-12-22: today's two reasons other than "another size".
  const notInList = unlisted.filter((u) => u.why === NOT_IN_YAHOO_LIST || u.why === NO_YAHOO_LIST);
  const sample = sampleByHash(notInList, n);
  const rows: Array<Record<string, unknown>> = [];
  let stoppedEarly = false;
  for (let i = 0; i < sample.length; i += 50) {
    if (opts.until != null && opts.now() > opts.until) {
      stoppedEarly = true;
      break;
    }
    const part = sample.slice(i, i + 50);
    const syms = [...new Set(part.map((p) => p.symbol))];
    const lo = part.reduce((a, p) => (p.day < a ? p.day : a), part[0].day);
    const hi = part.reduce((a, p) => (p.day > a ? p.day : a), part[0].day);
    const [cd, eod] = await Promise.all([
      sql.query<{ symbol: string; day: string; close: number }>("select symbol, day::text as day, close * adj_factor as close from closes_daily where symbol = any($1::text[]) and day between $2::date and $3::date order by symbol, day", [syms, addDays(lo, -14), addDays(hi, 21)]),
      sql.query<{ symbol: string; day: string; close: number }>("select symbol, day::text as day, close from marketstack_eod where symbol = any($1::text[]) and day between $2::date and $3::date order by symbol, day", [[...new Set(part.map((p) => p.ms))], addDays(lo, -14), addDays(hi, 21)]),
    ]);
    const group = (list: Array<{ symbol: string; day: string; close: number }>) => {
      const m = new Map<string, Close[]>();
      for (const r of list) m.set(String(r.symbol), [...(m.get(String(r.symbol)) ?? []), { day: String(r.day).slice(0, 10), close: Number(r.close) }]);
      return m;
    };
    const longBy = group(cd);
    const msBy = group(eod);
    const need = syms.filter((s) => !longBy.has(s));
    const packs = need.length ? await (await import("../screener-every.server.ts")).readPacks(sql, need) : new Map();
    for (const p of part) {
      const pack = packs.get(p.symbol)?.pack as { d: string[]; c: number[] } | undefined;
      const from = longBy.has(p.symbol) ? "closes_daily" : pack ? "pack" : "none";
      const own: Close[] = longBy.get(p.symbol) ?? (pack ? pack.d.map((d, k) => ({ day: d, close: pack.c[k] })).filter((x) => x.day >= addDays(p.day, -14) && x.day <= addDays(p.day, 21)) : []);
      const theirs = msBy.get(p.ms) ?? [];
      rows.push({ symbol: p.symbol, day: p.day, ratio: p.ratio, yahooList: p.yahooList, from, ...judgeSplit(p.ratio, p.day, own, theirs) });
    }
  }
  const count = (pred: (r: Record<string, unknown>) => boolean) => rows.filter(pred).length;
  const labels: Label[] = ["shown-as-move", "already-new", "not-a-split", "no-step", "unclear"];
  const byLabel = Object.fromEntries(labels.map((l) => [l, count((r) => r.label === l)]));
  const reverse = (r: Record<string, unknown>) => Number(r.ratio) < 1;
  return {
    at: new Date(opts.now()).toISOString(),
    unlisted: unlisted.length,
    notInYahooList: notInList.length,
    notInYahooListWithNoYahooList: notInList.filter((u) => !u.yahooList).length,
    unconfirmedByWhy: unlisted.reduce<Record<string, number>>((a, u) => ({ ...a, [u.why]: (a[u.why] ?? 0) + 1 }), {}),
    sampled: sample.length,
    judged: rows.length,
    stoppedEarly,
    byLabel,
    reverseSplits: { sampled: count(reverse), byLabel: Object.fromEntries(labels.map((l) => [l, count((r) => reverse(r) && r.label === l)])) },
    withNoYahooList: Object.fromEntries(labels.map((l) => [l, count((r) => !r.yahooList && r.label === l)])),
    /** The proposed rule's list (split-census.ts): a split pipeline7 would record if the rule were adopted. Not written. */
    wouldRecord: rows.filter((r) => r.label === "shown-as-move").map((r) => ({ symbol: r.symbol, day: r.day, ratio: r.ratio, from: r.from, jump: r.jump })),
    rows,
  };
}
