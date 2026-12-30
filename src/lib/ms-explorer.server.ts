// The Marketstack explorer's queries (msx1; pure helpers in ms-explorer.ts). The store only: no function here asks
// Marketstack anything (the month's allowance is fully planned). Every query is a paged index read (migration 0295):
// a count stops at COUNT_CAP, a page is LIMIT/OFFSET on an indexed order, and the per-exchange and per-country counts
// are kept half an hour in memory.
import type { Sql } from "./db.ts";
import { MS_UNCHECKED, flatRow, msLabel, planBudget, toMs, type FlatRow } from "./marketstack.ts";
import { barsOf, marketstackPace, marketstackShown, readAccuracy, readState } from "./marketstack.server.ts";
import { CSV_MAX_ROWS, cleanMsxQuery, csvName, historyNote, historyView, namePrefixQuery, nextAsk, toCsv, typeOf, uncheckedLabel, type MsxQuery, type QueueRow } from "./ms-explorer.ts";
import { lastClosedSession, previousSession } from "./nyse-calendar.ts";

export const COUNT_CAP = 10_000;
const MEMO_MS = 30 * 60_000;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const d10 = (v: unknown): string | null => (v == null ? null : String(v).slice(0, 10));
const iso = (v: unknown): string | null => (v == null ? null : Number.isFinite(Date.parse(String(v))) ? new Date(Date.parse(String(v))).toISOString() : String(v));

/** The site's own daily closes of a US listing on today's share basis, Marketstack's copies left out: the second source its history is checked against. */
async function ownCloses(sql: Sql, store: string): Promise<Map<string, number> | null> {
  const rows = await sql<{ day: string; c: number }>`select day::text as day, close * adj_factor as c from closes_daily where symbol = ${store.replace(/\./g, "-")} and source not like 'marketstack%'`.catch(() => []);
  return rows.length ? new Map(rows.map((r) => [String(r.day).slice(0, 10), Number(r.c)])) : null;
}

// ------------------------------------------------------------------ search
export type MsxHit = {
  symbol: string; mic: string; exchange: string | null; name: string; country: string | null; type: "stock" | "etf" | "index";
  hasEod: boolean | null; hasIntraday: boolean | null; store: string | null; close: number | null; closeDay: string | null; history: string | null; next: string | null; lane: string;
};
type HitRow = { symbol: string; mic: string; name: string; country_code: string | null; has_eod: boolean | null; has_intraday: boolean | null; exchange: string | null } & Partial<{ q_symbol: string | null; etf: boolean | null; scope: string; rank: number; free_daily: boolean | null; eod_day: string | null; eod_asked: string | null; hist_status: string; hist_first: string | null; hist_at: string | null; close: number | null }>;

/** The work-list row of a directory ticker: Marketstack's spelling ("SHEL.XLON") or the site's ("BRK.B"). */
const QUEUE_LATERAL = `left join lateral (select q.symbol as q_symbol, q.etf, q.scope, q.rank, q.free_daily, q.eod_day::text as eod_day, q.eod_asked::text as eod_asked, q.hist_status, q.hist_first::text as hist_first, q.hist_at::text as hist_at
    from marketstack_queue q where q.ms_symbol = t.symbol or q.symbol = t.symbol order by (q.ms_symbol = t.symbol) desc, q.rank limit 1) q on true`;

let facetMemo: { at: number; exchanges: Array<{ mic: string; name: string; country: string | null; n: number }>; countries: Array<{ code: string; n: number }>; total: number } | null = null;
/** Each exchange's and each country's ticker count (index-only reads of migration 0295's indexes), kept half an hour. */
export async function facets(sql: Sql, now: number = Date.now()) {
  if (facetMemo && now - facetMemo.at < MEMO_MS) return facetMemo;
  const [byMic, byCountry, ex] = await Promise.all([
    sql<{ mic: string; n: number }>`select mic, count(*)::int as n from marketstack_tickers group by mic`,
    sql<{ code: string | null; n: number }>`select country_code as code, count(*)::int as n from marketstack_tickers group by country_code`,
    sql<{ mic: string; name: string; country: string | null }>`select mic, name, country from marketstack_exchanges`,
  ]);
  const names = new Map(ex.map((e) => [e.mic, e]));
  const counts = new Map(byMic.map((r) => [r.mic, Number(r.n)]));
  const exchanges = [...new Set([...names.keys(), ...counts.keys()])].map((mic) => ({ mic, name: names.get(mic)?.name ?? "", country: names.get(mic)?.country ?? null, n: counts.get(mic) ?? 0 })).sort((a, b) => b.n - a.n || a.mic.localeCompare(b.mic));
  const countries = byCountry.filter((r) => r.code).map((r) => ({ code: String(r.code), n: Number(r.n) })).sort((a, b) => b.n - a.n);
  facetMemo = { at: now, exchanges, countries, total: byMic.reduce((n, r) => n + Number(r.n), 0) };
  return facetMemo;
}
export const forgetFacets = () => {
  facetMemo = null;
};

