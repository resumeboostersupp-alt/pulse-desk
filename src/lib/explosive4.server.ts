// Explosive round 4's collector steps (src/lib/explosive4.ts holds the rules; research/explosive4-design.md the design).
// NO NEW HOST. Everything is read from what other steps already stored:
//   kv "explosive-board-stage"   the Explosive board's session stage: each charted stock's bar features (x4, computed
//                                from the 2-year daily chart the board already reads) and the board's earnings dates;
//   kv "explosive-board"         names, price bands and prices of the board's rows;
//   kv "catalysts-next"          next earnings date (and lockups, splits) per stock;
//   FINRA short interest         the newest stored report and the one before (short-interest.server.ts);
//   kv "feed:squeeze-shortvol"   20 sessions of FINRA daily short-sale volume (squeeze-evidence.server.ts);
//   kv "options-chains"          the options collector's chain summaries (at-the-money straddle per watched stock);
//   kv "feed:deribit-vol"        Deribit's DVOL for Bitcoin and Ether (crypto-derivatives.server.ts);
//   kv "coverage-spikes"         the news coverage engine's spikes (coverage.server.ts);
//   kv "explosive4-assets"       the coin and futures vectors the breakout collector computes after its reads.
// It writes kv "explosive4-view" (the page's one read), the forward record (estimates kind "explosive4-day", register
// 2026-12-08-explosive4-forward and -implied-forward) once per group and session, and kv "explosive4-tally". Grading
// reads closes through the Explosive board's Yahoo spark reader (its refusal records honoured and written).
import type { Sql } from "./db.ts";
import { nextSession } from "./nyse-calendar.ts";
import { sessionsAway } from "./catalysts.ts";
import { shortVolTrend, type ShortVolStore } from "./squeeze-v2.ts";
import { percentileRanks } from "./squeeze.ts";
import type { ChainSummary } from "./options-activity.ts";
import type { CoverageStore } from "./coverage.ts";
import type { DeribitVol } from "./outside/deribit-vol.ts";
import { explosive4Assets, explosive4Stocks } from "./explosive4-results.ts";
import {
  stocksToKeep,
  ASSET_FEATURES,
  ASSET_FEATURE_WORDS,
  E4,
  E4_ASSETS_KEY,
  E4_DAY_KIND,
  E4_FIRST_RECORD_DAY,
  E4_TALLY_KEY,
  E4_VIEW_KEY,
  STOCK_FEATURES,
  STOCK_FEATURE_WORDS,
  e4LabelAfter,
  e4Tally,
  impliedBigChance,
  scoreFrozen,
  stockVector,
  topReasons,
  touchChance,
  volFromStraddle,
  type AssetClass,
  type E4Chip,
  type E4Day,
  type E4Group,
  type E4Outcome,
  type E4RecRow,
  type E4Row,
  type E4Tally,
  type E4View,
  type FrozenModel,
} from "./explosive4.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** What the board's stage keeps per charted stock (explosive-board.server.ts; only the parts read here). */
type StageLite = { day: string; earnings: Record<string, string> | null; bars: Record<string, { day: string; close: number; x4?: number[] | null }> };
type BoardLite = { day: string | null; rows: Array<{ s: string; n: string; band: "under10" | "10to50" | "50plus"; price: number }> };
type Lite = { e?: [string, "b" | "a" | "-", 0 | 1]; x?: string; s?: [string, string]; i?: string };
type NextStore = { at: string; day: string; recs: Record<string, Lite> };
export type AssetStoreE4 = { day: string; at: string; rows: Array<{ id: string; yahoo: string; name: string; cls: AssetClass; barDay: string; close: number; x: number[]; sd: number; thr: number }> };

const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;
const norm = (s: string) => s.trim().toUpperCase().replace(/[./ ]/g, "-");
const DAY_MS = 86400_000;

function groupOf(h: typeof explosive4Stocks, g: E4Group) {
  return h.status === "scored" ? (h.groups.find((x) => x.group === g) ?? null) : null;
}

