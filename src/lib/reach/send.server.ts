// The alerts sender (nextlevel bet 2): /api/jobs?mode=alerts-send, called by its own workflow (alerts-send.yml) inside
// the database window, never in the collector's grade lane. One call:
//   1. writes each person's new alert events into their outbox: the day's stored alert events (kv alerts-today) on
//      their watched symbols, a watched stock's last stored close outside its passed conformal range, and their
//      tracked bets once the bets-grade job has stored a result;
//   2. releases the events their settings send at once, outside their quiet hours: one push without a payload to each
//      of their browsers (the worker then reads /api/push-alerts with their cookie);
//   3. answers only counts, so the workflow's public log names no person, symbol or bet. "emailOwed" makes the
//      workflow end red, which GitHub e-mails to the repository owner as "alerts waiting" (the content-free e-mail).
// Reads only this site's own tables; asks no host but the browsers' own push services.
import type { Sql } from "../db.ts";
import { nextSession } from "../nyse-calendar.ts";
import { type Prefs, type RangeRowLite, type ReachEvent, type TrackedLite, outboxRows, rangeBreakEvents, releasable, settledEvents } from "./rules.ts";
import { readPrefs } from "./store.server.ts";
import { type PushFetcher, sendPush, vapidKeys } from "./push.server.ts";

export const SEND_KEY = "alerts-send-run";
const KEEP_DAYS = 60;

export type SendRun = { ok: boolean; ran: boolean; note: string; people: number; written: number; released: number; pushed: number; gone: number; failed: number; emailOwed: boolean; pushOn: boolean };

const sessionsAfter = (day: string, n: number) => {
  let d = day;
  for (let i = 0; i < n; i++) d = nextSession(d);
  return d;
};
const num = (x: unknown) => (x == null ? null : Number.isFinite(Number(x)) ? Number(x) : null);

type StoredEvent = { id: string; kind: string; symbol: string; title: string; body: string };

/** The events for one person's watched symbols from what is stored now. */
async function watchEvents(sql: Sql, watch: ReadonlyMap<string, Set<string>>): Promise<Map<string, ReachEvent[]>> {
  const out = new Map<string, ReachEvent[]>();
  const all = [...new Set([...watch.values()].flatMap((s) => [...s]))];
  if (!all.length) return out;
  const [kv] = await sql<{ value: unknown }>`select value from kv where key = 'alerts-today'`;
  const store = kv ? ((typeof kv.value === "string" ? JSON.parse(kv.value) : kv.value) as { events?: StoredEvent[] }) : null;
  const stored = Array.isArray(store?.events) ? store!.events : [];
  // The newest weekly stock-range row, read for the watched symbols only.
  const [latest] = await sql<{ id: number; slot: string }>`select id, slot from estimates where kind = 'm5-stock-ranges-day' and subject = 'stocks' order by slot desc limit 1`;
  let ranges: ReachEvent[] = [];
  if (latest) {
    const rows = await sql<{ r: unknown }>`select r from estimates e cross join lateral jsonb_array_elements(e.detail->'rows') as r where e.id = ${latest.id} and r->>0 = any(${all}::text[])`;
    const lite: RangeRowLite[] = rows.map(({ r }) => (typeof r === "string" ? JSON.parse(r) : r) as unknown[]).map((a) => ({ symbol: String(a[0]), lo5: num(a[3]), hi5: num(a[4]), lo20: num(a[6]), hi20: num(a[7]) }));
    const closes = await sql<{ symbol: string; day: string; close: number }>`select distinct on (symbol) symbol, day::text as day, (close * adj_factor)::float8 as close from closes_daily where symbol = any(${lite.map((l) => l.symbol)}::text[]) and day > ${latest.slot}::date order by symbol, day desc`;
    const slot = String(latest.slot).slice(0, 10);
    ranges = rangeBreakEvents({ slot, h5End: sessionsAfter(slot, 5), h20End: sessionsAfter(slot, 20), rows: lite, closes: new Map(closes.map((c) => [c.symbol, { day: String(c.day).slice(0, 10), close: Number(c.close) }])) });
  }
  for (const [person, symbols] of watch) {
    const mine = [...ranges, ...stored].filter((e) => symbols.has(String(e.symbol ?? "").toUpperCase()));
    out.set(person, mine.map((e) => ({ id: e.id, kind: e.kind, symbol: String(e.symbol ?? "").toUpperCase(), title: e.title, body: e.body ?? "" })));
  }
  return out;
}

