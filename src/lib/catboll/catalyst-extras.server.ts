// catboll: the stores behind each upcoming catalyst row's options move, run-up and verdict (pure rules in
// catalyst-extras.ts). Store reads only, no outside request: kv "implied-move:<SYM>" (the stock page's hourly Alpaca
// chain copy), kv "options-chains" (the options collector's monthly summaries), closes_daily.
import type { Sql } from "../db.ts";
import type { UpcomingRow } from "../catalysts5/calendar.ts";
import { OPTIONS_MAX_AGE_MS, SETUP_LIFT_ID, daysUntil, eventVerdict, moveForEvent, runUp, runUpRecord, sessionsBefore, RUNUP_SESSIONS, type OptionsMove } from "./catalyst-extras.ts";

const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

type Kept = { at: number; chain: import("../options-activity.ts").Chain | null };
type Summary = import("../options-activity.ts").ChainSummary;

/** Each symbol's priced move to the first expiry after its event, from the stored chains (newest first). */
async function optionsMoves(sql: Sql, rows: readonly UpcomingRow[], today: string, nowMs: number): Promise<Map<string, OptionsMove>> {
  const out = new Map<string, OptionsMove>();
  const syms = [...new Set(rows.map((r) => r.symbol).filter((s) => /^[A-Z]{1,5}$/.test(s)))];
  if (!syms.length) return out;
  const { expiryRows, storedRow } = await import("../implied-move.server.ts");
  const kept = await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${syms.map((s) => `implied-move:${s}`)}::text[])`.catch(() => []);
  const chains = new Map<string, Kept>();
  for (const k of kept) {
    const v = asJson<Kept>(k.value);
    if (v?.chain && nowMs - v.at <= OPTIONS_MAX_AGE_MS) chains.set(k.key.slice("implied-move:".length), v);
  }
  const [sumRow] = await sql<{ value: unknown }>`select value from kv where key = 'options-chains'`.catch(() => []);
  const sums = (asJson<Record<string, Summary>>(sumRow?.value) ?? {}) as Record<string, Summary>;
  for (const r of rows) {
    if (out.has(`${r.symbol}|${r.date}`)) continue;
    const k = chains.get(r.symbol);
    const price = r.price ?? k?.chain?.spot ?? null;
    if (k?.chain && price && price > 0) {
      const ex = expiryRows(k.chain, price, today, null, 12).map((e) => ({ expiry: e.expiry, move: e.move }));
      const hit = moveForEvent(ex, r.date);
      if (hit?.move) { out.set(`${r.symbol}|${r.date}`, { move: hit.move, expiry: hit.expiry, source: "alpaca", readAt: new Date(k.at).toISOString() }); continue; }
    }
    const s = sums[r.symbol];
    if (s && s.at && nowMs - Date.parse(s.at) <= OPTIONS_MAX_AGE_MS) {
      const row = storedRow(s, today, null);
      const hit = row ? moveForEvent([{ expiry: row.expiry, move: row.move }], r.date) : null;
      if (hit?.move) out.set(`${r.symbol}|${r.date}`, { move: hit.move, expiry: hit.expiry, source: s.source ?? "cboe", readAt: s.at });
    }
  }
  return out;
}

export async function catalystExtras(sql: Sql, rows: UpcomingRow[], today: string, through: string, nowMs: number): Promise<{ withOptions: number; optionsFrom: string; runUpVerdict: string }> {
  const opts = await optionsMoves(sql, rows, today, nowMs).catch(() => new Map<string, OptionsMove>());
  // Run-up: the last stored close (with its day) and the close on the session 10 sessions before each event.
  const syms = [...new Set(rows.map((r) => r.symbol))];
  const last = new Map<string, { day: string; close: number }>();
  for (let i = 0; i < syms.length; i += 2000) {
    const part = syms.slice(i, i + 2000);
    const got = await sql<{ symbol: string; day: string; close: number }>`select distinct on (symbol) symbol, day::text as day, close * adj_factor as close from closes_daily where symbol = any(${part}::text[]) and day <= ${through}::date and day >= ${through}::date - 10 order by symbol, day desc`.catch(() => []);
    for (const g of got) last.set(g.symbol, { day: String(g.day).slice(0, 10), close: Number(g.close) });
  }
  const pairs = rows.filter((r) => sessionsBefore(r.date, RUNUP_SESSIONS) <= through).map((r) => ({ s: r.symbol, d: sessionsBefore(r.date, RUNUP_SESSIONS) }));
  const start = new Map<string, number>();
  for (let i = 0; i < pairs.length; i += 20_000) {
    const part = pairs.slice(i, i + 20_000);
    const got = await sql<{ symbol: string; day: string; close: number }>`
      select c.symbol, c.day::text as day, c.close * c.adj_factor as close from closes_daily c
      join jsonb_to_recordset(${JSON.stringify(part)}::jsonb) as p(s text, d text) on c.symbol = p.s and c.day = p.d::date`.catch(() => []);
    for (const g of got) start.set(`${g.symbol}|${String(g.day).slice(0, 10)}`, Number(g.close));
  }
  const { verdictFor } = await import("../test-ledger.ts");
  const ru = await verdictFor(SETUP_LIFT_ID, []).catch(() => null);
  const record = runUpRecord(ru?.verdict ?? null);
  let withOptions = 0;
  for (const r of rows) {
    r.daysUntil = daysUntil(today, r.date);
    const o = opts.get(`${r.symbol}|${r.date}`) ?? null;
    r.opt = o;
    if (o) withOptions++;
    const from = sessionsBefore(r.date, RUNUP_SESSIONS);
    r.runUp = runUp(r.date, last.get(r.symbol) ?? null, start.get(`${r.symbol}|${from}`) ?? null);
    const on = r.readings.some((x) => x.key === "drift" && x.on);
    const v = eventVerdict(r.kind, on, record);
    r.v = v.v;
    r.why = v.why;
  }
  return { withOptions, optionsFrom: "the stock page's hourly Alpaca chain copy (kv implied-move) and the options collector's monthly summaries (kv options-chains), at most 3 days old", runUpVerdict: record.verdict };
}

/** Data status figure: the stored earnings dates against the results filings seen (8-K item 2.02). */
export const EARNINGS_CHECK_KEY = "catboll-earnings-check";
export async function collectEarningsCheck(sql: Sql, nowMs = Date.now()): Promise<string> {
  const { earningsCheck } = await import("./catalyst-extras.ts");
  const { addDays, newYorkNow, previousSession } = await import("../nyse-calendar.ts");
  const today = newYorkNow(nowMs).day;
  const upTo = previousSession(previousSession(today));
  // The forward record's last row before each earnings event (catalysts5 forward, kind c5-cal): the date as stored.
  const rows = await sql<{ subject: string; slot: string }>`select subject, slot from estimates where kind = 'c5-cal' and slot like '%:earnings'`.catch(() => []);
  const last = new Map<string, string>();
  for (const r of rows) {
    const [written, date] = r.slot.split(":");
    if (!date || date > upTo || written >= date) continue;
    const k = r.subject;
    // keep every (symbol, date) pair; the earliest-written date for a symbol is not "corrected" by a later one
    last.set(`${k}|${date}`, date);
  }
  const events = [...last.keys()].map((k) => ({ symbol: k.split("|")[0], date: k.split("|")[1] }));
  if (!events.length) {
    const value = { at: new Date(nowMs).toISOString(), checked: 0, onDate: 0, moved: 0, unseen: 0, medianOff: null, from: null, to: null, examples: [], note: "No stored earnings date has passed yet (the record starts 2026-12-15)." };
    await sql`insert into kv (key, value, at) values (${EARNINGS_CHECK_KEY}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    return "earnings date check: nothing past yet";
  }
  const syms = [...new Set(events.map((e) => e.symbol))];
  const since = addDays(events.reduce((a, e) => (e.date < a ? e.date : a), events[0].date), -50);
  const f = await sql<{ s: string; filed: unknown }>`
    select upper(i.value) as s, f.filed from sec_filings f
    join securities sc on sc.cik = f.cik and sc.kind in ('s', 'a') join security_ids i on i.security_id = sc.security_id and i.scheme = 'yahoo' and i.valid_to is null
    where upper(i.value) = any(${syms}::text[]) and f.filed >= ${since}::date and f.form like '8-K%' and f.items like '%2.02%'`.catch(() => []);
  const filings = new Map<string, string[]>();
  for (const r of f) filings.set(r.s, [...(filings.get(r.s) ?? []), (r.filed instanceof Date ? r.filed.toISOString() : String(r.filed)).slice(0, 10)]);
  const c = earningsCheck(events, filings);
  await sql`insert into kv (key, value, at) values (${EARNINGS_CHECK_KEY}, ${JSON.stringify({ at: new Date(nowMs).toISOString(), ...c })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `earnings date check: ${c.onDate} of ${c.onDate + c.moved} stored dates matched a results filing (${c.moved} moved, ${c.unseen} with no filing seen)`;
}