/** Earnings sessions ahead (1..10) and sessions since (0..2) from the stored next date and the board's calendar. */
export function earningsParts(day: string, lite: Lite | undefined, boardDate: string | null | undefined): { ahead: number | null; since: number | null; date: string | null; what: string | null } {
  const dates: Array<{ d: string; what: string }> = [];
  if (lite?.e?.[0]) dates.push({ d: lite.e[0], what: lite.e[2] ? "earnings (confirmed)" : "earnings (estimated)" });
  if (boardDate) dates.push({ d: boardDate, what: "earnings (stored calendar)" });
  let ahead: number | null = null;
  let since: number | null = null;
  let date: string | null = null;
  let what: string | null = null;
  for (const x of dates) {
    if (x.d > day) {
      const n = sessionsAway(day, x.d, 30);
      if (n >= 1 && n <= 10 && (ahead == null || n < ahead)) {
        ahead = n;
        date = x.d;
        what = x.what;
      }
    } else {
      const n = sessionsAway(x.d, day, 10);
      if (n <= 2 && (since == null || n < since)) since = n;
    }
  }
  return { ahead, since, date, what };
}

/** The options market's implied chance of a 25% move in 10 sessions from a stored chain summary (null without one). */
export function impliedFromChain(c: ChainSummary | null | undefined, day: string): E4Row["implied"] {
  const m = c?.move;
  if (!m || !(m.move > 0)) return null;
  const days = Math.round((Date.parse(`${m.expiry}T21:00:00Z`) - Date.parse(`${day}T21:00:00Z`)) / DAY_MS);
  if (!(days >= 5)) return null;
  const vol = volFromStraddle(m.move, days);
  const p = impliedBigChance(vol, E4.stockH, E4.stockMove, 252);
  if (!Number.isFinite(p)) return null;
  return { p, source: `options chain (${c!.source === "alpaca" ? "Alpaca, 15 minutes late" : "Cboe"}): at-the-money straddle to ${m.expiry}`, asOf: c!.asOf ?? c!.at, detail: `straddle ${pct(m.move, 1)} of the price over ${days} days = about ${pct(vol)} a year` };
}

/** Bitcoin's or Ether's implied chance of its 2-sigma 10-day move from Deribit's DVOL. */
export function impliedFromDvol(d: DeribitVol | null | undefined, thr: number, at: number | null): E4Row["implied"] {
  if (!d?.dvol || !(d.dvol > 0)) return null;
  const p = touchChance(d.dvol / 100 / Math.sqrt(365), E4.assetH, thr, thr);
  return Number.isFinite(p) ? { p, source: "Deribit DVOL (30-day implied volatility index)", asOf: at ? new Date(at).toISOString() : null, detail: `DVOL ${d.dvol.toFixed(0)}% a year` } : null;
}

function frozenFor(g: E4Group): FrozenModel | null {
  const h = g === "stocks" ? explosive4Stocks : explosive4Assets;
  return groupOf(h, g)?.frozen ?? null;
}

