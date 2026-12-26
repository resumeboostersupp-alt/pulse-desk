// The forward record of the one direction cell that passed on history: commodities, 10 sessions, the walk-forward
// logistic (2026-12-07-explosive-direction-logit-history). Register 2026-12-07-explosive-direction-commodity-forward,
// written before this file existed. Collector step "explosive direction record" writes, after each close and before
// the next open, every commodity future on the frozen breakout list with its close and, after an unusual move (the
// list's rule), the stored final fit's call; it never rewrites a day. "grade explosive direction" grades a day from the
// record written 10 sessions later (its stored closes), so it reads no host of its own.
// Inputs come from readers the site already runs: the Futures tab's year of Yahoo closes (tab-extras), the breakout
// collector's after-close readings (kv explosive-asset-readings) and the Sentiment tab's VIX feed. Nothing here is advice.
import type { Sql } from "./db.ts";
import { lastClosedSession, nextSession } from "./nyse-calendar.ts";
import { afterClose, SETTLE_MINUTES } from "./collector-rules.ts";
import { breakoutForwardList } from "./breakout-forward-list.ts";
import { ASSET_READINGS_KEY, assetGroup, type AssetStore } from "./explosive-v3.ts";
import { featuresOf, liveInputs, passedLogit, predictLogit, vixPctAt, DIR_RULE, type DirModelResults } from "./explosive-direction.ts";
import type { ExtraRow, BoardItem } from "./tab-extras.server.ts";
import type { DayValue } from "./sentiment-gauges.ts";

export const FORWARD_ID = "2026-12-07-explosive-direction-commodity-forward";
export const KIND = "explosive-direction-day";
export const FIRST_DAY = "2026-12-08";
export const H = 10;
export const COST = DIR_RULE.costFutures;
export const JUDGE_AT = 150;
export const JUDGE_BY = "2027-12-31";
const GIVE_UP_DAYS = 45;

/** kj and s0 (e2e9, 2026-12-26-e2e9-futures-tab-kept-rolls-direction, descriptive): on a row whose market had kept contract
 *  rolls laid on its closes, how many, and the event sign the same rule gives without them. Absent otherwise. */
export type DirRow = { id: string; close: number; s: 1 | -1 | 0; p: number | null; call: 1 | -1 | 0; kj?: number; s0?: 1 | -1 | 0 };
export type DirDay = { registerId: string; day: string; fitAt: string; rows: DirRow[] };
export type DirGraded = { day: string; calls: Array<{ id: string; call: 1 | -1; s: 1 | -1; r: number }> };

/** The commodity futures of the frozen breakout list, as the Futures tab's items. */
export function commodityItems(): BoardItem[] {
  return breakoutForwardList.markets.filter(([id, , , kind]) => kind === "futures" && assetGroup(id, "futures") === "commodity").map(([id, yahoo, name]) => ({ id, symbol: id, name, feed: yahoo }));
}

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** The list's event rule from the Futures tab's figures: a 2-sd day (20-day realized volatility) or the year's edge. */
export function isEventRow(r: ExtraRow): 1 | -1 | 0 {
  const d1 = r.changes?.d1;
  if (!fin(d1) || d1 === 0) return 0;
  const s: 1 | -1 = d1 > 0 ? 1 : -1;
  const sd = fin(r.vol20) ? r.vol20 / Math.sqrt(252) : NaN;
  if (fin(sd) && sd > 0 && Math.abs(Math.log(1 + d1)) >= DIR_RULE.eventMove * sd) return s;
  const p = r.changes.place52;
  return fin(p) && (p >= DIR_RULE.yearEdgeHigh || p <= DIR_RULE.yearEdgeLow) ? s : 0;
}

