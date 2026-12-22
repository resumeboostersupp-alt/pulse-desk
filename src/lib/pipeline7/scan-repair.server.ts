// pipeline7: the scan store's repairs on the database (rules: scan-repair.ts). Store reads and writes only; no outside
// host is asked (Marketstack's bars are the ones its own step already stored). Run nightly from the reconcile call (in
// the database window) and by hand:
//   GET /api/collect?only=pipeline7&step=gaps|remeasure|splits|e2e[&apply=1]   (without apply=1 nothing is written)
// Each run's changes are kept in kv "pipeline7-scan-repair" (every rewritten row with its old and new figures), so any
// registered test covered by amendment 2026-12-21-pipeline7-scan-store-by-session can count its rows on a changed row.
import type { Sql } from "../db.ts";
import { classifySteps, gapFills, remeasure, stepDays, type GapFill, type RemeasureOpts, type ScanRow, type StepVerdict, type StoredClose } from "./scan-repair.ts";
import { previousSession } from "../nyse-calendar.ts";
import { confirmedSplits, type Split } from "./splits.ts";

export const REPAIR_KEY = "pipeline7-scan-repair";
/** The fill's own source name in closes_daily, so every filled row is traceable (and never mistaken for Yahoo's). */
export const GAP_SOURCE = "marketstack-gap";
/** Calendar days of closes_daily the gap fill looks inside (about 80 sessions). */
export const GAP_WINDOW_DAYS = 120;
/** At most this many rewritten rows are kept in the record (newest runs first). The first run changes about 7,900. */
export const KEEP_CHANGES = 20_000;
/** pipeline11: Marketstack history packs read at most this many a remeasure run (for steps its daily bars do not hold). */
export const STEP_HISTORY_READS = 40;
/** The 64 sessions before a stock's first scan row: the oldest day a step can hold a row back from. */
const sessionFloor = (day: string): string => {
  let d = day;
  for (let k = 0; k < 64; k++) d = previousSession(d);
  return d;
};

const asJson = <T,>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};
const dotted = (s: string) => s.replace(/-/g, ".");

/**
 * The splits both stored lists hold for these stocks (pipeline7/splits.ts confirmedSplits: Yahoo's ratio, Marketstack's
 * day), by site symbol. Read only.
 */
export async function bothListsSplits(sql: Sql, symbols: readonly string[]): Promise<Map<string, Split[]>> {
  const out = new Map<string, Split[]>();
  if (!symbols.length) return out;
  const site = (x: string) => String(x).replace(/\./g, "-");
  const ms = await sql.query<{ symbol: string; day: string; factor: number }>(
    "select q.symbol, s.day::text as day, s.factor from marketstack_queue q join marketstack_splits s on s.symbol = q.ms_symbol where q.scope = 'us' and q.symbol = any($1::text[]) and s.factor > 0",
    [[...new Set([...symbols, ...symbols.map(dotted)])]],
  );
  const yahoo = await sql.query<{ symbol: string; splits: unknown }>("select symbol, splits from dividend_profiles where symbol = any($1::text[])", [[...symbols]]);
  const yBy = new Map(yahoo.map((r) => [String(r.symbol), asJson<Split[]>(r.splits, []).filter((x) => x && typeof x.day === "string" && Number(x.ratio) > 0).map((x) => ({ day: String(x.day).slice(0, 10), ratio: Number(x.ratio) }))]));
  const msBy = new Map<string, Split[]>();
  for (const r of ms) msBy.set(site(r.symbol), [...(msBy.get(site(r.symbol)) ?? []), { day: String(r.day).slice(0, 10), ratio: Number(r.factor) }]);
  for (const [s, list] of msBy) {
    const c = confirmedSplits(list, yBy.get(s) ?? []).confirmed;
    if (c.length) out.set(s, c.map((x) => ({ day: x.day, ratio: x.ratio })));
  }
  return out;
}