/** Score the board's charted stocks. Pure apart from its inputs (tested). */
export function stockRows(args: { stage: StageLite | null; board: BoardLite | null; next: NextStore | null; si: { rows: Record<string, unknown[]>; prior?: { rows: Record<string, unknown[]> } | null; date?: string } | null; sv: ShortVolStore | null; chains: Record<string, ChainSummary> | null; coverage: CoverageStore | null; frozen: FrozenModel | null }): { day: string | null; rows: E4Row[]; scored: number } {
  const { stage, frozen } = args;
  if (!stage || !frozen) return { day: stage?.day ?? null, rows: [], scored: 0 };
  const day = stage.day;
  const boardRows = new Map((args.board?.rows ?? []).map((r) => [r.s, r]));
  // Days-to-cover ranks across the stored report (as squeeze.server's dtcRanks).
  const siRows = args.si?.rows ?? {};
  const syms: string[] = [];
  const vals: Array<number | null> = [];
  for (const [s, r] of Object.entries(siRows)) {
    const d = r[3] as number | null;
    if (d == null || !(d >= 0) || d >= 999.99) continue;
    syms.push(s);
    vals.push(d);
  }
  const ranks = percentileRanks(vals);
  const rankOf = new Map(syms.map((s, i) => [s, ranks[i] as number]));
  const spikes = new Map((args.coverage?.spikes ?? []).filter((c) => c.kind === "company").map((c) => [c.subject.toUpperCase(), c]));
  const out: E4Row[] = [];
  for (const [s, b] of Object.entries(stage.bars ?? {})) {
    const bar = b?.x4;
    if (!bar || bar.length !== 12 || !bar.every(Number.isFinite)) continue;
    const k = norm(s);
    const si = siRows[k] as [number, number | null, unknown, number | null] | undefined;
    const trend = shortVolTrend(s, args.sv);
    const e = earningsParts(day, args.next?.recs[s], stage.earnings?.[s] ?? null);
    const x = stockVector(bar, {
      earnAhead: e.ahead,
      earnSince: e.since,
      svRise: trend ? trend.r5 - trend.r20 : null,
      dtcRank: rankOf.get(k) ?? null,
      siChange: si && si[1] != null && si[1] > 0 && si[0] > 0 ? Math.log(si[0] / si[1]) : null,
    });
    const sc = scoreFrozen(frozen, x);
    const br = boardRows.get(s);
    const context: E4Chip[] = [];
    if (si && si[3] != null && si[3] < 999.99) context.push({ label: "Days to cover", value: `${(si[3] as number).toFixed(1)} days${si[1] != null && si[1] > 0 ? `, shorts ${si[0] >= si[1] ? "up" : "down"} ${pct(Math.abs(si[0] / si[1] - 1))}` : ""}`, source: "FINRA short interest", asOf: args.si?.date ?? null });
    if (trend) context.push({ label: "Short-sale share of volume", value: `${pct(trend.r5)} this week vs ${pct(trend.r20)} over 20 days`, source: "FINRA daily short-sale volume", asOf: trend.to });
    const cov = spikes.get(s.toUpperCase());
    if (cov) context.push({ label: "News coverage spike", value: `${cov.n24} stories in 24 hours (usual ${cov.usual.toFixed(1)})`, source: "the site's own headlines", asOf: args.coverage?.at ?? null });
    const lite = args.next?.recs[s];
    if (lite?.i) {
      const lock = new Date(Date.parse(`${lite.i}T00:00:00Z`) + 180 * DAY_MS).toISOString().slice(0, 10);
      if (lock >= day && sessionsAway(day, lock, 40) <= 20) context.push({ label: "IPO lockup ends (estimated)", value: lock, source: "stored IPO date + 180 days", asOf: args.next?.at ?? null });
    }
    out.push({
      id: s,
      yahoo: s,
      name: br?.n ?? s,
      group: "stocks",
      cls: "stock",
      band: br?.band ?? (b.close < 10 ? "under10" : b.close < 50 ? "10to50" : "50plus"),
      price: br?.price ?? b.close,
      barDay: b.day ?? day,
      p: sc.p,
      movePct: E4.stockMove * 100,
      reasons: topReasons(STOCK_FEATURES, STOCK_FEATURE_WORDS, sc.contrib, x, frozen.w),
      catalyst: e.date && e.what ? { what: e.what, date: e.date, source: e.what.includes("stored calendar") ? "the site's stored earnings calendar" : "stored catalysts" } : null,
      implied: impliedFromChain(args.chains?.[s], day),
      context,
    });
  }
  out.sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : 1));
  return { day, rows: out, scored: out.length };
}

/** Score the stored coin and futures vectors. Pure apart from its inputs (tested). */
export function assetRows(args: { store: AssetStoreE4 | null; dvol: { at: number | null; data: DeribitVol[] } | null; coins: FrozenModel | null; futures: FrozenModel | null }): { day: string | null; rows: E4Row[]; scored: number } {
  const st = args.store;
  if (!st) return { day: null, rows: [], scored: 0 };
  const out: E4Row[] = [];
  for (const r of st.rows) {
    const group: E4Group = r.cls === "coin" ? "coins" : "futures";
    const frozen = group === "coins" ? args.coins : args.futures;
    if (!frozen || r.x.length !== ASSET_FEATURES.length || !r.x.every(Number.isFinite)) continue;
    const sc = scoreFrozen(frozen, r.x);
    const coin = r.id.replace(/-USD$/, "");
    const dv = group === "coins" && (coin === "BTC" || coin === "ETH") ? (args.dvol?.data ?? []).find((d) => d.coin === coin) : null;
    out.push({
      id: r.id,
      yahoo: r.yahoo,
      name: r.name,
      group,
      cls: r.cls,
      band: null,
      price: r.close,
      barDay: r.barDay,
      p: sc.p,
      movePct: (Math.exp(r.thr) - 1) * 100,
      reasons: topReasons(ASSET_FEATURES, ASSET_FEATURE_WORDS, sc.contrib, r.x, frozen.w),
      catalyst: null,
      implied: dv ? impliedFromDvol(dv, r.thr, args.dvol?.at ?? null) : null,
      context: [],
    });
  }
  out.sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : 1));
  return { day: st.day, rows: out, scored: out.length };
}

