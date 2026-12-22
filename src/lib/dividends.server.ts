// The Dividends tab, server side (rules and reasons in dividends.ts).
//
// "dividends" (collector step, stocks lane): for up to PER_PASS listings a pass, ONE Yahoo chart request each
//   (query1.finance.yahoo.com, monthly bars over about twelve years with dividend and split events) through politeFetch
//   (Yahoo's shared two lanes), at most PASS_MS in all. The answer is kept whole in dividend_profiles and worked into
//   the listing's summary with the company's stored SEC figures (kv "sec-fundamentals:<SYMBOL>", written by the
//   "sec figures" step; nothing is asked of the SEC here). A refusal (403, 418, 429, 451 or a challenge) stops the step
//   for a day (kv "dividends:state"); nothing else is tried. Then, with no request: summaries whose SEC figures are newer
//   than the summary are worked again, and the page's table (kv "dividends-view") is rebuilt when anything changed, the
//   day's stored closes moved on, or it is over six hours old.
//
// MARKS (stage B, migration 0127). Each build of the table also writes every payer's figures and safety score
// (dividend-safety.ts, untested) into dividend_marks, once per payer per calendar month of the stored closes, never
// rewritten: the forward record two registered tests are judged on. No request is made for it.
//
// WHICH LISTINGS. Those with a stored close in the day's listing (kv "day-quotes": the nightly scans' closes), the most
// traded first. Prices on the page are that stored close. Nothing is asked of Marketstack: its request budget is counted
// per symbol and is fully allocated (marketstack.ts). Its stored dividend rows are shown, for the one listing opened,
// only through its own gated loader (marketstackDividends: "not shown" until its accuracy comparison passes).
import type { Sql } from "./db.ts";
import { politeFetch } from "./polite-fetch.ts";
import {
  PASS_MS, PER_PASS, RETRY_FAILED_DAYS, SOURCE_YAHOO, SUMMARY_RULE, VIEW_KEY, VIEW_SHAPE, basisBroken, buildRow, chartUrl, classNames, formOf, dividendsNote, parseChart, readOrder, rhythm, summarise, viewCounts, withMissing,
  type DivEvent, type DivRow, type DivSummary, type DivView, type ListingInfo, type MonthBar, type Payment, type ReadState, type SecInput, type Structure,
} from "./dividends.ts";
import { missingPayments, oncePerPayment, type Missing } from "./pipeline9/dividend-lists.ts";
import { markRow, safety, safetyCols, type DividendMark } from "./dividend-safety.ts";

