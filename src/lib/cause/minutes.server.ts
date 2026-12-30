// cause2 (2026-12-30-cause2-when-the-move-began; research/cause/round2.md): the reader of past minute prices around days
// drawn by lot. OFF until switched on (/api/jobs?mode=cause-minutes-on), and it reads only the list sent in by hand
// (/api/jobs?cause=minutes-enroll). It asks through the headline reader's own asker, under the same turn, so the two never
// ask at once: 30 requests a minute at most of the 200 the key may make, and a run ends when under half of them is left.
// A 401, 403 or 429 stops it for six hours; a 401 or 429 is about the whole key and pauses the live readers too, a 403 is
// about these prices alone and pauses nobody else. The minutes are turned into a few numbers and dropped: no price is
// stored, logged or given back.
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { trueAcceptedSql } from "../filings/clock.ts";
import { asker, heldNow, keysOf, LEAST_LEFT, noteRefusal, readKv, refused, STOP_MS, writeKv, type Deps } from "./feed.server.ts";
import { idOf, LAST_DAY, LIST_NAMES, pathFor, unitsFrom, windowFor, type DayUnit } from "./minute-days.ts";
import { COLS, minutesOf, numbersOf, pack, type Bar, type Papers } from "./minute.ts";
import { SUBJECTS_SQL } from "./papers.ts";

/** The table's room; past it the reader stops. Nothing stored is ever cut. */
export const ROOM_BYTES = 15 * 1024 * 1024;
export const MINUTES_HOLD_KEY = "cause-minutes-hold";
/** Pages a unit may take before something is wrong; unanswered requests before a run gives up; the time a unit needs. */
const MOST_PAGES = 8, SILENT = 3, ROOM_MS = 30_000;
type Row = { unit: string; list: number; from: string; to: string; symbols: string[] };

const sizeOf = async (sql: Sql) => Number((await sql<{ b: number }>`select pg_total_relation_size('cause_minutes')::float8 as b`)[0].b);
const isOn = async (sql: Sql) => (await import("../history/switches.ts")).readSwitch(sql, "cause-minutes");
/** Why nothing may be asked now, or null: this reader's own refusal, or one of the whole key. */
export async function minutesHeld(sql: Sql, now: number): Promise<string | null> {
  const own = await readKv<{ until?: string; status?: number }>(sql, MINUTES_HOLD_KEY);
  return own?.until && Date.parse(own.until) > now ? `these prices were refused (${own.status}); nothing is asked until ${own.until.slice(0, 16)}Z` : heldNow(sql, now);
}

/** Puts the list in, once. Without `go` it only counts. A unit already there is left as it is. */
export async function enrollMinutes(sql: Sql, text: string, go: boolean) {
  const units = unitsFrom(text), had = new Set((await sql<{ unit: string }>`select unit from cause_minutes`).map((r) => r.unit)), fresh = units.map((u, i) => ({ u, i })).filter((x) => !had.has(idOf(x.u)));
  if (go) for (let k = 0; k < fresh.length; k += 1000)
    await sql.query(`insert into cause_minutes (unit, list, ord, from_day, to_day, symbols) select unit, list, ord, f::date, t::date, string_to_array(names, ',') from jsonb_to_recordset($1::jsonb) as x(unit text, list int, ord int, f text, t text, names text) on conflict (unit) do nothing`, [JSON.stringify(fresh.slice(k, k + 1000).map(({ u, i }) => ({ unit: idOf(u), list: LIST_NAMES.indexOf(u.list) + 1, ord: i, f: u.from, t: u.to, names: u.symbols.join(",") })))]);
  const count = (of: DayUnit[]) => ({ units: of.length, stockDays: of.reduce((n, u) => n + u.symbols.length, 0) });
  return { dry: !go, sha256: createHash("sha256").update(text).digest("hex"), all: count(units), notYetOnTheList: count(fresh.map((x) => x.u)), byList: Object.fromEntries(LIST_NAMES.map((l) => [l, count(units.filter((u) => u.list === l))])) };
}

