// pipeline12 (brief item 1): put back the previous close that a named prev-close repair replaced. Reached only by hand:
//   GET /api/collect?only=pipeline7&step=prev-undo&s=MECPF[&apply=1]   (without apply=1 nothing is written)
// Only the stocks named in s= are looked at. A row is put back only while it still holds the session and the value the
// repair wrote (the write checks both again), so a row a later read rewrote is never touched. Each put-back is kept in
// the same log, so it can be read later and a second run finds nothing to do.
import type { Sql } from "../db.ts";
import { LOG_KEY, SEEDED, planUndo, type RepairEntry, type Undone, type UndoRow } from "./prev-undo.ts";

const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type LogValue = { entries?: RepairEntry[]; undone?: Undone[] };

export async function readRepairLog(sql: Sql): Promise<LogValue> {
  const [row] = await sql.query<{ value: unknown }>("select value from kv where key = $1", [LOG_KEY]);
  return asJson<LogValue>(row?.value) ?? {};
}

export async function undoPrevRepair(sql: Sql, opts: { apply: boolean; symbols: readonly string[]; now?: () => number }): Promise<Record<string, unknown>> {
  const now = opts.now ?? Date.now;
  if (!opts.symbols.length) return { error: "name the stocks: s=MECPF (comma-separated, at most 50)" };
  const log = await readRepairLog(sql);
  const entries = [...(log.entries ?? []).map((e) => ({ ...e, from: "log" })), ...SEEDED];
  const got = await sql.query<{ symbol: string; day: string | null; price: number | null; prev: number | null; note: string | null }>(
    "select symbol, price_day::text as day, price, prev_close as prev, prev_note as note from universe_names where symbol = any($1::text[])", [[...opts.symbols]]);
  const rows = new Map<string, UndoRow>(got.map((r) => [String(r.symbol), { symbol: String(r.symbol), day: r.day == null ? null : String(r.day).slice(0, 10), price: r.price == null ? null : Number(r.price), prev: r.prev == null ? null : Number(r.prev), note: r.note ?? null }]));
  const plan = planUndo(opts.symbols, entries, rows, log.undone ?? []);
  let wrote = 0;
  if (opts.apply && plan.put.length) {
    const back = await sql.query<{ symbol: string }>(
      `update universe_names u set prev_close = r.was, prev_note = r.note from jsonb_to_recordset($1::jsonb) as r(symbol text, day date, now float8, was float8, note text)
       where u.symbol = r.symbol and u.price_day = r.day and u.prev_close = r.now returning u.symbol`,
      [JSON.stringify(plan.put.map((p) => ({ symbol: p.symbol, day: p.day, now: p.from, was: p.to, note: p.note })))]);
    wrote = back.length;
    const done = new Set(back.map((b) => String(b.symbol)));
    const at = new Date(now()).toISOString();
    const undone: Undone[] = [...(log.undone ?? []), ...plan.put.filter((p) => done.has(p.symbol)).map((p) => ({ symbol: p.symbol, day: p.day, from: p.from, to: p.to, at, repairAt: p.entry.at }))];
    await sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at", [LOG_KEY, JSON.stringify({ ...log, undone })]);
  }
  return { at: new Date(now()).toISOString(), asked: opts.symbols, lines: plan.put.map((p) => p.line), put: plan.put.map((p) => ({ symbol: p.symbol, day: p.day, from: p.from, to: p.to, note: p.note, repairAt: p.entry.at, readFrom: p.entry.from })), skipped: plan.skipped, wrote };
}