async function rotationAt(sql: Sql, now: number) {
  const s = await readState(sql).catch(() => null);
  const b = planBudget(s?.plan, s?.cost ?? "symbol", s?.queue ?? { us: 0, world: 0, histTodo: null });
  return { dailyNames: b.dailyNames, every: Math.max(1, b.catchupEverySessions ?? 1), target: lastClosedSession(now, 360) };
}

/** The next string after every string that starts with `prefix` (its last character moved up one), for a range read on text_pattern_ops. */
export const prefixEnd = (prefix: string): string => prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);

/**
 * The search's conditions. Every arm of the text match is an index read, so Postgres can OR them as bitmaps: the
 * symbol (primary key), a symbol prefix (a ~>=~ / ~<~ range on marketstack_tickers_sym_pat), the name's words (the
 * GIN text index) and the exchanges the text names (resolved first, then the mic index). A fund filter reads the
 * work list's few funds (partial index) instead of joining every ticker.
 */
async function where(sql: Sql, q: MsxQuery) {
  const conds: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  let order = "t.symbol, t.mic";
  if (q.q) {
    const upper = q.q.toUpperCase();
    const u = p(upper);
    const e = p(prefixEnd(upper));
    const arms = [`t.symbol = ${u}`, `(t.symbol ~>=~ ${u} and t.symbol ~<~ ${e})`];
    const ts = namePrefixQuery(q.q);
    if (ts) arms.push(`to_tsvector('simple', t.name) @@ to_tsquery('simple', ${p(ts)})`);
    // An exchange named in the text ("london", "XLON", "LSE"): its tickers.
    const lower = q.q.toLowerCase();
    const mics = (await sql<{ mic: string }>`select mic from marketstack_exchanges where mic = ${upper} or upper(coalesce(acronym, '')) = ${upper} or (${q.q.length >= 4} and lower(name) like ${`%${lower.replace(/[%_\\]/g, "\\$&")}%`}) limit 50`.catch(() => [])).map((r) => r.mic);
    if (mics.length) arms.push(`t.mic = any(${p(mics)}::text[])`);
    conds.push(`(${arms.join(" or ")})`);
    order = `case when t.symbol = ${u} then 0 when t.symbol ~>=~ ${u} and t.symbol ~<~ ${e} then 1 else 2 end, t.symbol, t.mic`;
  }
  if (q.mic) conds.push(`t.mic = ${p(q.mic)}`);
  if (q.country) conds.push(`t.country_code = ${p(q.country)}`);
  if (q.type === "index") conds.push(`t.mic = 'INDX'`);
  if (q.type === "etf") conds.push(`t.mic <> 'INDX' and t.symbol in (select f.symbol from marketstack_queue f where f.etf union all select f.ms_symbol from marketstack_queue f where f.etf)`);
  if (q.type === "stock") conds.push(`t.mic <> 'INDX' and not coalesce(q.etf, false)`);
  if (q.price === true) conds.push(`q.eod_day is not null`);
  if (q.price === false) conds.push(`q.eod_day is null`);
  if (q.history === true) conds.push(`q.hist_status = 'stored'`);
  if (q.history === false) conds.push(`coalesce(q.hist_status, '') <> 'stored'`);
  return { filter: conds.length ? `where ${conds.join(" and ")}` : "", params, order, needsQueue: q.type === "stock" || q.price != null || q.history != null };
}

const hitOf = (r: HitRow, rot: { dailyNames: number; every: number; target: string }, priced: boolean): MsxHit => {
  const queue: QueueRow | null = r.q_symbol ? { symbol: r.q_symbol, scope: r.scope ?? "us", rank: Number(r.rank ?? 0), free_daily: r.free_daily ?? null, eod_day: r.eod_day ?? null, eod_asked: r.eod_asked ?? null, hist_status: r.hist_status ?? "todo", hist_first: r.hist_first ?? null, hist_at: r.hist_at ?? null } : null;
  const n = nextAsk(queue, rot);
  return {
    symbol: r.symbol, mic: r.mic, exchange: r.exchange, name: r.name, country: r.country_code, type: typeOf(r.mic, r.etf), hasEod: r.has_eod, hasIntraday: r.has_intraday,
    store: r.q_symbol ?? null, close: priced && r.close != null ? Number(r.close) : null, closeDay: priced ? d10(r.eod_day) : null, history: r.hist_status ?? null, next: n.next, lane: n.lane,
  };
};