/** Counts only. No request. */
export async function minutesStatus(sql: Sql, now = Date.now()) {
  const lists = await sql<{ list: number; units: number; done: number; aside: number; stockDays: number; read: number; usable: number; requests: number; mb: number }>`select list, count(*)::int as units, count(*) filter (where done)::int as done, count(*) filter (where why is not null)::int as aside, sum(cardinality(symbols))::int as "stockDays", coalesce(sum(cardinality(symbols)) filter (where done), 0)::int as read, coalesce(sum(usable), 0)::int as usable, coalesce(sum(requests), 0)::int as requests, round((coalesce(sum(bytes), 0) / 1048576.0)::numeric, 1)::float8 as mb from cause_minutes group by 1 order by 1`;
  return { on: await isOn(sql), held: await minutesHeld(sql, now), lists: lists.map((r) => ({ ...r, list: LIST_NAMES[r.list - 1] })), left: lists.reduce((n, r) => n + r.units - r.done - r.aside, 0), numbersAStockDay: COLS.length, bytes: await sizeOf(sql), roomBytes: ROOM_BYTES };
}

/** The first results paper and the first other news paper of each stock from the close before to the close of the day. */
export async function papersOf(sql: Sql, u: Row): Promise<Map<string, Papers>> {
  const w = windowFor(u), out = new Map<string, Papers>(u.symbols.map((s) => [s, { results: null, news: null }]));
  // the site's lists write a share class with a dash, the feed with a dot
  const rows = await sql.query<{ s: string; kind: string; at: unknown }>(
    `with who as (select distinct s.cik, replace(upper(i.value), '-', '.') as s from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo' and i.valid_to is null where s.cik is not null and s.kind in ('s', 'a') and replace(upper(i.value), '-', '.') = any($1::text[])),
     p as (select who.s, case when f.items ~ '(^|[^0-9.])2\\.02([^0-9]|$)' then 'results' when ${SUBJECTS_SQL} then 'news' end as kind, ${trueAcceptedSql("f")} as at from who join sec_filings f on f.cik = who.cik where f.form = '8-K' and f.accepted_at is not null and f.filed between $2::date - 3 and $3::date + 3)
     select s, kind, min(at) as at from p where kind is not null and at >= $4::timestamptz and at <= $5::timestamptz + interval '59 seconds' group by 1, 2`,
    [u.symbols, u.from, u.to, w.close, w.end]);
  for (const r of rows) { const p = out.get(r.s); if (p) p[r.kind as keyof Papers] = r.at instanceof Date ? r.at.getTime() : Date.parse(String(r.at)); }
  return out;
}

type Raw = { t?: unknown; o?: unknown; h?: unknown; l?: unknown; c?: unknown; v?: unknown; vw?: unknown };
/** A page of the documented answer: bars by ticker, and the next page's token. Null when it is something else. */
export function readBars(body: unknown): { bars: Map<string, Bar[]>; next: string | null } | null {
  const b = body as { bars?: unknown; next_page_token?: unknown } | null;
  if (!b || typeof b !== "object" || (b.bars !== null && (typeof b.bars !== "object" || Array.isArray(b.bars)))) return null;
  const bars = new Map<string, Bar[]>();
  for (const [s, list] of Object.entries((b.bars ?? {}) as Record<string, unknown>)) {
    if (!Array.isArray(list)) return null;
    bars.set(s, (list as Raw[]).map((x) => ({ t: Date.parse(String(x.t)), o: Number(x.o), h: Number(x.h), l: Number(x.l), c: Number(x.c), v: Number(x.v), vw: Number(x.vw) })).filter((x) => Number.isFinite(x.t)));
  }
  return { bars, next: typeof b.next_page_token === "string" && b.next_page_token ? b.next_page_token : null };
}