export async function buildE4View(sql: Sql, now: Date): Promise<E4View> {
  const [stage, board, next, sv, chains, coverage, assets, dvol] = await Promise.all([
    kvGet<StageLite>(sql, "explosive-board-stage"),
    kvGet<BoardLite>(sql, "explosive-board"),
    kvGet<NextStore>(sql, "catalysts-next"),
    kvGet<ShortVolStore>(sql, "feed:squeeze-shortvol"),
    kvGet<Record<string, ChainSummary>>(sql, "options-chains"),
    kvGet<CoverageStore>(sql, "coverage-spikes"),
    kvGet<AssetStoreE4>(sql, E4_ASSETS_KEY),
    kvGet<{ at?: number; data?: DeribitVol[] | null }>(sql, "feed:deribit-vol"),
  ]);
  let si: Awaited<ReturnType<typeof import("./short-interest.server.ts").newestStoredRows>> = null;
  try {
    si = await (await import("./short-interest.server.ts")).newestStoredRows(sql, { prior: true });
  } catch {
    si = null;
  }
  const st = stockRows({ stage, board, next, si: si ? { rows: si.rows as unknown as Record<string, unknown[]>, date: si.meta.date } : null, sv, chains, coverage, frozen: frozenFor("stocks") });
  const as = assetRows({ store: assets, dvol: dvol ? { at: dvol.at ?? null, data: dvol.data ?? [] } : null, coins: frozenFor("coins"), futures: frozenFor("futures") });
  return {
    v: 1,
    builtAt: now.toISOString(),
    stocks: { ...st, note: !stage ? "The Explosive board has not read any charts yet." : st.scored ? null : "No charted stock carries the bar readings yet (they are added as the board reads each chart)." },
    assets: { ...as, note: !assets ? "The breakout collector has not stored the coin and futures readings yet." : null },
  };
}

function dueAt(group: E4Group, day: string): string {
  if (group === "stocks") {
    let d = day;
    for (let k = 0; k < E4.stockH + 1; k++) d = nextSession(d);
    return `${d}T21:00:00.000Z`;
  }
  return new Date(Date.parse(`${day}T23:00:00Z`) + 16 * DAY_MS).toISOString();
}

export function recordOf(view: E4View, group: E4Group): E4Day | null {
  const part = group === "stocks" ? view.stocks : view.assets;
  if (!part.day) return null;
  const rows = part.rows.filter((r) => r.group === group);
  if (!rows.length) return null;
  const recRows: E4RecRow[] = rows.map((r) => [r.id, r.yahoo, Math.round(r.p * 1e6) / 1e6, r.implied ? Math.round(r.implied.p * 1e6) / 1e6 : null, group === "stocks" ? E4.stockMove : Math.log(1 + r.movePct / 100), r.barDay]);
  return { day: part.day, group, v: groupOf(group === "stocks" ? explosive4Stocks : explosive4Assets, group)?.frozen?.month ?? "–", rows: recRows };
}

/**
 * Collector step: build the view and, once a session's lists are complete (the board's record written; the breakout
 * collector's day stored), write each group's forward record once (on conflict do nothing).
 */