/** One page of the 179,758-ticker directory, filtered; each row with its stored close, history state and next ask. */
export async function searchTickers(sql: Sql, input: Partial<Record<keyof MsxQuery, unknown>> | null | undefined, now: number = Date.now()) {
  const q = cleanMsxQuery(input);
  const w = await where(sql, q);
  const base = `from marketstack_tickers t ${w.needsQueue ? QUEUE_LATERAL : ""} ${w.filter}`;
  const [[{ n }], g, rot, f] = await Promise.all([
    sql.query<{ n: number }>(`select count(*)::int as n from (select 1 ${base} limit ${COUNT_CAP + 1}) x`, w.params),
    marketstackShown(sql, "close"),
    rotationAt(sql, now),
    facets(sql, now),
  ]);
  const total = Number(n);
  const pages = Math.max(1, Math.ceil(Math.min(total, COUNT_CAP) / q.pageSize));
  const page = Math.min(q.page, pages);
  // tabs14: a ticker with no country of its own takes its exchange's (the live check found Country empty on every row).
  const rows = await sql.query<HitRow>(
    `select t.symbol, t.mic, t.name, coalesce(t.country_code, e.country_code) as country_code, t.has_eod, t.has_intraday, e.name as exchange, q.*, d.close
     from (select t.* ${base} order by ${w.order} limit ${q.pageSize} offset ${(page - 1) * q.pageSize}) t
     ${QUEUE_LATERAL}
     left join marketstack_exchanges e on e.mic = t.mic
     left join marketstack_eod d on d.symbol = q.q_symbol and d.day = q.eod_day::date
     order by ${w.order}`,
    w.params,
  );
  return {
    query: q, total: Math.min(total, COUNT_CAP), more: total > COUNT_CAP, page, pages, directory: f.total,
    exchanges: f.exchanges.slice(0, 400).map((e) => ({ mic: e.mic, name: e.name, n: e.n })), countries: f.countries,
    priced: g.shown, pricedWhy: g.why, source: msLabel(g),
    rows: rows.map((r) => hitOf(r, rot, g.shown)),
  };
}

// ------------------------------------------------------------------ one ticker
type TickerRow = { symbol: string; mic: string; name: string; country_code: string | null; has_eod: boolean | null; has_intraday: boolean | null; us: boolean; in_master: boolean; first_seen: string; last_seen: string };
/** Ids the as-of series and the kept bars may use for one listing: the work list's name, Marketstack's, Yahoo's hyphen form. */
const idsOf = (...names: Array<string | null | undefined>) => [...new Set(names.filter((x): x is string => !!x).flatMap((x) => [x, x.toUpperCase(), x.replace(/\./g, "-")]))];

/** Rows of a stored body made plain; a row holding a list of rows (a history, holdings) gives one row per element. */
export function bodyRows(body: unknown, max = 5000): FlatRow[] {
  const out: FlatRow[] = [];
  for (const row of Array.isArray(body) ? body : body ? [body] : []) {
    if (!row || typeof row !== "object") continue;
    const inner = Object.entries(row as Record<string, unknown>).find(([, v]) => Array.isArray(v) && v.length && v.every((x) => x && typeof x === "object"));
    if (inner) {
      const top = flatRow(Object.fromEntries(Object.entries(row as Record<string, unknown>).filter(([k, v]) => k !== inner[0] && (v == null || typeof v !== "object"))), 8);
      for (const x of inner[1] as unknown[]) {
        out.push({ ...top, ...flatRow(x, 30) });
        if (out.length >= max) return out;
      }
    } else out.push(flatRow(row, 40));
    if (out.length >= max) return out;
  }
  return out;
}

/**
 * Everything stored for one listing. `symbol`: Marketstack's spelling, the work list's or the site's ("SHEL.XLON",
 * "SHEL.L", "BRK-B"); `mic` picks among the venues of one symbol. Null when neither the directory nor the work list
 * knows it. Store only.
 */