async function betEvents(sql: Sql, people: readonly string[]): Promise<Map<string, ReachEvent[]>> {
  const out = new Map<string, ReachEvent[]>();
  if (!people.length) return out;
  const rows = await sql<TrackedLite & { person: string; yes: boolean | null }>`select t.person, t.venue, t.id, t.side, t.event, t.outcome, t.paid, r.yes from tracked_bets t join bet_results r on r.venue = t.venue and r.id = t.id where t.person = any(${people as string[]}::text[])`;
  for (const p of people) {
    const mine = rows.filter((r) => r.person === p);
    out.set(p, settledEvents(mine, new Map(mine.map((r) => [`${r.venue}|${r.id}`, r.yes]))));
  }
  return out;
}

export async function runAlertsSend(sql: Sql, opts: { now?: number; env?: Record<string, string | undefined>; fetcher?: PushFetcher; origin: string; listed: (name: string) => boolean }): Promise<SendRun> {
  const now = opts.now ?? Date.now();
  const vapid = vapidKeys(opts.env ?? process.env);
  const run: SendRun = { ok: true, ran: true, note: "", people: 0, written: 0, released: 0, pushed: 0, gone: 0, failed: 0, emailOwed: false, pushOn: !!vapid };
  const names = await sql<{ person: string }>`select person from person_watch union select person from tracked_bets union select person from push_subs`;
  const people = [...new Set(names.map((r) => r.person))].filter(opts.listed);
  run.people = people.length;
  if (!people.length) return { ...run, note: "no one watches or tracks anything" };
  const watchRows = await sql<{ person: string; symbol: string }>`select person, symbol from person_watch where person = any(${people}::text[])`;
  const watch = new Map<string, Set<string>>();
  for (const r of watchRows) {
    if (!watch.has(r.person)) watch.set(r.person, new Set());
    watch.get(r.person)!.add(r.symbol.toUpperCase());
  }
  const [byWatch, byBet] = await Promise.all([watchEvents(sql, watch), betEvents(sql, people)]);
  for (const person of people) {
    const prefs: Prefs = await readPrefs(sql, person);
    const rows = outboxRows(person, [...(byWatch.get(person) ?? []), ...(byBet.get(person) ?? [])], prefs);
    if (rows.length) {
      const wrote = await sql<{ id: string }>`insert into alert_outbox (person, id, kind, symbol, title, body, immediate)
        select r.person, r.id, r.kind, r.symbol, r.title, r.body, r.immediate from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as r(person text, id text, kind text, symbol text, title text, body text, immediate boolean)
        on conflict (person, id) do nothing returning id`;
      run.written += wrote.length;
    }
    const pending = await sql<{ id: string; immediate: boolean; released_at: string | null }>`select id, immediate, released_at from alert_outbox where person = ${person} and immediate and released_at is null and made_at > now() - interval '2 days'`;
    const due = releasable(pending, prefs, now);
    if (!due.length) continue;
    await sql`update alert_outbox set released_at = now() where person = ${person} and id = any(${due.map((d) => d.id)}::text[]) and released_at is null`;
    run.released += due.length;
    if (!vapid) continue;
    const subs = await sql<{ endpoint: string }>`select endpoint from push_subs where person = ${person}`;
    for (const s of subs) {
      const outcome = await sendPush(vapid, s.endpoint, opts.origin, opts.fetcher, now);
      if (outcome === "sent") {
        run.pushed++;
        await sql`update push_subs set last_ok_at = now(), fails = 0 where endpoint = ${s.endpoint}`;
      } else if (outcome === "gone" || outcome === "refused") {
        run.gone++;
        await sql`delete from push_subs where endpoint = ${s.endpoint}`;
      } else {
        run.failed++;
        await sql`update push_subs set fails = fails + 1 where endpoint = ${s.endpoint}`;
      }
    }
  }
  await sql`delete from alert_outbox where made_at < now() - make_interval(days => ${KEEP_DAYS})`;
  await sql`delete from push_subs where fails >= 20`;
  run.emailOwed = run.released > 0;
  run.note = `${run.people} people; ${run.written} new alerts; ${run.released} sent at once; push ${vapid ? `${run.pushed} delivered, ${run.gone} gone, ${run.failed} failed` : "off (no VAPID keys)"}`;
  await sql`insert into kv (key, value, at) values (${SEND_KEY}, ${JSON.stringify({ at: new Date(now).toISOString(), note: run.note, released: run.released })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return run;
}
