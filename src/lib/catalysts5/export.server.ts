// The catalysts5 study's input, read from the deployed stores for the GitHub Actions scorer (/api/jobs?catalysts5=...,
// CRON_SECRET only). Store reads only: no outside host is asked. The rows leave the server only to that job, which
// scores them in the runner and keeps nothing but the aggregate results file (Marketstack's licence: its rows are never
// offered as a download; a public repository's artifacts are downloadable, so raw rows are never uploaded). The Tiingo
// store (delisted names) is NOT read: the site's rule is that no page or job outside the Tiingo research path reads it,
// and its licence is internal use only, so whether Tiingo-derived aggregates may be shown is an owner decision. Shape: src/lib/catalysts5/study.ts StudySymbol, with days as day numbers (days since 1970-01-01).
import { gunzipSync, gzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { lateAcceptedSql, trueAcceptedSql } from "../filings/clock.ts";
import { reactionSession } from "../history/digest.ts";
import { insiderEventSession } from "./event-session.ts";
import { FOMC_MEETINGS } from "../outside/release-calendar.ts";
import { filingTypes, type EventType } from "./study.ts";
import { WORLD_SUFFIX, cleanAdjusted } from "../marketstack.ts";
import { repairSplits, REPAIR_VERSION, type Repair } from "../learn/split-repair.ts";
import { screenSeries, type ScreenHit } from "../learn/price-screen.ts";
import { withFills, type Fill } from "../sig24/history-fills.ts";

/** Bar-days per part: keeps a gzipped part well under the platform's response limit. */
export const PART_BAR_DAYS = 300_000;
const dayNo = (d: string) => Math.round(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86_400_000);
const r6 = (x: number) => Number(x.toPrecision(7));

export type ExportPlanItem = { s: string; src: "ms" | "cd"; n: number };
export type ExportStatus = { parts: number; symbols: number; bySource: Record<string, number>; barDays: number; stores: Record<string, number | null>; plan: Array<{ part: number; from: string; to: string; symbols: number; barDays: number }> };

/** Which source each symbol's one series comes from: Marketstack 15 years, else closes_daily (the longer wins). */
export async function exportPlan(sql: Sql): Promise<ExportPlanItem[]> {
  const [ms, cd] = await Promise.all([
    sql<{ s: string; n: number }>`select symbol as s, n from marketstack_bars where n > 0`.catch(() => []),
    sql<{ s: string; n: number }>`select symbol as s, count(*)::int as n from closes_daily group by symbol`.catch(() => []),
  ]);
  const by = new Map<string, ExportPlanItem>();
  for (const r of ms) by.set(r.s.toUpperCase(), { s: r.s.toUpperCase(), src: "ms", n: Number(r.n) });
  for (const r of cd) {
    const s = r.s.toUpperCase();
    const have = by.get(s);
    if (!have || have.n < Number(r.n)) by.set(s, { s, src: "cd", n: Number(r.n) });
  }
  return [...by.values()].sort((a, b) => a.s.localeCompare(b.s));
}

export function partsOf(plan: readonly ExportPlanItem[], budget = PART_BAR_DAYS): ExportPlanItem[][] {
  const parts: ExportPlanItem[][] = [];
  let cur: ExportPlanItem[] = [], size = 0;
  for (const x of plan) {
    if (cur.length && size + x.n > budget) {
      parts.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(x);
    size += x.n;
  }
  if (cur.length) parts.push(cur);
  return parts;
}

async function count(sql: Sql, table: string): Promise<number | null> {
  try {
    const [r] = await sql.query(`select count(*)::int as n from ${table}`) as Array<{ n: number }>;
    return Number(r?.n ?? 0);
  } catch {
    return null;
  }
}

export async function exportStatus(sql: Sql): Promise<ExportStatus> {
  const plan = await exportPlan(sql);
  const parts = partsOf(plan);
  const bySource: Record<string, number> = {};
  for (const x of plan) bySource[x.src] = (bySource[x.src] ?? 0) + 1;
  const stores: Record<string, number | null> = {};
  for (const t of ["sec_filings", "insider_trades", "small_deals", "halts", "short_interest_reports", "catalyst_filings", "marketstack_bars"]) stores[t] = await count(sql, t);
  return {
    parts: parts.length, symbols: plan.length, bySource, barDays: plan.reduce((a, x) => a + x.n, 0), stores,
    plan: parts.map((p, i) => ({ part: i, from: p[0].s, to: p[p.length - 1].s, symbols: p.length, barDays: p.reduce((a, x) => a + x.n, 0) })),
  };
}

type Series = { d: number[]; c: number[]; v: Array<number | null> | null; sf: number[] | null; rp?: Repair[]; sc?: ScreenHit[]; fl?: Array<[number, string]> };

/**
 * Body version: 2 = newer marketstack_eod rows appended (dataaudit11 O3); 3 = the split repair step (learn3 stage B);
 * 4 = the price screen after it (tabs20, register 2026-12-21-tabs20-history-price-screen, src/lib/learn/price-screen.ts):
 * a split applied twice before it happened is multiplied back, and placeholder closes, share-basis steps and steps onto
 * no volume are left out, each logged in the series' `sc`.
 */
export const EXPORT_VERSION = 4;
/** 4 with the sessions the packs lack filled from the site's other stores (sig24/history-fills.ts), each listed in `fl` as [day, store]. Only while that switch is on. */
export const FILLED_VERSION = 5;

/**
 * One stored Marketstack pack as the export's series: every close on today's share basis (the traded close divided by
 * the later split factors, as closes_daily and the charts), with another listing's stretches left out (cleanAdjusted).
 * dataaudit11 M1: the export took adj_close where the row had one and the traded close where it did not; the store has
 * adj_close only on later rows, so a series switched basis mid-way (NFLX 1,155 to 114 on 2025-05-08, AVGO 1,706 to 170
 * on 2024-07-12, 139 such switches on the 2026-12-19 store) and the study read a 90% fall that never happened.
 * Volume is scaled by the same factor (shares on today's basis).
 * learn3 stage B (owner 2026-12-20 "Yes"): then the split repair step (src/lib/learn/split-repair.ts, REPAIR_VERSION):
 * a step the size of a stored split within 2 sessions of it (the split not applied, or applied twice) is removed by
 * scaling every earlier close, and logged in `rp` (day, split day, factor, multiplier, kind, source, version). The
 * stored pack is never rewritten; `rp` lets a reader undo the repair exactly.
 */
export function msSeries(p: { d: string[]; c: number[]; vol: Array<number | null>; sf: number[] }): Series {
  const raw = p.d.map((day, i) => ({ day, close: Number(p.c[i]), splitFactor: Number(p.sf[i]) || 1, i })).filter((b) => b.close > 0);
  const adj = new Map(cleanAdjusted(raw).map((r) => [r.day, r.close]));
  const kept = raw.filter((b) => adj.has(b.day));
  const splits = new Map<string, number[]>();
  for (const b of raw) if (b.splitFactor !== 1 && b.splitFactor > 0) splits.set(b.day, [...(splits.get(b.day) ?? []), b.splitFactor]);
  const fix = repairSplits(kept.map((b) => b.day), kept.map((b) => adj.get(b.day) as number), splits, "marketstack split_factor");
  // tabs20: the price screen after the repair, on volumes on the same basis (shares scale inversely to the close)
  const vols = kept.map((b, q) => (p.vol[b.i] == null ? null : Number(p.vol[b.i]) * (b.close / fix.c[q])));
  const scr = screenSeries(kept.map((b) => b.day), fix.c, vols, kept.map((b) => b.splitFactor));
  const d: number[] = [], c: number[] = [], v: Array<number | null> = [], sf: number[] = [];
  kept.forEach((b, q) => {
    if (!scr.keep[q]) return;
    const close = scr.c[q];
    const vol = p.vol[b.i];
    d.push(dayNo(b.day)); c.push(r6(close)); v.push(vol == null ? null : r6(vol * (b.close / close))); sf.push(b.splitFactor);
  });
  return { d, c, v, sf, ...(fix.repairs.length ? { rp: fix.repairs } : {}), ...(scr.hits.length ? { sc: scr.hits } : {}) };
}

/** A pack with the stored daily rows after its last day appended (rows on or before it are the pack's). */
export function withNewerRows<P extends { d: string[]; c: number[]; vol: Array<number | null>; sf: number[] }>(
  p: P,
  rows: ReadonlyArray<{ day: string; close: number; volume: number | null; split_factor: number | null }>,
): P {
  const last = p.d.at(-1) ?? "";
  const add = rows.map((r) => ({ ...r, day: String(r.day).slice(0, 10) })).filter((r) => r.day > last && Number(r.close) > 0).sort((a, b) => (a.day < b.day ? -1 : 1));
  if (!add.length) return p;
  const d = [...p.d], c = [...p.c], vol = [...p.vol], sf = [...p.sf];
  for (const r of add) {
    if (d.length && r.day <= d[d.length - 1]) continue;
    d.push(r.day); c.push(Number(r.close)); vol.push(r.volume == null ? null : Number(r.volume)); sf.push(Number(r.split_factor) || 1);
  }
  return { ...p, d, c, vol, sf };
}

async function seriesOf(sql: Sql, items: readonly ExportPlanItem[], fills: ReadonlyMap<string, readonly Fill[]> | null): Promise<Map<string, Series>> {
  const out = new Map<string, Series>();
  const ms = items.filter((x) => x.src === "ms").map((x) => x.s);
  const cd = items.filter((x) => x.src === "cd").map((x) => x.s);
  if (ms.length) {
    const rows = await sql<{ symbol: string; body: unknown }>`select symbol, body from marketstack_bars where symbol = any(${ms}::text[])`;
    const packs = new Map<string, { d: string[]; c: number[]; vol: Array<number | null>; sf: number[] }>();
    for (const r of rows) packs.set(r.symbol.toUpperCase(), JSON.parse(gunzipSync(Buffer.from(r.body as Uint8Array)).toString("utf8")) as { d: string[]; c: number[]; vol: Array<number | null>; sf: number[] });
    // dataaudit11 O3 (learn2): the daily rows stored after a pack's last day join its series, as barsOf reads both.
    const lasts = [...packs.values()].map((p) => p.d.at(-1)).filter((d): d is string => Boolean(d)).sort();
    const eod = lasts.length
      ? await sql<{ symbol: string; day: string; close: number; volume: number | null; split_factor: number | null }>`select symbol, day::text as day, close, volume, split_factor from marketstack_eod where symbol = any(${ms}::text[]) and day > ${lasts[0]}::date order by symbol, day`.catch(() => [])
      : [];
    const newer = new Map<string, typeof eod>();
    for (const r of eod) {
      const s = r.symbol.toUpperCase();
      newer.set(s, [...(newer.get(s) ?? []), r]);
    }
    for (const [s, p] of packs) {
      const f = withFills(withNewerRows(p, newer.get(s) ?? []), fills?.get(s) ?? []);
      out.set(s, { ...msSeries(f.pack), ...(f.added.length ? { fl: f.added.map((x): [number, string] => [dayNo(x.day), x.source]) } : {}) });
    }
  }
  if (cd.length) {
    const rows = await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${cd}::text[]) order by symbol, day`;
    for (const r of rows) {
      const s = r.symbol.toUpperCase();
      const x = out.get(s) ?? { d: [], c: [], v: null, sf: null };
      if (Number(r.c) > 0) { x.d.push(dayNo(r.day)); x.c.push(r6(Number(r.c))); }
      out.set(s, x);
    }
  }
  return out;
}

/** A Marketstack foreign listing as stored ("EQNR.XOSL", "0005.XHKG"); US class shares ("BRK.B") are not. */
export const foreignListing = (s: string): boolean => {
  const m = /\.([A-Z]{4,5})$/.exec(s.toUpperCase());
  return m != null && m[1] in WORLD_SUFFIX;
};

/**
 * Every stored event of these symbols by the session it could first move the price (`ev`), and the days of their Form 4s
 * (`f4`). `late` gives the days of the reading kept until earn3 (the SEC's times 4 to 5 hours late), for measuring what
 * that changed; no study's input otherwise.
 */
export async function eventDays(sql: Sql, symbols: readonly string[], late = false): Promise<{ ev: Map<string, Array<[number, EventType]>>; f4: Map<string, number[]> }> {
  const at = late ? lateAcceptedSql : trueAcceptedSql;
  // the scan's symbol for each SEC number (today's spelling)
  const cikRows = await sql<{ cik: string; s: string }>`select s.cik, i.value as s from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo' and i.valid_to is null where s.cik is not null and s.kind in ('s', 'a') and upper(i.value) = any(${symbols}::text[])`.catch(() => []);
  const symOfCik = new Map(cikRows.map((r) => [r.cik, r.s.toUpperCase()]));
  const ciks = [...symOfCik.keys()];
  const ev = new Map<string, Array<[number, EventType]>>();
  const f4 = new Map<string, number[]>();
  const push = (s: string, day: string, t: EventType) => {
    const a = ev.get(s) ?? [];
    a.push([dayNo(day), t]);
    ev.set(s, a);
  };
  const sessionOf = (accepted: unknown, filed: unknown) => {
    const ms = accepted instanceof Date ? accepted.getTime() : accepted ? Date.parse(String(accepted)) : Number.NaN;
    return Number.isFinite(ms) ? reactionSession(ms) : String(filed instanceof Date ? filed.toISOString() : filed).slice(0, 10);
  };
  if (ciks.length) {
    const rows = await sql.query<{ cik: string; form: string; items: string; filed: unknown; accepted_at: unknown }>(`select cik, form, items, filed, ${at("f")} as accepted_at from sec_filings f where cik = any($1::text[])`, [ciks]).catch(() => []);
    for (const r of rows) {
      const s = symOfCik.get(r.cik);
      if (!s) continue;
      const day = sessionOf(r.accepted_at, r.filed);
      if (r.form === "4" || r.form === "4/A") {
        if (r.form === "4") f4.set(s, [...(f4.get(s) ?? []), dayNo(day)]);
        continue;
      }
      for (const t of filingTypes(r.form, r.items ?? "")) push(s, day, t);
    }
  }
  // dataaudit10 F2: an insider buy is dated by the session its Form 4 reached the market (acceptance time, as every other
  // filing event here), not its filing date: a Form 4 accepted at 18:30 ET carries that day's date but was not public at
  // that day's close. Without an acceptance time, the session after the filing day (never earlier than it was known).
  const ins = await sql.query<{ symbol: string; filed: unknown; accepted_at: unknown }>(`select t.symbol, t.filed, ${at("f")} as accepted_at from insider_trades t left join sec_filings f on f.accession = t.accession where t.code = 'P' and upper(t.symbol) = any($1::text[]) and t.filed is not null`, [symbols]).catch(() => []);
  for (const r of ins) push(r.symbol.toUpperCase(), insiderEventSession(r.accepted_at, r.filed), "insider-buy");
  const deals = await sql.query<{ symbol: string; cls: string; filed: unknown; accepted_at: unknown }>(`select symbol, cls, filed, ${at("d")} as accepted_at from small_deals d where cls in ('strategic', 'financing') and upper(symbol) = any($1::text[])`, [symbols]).catch(() => []);
  for (const r of deals) push(r.symbol.toUpperCase(), sessionOf(r.accepted_at, r.filed), r.cls === "strategic" ? "deal-strategic" : "deal-financing");
  const halts = await sql<{ symbol: string; halt_at: string }>`select symbol, halt_at from halts where upper(symbol) = any(${symbols}::text[])`.catch(() => []);
  for (const r of halts) push(r.symbol.toUpperCase(), r.halt_at.slice(0, 10), "halt");
  return { ev, f4 };
}

/** Listings a page of the days route. */
export const DAYS_PER_PART = 400;
/** earn3: the events alone, by day, without a price: what a study needs to run again on the right clock over the price history it kept. US listings only. */
export async function daysPart(sql: Sql, part: number, late = false): Promise<Buffer | null> {
  const all = (await exportPlan(sql)).map((x) => x.s).filter((s) => !foreignListing(s)), parts = Math.ceil(all.length / DAYS_PER_PART);
  const symbols = all.slice(part * DAYS_PER_PART, (part + 1) * DAYS_PER_PART);
  if (!symbols.length) return null;
  const { ev, f4 } = await eventDays(sql, symbols, late);
  return gzipSync(Buffer.from(JSON.stringify({ v: EXPORT_VERSION, clock: late ? "late" : "right", part, parts, symbols: symbols.map((s) => ({ s, ev: ev.get(s) ?? [], f4: f4.get(s) ?? [] })) }), "utf8"));
}

/** One part of the export, gzipped JSON. */
export async function exportPart(sql: Sql, part: number): Promise<Buffer | null> {
  const plan = await exportPlan(sql);
  const parts = partsOf(plan);
  const items = parts[part];
  if (!items) return null;
  const symbols = items.map((x) => x.s);
  const { fillsOn, readFills } = await import("../sig24/history-fills.server.ts");
  const fills = (await fillsOn(sql)) ? await readFills(sql, items.filter((x) => x.src === "ms").map((x) => x.s)) : null;
  const series = await seriesOf(sql, items, fills);
  const { listedStocks } = await import("../catalysts.server.ts");
  const { sectors } = await listedStocks();
  const { ev, f4 } = await eventDays(sql, symbols);
  const si = await sql<{ symbol: string; settle_date: string; dtc: number | null }>`select symbol, settle_date::text as settle_date, days_to_cover as dtc from short_interest_reports where upper(symbol) = any(${symbols}::text[])`.catch(() => []);
  const siBy = new Map<string, Array<[number, number | null]>>();
  for (const r of si) {
    const s = r.symbol.toUpperCase();
    siBy.set(s, [...(siBy.get(s) ?? []), [dayNo(r.settle_date), r.dtc == null ? null : Number(r.dtc)]]);
  }
  const out = items.map((x) => {
    const srs = series.get(x.s);
    // dataaudit11 M3: a listing on a foreign exchange (prices in its own currency) is marked, so a US-stock study can leave it out.
    return srs && srs.d.length ? { s: x.s, src: x.src, ...(foreignListing(x.s) ? { foreign: true } : {}), ind: sectors.get(x.s)?.ind || null, d: srs.d, c: srs.c, v: srs.v, sf: srs.sf, ...(srs.rp ? { rp: srs.rp } : {}), ...(srs.fl ? { fl: srs.fl } : {}), ev: ev.get(x.s) ?? [], f4: f4.get(x.s) ?? [], si: siBy.get(x.s) ?? [] } : null;
  }).filter(Boolean);
  const body = { v: fills ? FILLED_VERSION : EXPORT_VERSION, eodNewer: true, clock: "right", repair: REPAIR_VERSION, part, parts: parts.length, symbols: out, fomc: FOMC_MEETINGS.map((m) => dayNo(m.decision)) };
  return gzipSync(Buffer.from(JSON.stringify(body), "utf8"));
}