export async function tickerPage(sql: Sql, input: { symbol: string; mic?: string | null }, now: number = Date.now()) {
  const raw = String(input.symbol ?? "").trim().toUpperCase().slice(0, 24);
  if (!raw) return null;
  const ms = toMs(raw);
  const [queue] = await sql<QueueRow & { ms_symbol: string; kind: string; etf: boolean; site: boolean; dollar_volume: number | null; hist_tries: number; holdings_month: string | null }>`
    select symbol, ms_symbol, scope, kind, etf, site, rank, dollar_volume, eod_day::text as eod_day, eod_asked::text as eod_asked, hist_status, hist_tries, hist_first::text as hist_first, hist_at::text as hist_at, holdings_month, free_daily
    from marketstack_queue where symbol = ${ms} or ms_symbol = ${raw} or ms_symbol = ${ms} order by (symbol = ${ms}) desc limit 1`;
  const names = [...new Set([raw, ms, queue?.ms_symbol?.toUpperCase(), queue?.symbol].filter((x): x is string => !!x))];
  const venues = await sql<TickerRow>`select symbol, mic, name, country_code, has_eod, has_intraday, us, in_master, first_seen::text as first_seen, last_seen::text as last_seen from marketstack_tickers where symbol = any(${names}::text[]) order by symbol, mic`;
  if (!queue && !venues.length) return null;
  const want = String(input.mic ?? "").toUpperCase();
  const ticker = venues.find((v) => v.mic === want) ?? venues.find((v) => v.symbol === queue?.ms_symbol?.toUpperCase()) ?? venues[0] ?? null;
  const store = queue?.symbol ?? ms;
  const ids = idsOf(store, queue?.ms_symbol, ticker?.symbol);
  const lastDays: string[] = [];
  for (let d = lastClosedSession(now, 0), i = 0; i < 10; i++, d = previousSession(d)) lastDays.push(d);
  const [exchange, g, accuracy, bars, second, info, holdings, dividends, splits, asof, kept, rot] = await Promise.all([
    ticker ? sql<Record<string, unknown>>`select mic, name, acronym, country, country_code, city, website, status, seen_at::text as seen_at from marketstack_exchanges where mic = ${ticker.mic}`.then((r) => r[0] ?? null) : Promise.resolve(null),
    marketstackShown(sql, "close"),
    readAccuracy(sql).catch(() => null),
    barsOf(sql, store),
    ownCloses(sql, store),
    sql<{ day: string; body: unknown }>`select day::text as day, body from marketstack_misc where kind = 'ticker-info' and id = any(${ids}::text[]) order by day desc limit 1`,
    sql<{ day: string; body: unknown }>`select day::text as day, body from marketstack_misc where kind = 'etf-holdings' and id = any(${ids}::text[]) order by day desc limit 1`,
    sql<{ ex_day: string; amount: number; pay_day: string | null; record_day: string | null; declared_day: string | null; frequency: string | null; read_at: string }>`select ex_day::text as ex_day, amount, pay_day::text as pay_day, record_day::text as record_day, declared_day::text as declared_day, frequency, read_at::text as read_at from marketstack_dividends where symbol = ${store} order by ex_day desc limit 2000`,
    sql<{ day: string; factor: number; ratio: string; read_at: string }>`select day::text as day, factor, ratio, read_at::text as read_at from marketstack_splits where symbol = ${store} order by day desc limit 500`,
    sql<{ series: string; id: string; as_of: string; known_at: string; value: number; extra: unknown }>`select series, id, as_of::text as as_of, known_at::text as known_at, value, extra from marketstack_asof where id = any(${ids}::text[]) order by as_of desc limit 2000`,
    sql<{ key: string; value: unknown; at: string }>`select key, value, at::text as at from kv where key = any(${[...ids.flatMap((i) => [`ms-bar:${i}`, `ms-live:${i}`]), ...ids.flatMap((i) => lastDays.map((d) => `ms-15m:${i}:${d}`))]}::text[])`,
    rotationAt(sql, now),
  ]);
  const h = g.shown ? historyView(bars, second) : { rows: [], dropped: [], cut: null, unsure: null };
  const infoRow = info[0] ? bodyRows(asJson<unknown>(info[0].body), 1)[0] ?? null : null;
  const currency = infoRow ? Object.entries(infoRow).filter(([k]) => /currency/i.test(k)).map(([k, v]) => `${k}: ${v}`).join(", ") || null : null;
  const latest = h.rows.length ? h.rows[h.rows.length - 1] : null;
  const label = { split: uncheckedLabel("split", accuracy), dividend: uncheckedLabel("dividend", accuracy) };
  // The owner's research-only switch holds every Marketstack figure off pages, events included.
  const research = !g.shown && /research only/.test(g.why ?? "");
  const sessions = kept.filter((k) => k.key.startsWith("ms-15m:")).map((k) => ({ day: k.key.slice(-10), read: iso(k.at), bars: asJson<Array<{ t: number; o: number | null; h: number | null; l: number | null; c: number; v: number | null }>>(k.value) ?? [] })).sort((a, b) => (a.day < b.day ? 1 : -1));
  const liveKept = kept.filter((k) => !k.key.startsWith("ms-15m:")).map((k) => ({ key: k.key.split(":")[0], read: iso(k.at), fields: flatRow(asJson<unknown>(k.value), 12) }));
  return {
    symbol: ticker?.symbol ?? queue?.ms_symbol ?? raw,
    store,
    source: msLabel(g),
    priced: g.shown,
    pricedWhy: g.why,
    ticker: ticker ? { ...ticker, first_seen: d10(ticker.first_seen), last_seen: d10(ticker.last_seen), type: typeOf(ticker.mic, queue?.etf) } : null,
    venues: venues.map((v) => ({ symbol: v.symbol, mic: v.mic, name: v.name })),
    exchange: exchange ? flatRow(exchange) : null,
    currency,
    queue: queue ? flatRow({ ...queue }) : null,
    next: nextAsk(queue ?? null, rot),
    latest: g.shown && latest ? { day: latest.day, close: latest.raw, closeAdj: latest.c } : null,
    history: { rows: h.rows, dropped: h.dropped, note: historyNote(h), stored: bars.length },
    info: infoRow ? { day: d10(info[0].day), row: infoRow } : null,
    holdings: holdings[0] ? { day: d10(holdings[0].day), rows: bodyRows(asJson<unknown>(holdings[0].body), 2000) } : null,
    dividends: { label: label.dividend, rows: (research ? [] : dividends).map((r) => ({ exDay: d10(r.ex_day)!, amount: Number(r.amount), payDay: d10(r.pay_day), recordDay: d10(r.record_day), declaredDay: d10(r.declared_day), frequency: r.frequency, read: iso(r.read_at) })) },
    splits: { label: label.split, rows: (research ? [] : splits).map((r) => ({ day: d10(r.day)!, factor: Number(r.factor), ratio: r.ratio, read: iso(r.read_at) })) },
    asof: asof.map((r) => ({ series: r.series, id: r.id, asOf: iso(r.as_of)!, knownAt: iso(r.known_at)!, value: Number(r.value), extra: r.extra ? flatRow(asJson<unknown>(r.extra), 10) : null })),
    intraday: { sessions, kept: liveKept },
  };
}

