// card42: the counts behind "When will we know?" and its switch. OFF until switched on (/api/jobs?mode=card-when-on). While on, the
// half-hourly cards step counts at most every three hours and keeps one small value; a page load reads that value and counts nothing.
// COUNTS OF ROWS ONLY: how many cases were written down and on how many days. No statement here names a result, a final score or a
// later price, not even whether one is stored (count.server.test.ts).
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { feeCounts } from "../kpm180/after-fees.server.ts";
import { FEE_TESTS, FEES_ABOUT, feeLine, type FeeCount, type FeeId } from "../kpm180/after-fees.ts";
import { AFTER, JUDGE_DAY } from "./after.ts";
import { byDay, KINDS, type Kind, type KindId } from "./kinds.ts";
import { neededAWeek, paceOf, type Count } from "./pace.ts";
import { countOf, whenView, type Held, type WhenView } from "./words.ts";

export const WHEN_SWITCH = "card42-when", WHEN_KEY = "card42-when-counts";
const H = 3_600_000, EVERY_H = 3, OLD_H = 26;
type Fees = Partial<Record<FeeId, FeeCount>>;
type Kept = Held & { v: 1; at: string; /** kpm180: the tests that count every bet of a kind */ fees?: Fees };
/** The days of those tests are UTC days, as their judges take them. */
const feeLines = (fees: Fees | null, now: number) => FEE_TESTS.map((t) => feeLine(t, fees, new Date(now).toISOString().slice(0, 10)));
const nyDay = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const json = <T,>(v: unknown): T | null => { try { return (typeof v === "string" ? JSON.parse(v) : (v ?? null)) as T | null; } catch { return null; } };
const kv = async <T,>(sql: Sql, key: string): Promise<T | null> => json<T>(((await sql.query("select value from kv where key = $1", [key])) as Array<{ value: unknown }>)[0]?.value);

type Row = { part: string; cases: number; days: number; first: string | null };
const partsOf = (ids: readonly KindId[]) => KINDS.filter((k) => ids.includes(k.id)).flatMap((k) => k.parts.map((p) => ({ part: p.part, what: k.id === "buys" ? "buy" : k.id === "leans" ? "lean" : "card", on_day: p.on, by_day: p.by })));

/** The same rows a judge would take: up to the last day, and let go by every other test before its own day. */
const SHOWN = `select w.part, count(distinct s.unit)::int as cases, count(distinct s.unit_day)::int as days, min(s.day)::text as first
  from jsonb_to_recordset($1::jsonb) as w(part text, what text, on_day date, by_day date)
  left join bet_shown s on s.what = w.what and s.unit_day <= w.by_day and s.held_until < w.on_day
    and w.part = case when s.what = 'buy' then s.kind when s.what = 'lean' then 'leans' when s.kind = 'wx-high' then 'wx-long-shot' else s.words->>'part' end
  group by w.part`;
const GAMES = `select w.part, count(distinct c.game)::int as cases, count(distinct c.game_day)::int as days, min(c.day)::text as first
  from jsonb_to_recordset($1::jsonb) as w(part text, version text, by_day date)
  left join own_game_chances c on c.version = w.version and c.venue = 'question' and c.kind = split_part(w.part, '-', 2) and c.game_day <= w.by_day
  group by w.part`;
const BTC15 = `select 'btc15' as part, count(*)::int as cases, count(distinct (starts_at at time zone 'UTC')::date)::int as days, min((starts_at at time zone 'UTC')::date)::text as first
  from btc15_buys where version = 'btc15-buys-v1' and price is not null and ends_at <= $1::timestamptz`;

export async function countRows(sql: Sql): Promise<Record<string, Count>> {
  const [shown, games, btc] = await Promise.all([hasColumn(sql, "bet_shown", "got_at"), hasColumn(sql, "own_game_chances", "p_plain"), hasColumn(sql, "btc15_buys", "pay_up_to")]);
  const own = KINDS.filter((k) => k.sort === "closed").flatMap((k) => k.parts.map((p) => ({ part: p.part, version: `${k.id}-${k.id === "nfl" ? "v2" : "v1"}`, by_day: p.by })));
  const rows: Row[] = [
    ...(shown ? ((await sql.query(SHOWN, [JSON.stringify(partsOf(["hockey", "coins", "weather", "nba", "lines", "buys", "leans"]))])) as Row[]) : []),
    ...(games ? ((await sql.query(GAMES, [JSON.stringify(own)])) as Row[]) : []),
    ...(btc ? ((await sql.query(BTC15, ["2027-07-01T00:00:00Z"])) as Row[]) : []),
  ];
  return Object.fromEntries(rows.map((r) => [r.part, { cases: Number(r.cases), days: Number(r.days), first: r.first == null ? null : String(r.first).slice(0, 10) }]));
}

