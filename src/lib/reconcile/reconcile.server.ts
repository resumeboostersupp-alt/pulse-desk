// The nightly reconciliation's reads (pipeline4; pure comparisons in reconcile.ts). Store only: every copy is read from
// the database (tables and kv), no outside host is asked. Run by GET /api/collect?only=reconcile (the nightly
// workflow .github/workflows/reconcile.yml, inside the write window); the result is kept in kv "reconcile:v1" (one
// row, overwritten) for Data status, and answered to the workflow, which opens one issue per kind newly apart.
import { bySubject, reconcileKind, symbolKey, type KindResult, type ReconcileView, type Subject } from "./reconcile.ts";
import { BACKDROP } from "../after-hours.ts";
import { centRounded, commodRows, dividendCause, dividendSubjects, futuresSubjects, qualitySubjects, type AgreeLite, type DivLite, type MsDividend, type YSplit } from "./wider.ts";
import type { PriceRow } from "../outside/commodities.ts";
import type { SecondRow } from "../commodity-second.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const RECONCILE_KEY = "reconcile:v1";

type DayQuotes = { day: string; rows: Record<string, [number, number | null, number | null]> };
type BoardCopy = { at: number; rows: Array<{ id?: string; symbol?: string; price?: number; change?: number; asOf?: number }> };
type AfterHours = { backdrop?: Array<{ id: string; move: number | null; lastAt: number | null; basis?: string }> };

const asJson = <T,>(v: unknown): T | null => {
  if (typeof v !== "string") return (v as T) ?? null;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};