// ------------------------------------------------------------------ lists: exchanges, reference, markets, funds
/** All stored exchanges with their ticker counts, and the stored currencies and time zones tables. */
export async function exchangesPage(sql: Sql, now: number = Date.now()) {
  const [rows, f, ref] = await Promise.all([
    sql<Record<string, unknown>>`select mic, name, acronym, country, country_code, city, website, status, seen_at::text as seen_at from marketstack_exchanges order by mic`,
    facets(sql, now),
    sql<{ kind: string; day: string; body: unknown }>`select distinct on (kind) kind, day::text as day, body from marketstack_misc where kind in ('currencies', 'timezones') order by kind, day desc`,
  ]);
  const n = new Map(f.exchanges.map((e) => [e.mic, e.n]));
  const listed = new Set(rows.map((r) => String(r.mic)));
  const table = (kind: string) => {
    const r = ref.find((x) => x.kind === kind);
    return r ? { day: d10(r.day), rows: bodyRows(asJson<unknown>(r.body)) } : null;
  };
  return {
    source: MS_UNCHECKED,
    exchanges: [...rows.map((r): FlatRow => ({ ...flatRow({ ...r, seen_at: d10(r.seen_at) }), tickers: String(n.get(String(r.mic)) ?? 0) })), ...f.exchanges.filter((e) => !listed.has(e.mic)).map((e): FlatRow => ({ mic: e.mic, name: "(not in the exchanges list)", tickers: String(e.n) }))].sort((a, b) => Number(b.tickers) - Number(a.tickers) || a.mic.localeCompare(b.mic)),
    currencies: table("currencies"),
    timezones: table("timezones"),
  };
}

export type MarketKind = "index" | "bond" | "commodity";
/**
 * Indexes, government bonds or commodities: each stored name with its newest stored read (all fields), its as-of
 * series' length and span, and, for commodities, the stored yearly history. Store only.
 */
export async function marketsPage(sql: Sql, kind: MarketKind) {
  const [latest, series] = await Promise.all([
    sql<{ id: string; day: string; body: unknown; read_at: string }>`select distinct on (id) id, day::text as day, body, read_at::text as read_at from marketstack_misc where kind = ${kind} order by id, day desc`,
    sql<{ id: string; n: number; first: string; last: string; value: number | null }>`select id, count(*)::int as n, min(as_of)::text as first, max(as_of)::text as last, (array_agg(value order by as_of desc))[1] as value from marketstack_asof where series = ${kind} group by id`,
  ]);
  const s = new Map(series.map((r) => [r.id, r]));
  const hist = kind === "commodity" ? await sql<{ id: string; n: number }>`select id, count(*)::int as n from marketstack_misc where kind = 'commodity-history' group by id` : [];
  const histOf = (name: string) => hist.filter((h) => h.id.startsWith(`${name}:`)).map((h) => h.id.slice(name.length + 1)).sort();
  const ids = [...new Set([...latest.map((r) => r.id), ...series.map((r) => r.id)])].sort();
  return {
    source: MS_UNCHECKED,
    kind,
    rows: ids.map((id) => {
      const l = latest.find((r) => r.id === id);
      const x = s.get(id);
      return { id, read: l ? d10(l.day) : null, readAt: l ? iso(l.read_at) : null, fields: l ? bodyRows(asJson<unknown>(l.body), 1)[0] ?? {} : {}, series: x ? { n: Number(x.n), first: iso(x.first), last: iso(x.last), value: x.value == null ? null : Number(x.value) } : null, historyYears: histOf(id) };
    }),
  };
}

