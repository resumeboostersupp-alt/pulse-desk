// Register 2026-12-07-catalyst-window-forward: the collector steps "catalyst forward" (write) and "grade catalyst
// forward" (grade). NO NEW HOST: reads only the site's own kv rows (board-today, explosive-board, catalysts:<SYMBOL>)
// and its own closes (screen_days; Under $10 base rows, estimates kind 'cheap-base'). One kv row holds the record:
// kv "catalyst-window-forward" { rows, days } . A session is written once, after its close, before any outcome exists;
// a row is changed afterwards only to add its outcome.
import type { Sql } from "./db.ts";
import { keepVerdict } from "./algo12/kept.server.ts";
import type { CompanyRecord } from "./catalysts.ts";
import { entryExit, rowsFor, windowTally, WINDOW_RULE, type Named, type WindowRow, type WindowTally } from "./catalyst-window.ts";
import { addDays, lastClosedSession, newYorkNow } from "./nyse-calendar.ts";

export const FORWARD_KEY = "catalyst-window-forward";
const RECORD_PREFIX = "catalysts:";
type Store = { rows: WindowRow[]; days: string[] };

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** The (symbol, signal) pairs the board and the explosive board name for session `day`. */
export async function namedFor(sql: Sql, day: string): Promise<Named[]> {
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in ('board-today', 'explosive-board')`;
  const by = new Map(rows.map((r) => [r.key, asJson<Record<string, unknown>>(r.value)]));
  const out: Named[] = [];
  const board = by.get("board-today") as { day?: string; signals?: Array<{ id?: string; firings?: Array<{ symbol?: string; kind?: string }> }> } | undefined;
  if (board?.day === day) for (const s of board.signals ?? []) for (const f of s.firings ?? []) if (typeof f.symbol === "string" && typeof s.id === "string" && (f.kind == null || f.kind === "equity" || f.kind === "stock")) out.push({ symbol: f.symbol.toUpperCase(), signal: s.id });
  const ex = by.get("explosive-board") as { day?: string; rows?: Array<{ s?: string; band?: string }> } | undefined;
  if (!ex?.day || ex.day === day) for (const r of ex?.rows ?? []) if (typeof r.s === "string" && /^[A-Z]{1,5}$/.test(r.s)) out.push({ symbol: r.s, signal: "explosive-board" });
  return out;
}

export async function collectCatalystWindow(sql: Sql, now = Date.now()): Promise<string> {
  const day = lastClosedSession(now);
  if (day < WINDOW_RULE.firstSession) return `catalyst forward: starts with the ${WINDOW_RULE.firstSession} session`;
  const store = (await kvGet<Store>(sql, FORWARD_KEY)) ?? { rows: [], days: [] };
  if (store.days.includes(day)) return `catalyst forward: ${day} already written (${store.rows.length} rows)`;
  const named = await namedFor(sql, day);
  if (!named.length) return `catalyst forward: nothing named for ${day} yet`;
  const keys = [...new Set(named.map((n) => `${RECORD_PREFIX}${n.symbol}`))];
  const recs = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys}::text[])`;
  const by = new Map(recs.map((r) => [r.key.slice(RECORD_PREFIX.length), asJson<CompanyRecord>(r.value)]));
  const earnings = (s: string) => {
    const r = by.get(s);
    if (!r?.earningsAt) return null;
    return { date: r.earnings?.date ?? null, confirmed: r.earnings?.confirmed ?? false, fresh: now - Date.parse(r.earningsAt) <= WINDOW_RULE.staleDays * 86400_000 };
  };
  const rows = rowsFor(day, named, earnings, store.rows);
  await kvSet(sql, FORWARD_KEY, { rows: [...store.rows, ...rows], days: [...store.days, day] });
  const inside = rows.filter((r) => r.earnings === "inside").length;
  return `catalyst forward: wrote ${rows.length} rows for ${day} (${inside} with earnings inside the window, ${rows.filter((r) => r.earnings === "unknown").length} unknown)`;
}

/** Closes for symbols on days, from screen_days and the Under $10 base rows. */
async function closesOn(sql: Sql, days: string[], symbols: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!days.length || !symbols.length) return out;
  const a = await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from screen_days where day = any(${days}::date[]) and symbol = any(${symbols}::text[])`;
  for (const r of a) out.set(`${r.symbol}|${r.day}`, Number(r.close));
  const b = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = 'cheap-base' and subject = 'group' and slot = any(${days}::text[])`;
  const want = new Set(symbols);
  for (const r of b) {
    const members = asJson<{ members?: Array<[string, number]> }>(r.detail).members ?? [];
    for (const [s, c] of members) if (want.has(s) && !out.has(`${s}|${r.slot}`)) out.set(`${s}|${r.slot}`, Number(c));
  }
  return out;
}

export async function gradeCatalystWindow(sql: Sql, now = Date.now()): Promise<string> {
  const store = await kvGet<Store>(sql, FORWARD_KEY);
  if (!store?.rows.length) return "grade catalyst forward: nothing written yet";
  const closed = lastClosedSession(now);
  const due = store.rows.filter((r) => r.r === undefined && !r.noPrice && entryExit(r).exit <= closed);
  if (!due.length) return `grade catalyst forward: nothing due (${store.rows.length} rows)`;
  const days = [...new Set(due.flatMap((r) => Object.values(entryExit(r))))];
  const px = await closesOn(sql, days, [...new Set(due.map((r) => r.symbol))]);
  let graded = 0;
  for (const r of due) {
    const { entry, exit } = entryExit(r);
    const a = px.get(`${r.symbol}|${entry}`), b = px.get(`${r.symbol}|${exit}`);
    if (a && b) {
      r.r = b / a - 1;
      graded++;
    } else if (closed >= addDays(exit, 5)) r.noPrice = true;
    else continue;
    r.gradedAt = new Date(now).toISOString();
  }
  await kvSet(sql, FORWARD_KEY, store);
  return `grade catalyst forward: graded ${graded} of ${due.length} due (the rest wait for a stored close)`;
}

export async function loadCatalystWindowTally(sql: Sql, now = Date.now()): Promise<WindowTally | null> {
  const store = await kvGet<Store>(sql, FORWARD_KEY);
  return store ? keepVerdict(sql, WINDOW_RULE.registerId, windowTally(store.rows, newYorkNow(now).day), (x) => x.status !== "collecting") : null;
}