/** One session's rows (pure): every commodity with a close for `day`; a call only after an event, with the reading. */
export function directionRows(day: string, extras: readonly ExtraRow[], assets: AssetStore | null, vixPct: number | null, logit: DirModelResults): DirRow[] {
  const lg = passedLogit(logit, "commodity");
  const byId = new Map((assets?.day === day ? assets.rows : []).map((r) => [r.id.toUpperCase(), r]));
  const out: DirRow[] = [];
  for (const r of extras) {
    const at = r.changes?.lastAt;
    if (!fin(r.changes?.price) || !fin(at) || new Date(at).toISOString().slice(0, 10) !== day) continue;
    const s = isEventRow(r);
    const reading = byId.get(r.id.toUpperCase())?.reading ?? null;
    let p: number | null = null;
    let call: DirRow["call"] = 0;
    if (s && lg && lg.cell.h === H && reading && fin(reading.r63) && fin(reading.sd)) {
      p = predictLogit(lg.fit, featuresOf(liveInputs("commodity", r.changes.d1, r.changes.place52, reading, vixPct)));
      call = p > 0.5 ? s : p < 0.5 ? ((-s) as 1 | -1) : 0;
    }
    out.push({ id: r.id, close: r.changes.price as number, s, p: p == null ? null : Math.round(p * 1e4) / 1e4, call, ...keptJoinFields(r) });
  }
  return out;
}

/** e2e9 (2026-12-26-e2e9-futures-tab-kept-rolls-direction): kj and s0 for a row with kept rolls laid, else nothing (pure). */
export function keptJoinFields(r: ExtraRow): Pick<DirRow, "kj" | "s0"> {
  const kj = r.rollsJoined?.length ?? 0;
  if (!kj || !r.withoutKept) return {};
  return { kj, s0: isEventRow({ ...r, vol20: r.withoutKept.vol20, changes: { ...r.changes, place52: r.withoutKept.place52 } }) };
}

/** Grades a day from the record written H sessions later (pure). Calls without a later close are left out. */
export function gradeDirection(rec: DirDay, later: DirDay): DirGraded {
  const closes = new Map(later.rows.map((r) => [r.id, r.close]));
  const calls: DirGraded["calls"] = [];
  for (const r of rec.rows) {
    const c = closes.get(r.id);
    if (!r.call || !r.s || !fin(c) || !(r.close > 0)) continue;
    calls.push({ id: r.id, call: r.call, s: r.s, r: c / r.close - 1 });
  }
  return { day: rec.day, calls };
}

export function sessionsAfter(day: string, n: number): string {
  let d = day;
  for (let k = 0; k < n; k++) d = nextSession(d);
  return d;
}

export type DirectionDeps = {
  futures?: (items: BoardItem[]) => Promise<ExtraRow[]>;
  assets?: (sql: Sql) => Promise<AssetStore | null>;
  vix?: () => Promise<DayValue[] | null>;
  logit?: () => Promise<DirModelResults>;
};