/** Every split either list holds for these stocks, by site symbol (a step near any of them is not called a real move). */
export async function anyListSplits(sql: Sql, symbols: readonly string[]): Promise<Map<string, Split[]>> {
  const out = new Map<string, Split[]>();
  if (!symbols.length) return out;
  const site = (x: string) => String(x).replace(/\./g, "-");
  for (const r of await sql.query<{ symbol: string; day: string; factor: number }>(
    "select q.symbol, s.day::text as day, s.factor from marketstack_queue q join marketstack_splits s on s.symbol = q.ms_symbol where q.scope = 'us' and q.symbol = any($1::text[]) and s.factor > 0",
    [[...new Set([...symbols, ...symbols.map(dotted)])]],
  )) out.set(site(r.symbol), [...(out.get(site(r.symbol)) ?? []), { day: String(r.day).slice(0, 10), ratio: Number(r.factor) }]);
  for (const r of await sql.query<{ symbol: string; splits: unknown }>("select symbol, splits from dividend_profiles where symbol = any($1::text[])", [[...symbols]])) {
    const list = asJson<Split[]>(r.splits, []).filter((x) => x && typeof x.day === "string" && Number(x.ratio) > 0).map((x) => ({ day: String(x.day).slice(0, 10), ratio: Number(x.ratio) }));
    out.set(String(r.symbol), [...(out.get(String(r.symbol)) ?? []), ...list]);
  }
  return out;
}

export type GapRun = { at: string; apply: boolean; stocks: number; gaps: number; filled: number; written: number; left: Record<string, number>; examples: Array<{ symbol: string } & GapFill>; leftExamples: Array<{ symbol: string; day: string; why: string }>;
  /** pipeline11 rule 3: fills checked through a split both lists hold (Marketstack's close times the multiple). */
  throughSplit: Array<{ symbol: string; day: string; close: number; multiple: number }>;
  /** pipeline11 rule 7: fills on a day Marketstack shows no trade (stored with volume 0). */
  noTrade: number };