/** One index's, bond's or commodity's whole as-of series, oldest first, plus a commodity's stored yearly history rows. */
export async function marketSeries(sql: Sql, kind: MarketKind, id: string) {
  const name = String(id ?? "").slice(0, 80);
  const [rows, hist] = await Promise.all([
    sql<{ as_of: string; known_at: string; value: number; extra: unknown }>`select as_of::text as as_of, known_at::text as known_at, value, extra from marketstack_asof where series = ${kind} and id = ${name} order by as_of limit 20000`,
    kind === "commodity" ? sql<{ id: string; day: string; body: unknown }>`select id, day::text as day, body from marketstack_misc where kind = 'commodity-history' and id like ${`${name.replace(/[%_\\]/g, "\\$&")}:%`} order by id` : Promise.resolve([]),
  ]);
  return {
    source: MS_UNCHECKED, kind, id: name,
    series: rows.map((r) => ({ asOf: iso(r.as_of)!, knownAt: iso(r.known_at)!, value: Number(r.value), extra: r.extra ? flatRow(asJson<unknown>(r.extra), 10) : null })),
    history: hist.flatMap((h) => bodyRows(asJson<unknown>(h.body)).map((r): FlatRow => ({ year: h.id.slice(name.length + 1), read: d10(h.day) ?? "", ...r }))),
  };
}

/** Every fund with stored holdings (newest read each) and Marketstack's fund list. */
export async function fundsPage(sql: Sql) {
  const [held, list] = await Promise.all([
    sql<{ id: string; day: string; n: number | null }>`select distinct on (id) id, day::text as day, (select sum(case when jsonb_typeof(x -> 'holdings') = 'array' then jsonb_array_length(x -> 'holdings') else 0 end)::int from jsonb_array_elements(case when jsonb_typeof(body) = 'array' then body else '[]'::jsonb end) x) as n from marketstack_misc where kind = 'etf-holdings' order by id, day desc`,
    sql<{ day: string; body: unknown }>`select day::text as day, body from marketstack_misc where kind = 'etf-list' order by day desc limit 1`,
  ]);
  return {
    source: MS_UNCHECKED,
    held: held.map((r) => ({ id: r.id, read: d10(r.day), holdings: r.n == null ? 0 : Number(r.n) })),
    list: list[0] ? { day: d10(list[0].day), rows: bodyRows(asJson<unknown>(list[0].body), 20_000) } : null,
  };
}