const STATE_KEY = "dividends:state";
const SEC = "sec-fundamentals:";
const REFUSED = new Set([403, 418, 429, 451]);
const HEADERS = { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" };
/** `tried`: listings whose last request did not answer, and when (not asked again for RETRY_FAILED_DAYS). */
type State = { pausedAt?: number; pausedWhy?: string; tried?: Record<string, number> };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
type Quotes = { day: string; at?: string; rows: Record<string, [number, number | null, number | null]> };
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

export type DividendDeps = {
  fetch?: Fetch; now?: number; budgetMs?: number; perPass?: number;
  /** Name, sector and structure per listing (default: the listing master and the site's two stock lists). */
  listings?: () => Promise<Map<string, ListingInfo>>;
};

async function listingsDefault(sql: Sql): Promise<Map<string, ListingInfo>> {
  const [{ readDirectory }, { listingSymbol }, { universe }, { cheapUniverse }] = await Promise.all([import("./symbol-master.server.ts"), import("./day-listing.ts"), import("./universe-data.ts"), import("./cheap-universe-data.ts")]);
  const out = new Map<string, ListingInfo>();
  for (const r of (await readDirectory(sql)).rows) {
    const kind: Structure = r[4] === 1 || r[3] === "f" ? "Fund" : r[3] === "a" ? "ADR" : "Stock";
    out.set(listingSymbol(r[0]), { name: r[1], sector: "", kind });
  }
  for (const m of [...cheapUniverse.markets, ...universe.markets]) {
    const s = listingSymbol(m.s);
    const had = out.get(s);
    out.set(s, { name: had?.name || m.n, sector: m.sec || had?.sector || "", kind: had?.kind ?? "Stock", ind: m.ind || had?.ind, cap: Math.max(m.cap || 0, had?.cap ?? 0) || null });
  }
  // tabs7-b: two classes of one company (PBR and PBR-A) were listed under one name and read as a duplicate.
  return classNames(out);
}

/** The kept SEC figures of these companies, as far as the summary reads them. */
async function secFor(sql: Sql, symbols: readonly string[]): Promise<Map<string, SecInput>> {
  const out = new Map<string, SecInput>();
  if (!symbols.length) return out;
  const rows = await sql<{ key: string; data: unknown }>`select key, value->'data' as data from kv where key = any(${symbols.map((s) => `${SEC}${s}`)}::text[])`.catch(() => []);
  for (const r of rows) {
    const d = r.data == null ? null : asJson<SecInput | null>(r.data);
    if (d) out.set(r.key.slice(SEC.length), d);
  }
  return out;
}

type Profile = { symbol: string; months: MonthBar[]; events: DivEvent[]; splits: Array<{ day: string; ratio: number }> };

async function writeSummary(sql: Sql, symbol: string, summary: DivSummary): Promise<void> {
  await sql`update dividend_profiles set summary = ${JSON.stringify(summary)}::jsonb, payer = ${summary.payer}, summed_at = now() where symbol = ${symbol}`;
}

/**
 * Summaries whose company's SEC figures were read after the summary was worked, or worked by an older summary rule
 * (dividends.ts SUMMARY_RULE): worked again from the stored read. No request.
 */
export async function resummarise(sql: Sql, limit = 60): Promise<number> {
  const rows = await sql<{ symbol: string; months: unknown; events: unknown; splits: unknown; read_day: string }>`
    select p.symbol, p.months, p.events, p.splits, to_char(p.read_at at time zone 'UTC', 'YYYY-MM-DD') as read_day
    from dividend_profiles p left join kv k on k.key = ${SEC} || p.symbol
    where p.ok and p.payer and (p.summed_at is null or k.at > p.summed_at or coalesce((p.summary->>'rule')::int, 1) < ${SUMMARY_RULE})
    order by p.summed_at nulls first limit ${limit}`.catch(() => []);
  if (!rows.length) return 0;
  const sec = await secFor(sql, rows.map((r) => r.symbol));
  for (const r of rows) {
    const p: Profile = { symbol: r.symbol, months: asJson<MonthBar[]>(r.months), events: asJson<DivEvent[]>(r.events), splits: asJson<Array<{ day: string; ratio: number }>>(r.splits) };
    // The read day stays the summary's as-of: its payments and closes are from that day, whatever day it is worked again.
    await writeSummary(sql, r.symbol, summarise({ months: p.months, events: p.events, splits: p.splits, today: r.read_day, sec: sec.get(r.symbol) ?? null }));
  }
  return rows.length;
}

/** The figures a dividend guard read, as a quarantine sample (not the whole row). */
const pickDivFigures = (r: DivRow) => ({ s: r.s, p: r.p, pDay: r.pDay, yT: r.yT, yF: r.yF, ttm: r.ttm, fwd: r.fwd, special: r.special, raisePct: r.raisePct, lastDay: r.lastDay, lastAmt: r.lastAmt, asOf: r.asOf });

/** For each row, the payments of the year to its read that Marketstack's stored list holds and Yahoo's lacks (pipeline9/dividend-lists.ts). No request. */
export async function missingFor(sql: Sql, rows: ReadonlyArray<Pick<DivRow, "s" | "asOf">>): Promise<Map<string, Missing>> {
  const out = new Map<string, Missing>();
  for (let i = 0; i < rows.length; i += 1000) {
    const part = rows.slice(i, i + 1000);
    const got = await sql.query<{ symbol: string; days: unknown; events: unknown }>(
      `select p.symbol, m.days, p.events from dividend_profiles p
       join lateral (select jsonb_agg(jsonb_build_object('day', d.ex_day::text, 'amount', d.amount)) as days from marketstack_queue q join marketstack_dividends_once d on d.symbol = q.ms_symbol and d.repeat_of is null
         where q.symbol in (p.symbol, replace(p.symbol, '-', '.')) and d.ex_day > p.read_at::date - 366 and d.ex_day <= p.read_at::date and d.amount > 0) m on m.days is not null
       where p.ok and p.symbol = any($1::text[])`, [part.map((r) => r.s)]);
    const asOf = new Map(part.map((r) => [r.s, r.asOf]));
    for (const r of got) {
      const ours = asJson<DivEvent[]>(r.events);
      const miss = missingPayments(ours, asJson<DivEvent[]>(r.days), asOf.get(String(r.symbol))!, rhythm(ours));
      if (miss) out.set(String(r.symbol), miss);
    }
  }
  return out;
}

/** The page's table from every payer's summary and the day's stored closes. Kept in kv for the page's one read. */
export async function buildDividendsView(sql: Sql, nowMs: number = Date.now(), deps: Pick<DividendDeps, "listings"> = {}): Promise<DivView | null> {
  const quotes = await kvGet<Quotes>(sql, "day-quotes").catch(() => null);
  if (!quotes?.day || !quotes.rows) return null;
  const info = await (deps.listings ?? (() => listingsDefault(sql)))().catch(() => new Map<string, ListingInfo>());
  const [tot] = await sql<{ lo: number | null; hi: number | null }>`select (extract(epoch from min(read_at)) * 1000)::float8 as lo, (extract(epoch from max(read_at)) * 1000)::float8 as hi from dividend_profiles where ok`;
  // "Read" counts listings that still have a stored close (a listing that left the day's closes is not one of the N listed).
  const read = (await sql<{ symbol: string }>`select symbol from dividend_profiles where ok`).filter((r) => quotes.rows[r.symbol]).length;
  // tabs7-b (O3): the read's own last close (Yahoo's last month bar, as of the read), to catch a split since.
  const payers = await sql<{ symbol: string; summary: unknown; read_close: number | null; read_day: string }>`select symbol, summary, (months->-1->>'close')::float8 as read_close, to_char(read_at at time zone 'UTC', 'YYYY-MM-DD') as read_day from dividend_profiles where ok and payer and summary is not null`;
  const rows: DivRow[] = [];
  const marks: DividendMark[] = [];
  for (const p of payers) {
    const q = quotes.rows[p.symbol];
    if (!q || !(q[0] > 0)) continue;
    const i0 = info.get(p.symbol) ?? { name: p.symbol, sector: "", kind: "Stock" as Structure };
    const i: ListingInfo = { ...i0, form: formOf(i0, p.symbol) };
    const summary = asJson<DivSummary>(p.summary);
    const sf = safety(summary, i);
    const row = buildRow(p.symbol, summary, i, { close: q[0], day: quotes.day }, safetyCols(sf), { close: p.read_close == null ? null : Number(p.read_close), day: p.read_day });
    rows.push(row);
    // tabs7-b (O3): no forward mark from a row whose payments and price are per different shares.
    if (!row.basisBreak) marks.push(markRow(row, summary, sf));
  }
  // pipeline4: the guard library (guards/run.ts DIVIDEND_GUARDS) before the table is kept: a row whose forward rate is
  // a special read as regular (RLI's 20.9% forward yield and +1,667% raise, tabs17) or whose yield is impossible is
  // kept in ingest_quarantine with its reason, and neither it nor its forward mark reaches the page.
  {
    const [{ DIVIDEND_GUARDS, runGuards }, { quarantine }] = await Promise.all([import("./guards/run.ts"), import("./ingest/door.server.ts")]);
    const g = runGuards(DIVIDEND_GUARDS, rows, { now: nowMs });
    if (g.bad.length) {
      const out = new Set(g.bad.map((b) => b.row.s));
      await quarantine(sql, "dividends-view", SOURCE_YAHOO, g.bad.map((b) => ({ row: pickDivFigures(b.row), reason: b.reason })), nowMs);
      rows.splice(0, rows.length, ...g.good);
      marks.splice(0, marks.length, ...marks.filter((m) => !out.has(m.symbol)));
    }
  }
  // pipeline9: payments of the year that Marketstack's stored list holds and this one lacks, named on the row. After the
  // marks and the guards, which read the row without them.
  const lacking = await missingFor(sql, rows).catch(() => new Map<string, Missing>());
  for (let k = 0; k < rows.length; k++) rows[k] = withMissing(rows[k], lacking.get(rows[k].s) ?? null);
  rows.sort((a, b) => (b.yT ?? -1) - (a.yT ?? -1) || (a.s < b.s ? -1 : 1));
  const iso = (t: number | null) => (t != null && Number.isFinite(Number(t)) ? new Date(Number(t)).toISOString() : null);
  const view: DivView = { at: new Date(nowMs).toISOString(), shape: VIEW_SHAPE, day: quotes.day, rows, counts: viewCounts(rows, Object.keys(quotes.rows).length, read), oldestRead: iso(tot?.lo ?? null), newestRead: iso(tot?.hi ?? null) };
  await kvSet(sql, VIEW_KEY, view);
  // The forward record: a failure here (the table not yet migrated) never stops the page's table.
  await writeMarks(sql, marks).catch(() => 0);
  return view;
}

/**
 * dividend_marks (migration 0127): one row per payer per calendar month of the stored closes, insert-only. A payer
 * already marked this month keeps its first row (on conflict do nothing), so the record is what the table said the
 * first time it was built in the month, never a later re-read. Returns how many rows were new.
 */
export async function writeMarks(sql: Sql, marks: readonly DividendMark[]): Promise<number> {
  let wrote = 0;
  for (let i = 0; i < marks.length; i += 500) {
    const part = marks.slice(i, i + 500);
    const out = (await sql.query(
      `insert into dividend_marks (month, symbol, day, close, kind, sector, ttm, fwd, yield_t, yield_f, freq, variable, streak, no_cut, g5, years_on_file, gap, flags, score, parts, why, version)
       select x.month, x.symbol, x.day::date, x.close, x.kind, x.sector, x.ttm, x.fwd, x.yield_t, x.yield_f, x.freq, x.variable, x.streak, x.no_cut, x.g5, x.years_on_file, x.gap,
              coalesce((select array_agg(f) from jsonb_array_elements_text(x.flags) as f), '{}'::text[]), x.score, x.parts, x.why, x.version
       from jsonb_to_recordset($1::jsonb) as x(month text, symbol text, day text, close float8, kind text, sector text, ttm float8, fwd float8, yield_t float8, yield_f float8, freq text, variable boolean, streak int, no_cut int, g5 float8, years_on_file int, gap boolean, flags jsonb, score int, parts jsonb, why text, version int)
       on conflict (month, symbol) do nothing returning symbol`,
      [JSON.stringify(part)],
    )) as unknown[];
    wrote += out.length;
  }
  return wrote;
}

/** The collector step. Returns one line for the run log. */
export async function collectDividends(sql: Sql, deps: DividendDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const state = (await kvGet<State>(sql, STATE_KEY).catch(() => null)) ?? {};
  const quotes = await kvGet<Quotes>(sql, "day-quotes").catch(() => null);
  if (!quotes?.rows || !Object.keys(quotes.rows).length) return "dividends: waiting for the first day's stored closes";
  // Most traded first: close times the session's volume.
  const universe = Object.entries(quotes.rows).filter(([, q]) => q && q[0] > 0).sort((a, b) => b[1][0] * (b[1][2] ?? 0) - a[1][0] * (a[1][2] ?? 0) || (a[0] < b[0] ? -1 : 1)).map(([s]) => s);
  const haveRows = await sql<{ symbol: string; at: number; payer: boolean; read_close: number | null }>`select symbol, (extract(epoch from read_at) * 1000)::float8 as at, payer, (months->-1->>'close')::float8 as read_close from dividend_profiles where ok`;
  const have = new Map<string, ReadState>(haveRows.map((r) => [r.symbol, { at: Number(r.at), ok: true, payer: r.payer }]));
  const tried: Record<string, number> = Object.fromEntries(Object.entries(state.tried ?? {}).filter(([, at]) => now - at < RETRY_FAILED_DAYS * 86_400_000));
  // tabs7-b (O3): a listing whose close moved a split-like ratio since its read is read again first.
  const broken = new Set(haveRows.filter((r) => r.read_close != null && quotes.rows[r.symbol] && basisBroken(Number(r.read_close), quotes.rows[r.symbol][0])).map((r) => r.symbol));
  const due = readOrder(universe, have, now);
  const order = [...universe.filter((s) => broken.has(s)), ...due.filter((s) => !broken.has(s))].filter((s) => tried[s] == null);
  const paused = state.pausedAt != null && now - state.pausedAt < 86_400_000;
  const until = Date.now() + Math.max(0, Math.min(deps.budgetMs ?? PASS_MS, PASS_MS));
  const today = dayOf(now);
  let read = 0;
  let paying = 0;
  let failed = 0;
  let asked = 0;
  if (!paused) {
    const batch = order.slice(0, deps.perPass ?? PER_PASS);
    const sec = await secFor(sql, batch);
    for (const symbol of batch) {
      if (Date.now() >= until) break;
      asked++;
      let chart = null as ReturnType<typeof parseChart>;
      let answered = false;
      try {
        const res = await politeFetch(chartUrl(symbol, now), { headers: HEADERS, timeoutMs: 8000 }, deps.fetch ? { fetchFn: deps.fetch, shareHolds: false } : {});
        if (REFUSED.has(res.status)) {
          state.pausedAt = now;
          state.pausedWhy = `query1.finance.yahoo.com answered ${res.status}`;
          asked--;
          break;
        }
        // 404: Yahoo does not carry the symbol. That is an answer (kept as "not a payer", asked again in two months).
        answered = res.status === 200 || res.status === 404;
        chart = res.status === 200 ? parseChart(await res.json()) : null;
      } catch {
        answered = false;
      }
      if (!answered) {
        failed++;
        // Remembered so the listing does not stay at the head of the queue; a kept read is left exactly as it is.
        tried[symbol] = now;
        continue;
      }
      const months = chart?.months ?? [];
      const events = chart?.events ?? [];
      const splits = chart?.splits ?? [];
      const summary = summarise({ months, events, splits, today, sec: sec.get(symbol) ?? null });
      await sql`
        insert into dividend_profiles (symbol, read_at, ok, payer, source, currency, months, events, splits, summary, summed_at)
        values (${symbol}, ${new Date(now).toISOString()}::timestamptz, true, ${summary.payer}, ${SOURCE_YAHOO}, ${chart?.currency ?? null}, ${JSON.stringify(months)}::jsonb, ${JSON.stringify(events)}::jsonb, ${JSON.stringify(splits)}::jsonb, ${JSON.stringify(summary)}::jsonb, now())
        on conflict (symbol) do update set read_at = excluded.read_at, ok = true, payer = excluded.payer, source = excluded.source, currency = excluded.currency, months = excluded.months, events = excluded.events, splits = excluded.splits, summary = excluded.summary, summed_at = excluded.summed_at`;
      read++;
      if (summary.payer) paying++;
    }
    await kvSet(sql, STATE_KEY, { ...state, tried });
  }
  const reworked = await resummarise(sql).catch(() => 0);
  const head = await sql<{ day: string | null; at: string | null; shape: string | null }>`select value->>'day' as day, value->>'at' as at, value->>'shape' as shape from kv where key = ${VIEW_KEY}`.catch(() => []);
  // Stale: no table yet, built by older code (its shape), another session's closes, closes re-kept since it was built,
  // or over six hours old.
  const stale = !head[0]?.at || Number(head[0].shape ?? 0) !== VIEW_SHAPE || head[0].day !== quotes.day || (!!quotes.at && quotes.at > head[0].at) || now - Date.parse(head[0].at) > 6 * 3600_000;
  const listed = new Set(universe);
  let totals = { read: [...have.keys()].filter((s) => listed.has(s)).length + read, listed: universe.length, payers: [...have].filter(([s, h]) => h.payer && listed.has(s)).length };
  if (read || reworked || stale) {
    const view = await buildDividendsView(sql, now, deps);
    if (view) totals = { read: view.counts.read, listed: view.counts.listed, payers: view.counts.payers };
  }
  const left = Math.max(0, order.length - asked);
  if (paused || state.pausedAt === now) return `dividends paused: ${state.pausedWhy ?? "Yahoo refused"}; not asked for a day (${totals.read} of ${totals.listed} listings read, ${totals.payers} payers)`;
  return dividendsNote(read, paying, failed, totals, left);
}

/** The page's read: the kept table, or null before the first one. */
export async function loadDividendsView(sqlIn?: Sql): Promise<DivView | null> {
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  return kvGet<DivView>(sql, VIEW_KEY);
}

export type MarketstackDividends = { source: string; shown: boolean; why: string | null; rows: Array<{ exDay: string; amount: number; payDay: string | null; recordDay: string | null; declaredDay: string | null; frequency: string | null }> };
export type DividendDetail = {
  symbol: string; readAt: string | null; source: string; currency: string | null;
  events: DivEvent[]; splits: Array<{ day: string; ratio: number }>;
  /** The newest sixteen payments, newest first, each marked regular or one-off (dividends.ts rhythm). */
  payments: Payment[];
  summary: DivSummary | null;
  /** Each complete year's last close, for the yield in that year. */
  yearEnd: Array<{ year: number; close: number }>;
  /** Marketstack's stored rows for this listing, through its own gate: `shown: false` with the reason until its comparison passes. */
  marketstack: MarketstackDividends;
};

/** One listing's stored payments and worked figures, for the row's drawer. Store only: no host is contacted. */
export async function loadDividendDetail(symbolIn: string, sqlIn?: Sql): Promise<DividendDetail | null> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase().slice(0, 20);
  if (!symbol) return null;
  const sql = sqlIn ?? (await (await import("./db.ts")).getSql());
  const [row] = await sql<{ read_at: number; source: string; currency: string | null; months: unknown; events: unknown; splits: unknown; summary: unknown }>`
    select (extract(epoch from read_at) * 1000)::float8 as read_at, source, currency, months, events, splits, summary from dividend_profiles where symbol = ${symbol} and ok`;
  // The gate is Marketstack's own: this asks its loader and shows what it allows, nothing more.
  let marketstack: MarketstackDividends = { source: "Marketstack, end of day", shown: false, why: "not available", rows: [] };
  try {
    const m = await (await import("./marketstack.server.ts")).marketstackDividends(sql, symbol);
    marketstack = { source: m.source, shown: m.shown, why: m.why ?? null, rows: m.shown ? m.rows : [] };
  } catch {
    /* the reason above stands */
  }
  if (!row) return { symbol, readAt: null, source: SOURCE_YAHOO, currency: null, events: [], splits: [], payments: [], summary: null, yearEnd: [], marketstack };
  const months = asJson<MonthBar[]>(row.months);
  const yearEnd = months.filter((b) => b.m.endsWith("-12")).map((b) => ({ year: Number(b.m.slice(0, 4)), close: b.close }));
  const events = oncePerPayment(asJson<DivEvent[]>(row.events));
  return { symbol, readAt: new Date(Number(row.read_at)).toISOString(), source: row.source, currency: row.currency, events, payments: rhythm(events).payments.slice(-16).reverse(), splits: asJson<Array<{ day: string; ratio: number }>>(row.splits), summary: row.summary ? asJson<DivSummary>(row.summary) : null, yearEnd, marketstack };
}