export type Run = { note: string; requests: number; done: number; stockDays: number; stopped: string | null };
/** One run: whole units only, so a unit cut short is asked for again from its start. Its note holds counts, never a price. */
export async function runMinutes(sql: Sql, until: number, deps: Deps = {}): Promise<Run> {
  const now = deps.now ?? Date.now, off = (note: string): Run => ({ note: `minute prices: ${note}`, requests: 0, done: 0, stockDays: 0, stopped: null });
  if (!(await isOn(sql))) return off("built, off (switch: /api/jobs?mode=cause-minutes-on)");
  const keys = keysOf(deps), why = await minutesHeld(sql, now());
  if (!keys || why) return off(why ?? "the site has no key for this feed");
  if ((await sizeOf(sql)) > ROOM_BYTES) return off("the table is past its room; the reader stops");
  const due = await sql<Row>`select unit, list, from_day::text as from, to_day::text as to, symbols from cause_minutes where not done and why is null order by list, ord limit 200`, f = asker(keys, deps);
  if (!due.length) return off("nothing left on the list");
  let done = 0, stockDays = 0, stopped: string | null = null, silent = 0;
  for (const u of due) {
    if (until - now() < ROOM_MS) { stopped = "out of time"; break; }
    if (u.to > LAST_DAY) continue;
    const bars = new Map<string, Bar[]>(), asked = f.count(); let token: string | null = null, whole = false, aside: string | null = null, bytes = 0, low = false;
    for (let page = 0; ; ) {
      if (until - now() < ROOM_MS / 2) { stopped = "out of time"; break; }
      const a = await f.get(pathFor(u, token));
      if (refused(a.status)) {
        if (a.status === 403) await writeKv(sql, MINUTES_HOLD_KEY, { status: 403, at: new Date(now()).toISOString(), until: new Date(now() + STOP_MS).toISOString() }); else await noteRefusal(sql, a.status, now());
        stopped = `refused (${a.status}); nothing is asked for six hours`; break;
      }
      if (a.status === 400 || a.status === 422) { aside = `the feed called the request wrong (${a.status})`; break; }
      const got = a.status === 200 ? readBars(a.body) : null;
      if (!got) { if (++silent >= SILENT) { stopped = `${SILENT} requests in a row without a usable answer`; break; } continue; }
      silent = 0; page++; bytes += a.bytes;
      for (const [s, list] of got.bars) bars.set(s, [...(bars.get(s) ?? []), ...list]);
      low = a.left != null && a.left < LEAST_LEFT;
      if (!got.next) { whole = true; break; }
      if (got.next === token || page >= MOST_PAGES) { aside = got.next === token ? "the feed gave the same page twice" : `more than ${MOST_PAGES} pages`; break; }
      token = got.next;
    }
    if (whole) {
      const spy = minutesOf(bars.get("SPY") ?? [], u.from, u.to);
      if (!spy.length) aside = "no price of SPY that day";
      else {
        const papers = await papersOf(sql, u), rows = u.symbols.map((s) => numbersOf(bars.get(s) ?? [], spy, u.from, u.to, papers.get(s) as Papers));
        await sql`update cause_minutes set done = true, usable = ${rows.filter((r) => r[0] === 0).length}, requests = ${f.count() - asked}, bytes = ${bytes}, body = decode(${pack(rows).toString("base64")}, 'base64'), read_at = ${new Date(now()).toISOString()}::timestamptz where unit = ${u.unit}`;
        done++; stockDays += rows.length;
      }
    }
    if (aside) await sql`update cause_minutes set why = ${aside}, requests = ${f.count() - asked}, read_at = ${new Date(now()).toISOString()}::timestamptz where unit = ${u.unit}`;
    if (low && !stopped) stopped = "less than half of the minute's allowance was left";
    if (stopped) break;
  }
  return { note: `minute prices: ${f.count()} requests, ${done} units read (${stockDays} stock-days)${stopped ? `; ${stopped}` : ""}`, requests: f.count(), done, stockDays, stopped };
}

export const PER_PART = 400;
/** The kept numbers for our own study, gzipped, 400 units at a time; a unit set aside comes with its
 *  reason and no numbers, so the study knows it was tried. Behind the cron secret only. No price is in them. */
export async function minutesPart(sql: Sql, after: string): Promise<Buffer> {
  const rows = await sql<Row & { body: string | null; why: string | null }>`select unit, list, from_day::text as from, to_day::text as to, symbols, why, encode(body, 'base64') as body from cause_minutes where (done or why is not null) and unit > ${after} order by unit limit ${PER_PART}`;
  return gzipSync(Buffer.from(JSON.stringify({ v: 1, cols: COLS, next: rows.length === PER_PART ? rows[rows.length - 1].unit : null, units: rows.map((r) => ({ ...r, body: r.body ? r.body.replace(/\s+/g, "") : null })) }), "utf8"));
}