// ------------------------------------------------------------------ coverage
let coverageMemo: { at: number; value: Awaited<ReturnType<typeof coverageNow>> } | null = null;
async function coverageNow(sql: Sql, now: number) {
  const rot = await rotationAt(sql, now);
  const [dir, byStatus, notListed, rotation, pace, misc] = await Promise.all([
    sql<{ n: number; eod: number; intraday: number; us: number }>`select count(*)::int as n, count(*) filter (where has_eod)::int as eod, count(*) filter (where has_intraday)::int as intraday, count(*) filter (where us)::int as us from marketstack_tickers`,
    sql<{ scope: string; lane: string; status: string; n: number; priced: number }>`select scope, case when rank >= 1000000 then 'left' when (scope = 'world' and rank = 0) or (scope = 'us' and rank <= ${rot.dailyNames}) then 'daily' when free_daily then 'free' else 'rotation' end as lane, hist_status as status, count(*)::int as n, count(*) filter (where eod_day is not null)::int as priced from marketstack_queue group by 1, 2, 3`,
    sql<{ n: number }>`select count(*)::int as n from marketstack_tickers t where t.has_eod is not false and not exists (select 1 from marketstack_queue q where q.ms_symbol = t.symbol) and not exists (select 1 from marketstack_queue q where q.symbol = t.symbol)`,
    sql<{ asked: string | null; n: number }>`select eod_asked::text as asked, count(*)::int as n from marketstack_queue where rank < 1000000 and not free_daily and not ((scope = 'world' and rank = 0) or (scope = 'us' and rank <= ${rot.dailyNames})) group by 1 order by 1 nulls first`,
    marketstackPace(sql, now).catch(() => null),
    sql<{ kind: string; ids: number; reads: number; last: string | null }>`select kind, count(distinct id)::int as ids, count(*)::int as reads, max(day)::text as last from marketstack_misc group by kind order by kind`,
  ]);
  // The rotation's dates: each listing is due `every` sessions after it was last asked (or now, never asked).
  const due = new Map<string, number>();
  for (const r of rotation) {
    const n = nextAsk({ symbol: "", scope: "us", rank: rot.dailyNames + 1, free_daily: false, eod_day: null, eod_asked: r.asked, hist_status: "todo", hist_first: null, hist_at: null }, rot);
    if (n.next) due.set(n.next, (due.get(n.next) ?? 0) + Number(r.n));
  }
  const sum = (f: (r: (typeof byStatus)[number]) => boolean, k: "n" | "priced" = "n") => byStatus.filter(f).reduce((a, r) => a + Number(r[k]), 0);
  return {
    at: new Date(now).toISOString(),
    target: rot.target,
    every: rot.every,
    directory: { tickers: Number(dir[0]?.n ?? 0), withEod: Number(dir[0]?.eod ?? 0), withIntraday: Number(dir[0]?.intraday ?? 0), us: Number(dir[0]?.us ?? 0), notInWorkList: Number(notListed[0]?.n ?? 0) },
    workList: {
      total: sum(() => true), priced: sum(() => true, "priced"),
      lanes: (["daily", "rotation", "free", "left"] as const).map((lane) => ({ lane, n: sum((r) => r.lane === lane), priced: sum((r) => r.lane === lane, "priced") })),
      history: [...new Set(byStatus.map((r) => r.status))].sort().map((status) => ({ status, n: sum((r) => r.status === status), us: sum((r) => r.status === status && r.scope === "us"), world: sum((r) => r.status === status && r.scope === "world") })),
    },
    rotation: [...due.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, n]) => ({ day, n })),
    pace: pace ? { text: pace.text, historyDone: pace.historyDone, historyOf: pace.historyOf, historyTickersADay: pace.historyTickersADay, historyDay: pace.historyDay } : null,
    misc: misc.map((m) => ({ kind: m.kind, ids: Number(m.ids), reads: Number(m.reads), last: d10(m.last) })),
  };
}
/** What is stored and what is not yet: the directory against the work list, each lane, the 15-year history, the rotation's dates. Kept 30 minutes. */
export async function coveragePage(sql: Sql, now: number = Date.now()) {
  if (coverageMemo && now - coverageMemo.at < MEMO_MS) return coverageMemo.value;
  const value = await coverageNow(sql, now);
  coverageMemo = { at: now, value };
  return value;
}
export const forgetCoverage = () => {
  coverageMemo = null;
};

// ------------------------------------------------------------------ CSV
export type CsvAsk = { what: string; symbol?: string; mic?: string; kind?: string; id?: string; part?: number; query?: Partial<Record<keyof MsxQuery, unknown>> };
export type CsvOut = { ok: true; name: string; csv: string; rows: number; part: number; more: boolean } | { ok: false; why: string };

/**
 * Downloads are for the family only. The plan's terms grant use of the data, not passing it on (research/
 * marketstack-terms.md): a CSV is made when the family lock is on (every request then comes from a signed-in member)
 * or off production. Owner decision to change this.
 */
export function csvAllowed(env: Record<string, string | undefined>, lockOn: boolean): { ok: boolean; why: string | null } {
  if (env.NODE_ENV !== "production") return { ok: true, why: null };
  if (lockOn) return { ok: true, why: null };
  return { ok: false, why: "Downloads open when the family lock is on: Marketstack's terms grant the site use of the data, not passing rows on to anyone who visits. Every figure stays on this page." };
}

const cols = (rows: ReadonlyArray<Record<string, unknown>>, first: readonly string[] = []) => [...new Set([...first, ...rows.slice(0, 200).flatMap((r) => Object.keys(r))])];
const slicePart = <T,>(rows: readonly T[], part: number) => ({ rows: rows.slice((part - 1) * CSV_MAX_ROWS, part * CSV_MAX_ROWS), more: rows.length > part * CSV_MAX_ROWS });