/** closes_daily's sessions missing inside a stock's stored run, filled from Marketstack's stored bars where they check out. */
export async function fillGaps(sql: Sql, opts: { apply: boolean; until?: number; now?: () => number; minStocks?: number; /** pipeline10: by hand only, Marketstack's stored history too (sessions older than its daily rows). */ history?: boolean } = { apply: false }): Promise<GapRun> {
  const now = opts.now ?? Date.now;
  const from = (back: number) => new Date(now() - back * 86_400_000).toISOString().slice(0, 10);
  const minStocks = opts.minStocks ?? 500; // a day this many stocks have a close for is a session the store read
  const until = opts.until ?? now() + 60_000;
  const holes = await sql.query<{ symbol: string }>(
    `with sess as (select day from closes_daily where day > $1::date group by day having count(*) > $2),
       runs as (select symbol, min(day) as a, max(day) as b, count(*) as n from closes_daily where day in (select day from sess) group by symbol)
     select r.symbol from runs r where r.n < (select count(*) from sess where sess.day between r.a and r.b) order by r.symbol`,
    [from(GAP_WINDOW_DAYS), minStocks],
  );
  const common = new Set((await sql.query<{ day: string }>(`select day::text as day from closes_daily where day > $1::date group by day having count(*) > $2`, [from(GAP_WINDOW_DAYS), minStocks])).map((r) => String(r.day).slice(0, 10)));
  const out: GapRun = { at: new Date(now()).toISOString(), apply: opts.apply, stocks: holes.length, gaps: 0, filled: 0, written: 0, left: {}, examples: [], leftExamples: [], throughSplit: [], noTrade: 0 };
  const writes: Array<{ symbol: string } & GapFill> = [];
  const symbols = holes.map((h) => String(h.symbol));
  for (let i = 0; i < symbols.length && now() < until; i += 200) {
    const part = symbols.slice(i, i + 200);
    const kept = await sql.query<{ symbol: string; day: string; close: number; adj_factor: number }>(
      `select symbol, day::text as day, close, adj_factor from closes_daily where symbol = any($1::text[]) and day > $2::date order by symbol, day`,
      [part, from(GAP_WINDOW_DAYS + 20)],
    );
    const ms = await sql.query<{ symbol: string; day: string; close: number; volume: number | null }>(
      `select q.symbol, e.day::text as day, e.close, e.volume from marketstack_queue q join marketstack_eod e on e.symbol = q.ms_symbol
       where q.scope = 'us' and q.symbol = any($1::text[]) and e.day > $2::date`,
      [[...part, ...part.map(dotted)], from(GAP_WINDOW_DAYS + 20)],
    );
    // pipeline11 rule 3: the splits both lists hold, so as-traded bars can be checked on today's basis.
    const splitsBy = await bothListsSplits(sql, part);
    const keptBy = new Map<string, StoredClose[]>();
    for (const r of kept) keptBy.set(String(r.symbol), [...(keptBy.get(String(r.symbol)) ?? []), { day: String(r.day).slice(0, 10), close: Number(r.close), factor: Number(r.adj_factor) }]);
    const msBy = new Map<string, Map<string, number>>();
    const volBy = new Map<string, Map<string, number | null>>();
    for (const r of ms) {
      const site = String(r.symbol).replace(/\./g, "-");
      const m = msBy.get(site) ?? new Map<string, number>();
      m.set(String(r.day).slice(0, 10), Number(r.close));
      msBy.set(site, m);
      const v = volBy.get(site) ?? new Map<string, number | null>();
      v.set(String(r.day).slice(0, 10), r.volume == null ? null : Number(r.volume));
      volBy.set(site, v);
    }
    if (opts.history) {
      // The same source's own older bars; a day its daily rows hold keeps the daily row.
      const { closes } = await (await import("../pipeline10/report.server.ts")).msHistory(sql, part, from(GAP_WINDOW_DAYS + 20), () => now() > until);
      for (const [s, m] of closes) msBy.set(s, new Map([...m, ...(msBy.get(s) ?? [])]));
    }
    for (const s of part) {
      const series = (keptBy.get(s) ?? []).filter((r) => common.has(r.day));
      const g = gapFills(series, msBy.get(s) ?? new Map(), common, { splits: splitsBy.get(s) ?? [], volume: volBy.get(s) ?? new Map() });
      for (const f of g.fill) {
        if (f.through) out.throughSplit.push({ symbol: s, day: f.day, close: f.close, multiple: f.through });
        if (f.volume === 0) out.noTrade++;
      }
      out.gaps += g.fill.length + g.left.length;
      out.filled += g.fill.length;
      for (const f of g.fill) writes.push({ symbol: s, ...f });
      for (const l of g.left) {
        const k = l.why.startsWith("Marketstack's ") ? "Marketstack disagrees beside it (another listing or basis)" : l.why.replace(/^Marketstack holds \d+ of/, "Marketstack holds too few of");
        out.left[k] = (out.left[k] ?? 0) + 1;
        if (out.leftExamples.length < 30) out.leftExamples.push({ symbol: s, ...l });
      }
    }
  }
  out.examples = writes.slice(0, 30);
  if (opts.apply && writes.length) {
    // The door's shape for closes_daily before the write; on conflict nothing: a row another reader wrote is never changed.
    const { DAILY_CLOSE, sortAtDoor } = await import("../ingest/door.ts");
    const door = sortAtDoor(DAILY_CLOSE, writes, { now: now(), through: new Date(now()).toISOString().slice(0, 10) }, (r) => ({ symbol: r.symbol, day: r.day, close: r.close }));
    if (door.good.length) {
      const got = await sql.query<{ day: string }>(
        `insert into closes_daily (symbol, day, close, volume, adj_factor, source, read_at)
         select t.s, t.d::date, t.c, t.v, t.f, $5, now() from unnest($1::text[], $2::text[], $3::float8[], $4::float8[], $6::float8[]) as t(s, d, c, f, v)
         on conflict (symbol, day) do nothing returning day::text as day`,
        [door.good.map((r) => r.symbol), door.good.map((r) => r.day), door.good.map((r) => r.close), door.good.map((r) => r.factor), GAP_SOURCE, door.good.map((r) => (r.volume === 0 ? 0 : null))],
      );
      out.written = got.length;
    }
    if (door.bad.length) await (await import("../ingest/door.server.ts")).quarantine(sql, DAILY_CLOSE.dataset, GAP_SOURCE, door.bad.map((b) => ({ row: { symbol: b.row.symbol, day: b.row.day, close: b.row.close }, reason: b.reason })), now());
  }
  return out;
}