async function realFutures(items: BoardItem[]): Promise<ExtraRow[]> {
  const { loadFuturesExtra } = await import("./tab-extras.server.ts");
  return (await loadFuturesExtra({ items })).rows;
}
async function realAssets(sql: Sql): Promise<AssetStore | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${ASSET_READINGS_KEY}`;
  if (!row) return null;
  return (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as AssetStore;
}
async function realVix(sql: Sql): Promise<DayValue[] | null> {
  const { loadVixFamily } = await import("./sentiment-gauges.server.ts");
  return (await loadVixFamily({ sql })).data?.["^VIX"] ?? null;
}

/** Collector step "explosive direction record": after the close, before the next open. Never rewrites a day. */
export async function collectDirectionRecord(sql: Sql, opts: { now?: Date; deps?: DirectionDeps } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const deps = opts.deps ?? {};
  const day = lastClosedSession(now.getTime(), SETTLE_MINUTES);
  if (day < FIRST_DAY) return `explosive direction record: first record is ${FIRST_DAY}`;
  if (!afterClose(now.getTime())) return "explosive direction record: waiting for the close";
  if (now.toISOString() >= `${nextSession(day)}T13:30:00.000Z`) return `explosive direction record: the window for ${day} has shut`;
  const [have] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${KIND} and slot = ${day}`;
  if ((have?.n ?? 0) > 0) return `explosive direction record: ${day} already written`;
  const logit = deps.logit ? await deps.logit() : (await import("./explosive-direction-results.ts")).explosiveDirectionLogit;
  const assets = await (deps.assets ?? realAssets)(sql).catch(() => null);
  if (assets?.day !== day) return `explosive direction record: the after-close readings for ${day} are not written yet; waiting`;
  const extras = await (deps.futures ?? realFutures)(commodityItems());
  const vix = await (deps.vix ?? (() => realVix(sql)))().catch(() => null);
  const vixVals = (vix ?? []).filter(([d]) => d <= day).map(([, v]) => v);
  const vixPct = vixVals.length ? vixPctAt(vixVals, vixVals.length - 1) : null;
  const rows = directionRows(day, extras, assets, vixPct, logit);
  if (rows.length < Math.ceil(commodityItems().length / 2)) return `explosive direction record: only ${rows.length} commodities have ${day}'s close yet; waiting`;
  const fitAt = (await import("./explosive-direction-results.ts")).explosiveDirectionResults.generatedAt;
  const rec: DirDay = { registerId: FORWARD_ID, day, fitAt, rows };
  const due = `${sessionsAfter(day, H)}T23:00:00.000Z`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${KIND}, ${"explosive-direction"}, ${day}, ${due}::timestamptz, ${rows.filter((r) => r.call).length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
  return `explosive direction record: ${rows.length} commodities, ${rows.filter((r) => r.call).length} calls written for ${day}`;
}

/** Collector step "grade explosive direction": a due day graded from the record written 10 sessions later. */
export async function gradeDirectionRecord(sql: Sql, opts: { now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const due = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${KIND} and graded_at is null and due_at <= ${now.toISOString()}::timestamptz order by slot limit 1`;
  if (!due.length) return "grade explosive direction: nothing due";
  const parse = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v) as DirDay;
  const rec = parse(due[0].detail);
  const target = sessionsAfter(rec.day, H);
  const [later] = await sql<{ detail: unknown }>`select detail from estimates where kind = ${KIND} and slot = ${target}`;
  if (!later) {
    if (Date.parse(`${rec.day}T00:00:00Z`) < now.getTime() - GIVE_UP_DAYS * 86400_000) {
      await sql`update estimates set graded_at = ${now.toISOString()}::timestamptz, outcome = ${JSON.stringify({ gaveUp: true, missing: target })}::jsonb where kind = ${KIND} and slot = ${rec.day}`;
      return `grade explosive direction: gave up on ${rec.day} (no record for ${target})`;
    }
    return `grade explosive direction: waiting for the ${target} record`;
  }
  const g = gradeDirection(rec, parse(later.detail));
  await sql`update estimates set graded_at = ${now.toISOString()}::timestamptz, outcome = ${JSON.stringify(g)}::jsonb where kind = ${KIND} and slot = ${rec.day}`;
  return `grade explosive direction: ${rec.day} graded (${g.calls.length} calls)`;
}

export type DirectionTally = { written: number; graded: number; calls: number; hit: number | null; mean: number | null; first: string | null; judgeAt: number; judgeBy: string };

/** For the page and the ledger: days written and graded, graded calls, hit rate and mean after cost (nothing judged here). */
export async function readDirectionTally(sql: Sql): Promise<DirectionTally> {
  const rows = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${KIND} order by slot`;
  let graded = 0;
  const xs: number[] = [];
  let hits = 0;
  for (const r of rows) {
    const o = r.outcome == null ? null : ((typeof r.outcome === "string" ? JSON.parse(r.outcome) : r.outcome) as Partial<DirGraded>);
    if (!o?.calls) continue;
    graded++;
    for (const c of o.calls) {
      const x = c.call * c.r;
      if (x > 0) hits++;
      xs.push(x - COST);
    }
  }
  return { written: rows.length, graded, calls: xs.length, hit: xs.length ? hits / xs.length : null, mean: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, first: rows[0]?.slot ?? null, judgeAt: JUDGE_AT, judgeBy: JUDGE_BY };
}