/** One CSV file of any explorer table or series, generated from the store; at most CSV_MAX_ROWS rows, `part` pages past that. */
export async function explorerCsv(sql: Sql, ask: CsvAsk, now: number = Date.now()): Promise<CsvOut> {
  const part = Math.max(1, Math.min(500, Math.floor(Number(ask.part) || 1)));
  const done = (name: string, rows: ReadonlyArray<Record<string, unknown>>, more: boolean, first: readonly string[] = []): CsvOut => ({ ok: true, name: csvName("marketstack", name, ...(part > 1 || more ? [`part${part}`] : [])), csv: toCsv(cols(rows, first), rows), rows: rows.length, part, more });
  switch (ask.what) {
    case "search": {
      const q = cleanMsxQuery({ ...(ask.query ?? {}), page: 1, pageSize: 50 });
      const w = await where(sql, q);
      const off = (part - 1) * CSV_MAX_ROWS;
      const rows = await sql.query<HitRow>(
        `select t.symbol, t.mic, t.name, coalesce(t.country_code, e.country_code) as country_code, t.has_eod, t.has_intraday, e.name as exchange, q.*, d.close
         from (select t.* from marketstack_tickers t ${w.needsQueue ? QUEUE_LATERAL : ""} ${w.filter} order by ${w.order} limit ${CSV_MAX_ROWS + 1} offset ${off}) t
         ${QUEUE_LATERAL} left join marketstack_exchanges e on e.mic = t.mic left join marketstack_eod d on d.symbol = q.q_symbol and d.day = q.eod_day::date order by ${w.order}`,
        w.params,
      );
      const [g, rot] = await Promise.all([marketstackShown(sql, "close"), rotationAt(sql, now)]);
      const hits = rows.slice(0, CSV_MAX_ROWS).map((r) => hitOf(r, rot, g.shown));
      return done("tickers", hits, rows.length > CSV_MAX_ROWS);
    }
    case "history":
    case "dividends":
    case "splits":
    case "asof":
    case "intraday":
    case "holdings":
    case "info": {
      const p = await tickerPage(sql, { symbol: String(ask.symbol ?? ""), mic: ask.mic ?? null }, now);
      if (!p) return { ok: false, why: "No such listing is stored." };
      const sym = p.symbol;
      if (ask.what === "history") {
        const s = slicePart(p.history.rows.map((r) => ({ day: r.day, close: r.raw, close_today_basis: r.c, open: r.o, high: r.h, low: r.l, volume: r.v, split_factor: r.sf, dividend: r.dv })), part);
        return done(`${sym}-daily`, s.rows, s.more);
      }
      if (ask.what === "dividends") return done(`${sym}-dividends`, p.dividends.rows.map((r) => ({ ...r, label: p.dividends.label })), false);
      if (ask.what === "splits") return done(`${sym}-splits`, p.splits.rows.map((r) => ({ ...r, label: p.splits.label })), false);
      if (ask.what === "asof") return done(`${sym}-asof`, p.asof.map(({ extra, ...r }) => ({ ...r, ...(extra ?? {}) })), false);
      if (ask.what === "intraday") return done(`${sym}-intraday`, p.intraday.sessions.flatMap((s) => s.bars.map((b) => ({ session: s.day, time: new Date(b.t).toISOString(), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }))), false);
      if (ask.what === "holdings") return done(`${sym}-holdings`, p.holdings?.rows ?? [], false);
      return done(`${sym}-info`, [{ ...(p.ticker ?? {}), ...(p.exchange ? Object.fromEntries(Object.entries(p.exchange).map(([k, v]) => [`exchange ${k}`, v])) : {}), ...(p.info?.row ?? {}) }], false);
    }
    case "exchanges":
    case "currencies":
    case "timezones": {
      const e = await exchangesPage(sql, now);
      if (ask.what === "exchanges") return done("exchanges", e.exchanges, false, ["mic", "name", "tickers"]);
      return done(ask.what, (ask.what === "currencies" ? e.currencies : e.timezones)?.rows ?? [], false);
    }
    case "markets": {
      const kind = ask.kind === "bond" || ask.kind === "commodity" ? ask.kind : "index";
      const m = await marketsPage(sql, kind);
      return done(`${kind}-latest`, m.rows.map((r) => ({ id: r.id, read: r.read, ...r.fields, series_n: r.series?.n ?? 0, series_first: r.series?.first ?? "", series_last: r.series?.last ?? "" })), false, ["id", "read"]);
    }
    case "series": {
      const kind = ask.kind === "bond" || ask.kind === "commodity" ? ask.kind : "index";
      const s = await marketSeries(sql, kind, String(ask.id ?? ""));
      const rows = s.series.length ? s.series.map(({ extra, ...r }) => ({ ...r, ...(extra ?? {}) })) : s.history;
      const sl = slicePart(rows as Array<Record<string, unknown>>, part);
      return done(`${kind}-${s.id}`, sl.rows, sl.more);
    }
    case "history-years": {
      const s = await marketSeries(sql, "commodity", String(ask.id ?? ""));
      const sl = slicePart(s.history, part);
      return done(`commodity-${s.id}-history`, sl.rows, sl.more);
    }
    case "funds": {
      const f = await fundsPage(sql);
      const sl = slicePart(f.list?.rows ?? [], part);
      return done("funds", sl.rows, sl.more);
    }
    case "coverage": {
      const c = await coveragePage(sql, now);
      return done("rotation-dates", c.rotation, false);
    }
    default:
      return { ok: false, why: "Unknown table." };
  }
}