export type RemeasureRun = { at: string; /** pipeline11 rule 2: every large one-session move inside a stock's scan rows, judged. */ steps: Array<{ symbol: string; rowsHeld: number; rowsStillHeld: number } & StepVerdict>; /** Every row settled by a second source, with all three closes. */ second?: SecondSource[]; apply: boolean; stocks: number; rows: number; same: number; changed: number; written: number; added: number; addedWritten: number; apart: number; unmeasured: Record<string, number>; byWhy: Record<string, number>; examples: unknown[]; largest: unknown[]; third: ThirdSource; stoppedEarly: boolean };
export type SecondSource = { symbol: string; day: string; scan: number; official: number; marketstack: number; ret1: [number, number] };
/** Of the rows whose close changes and Marketstack holds a bar for: which close is nearer to Marketstack's (described only). */
export type ThirdSource = { withBar: number; newNearer: number; oldNearer: number; tie: number; newEqual: number; oldEqual: number; oldNearerExamples: unknown[] };

/** Every stored scan row measured again by NYSE session from closes_daily; rows whose figures differ are rewritten. */
export async function remeasureScan(sql: Sql, opts: { apply: boolean; until?: number; now?: () => number; /** pipeline8: rows 2% to 10% apart settled by Marketstack's bar (a run by hand only). */ second?: boolean } = { apply: false }): Promise<RemeasureRun> {
  const now = opts.now ?? Date.now;
  const until = opts.until ?? now() + 90_000;
  const [span] = await sql.query<{ lo: string | null }>("select min(day)::text as lo from screen_days");
  let historyReads = 0;
  const out: RemeasureRun = { at: new Date(now()).toISOString(), steps: [], apply: opts.apply, stocks: 0, rows: 0, same: 0, changed: 0, written: 0, added: 0, addedWritten: 0, apart: 0, unmeasured: {}, byWhy: {}, examples: [], largest: [], third: { withBar: 0, newNearer: 0, oldNearer: 0, tie: 0, newEqual: 0, oldEqual: 0, oldNearerExamples: [] }, stoppedEarly: false };
  if (!span?.lo) return out;
  const lo = String(span.lo).slice(0, 10);
  const symbols = (await sql.query<{ symbol: string }>("select distinct symbol from screen_days order by symbol")).map((r) => String(r.symbol));
  out.stocks = symbols.length;
  const changes: Array<{ symbol: string; day: string; old: ScanRow; now: ScanRow; why: string }> = [];
  const adds: Array<{ symbol: string } & ScanRow> = [];
  for (let i = 0; i < symbols.length; i += 300) {
    if (now() > until) {
      out.stoppedEarly = true;
      break;
    }
    const part = symbols.slice(i, i + 300);
    const [scan, closes] = await Promise.all([
      sql.query<ScanRow & { symbol: string }>("select symbol, day::text as day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63 from screen_days where symbol = any($1::text[]) order by symbol, day", [part]),
      // 100 sessions before the oldest scan row: sessionMetrics reads 65 sessions back.
      sql.query<{ symbol: string; day: string; close: number; adj_factor: number }>("select symbol, day::text as day, close, adj_factor from closes_daily where symbol = any($1::text[]) and day >= $2::date - 150 order by symbol, day", [part, lo]),
    ]);
    // pipeline11 rule 1: the recorded splits screen_days_adj reads the rows through.
    const adjustBy = new Map<string, Array<{ effective: string; factor: number }>>();
    for (const a of await sql.query<{ symbol: string; effective: string; factor: number }>("select symbol, effective::text as effective, factor from price_adjustments where symbol = any($1::text[])", [part]).catch(() => [] as Array<{ symbol: string; effective: string; factor: number }>)) {
      adjustBy.set(String(a.symbol), [...(adjustBy.get(String(a.symbol)) ?? []), { effective: String(a.effective).slice(0, 10), factor: Number(a.factor) }]);
    }
    const scanBy = new Map<string, ScanRow[]>();
    for (const r of scan) scanBy.set(String(r.symbol), [...(scanBy.get(String(r.symbol)) ?? []), { day: String(r.day).slice(0, 10), close: Number(r.close), ret1: Number(r.ret1), ret5: Number(r.ret5), ret20: Number(r.ret20), z: r.z == null ? null : Number(r.z), surge: !!r.surge, plunge: !!r.plunge, high63: !!r.high63, low63: !!r.low63 }]);
    const closeBy = new Map<string, StoredClose[]>();
    for (const r of closes) closeBy.set(String(r.symbol), [...(closeBy.get(String(r.symbol)) ?? []), { day: String(r.day).slice(0, 10), close: Number(r.close), factor: Number(r.adj_factor) }]);
    for (const s of part) {
      const rows = scanBy.get(s) ?? [];
      out.rows += rows.length;
      const ropts: RemeasureOpts = { adjust: adjustBy.get(s) ?? [] };
      let r = remeasure(closeBy.get(s) ?? [], rows, undefined, ropts);
      // pipeline11 rule 2: the large one-session moves that held rows back, each checked against Marketstack's closes
      // of the same two sessions and both split lists; a move shown real no longer holds the rows back.
      const held = r.unmeasured.filter((u) => u.why.startsWith("a one-session move")).length;
      if (held) {
        const series = closeBy.get(s) ?? [];
        const steps = stepDays(series).filter((x) => x.day >= sessionFloor(rows[0].day));
        const want = [...new Set(steps.flatMap((x) => [x.prevDay, x.day]))];
        const bars = await sql.query<{ day: string; close: number }>(
          `select e.day::text as day, e.close from marketstack_queue q join marketstack_eod e on e.symbol = q.ms_symbol
           where q.scope = 'us' and q.symbol = any($1::text[]) and e.day = any($2::date[])`, [[s, dotted(s)], want]);
        const ms = new Map(bars.map((b) => [String(b.day).slice(0, 10), Number(b.close)]));
        if (want.some((d) => !ms.has(d)) && historyReads < STEP_HISTORY_READS && now() < until) {
          historyReads++;
          const { msHistory } = await import("../pipeline10/report.server.ts");
          const first = want.reduce((x, y) => (x < y ? x : y));
          const h = await msHistory(sql, [s], new Date(Date.parse(`${first}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10));
          for (const [d, c] of h.closes.get(s) ?? []) if (!ms.has(d)) ms.set(d, c);
        }
        const judged = classifySteps(steps, ms, (await anyListSplits(sql, [s])).get(s) ?? []);
        const real = new Set(judged.filter((j) => j.verdict === "real").map((j) => j.day));
        if (real.size) r = remeasure(series, rows, undefined, { ...ropts, real });
        const still = r.unmeasured.filter((u) => u.why.startsWith("a one-session move")).length;
        for (const j of judged) out.steps.push({ symbol: s, ...j, rowsHeld: held, rowsStillHeld: still });
      }
      if (opts.second && r.apart) {
        const bars = await sql.query<{ day: string; close: number }>(
          `select e.day::text as day, e.close from marketstack_queue q join marketstack_eod e on e.symbol = q.ms_symbol
           where q.scope = 'us' and q.symbol = any($1::text[]) and e.day = any($2::date[])`, [[s, dotted(s)], rows.map((x) => x.day)]);
        const ms = new Map(bars.map((b) => [String(b.day).slice(0, 10), Number(b.close)]));
        const plain = new Set(r.changed.map((c) => c.day));
        r = remeasure(closeBy.get(s) ?? [], rows, ms, { adjust: ropts.adjust, real: ropts.real });
        for (const c of r.changed) if (!plain.has(c.day)) (out.second ??= []).push({ symbol: s, day: c.day, scan: c.old.close, official: c.now.close, marketstack: ms.get(c.day)!, ret1: [c.old.ret1, c.now.ret1] });
      }
      out.same += r.same;
      out.apart += r.apart;
      for (const u of r.unmeasured) {
        const k = u.why.replace(/\d{4}-\d{2}-\d{2}/g, "<day>");
        out.unmeasured[k] = (out.unmeasured[k] ?? 0) + 1;
      }
      for (const a of r.added) adds.push({ symbol: s, ...a });
      for (const c of r.changed) {
        changes.push({ symbol: s, ...c });
        out.byWhy[c.why] = (out.byWhy[c.why] ?? 0) + 1;
      }
    }
  }
  out.changed = changes.length;
  out.added = adds.length;
  out.examples = changes.slice(0, 40).map((c) => ({ symbol: c.symbol, day: c.day, why: c.why, close: [c.old.close, c.now.close], ret1: [c.old.ret1, c.now.ret1], ret5: [c.old.ret5, c.now.ret5], ret20: [c.old.ret20, c.now.ret20], z: [c.old.z, c.now.z] }));
  const moved = changes.filter((c) => c.old.close !== c.now.close);
  const show = (c: (typeof changes)[number]) => ({ symbol: c.symbol, day: c.day, close: [c.old.close, c.now.close], ret1: [c.old.ret1, c.now.ret1] });
  out.largest = [...moved].sort((a, b) => Math.abs(b.now.close / b.old.close - 1) - Math.abs(a.now.close / a.old.close - 1)).slice(0, 25).map(show);
  out.third = await thirdSource(sql, moved);
  if (opts.apply && changes.length) {
    for (let i = 0; i < changes.length; i += 500) {
      const part = changes.slice(i, i + 500).map((c) => ({ symbol: c.symbol, ...c.now }));
      const got = await sql.query<{ symbol: string }>(
        `update screen_days s set close = r.close, ret1 = r.ret1, ret5 = r.ret5, ret20 = r.ret20, z = r.z, surge = r.surge, plunge = r.plunge, high63 = r.high63, low63 = r.low63
         from jsonb_to_recordset($1::jsonb) as r(symbol text, day date, close float8, ret1 float8, ret5 float8, ret20 float8, z float8, surge boolean, plunge boolean, high63 boolean, low63 boolean)
         where s.symbol = r.symbol and s.day = r.day returning s.symbol`,
        [JSON.stringify(part)],
      );
      out.written += got.length;
    }
  }
  if (opts.apply && adds.length) {
    const got = await sql.query<{ symbol: string }>(
      `insert into screen_days (symbol, day, close, ret1, ret5, ret20, z, surge, plunge, high63, low63)
       select r.symbol, r.day, r.close, r.ret1, r.ret5, r.ret20, r.z, r.surge, r.plunge, r.high63, r.low63
       from jsonb_to_recordset($1::jsonb) as r(symbol text, day date, close float8, ret1 float8, ret5 float8, ret20 float8, z float8, surge boolean, plunge boolean, high63 boolean, low63 boolean)
       on conflict (symbol, day) do nothing returning symbol`,
      [JSON.stringify(adds)],
    );
    out.addedWritten = got.length;
  }
  if (opts.apply && (changes.length || adds.length)) {
    await keepChanges(sql, [
      ...changes.map((c) => ({ symbol: c.symbol, day: c.day, why: c.why, old: c.old, now: c.now, at: out.at })),
      ...adds.map((a) => ({ symbol: a.symbol, day: a.day, why: "a session filled in closes_daily, measured and added", old: null, now: a, at: out.at })),
    ]);
  }
  return out;
}

/** The changed closes beside Marketstack's stored bar of the same listing and session: a second opinion, read only. */
async function thirdSource(sql: Sql, moved: ReadonlyArray<{ symbol: string; day: string; old: ScanRow; now: ScanRow }>): Promise<ThirdSource> {
  const out: ThirdSource = { withBar: 0, newNearer: 0, oldNearer: 0, tie: 0, newEqual: 0, oldEqual: 0, oldNearerExamples: [] };
  for (let i = 0; i < moved.length; i += 1000) {
    const part = moved.slice(i, i + 1000);
    const symbols = [...new Set(part.map((c) => c.symbol))];
    const days = [...new Set(part.map((c) => c.day))];
    const bars = await sql.query<{ symbol: string; day: string; close: number }>(
      `select q.symbol, e.day::text as day, e.close from marketstack_queue q join marketstack_eod e on e.symbol = q.ms_symbol
       where q.scope = 'us' and q.symbol = any($1::text[]) and e.day = any($2::date[])`,
      [[...new Set([...symbols, ...symbols.map(dotted)])], days],
    );
    const at = new Map(bars.map((b) => [`${String(b.symbol).replace(/\./g, "-")}|${String(b.day).slice(0, 10)}`, Number(b.close)]));
    for (const c of part) {
      const m = at.get(`${c.symbol}|${c.day}`);
      if (!(m != null && m > 0)) continue;
      out.withBar++;
      const a = Math.abs(c.old.close / m - 1);
      const b = Math.abs(c.now.close / m - 1);
      if (a < 1e-6) out.oldEqual++;
      if (b < 1e-6) out.newEqual++;
      if (Math.abs(a - b) < 1e-9) out.tie++;
      else if (b < a) out.newNearer++;
      else {
        out.oldNearer++;
        if (out.oldNearerExamples.length < 20) out.oldNearerExamples.push({ symbol: c.symbol, day: c.day, old: c.old.close, now: c.now.close, marketstack: m });
      }
    }
  }
  return out;
}

async function keepChanges(sql: Sql, add: unknown[]): Promise<void> {
  const [row] = await sql.query<{ value: unknown }>("select value from kv where key = $1", [REPAIR_KEY]);
  const old = asJson<{ changes?: unknown[] }>(row?.value, {});
  const changes = [...add, ...(old.changes ?? [])].slice(0, KEEP_CHANGES);
  await sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at", [REPAIR_KEY, JSON.stringify({ ...old, changes })]);
}

/** Keeps a run's summary beside the changes (Data status and the integrator read it with ?only=pipeline7&read=1). */
export async function keepRun(sql: Sql, name: string, run: unknown): Promise<void> {
  const [row] = await sql.query<{ value: unknown }>("select value from kv where key = $1", [REPAIR_KEY]);
  const old = asJson<Record<string, unknown>>(row?.value, {});
  await sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at", [REPAIR_KEY, JSON.stringify({ ...old, [name]: run })]);
}

export async function readRepair(sql: Sql): Promise<unknown> {
  const [row] = await sql.query<{ value: unknown; at: string }>("select value, at from kv where key = $1", [REPAIR_KEY]);
  const v = asJson<Record<string, unknown>>(row?.value, {});
  const changes = Array.isArray(v.changes) ? v.changes : [];
  return { at: row?.at ?? null, ...v, changes: changes.slice(0, 200), changesKept: changes.length };
}