export async function collectExplosive4(sql: Sql, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const view = await buildE4View(sql, now);
  const stage = await kvGet<{ day?: string; built?: boolean }>(sql, "explosive-board-stage");
  // Until the board finishes the session, the last finished stock list stays on show (explosive4.ts stocksToKeep).
  const prev = await kvGet<E4View>(sql, E4_VIEW_KEY).catch(() => null);
  view.stocks = stocksToKeep(prev?.stocks, view.stocks, !!stage?.built && stage.day === view.stocks.day);
  await kvSet(sql, E4_VIEW_KEY, view);
  const notes: string[] = [`${view.stocks.scored} stocks, ${view.assets.scored} coins and futures scored`];
  for (const g of ["stocks", "coins", "futures"] as const) {
    const rec = recordOf(view, g);
    if (!rec || rec.day < E4_FIRST_RECORD_DAY) continue;
    // Stocks: only once the board has finished the session (its own record written), so the list is the whole list.
    if (g === "stocks" && !(stage?.built && stage.day === rec.day)) continue;
    const res = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${E4_DAY_KIND}, ${g}, ${rec.day}, ${dueAt(g, rec.day)}::timestamptz, ${rec.rows.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
    if (res.length) notes.push(`${g} record for ${rec.day} written (${rec.rows.length} rows)`);
  }
  return `explosive4: ${notes.join("; ")}`;
}

type GradeOpts = { now?: Date; budgetMs?: number; fetch?: (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>; pauseMs?: number };

/** Grade due records (one a run): read each row's closes through the board's spark reader and label it once. */
export async function gradeExplosive4(sql: Sql, opts: GradeOpts = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const until = Date.now() + Math.max(0, opts.budgetMs ?? 15_000);
  const due = await sql<{ id: number; subject: string; slot: string; detail: unknown }>`select id, subject, slot, detail from estimates where kind = ${E4_DAY_KIND} and graded_at is null and due_at < ${now.toISOString()}::timestamptz order by slot limit 1`;
  let note = "nothing due";
  if (due.length) {
    const { spark, yahooStop, Refused, YAHOO_REFUSAL_KEY } = await import("./explosive-board.server.ts");
    const stop = await yahooStop(sql, now.getTime());
    if (stop) note = `grading paused: ${stop}`;
    else {
      const rec = asJson<E4Day>(due[0].detail);
      const fetcher = opts.fetch ?? ((url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => fetch(url, init));
      const big: Record<string, 0 | 1> = {};
      let tried = 0;
      let refused = false;
      const syms = [...new Set(rec.rows.map((r) => r[1]))];
      while (tried < syms.length && Date.now() < until) {
        const chunk = syms.slice(tried, tried + 20);
        try {
          const got = await spark(fetcher, chunk);
          for (const r of rec.rows) {
            if (!chunk.includes(r[1])) continue;
            const ser = got.get(r[1]);
            const l = ser ? e4LabelAfter(ser.days, ser.closes, r[5], r[4], rec.group !== "stocks") : null;
            if (l != null) big[r[0]] = l;
          }
        } catch (e) {
          if (e instanceof Refused) {
            await kvSet(sql, YAHOO_REFUSAL_KEY, { host: "query1.finance.yahoo.com", status: e.status, at: now.toISOString() });
            note = `grading stopped: ${e.message}`;
            refused = true;
            break;
          }
        }
        tried += chunk.length;
        await new Promise((r) => setTimeout(r, opts.pauseMs ?? 1000));
      }
      if (!refused && tried >= syms.length) {
        const missing = rec.rows.filter((r) => big[r[0]] == null).length;
        const out: E4Outcome = { gradedAt: now.toISOString(), big, missing };
        // A record with no price at all waits up to 10 days for one, then closes.
        const nothing = rec.rows.length > 0 && missing === rec.rows.length;
        if (!nothing || now.getTime() - Date.parse(`${rec.day}T00:00:00Z`) > 30 * DAY_MS) {
          await sql`update estimates set graded_at = now(), hit = ${null}, outcome = ${JSON.stringify(nothing ? { noPrice: true } : out)}::jsonb where id = ${due[0].id} and graded_at is null`;
          note = `${rec.group} ${rec.day} graded (${rec.rows.length - missing} of ${rec.rows.length} priced)`;
        } else note = `${rec.group} ${rec.day}: no prices yet`;
      } else if (!refused) note = `${rec.group} ${rec.day}: ${tried} of ${syms.length} read, the rest next run`;
    }
  }
  const tally = await refreshE4Tally(sql, now);
  return `explosive4 grading: ${note}; ${tally.groups.map((g) => `${g.group} ${g.graded} graded`).join(", ")}`;
}

export async function refreshE4Tally(sql: Sql, now: Date): Promise<E4Tally> {
  const rows = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${E4_DAY_KIND} and slot >= ${E4_FIRST_RECORD_DAY} order by slot`;
  const days = rows.map((r) => {
    const o = r.outcome == null ? null : asJson<E4Outcome & { noPrice?: boolean }>(r.outcome);
    return { rec: asJson<E4Day>(r.detail), out: o && !o.noPrice ? o : null };
  });
  const tally = e4Tally(days, now.toISOString());
  await kvSet(sql, E4_TALLY_KEY, tally);
  return tally;
}

/** The page's one read. */
export async function readE4(sql: Sql): Promise<{ view: E4View | null; tally: E4Tally | null }> {
  const [view, tally] = await Promise.all([kvGet<E4View>(sql, E4_VIEW_KEY), kvGet<E4Tally>(sql, E4_TALLY_KEY)]);
  return { view, tally };
}

/** Kept for the breakout collector: the vectors of one session's coin and futures reads. */
export function assetStoreOf(day: string, at: string, reads: ReadonlyArray<{ id: string; name: string; kind: string; barDay: string; close: number; x4?: { cls: AssetClass; x: number[]; sd: number; thr: number; yahoo: string } | null }>): AssetStoreE4 {
  return {
    day,
    at,
    rows: reads.filter((r) => r.x4).map((r) => ({ id: r.id, yahoo: r.x4!.yahoo, name: r.name, cls: r.x4!.cls, barDay: r.barDay, close: r.close, x: r.x4!.x, sd: r.x4!.sd, thr: r.x4!.thr })),
  };
}