type Two = { on: boolean; since: string | null };
export type Switches = Record<KindId, { /** our chances, or the odds, are written down */ record: boolean; /** null: this kind has no cards */ cards: boolean | null; since: string | null }>;
/** Both switches of every kind, in one read. */
export async function switches(sql: Sql): Promise<Switches> {
  const keys = ["kpm157-switch", "algo29-switch", "kpm158-switch", "card1-coins-switch", "card13-weather-record-switch", "card13-weather-cards-switch", "card7-nba-record-switch", "card7-nba-cards-switch", "card2-read-switch", "card2-cards-switch", "card5-btc15-buys-switch", "card8-nfl-record-switch", "card10-mlb-record-switch"];
  const rows = (await sql.query("select key, value from kv where key = any($1::text[])", [keys])) as Array<{ key: string; value: unknown }>, all = new Map(rows.map((r) => [r.key, json<Record<string, unknown>>(r.value)]));
  const one = (k: string): Two => { const v = all.get(k); return { on: v?.on === true, since: typeof v?.since === "string" ? v.since : null }; };
  const both = (k: string) => { const v = all.get(k); return v?.record === true && v?.show === true; };
  const main = one("kpm157-switch"), day = (...xs: Two[]) => { const t = xs.map((x) => Date.parse(x.since ?? "")).filter(Number.isFinite); return t.length ? nyDay(Math.max(...t)) : null; };
  const kind = (record: boolean, own: Two) => ({ record, cards: main.on && own.on, since: record && main.on && own.on ? day(main, own) : null });
  const alone = (s: Two) => ({ record: s.on, cards: null, since: s.on ? day(s) : null });
  const wx = one("card13-weather-record-switch"), nba = one("card7-nba-record-switch"), lines = one("card2-read-switch");
  return {
    hockey: kind(both("algo29-switch"), main), coins: kind(both("kpm158-switch"), one("card1-coins-switch")), weather: kind(wx.on, one("card13-weather-cards-switch")),
    nba: kind(nba.on, one("card7-nba-cards-switch")), lines: kind(lines.on, one("card2-cards-switch")),
    buys: alone(main), leans: alone(main), btc15: alone(one("card5-btc15-buys-switch")), nfl: alone(one("card8-nfl-record-switch")), mlb: alone(one("card10-mlb-record-switch")),
  };
}
const heldOf = (s: Switches, counts: Record<string, Count>): Held => ({ on: Object.fromEntries(KINDS.map((k) => [k.id, s[k.id].since])), counts });

export async function whenSwitch(sql: Sql): Promise<Two> {
  const v = await kv<{ on?: unknown; since?: unknown }>(sql, WHEN_SWITCH).catch(() => null);
  return { on: v?.on === true, since: typeof v?.since === "string" ? v.since : null };
}
const put = (sql: Sql, key: string, value: unknown) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at", [key, JSON.stringify(value)]);
export async function setWhen(sql: Sql, on: boolean, now = Date.now()) {
  const was = await whenSwitch(sql);
  await put(sql, WHEN_SWITCH, { on, since: on ? (was.on && was.since ? was.since : new Date(now).toISOString()) : null });
  return on ? refreshWhen(sql, now, true) : { on, counted: false };
}
/** Called by the cards step. Counts again when the kept counts are three hours old; does nothing while off. */
export async function refreshWhen(sql: Sql, now = Date.now(), force = false): Promise<{ on: boolean; counted: boolean }> {
  if (!(await whenSwitch(sql)).on) return { on: false, counted: false };
  const kept = await kv<Kept>(sql, WHEN_KEY);
  if (!force && kept?.v === 1 && Math.abs(now - Date.parse(kept.at)) < EVERY_H * H) return { on: true, counted: false };
  await put(sql, WHEN_KEY, { v: 1, at: new Date(now).toISOString(), ...heldOf(await switches(sql), await countRows(sql)), fees: await feeCounts(sql) } satisfies Kept);
  return { on: true, counted: true };
}
/** What a page load reads: the switch and one kept value. Null while off. */
export async function whenForPage(sql: Sql, now: number): Promise<WhenView | null> {
  if (!(await whenSwitch(sql)).on) return null;
  const k = await kv<Kept>(sql, WHEN_KEY), fresh = k?.v === 1 && now - Date.parse(k.at) < OLD_H * H ? k : null;
  return whenView(fresh, fresh?.at ?? new Date(now).toISOString(), nyDay(now), feeLines(fresh?.fees ?? null, now), FEES_ABOUT);
}

/** One row a part. Counts, bars, days and switches; made from the rows on this call. */
export function tableOf(s: Switches, counts: Record<string, Count>, today: string) {
  const h = heldOf(s, counts);
  return byDay().flatMap((k: Kind) => k.parts.map((p) => {
    const c = countOf(h, p.part);
    return { kind: k.name, part: p.name, record: s[k.id].record ? "on" : "off", cards: k.sort === "closed" ? "closed" : s[k.id].cards == null ? "none" : s[k.id].cards ? "on" : "off", unit: k.unit, soFar: c.cases, needed: p.units, daysSoFar: c.days, daysNeeded: p.days, firstRow: c.first, lastDay: p.by, judgedOn: p.on, neededAWeek: neededAWeek(p, c, k.season, today), pace: paceOf(p, c, k.season, h.on[k.id] ?? null, today), entry: k.entry };
  }));
}
export async function whenStatus(sql: Sql, now = Date.now()) {
  const today = nyDay(now), [sw, s, counts, fees, kept] = [await whenSwitch(sql), await switches(sql), await countRows(sql), await feeCounts(sql), await kv<Kept>(sql, WHEN_KEY)], table = tableOf(s, counts, today);
  return {
    ok: true, ...sw, today, countedForThePage: kept?.at ?? null,
    lookHere: table.filter((r) => ["off", "short", "cannot"].includes(r.pace.is)).map((r) => ({ kind: r.kind, part: r.part, why: r.pace.is, soFar: r.soFar, needed: r.needed, judgedOn: r.judgedOn })),
    table, afterFees: FEE_TESTS.map((t) => ({ kind: t.name, soFar: fees[t.id]?.cases ?? 0, onDays: fees[t.id]?.days ?? 0, needed: t.needs, daysNeeded: t.days, firstDay: t.firstDay, stands: t.stands(new Date(now).toISOString().slice(0, 10)), entry: t.entry })), onTheDay: JUDGE_DAY, after: AFTER, page: whenView(heldOf(s, counts), new Date(now).toISOString(), today, feeLines(fees, now), FEES_ABOUT),
    note: "Counts of rows only. No result, score or later price is read here, nor whether one is stored. A bet that is called off later still counts here and falls out on the day.",
  };
}