async function kv<T>(sql: Sql, key: string): Promise<T | null> {
  const rows = await sql.query<{ value: unknown }>(`select value from kv where key = $1`, [key]).catch(() => [] as Array<{ value: unknown }>);
  return rows[0] ? asJson<T>(rows[0].value) : null;
}
const num = (v: unknown): number | null => (v == null ? null : Number.isFinite(Number(v)) ? Number(v) : null);
function chunks<T>(xs: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/**
 * The index day change on the board (its kv copy, board-quotes:v1:all) against the overnight backdrop's (kv
 * after-hours-scan), when both were read within two hours of each other: the same session measured twice. Pure.
 * Only the backdrop's "day change" lines (Asia and Europe indexes) are compared. Its futures and coins are measured
 * "since 16:00" (the move after New York's close), while the board's futures change runs from the previous settle: on
 * 2026-12-18 NQ=F read +2.67% on the board and -0.01% in the backdrop, two different windows (tabs19 item 0).
 */
export function indexChanges(board: BoardCopy | null, ah: AfterHours | null): Subject[] {
  return indexChangesRead(board, ah).subjects;
}

/**
 * pipeline11: indexChanges with the reason when it compares nothing, so a pair of stores that no longer meet reads as
 * blind and says which side is missing or how far apart the two reads are (the board's copy is written only when
 * someone views the page, tabs17), never as clean. Pure.
 */
export function indexChangesRead(board: BoardCopy | null, ah: AfterHours | null): { subjects: Subject[]; nothing: string | null } {
  const iso = (ms: number | null | undefined) => (ms != null && Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "no time");
  if (!board?.rows) return { subjects: [], nothing: "no board copy stored (kv board-quotes:v1:all; only a page view writes it)" };
  if (!ah?.backdrop) return { subjects: [], nothing: "no overnight backdrop stored (kv after-hours-scan)" };
  const out: Subject[] = [];
  const missed: string[] = [];
  let lines = 0;
  for (const b of ah.backdrop) {
    const basis = b.basis ?? BACKDROP.find((d) => d.id === b.id)?.basis;
    if (basis !== "day change") continue;
    lines++;
    if (b.move == null || b.lastAt == null) {
      missed.push(`${b.id}: no move in the backdrop`);
      continue;
    }
    const q = board.rows.find((r) => r.id === b.id || r.symbol === b.id);
    const at = q?.asOf ?? board.at;
    if (!q || q.change == null || !Number.isFinite(q.change)) {
      missed.push(`${b.id}: not on the board copy`);
      continue;
    }
    if (Math.abs(at - b.lastAt) > 2 * 3_600_000) {
      missed.push(`${b.id}: board ${iso(at)}, backdrop ${iso(b.lastAt)}`);
      continue;
    }
    out.push({ subject: b.id, day: new Date(b.lastAt).toISOString().slice(0, 10), copies: [{ where: "board", value: q.change }, { where: "overnight backdrop", value: b.move }] });
  }
  if (out.length) return { subjects: out, nothing: null };
  if (!lines) return { subjects: [], nothing: "the backdrop holds no index day-change line" };
  return { subjects: [], nothing: `the two copies never met (board copy read ${iso(board.at)}): ${missed.slice(0, 6).join("; ")}` };
}

/**
 * pipeline11: the board's index rows from every kept copy (kv board-quotes:v1:all and the per-kind copies a page asks
 * for, board-quotes:v1:futures among them), each row from the newest copy that holds it. Only "all" was read: on
 * 2026-12-22 the newest copy was the stocks' alone (1,935 quotes, all equity, Data status' feed check), so the indexes
 * came from an older whole-board copy, if any. A row without its own trade time takes its copy's read time.
 */
export async function boardCopies(sql: Sql): Promise<BoardCopy | null> {
  const rows = await sql.query<{ key: string; value: unknown }>("select key, value from kv where key like 'board-quotes:v1:%'", []).catch(() => [] as Array<{ key: string; value: unknown }>);
  return mergeBoards(rows.map((r) => asJson<BoardCopy>(r.value)));
}

/** Pure: each row from the newest copy holding it; null when no copy has rows. */
export function mergeBoards(copies: ReadonlyArray<BoardCopy | null>): BoardCopy | null {
  const by = new Map<string, BoardCopy["rows"][number]>();
  let at = -Infinity;
  for (const c of [...copies].filter((x): x is BoardCopy => !!x && Array.isArray(x.rows) && Number.isFinite(x.at)).sort((a, b) => a.at - b.at)) {
    at = Math.max(at, c.at);
    for (const r of c.rows) {
      const id = r?.id ?? r?.symbol;
      if (id) by.set(id, { ...r, asOf: r.asOf ?? c.at });
    }
  }
  return by.size ? { at, rows: [...by.values()] } : null;
}

/** Every comparison over the stored copies; never throws (a store that cannot be read adds a note, not a failure). */
export async function reconcile(sql: Sql, now: number = Date.now()): Promise<ReconcileView> {
  const notes: string[] = [];
  const kinds: KindResult[] = [];
  const quotes = await kv<DayQuotes>(sql, "day-quotes");
  const day = quotes?.day ?? null;
  if (quotes?.rows && day) {
    const symbols = Object.keys(quotes.rows);
    const dqClose = new Map<string, number>();
    const dqChange = new Map<string, number>();
    for (const [s, r] of Object.entries(quotes.rows)) {
      const c = num(r?.[0]);
      const p = num(r?.[1]);
      if (c != null && c > 0) dqClose.set(symbolKey(s), c);
      if (c != null && p != null && p > 0) dqChange.set(symbolKey(s), c / p - 1);
    }
    const sdClose = new Map<string, number>();
    const sdChange = new Map<string, number>();
    try {
      for (const r of await sql.query<{ symbol: string; close: number; ret1: number }>(`select symbol, close, ret1 from screen_days where day = $1::date`, [day])) {
        sdClose.set(symbolKey(r.symbol), Number(r.close));
        sdChange.set(symbolKey(r.symbol), Number(r.ret1));
      }
    } catch {
      notes.push("screen_days could not be read");
    }
    const cdClose = new Map<string, number>();
    try {
      for (const part of chunks(symbols, 2000)) for (const r of await sql.query<{ symbol: string; close: number }>(`select symbol, close from closes_daily where symbol = any($1::text[]) and day = $2::date`, [part, day])) cdClose.set(symbolKey(r.symbol), Number(r.close));
    } catch {
      notes.push("closes_daily could not be read");
    }
    const unClose = new Map<string, number>();
    const unChange = new Map<string, number>();
    try {
      for (const part of chunks(symbols, 2000)) {
        for (const r of await sql.query<{ symbol: string; price: number | null; prev_close: number | null }>(`select symbol, price, prev_close from universe_names where symbol = any($1::text[]) and price_day = $2::date`, [part, day])) {
          const c = num(r.price);
          const p = num(r.prev_close);
          if (c != null && c > 0) unClose.set(symbolKey(r.symbol), c);
          if (c != null && p != null && p > 0) unChange.set(symbolKey(r.symbol), c / p - 1);
        }
      }
    } catch {
      notes.push("universe_names could not be read");
    }
    const vrClose = new Map<string, number>();
    try {
      for (const r of await sql.query<{ symbol: string; close: number }>(`select symbol, close from value_rows where day = $1::date`, [day])) vrClose.set(symbolKey(r.symbol), Number(r.close));
    } catch {
      notes.push("value_rows could not be read");
    }
    const dvClose = new Map<string, number>();
    const dv = await kv<{ day?: string; rows?: Array<{ s: string; p: number; pDay: string }> }>(sql, "dividends-view");
    for (const r of dv?.rows ?? []) if (r.pDay === day && num(r.p) != null) dvClose.set(symbolKey(r.s), Number(r.p));
    const msClose = new Map<string, number>();
    try {
      for (const r of await sql.query<{ symbol: string; close: number }>(`select symbol, close from marketstack_eod where day = $1::date`, [day])) msClose.set(symbolKey(r.symbol), Number(r.close));
    } catch {
      notes.push("marketstack_eod could not be read");
    }
    kinds.push(
      reconcileKind("close", bySubject(day, [
        { where: "day's closes (Today, Stocks)", values: dqClose },
        { where: "nightly scan (Screener)", values: sdClose },
        { where: "daily closes store", values: cdClose },
        { where: "listing store", values: unClose },
        { where: "Undervalued", values: vrClose },
        { where: "Dividends", values: dvClose },
      ])),
    );
    kinds.push(reconcileKind("day-change", bySubject(day, [{ where: "day's closes (Today, Stocks)", values: dqChange }, { where: "nightly scan (Screener)", values: sdChange }, { where: "listing store", values: unChange }])));
    // The second source: Marketstack's bar against the stored Yahoo close, for the symbols both carry that day.
    const yahoo = new Map([...dqClose].filter(([s]) => msClose.has(s)));
    kinds.push(reconcileKind("close-second-source", bySubject(day, [{ where: "Yahoo (day's closes)", values: yahoo }, { where: "Marketstack", values: msClose }])));
  } else notes.push("no day's closes stored (kv day-quotes)");
  const board = await boardCopies(sql);
  const ah = await kv<AfterHours>(sql, "after-hours-scan");
  const idx = indexChangesRead(board, ah);
  kinds.push(reconcileKind("index-day-change", idx.subjects, 20, { nothing: idx.nothing }));
  kinds.push(...(await wider(sql, notes, now)));
  return { at: new Date(now).toISOString(), day, kinds, notes };
}

/**
 * pipeline5: coins, currencies, futures and dividends (reconcile/wider.ts). Stored copies only: the daily data-quality
 * report (kv "data-quality"), the Commodities tab's kept Yahoo read (kv "feed:commod-prices") against Marketstack's
 * stored commodity prices (marketstack_asof, newest ten days), and the Dividends tab's last payments (kv
 * "dividends-view") against Marketstack's stored dividends on the same ex-days (marketstack_dividends). A store that
 * cannot be read adds a note; a report older than three days is not compared (a stale pair agreeing proves nothing).
 */
async function wider(sql: Sql, notes: string[], now: number): Promise<KindResult[]> {
  const out: KindResult[] = [];
  const dq = await kv<{ at?: string; agreement?: { rows?: AgreeLite[] } }>(sql, "data-quality");
  const dqFresh = dq?.at != null && now - Date.parse(dq.at) <= 3 * 86_400_000;
  if (!dq) notes.push("no data-quality report stored (kv data-quality): coins and currencies not compared");
  else if (!dqFresh) notes.push(`the data-quality report is from ${String(dq.at).slice(0, 10)}: coins and currencies not compared`);
  const rows = dqFresh ? (dq?.agreement?.rows ?? []) : [];
  out.push(reconcileKind("coin-close-second-source", qualitySubjects(rows, "coin")));
  out.push(reconcileKind("fx-second-source", qualitySubjects(rows, "fx")));
  // pipeline6: the kept feed's data is { rows, spreads } (commodities.server.ts PricesData), not the rows themselves; the
  // first wider run read it as rows and compared no future (0 compared on 2026-12-21).
  const kept = await kv<{ data?: { rows?: PriceRow[] | null } | PriceRow[] | null }>(sql, "feed:commod-prices");
  const prices = { data: commodRows(kept?.data) };
  let ms: SecondRow[] = [];
  try {
    const since = new Date(now - 10 * 86_400_000).toISOString();
    ms = (await sql.query<{ id: string; as_of: string; value: number }>(`select id, as_of::text as as_of, value from marketstack_asof where series = 'commodity' and as_of >= $1::timestamptz order by as_of desc limit 300`, [since]))
      .map((r) => ({ id: String(r.id), asOf: new Date(r.as_of).toISOString(), value: Number(r.value) }))
      .filter((r) => Number.isFinite(r.value) && Number.isFinite(Date.parse(r.asOf)));
  } catch {
    notes.push("marketstack_asof could not be read");
  }
  if (!prices?.data?.length) notes.push("no Commodities read stored (kv feed:commod-prices): futures not compared");
  out.push(reconcileKind("futures-second-source", futuresSubjects(prices?.data ?? [], ms)));
  out.push(await dividendKind(sql, notes));
  return out;
}

/** The Dividends tab's last payments against Marketstack's on the same ex-days (pipeline5, pipeline6, audit1). `keep`: rows listed. */
export async function dividendKind(sql: Sql, notes: string[], keep = 20): Promise<KindResult> {
  const dv = await kv<{ rows?: DivLite[] }>(sql, "dividends-view");
  const days = [...new Set((dv?.rows ?? []).map((r) => r.lastDay).filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d)).map((d) => d.slice(0, 10)))];
  let msDiv: MsDividend[] = [];
  if (days.length) {
    try {
      msDiv = await sql.query<MsDividend>(`select symbol, ex_day::text as ex_day, amount from marketstack_dividends_once where repeat_of is null and ex_day = any($1::date[])`, [days]);
    } catch {
      notes.push("marketstack_dividends could not be read");
    }
  }
  // pipeline6: the splits from the same Yahoo read as the tab's amount (dividend_profiles), so Marketstack's as-paid
  // amount is compared on today's share basis (wider.ts onTodaysBasis).
  const splitsOf = new Map<string, YSplit[]>();
  const msHas = new Set(msDiv.map((m) => symbolKey(m.symbol)));
  const paid = [...new Set((dv?.rows ?? []).map((r) => r.s).filter((x) => typeof x === "string" && msHas.has(symbolKey(x))))];
  if (paid.length) {
    try {
      for (const r of await sql.query<{ symbol: string; splits: unknown }>(`select symbol, splits from dividend_profiles where symbol = any($1::text[]) and ok`, [paid])) {
        const list = (typeof r.splits === "string" ? JSON.parse(r.splits) : r.splits) as unknown;
        if (Array.isArray(list)) splitsOf.set(symbolKey(r.symbol), list.filter((x): x is YSplit => typeof x?.day === "string" && Number.isFinite(Number(x?.ratio))).map((x) => ({ day: x.day, ratio: Number(x.ratio) })));
      }
    } catch {
      notes.push("dividend_profiles could not be read: dividends compared as paid");
    }
  }
  // pipeline9: stock dividends that go ex on a payment's own day, which Yahoo's list can lack (CBSH 2026-12-01).
  const sameDay = new Map<string, YSplit[]>();
  if (days.length) {
    try {
      for (const r of await sql.query<{ symbol: string; day: string; factor: number }>(`select symbol, day::text as day, factor from marketstack_splits where day = any($1::date[])`, [days])) {
        const k = symbolKey(r.symbol);
        sameDay.set(k, [...(sameDay.get(k) ?? []), { day: String(r.day).slice(0, 10), ratio: Number(r.factor) }]);
      }
    } catch {
      notes.push("marketstack_splits could not be read: a stock dividend on the payment's own day is not taken into account");
    }
  }
  return reconcileKind("dividend-amount", dividendSubjects(dv?.rows ?? [], msDiv, symbolKey, splitsOf, sameDay), keep, { agrees: centRounded, causeOf: dividendCause });
}

/** Runs the comparisons and keeps the result (one kv row, overwritten). */
export async function runReconcile(sql: Sql, now: number = Date.now()): Promise<ReconcileView> {
  const v = await reconcile(sql, now);
  // pipeline7: sampled figures of each stock tab, worked out again from the stored rows (pipeline7/pages.server.ts).
  const pages = await (await import("../pipeline7/pages.server.ts")).checkPages(sql, { now, until: Date.now() + 60_000 }).catch(() => null);
  if (pages) {
    v.kinds.push(...pages.kinds);
    v.notes.push(...pages.notes);
  }
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [RECONCILE_KEY, JSON.stringify(v)]);
  // src21-d: Marketstack beside the stored Yahoo closes, counts only. Off until mode=src21-compare-on; never fails this run.
  await import("../src21/compare.server.ts").then((m) => m.keepCompare(sql, now)).catch(() => false);
  return v;
}

export async function loadReconcile(sql: Sql): Promise<ReconcileView | null> {
  return kv<ReconcileView>(sql, RECONCILE_KEY);
}
