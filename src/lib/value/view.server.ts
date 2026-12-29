// The Undervalued tab, server side (value1, 2026-12-14; rules in score.ts, the rest in view.ts). Store only: no outside
// host is asked for anything here.
//
// "value view" (collector step, stocks lane, after "sec figures" and "dividends"): when the day's stored closes (kv
// "day-quotes") moved to a new session, were kept again, or the list is over six hours old, every listed stock with a
// stored close is worked through score.ts from what the site already keeps:
//   kv sec-fundamentals:<SYMBOL>     the parsed SEC copy (twelve months, balance sheet, share count) and its `value`
//                                    figures (facts.ts: past years, Altman Z lines, the filings test's measures)
//   dividend_profiles                 month-end closes and splits (the Dividends reader's Yahoo read)
//   price_adjustments                 splits found in the stored closes
//   kv dividends-view                 trailing dividend yield
//   estimates 'analyst-insider'       analysts' fiscal-year forecast (stale since Nasdaq refused the site on 2026-12-08)
//   kv analyst-target:<SYMBOL>        analysts' price target (same)
//   insider_trades, senate_trades, short_interest_reports, estimates 'sentiment3-day'   context only
//   kv signals1-today                 the Signal card's reading on the session (the score's momentum tilt), when the
//                                     signals1 step has stored one for the same session
// and written to value_rows (migration 0200; the page reads it a hundred rows at a time) with a summary in kv
// "value1-view". The forward record (register 2026-12-14-value1-value-score-forward): the first COMPLETE list of each
// calendar month is written once into estimates (kind 'value1-month', subject 'stocks', slot = the month). Complete:
// the day's closes were last kept at least SETTLE_MS earlier, so a list built while the wide scan is still adding
// closes is never the month's record. On conflict nothing is rewritten. Grading is a separate job (grade.server.ts).
import { undervaluedYield, type DivViewRow } from "./dividend-yield.ts";
import type { Sql } from "../db.ts";
import type { Fundamentals } from "../outside/sec-facts.ts";
import type { ValueFacts } from "./facts.ts";
import type { ListedCount } from "../audit31/share-count.ts";
import { listedCounts } from "../audit31/share-count.server.ts";
import { VALUE_ID, rankValue, type Split, type ValueInput } from "./score.ts";
import { HORIZON, RECORD_KIND, notCommonShares, signalVerdictOf, valueVerdict, insiderOf, monthRecord, senateOf, shortOf, targetOf, type ValueContext, type ValueListRow } from "./view.ts";

export const VIEW_KEY = "value1-view";
export const WHY_KEY = "value1-not-ranked";
/** tabs27: the last list built for the session before this one, rank and verdict only: {day, of, at: {SYM: [rank, 1 = BUY]}}. */
export const PREV_KEY = "value1-previous-list";
type PrevList = { day: string; of: number; at: Record<string, [number, number]> };
const SEC = "sec-fundamentals:";
/** The day's closes must have been still for this long before a build can be the month's record. */
export const SETTLE_MS = 60 * 60_000;
const REBUILD_MS = 6 * 3600_000;

type Quotes = { day: string; at?: string; rows: Record<string, [number, number | null, number | null]> };
export type ValueViewMeta = {
  day: string;
  at: string;
  quotesAt: string | null;
  listed: number;
  ranked: number;
  notRanked: number;
  /** How many listed stocks were left out, by reason (the reasons as score.ts words them, grouped). */
  reasons: Array<[string, number]>;
  tiers: { passes: number; unclear: number; trap: number };
  buys: number;
  sectors: string[];
  coverage: { ownHistory: number; fscore: number; altmanZ: number; forecast: number; target: number; signal: number; valueFacts: number };
  signalDay: string | null;
  record: { month: string; day: string; n: number } | null;
  oldestSec: string | null;
  newestSec: string | null;
};

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));
const num = (v: unknown): number | null => (v == null ? null : Number.isFinite(Number(v)) ? Number(v) : null);

async function kvGet<T>(sql: Sql, key: string): Promise<T | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  return row ? asJson<T>(row.value) : null;
}
async function kvSet(sql: Sql, key: string, value: unknown): Promise<void> {
  await sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}
const chunks = <T,>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export type ListingInfo = { n: string; sec: string };
async function listingsDefault(): Promise<Map<string, ListingInfo>> {
  const [{ universe }, { cheapUniverse }, { listingSymbol }] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts"), import("../day-listing.ts")]);
  const out = new Map<string, ListingInfo>();
  for (const m of [...cheapUniverse.markets, ...universe.markets]) {
    const s = listingSymbol(m.s);
    const had = out.get(s);
    out.set(s, { n: had?.n || m.n, sec: m.sec || had?.sec || "" });
  }
  return out;
}

/** The exchanges' symbol file (Nasdaq Trader, src/lib/listed-directory-data.ts): each listing's kind code, by the list's symbol form. */
async function kindsDefault(): Promise<Map<string, string>> {
  const [{ listedDirectory }, { listingSymbol }] = await Promise.all([import("../listed-directory-data.ts"), import("../day-listing.ts")]);
  return new Map(listedDirectory.rows.map((r) => [listingSymbol(r[0]), r[3]] as const));
}

type SecRow = { at: number | null; fund: Fundamentals | null; facts: ValueFacts | null };
/**
 * The kept SEC copies, trimmed in the query to what the score reads. Each period keeps its net income and diluted profit
 * a share too (tabs15): classSafeShares trusts a diluted average only when it agrees with them, and without them every
 * diluted average read as trusted on the list (the stock page, reading the whole copy, already checked).
 */
async function secFor(sql: Sql, symbols: readonly string[]): Promise<Map<string, SecRow>> {
  const out = new Map<string, SecRow>();
  for (const part of chunks(symbols, 800)) {
    const rows = await sql<{ key: string; at: unknown; v: unknown; d: unknown }>`
      select key, (value->>'at')::float8 as at, value->'value' as v,
        case when jsonb_typeof(value->'data') = 'object' then jsonb_build_object(
          'ttm', value->'data'->'ttm', 'shares', value->'data'->'shares', 'held', value->'data'->'held', 'wrong', value->'data'->'wrong', 'latest', value->'data'->'latest', 'filed', value->'data'->'filed',
          'quarters', coalesce((select jsonb_agg(jsonb_build_object('end', q.e->'end', 'operatingIncome', q.e->'operatingIncome', 'dilutedShares', q.e->'dilutedShares', 'netIncome', q.e->'netIncome', 'epsDiluted', q.e->'epsDiluted') order by q.i)
            from jsonb_array_elements(case when jsonb_typeof(value->'data'->'quarters') = 'array' then value->'data'->'quarters' else '[]'::jsonb end) with ordinality as q(e, i)), '[]'::jsonb),
          'years', coalesce((select jsonb_agg(jsonb_build_object('end', y.e->'end', 'operatingIncome', y.e->'operatingIncome', 'dilutedShares', y.e->'dilutedShares', 'netIncome', y.e->'netIncome', 'epsDiluted', y.e->'epsDiluted') order by y.i)
            from jsonb_array_elements(case when jsonb_typeof(value->'data'->'years') = 'array' then value->'data'->'years' else '[]'::jsonb end) with ordinality as y(e, i)), '[]'::jsonb)
        ) end as d
      from kv where key = any(${part.map((s) => `${SEC}${s}`)}::text[])`;
    for (const r of rows) {
      const d = r.d == null ? null : asJson<Omit<Fundamentals, "entity" | "tags">>(r.d);
      const fund = d && d.ttm ? ({ entity: null, tags: {}, ...d } as Fundamentals) : null;
      const v = r.v == null ? null : asJson<ValueFacts | null>(r.v);
      out.set(r.key.slice(SEC.length), { at: num(r.at), fund, facts: v && typeof v === "object" && Array.isArray(v.years) ? v : null });
    }
  }
  return out;
}

type Profile = { readDay: string; ok: boolean; payer: boolean; splits: Split[]; months: Array<{ m: string; close: number }> };
async function profilesFor(sql: Sql, symbols: readonly string[], day: string): Promise<Map<string, Profile>> {
  const out = new Map<string, Profile>();
  const from = `${Number(day.slice(0, 4)) - 7}-01`;
  for (const part of chunks(symbols, 800)) {
    const rows = await sql<{ symbol: string; read_day: string; ok: boolean; payer: boolean; splits: unknown; months: unknown }>`
      select symbol, to_char(read_at at time zone 'UTC', 'YYYY-MM-DD') as read_day, ok, payer, splits,
        coalesce((select jsonb_agg(b order by b->>'m') from jsonb_array_elements(case when jsonb_typeof(months) = 'array' then months else '[]'::jsonb end) b where b->>'m' >= ${from}), '[]'::jsonb) as months
      from dividend_profiles where symbol = any(${[...part]}::text[])`.catch(() => []);
    for (const r of rows) {
      const splits = (asJson<Array<{ day: string; ratio: number }>>(r.splits) ?? []).filter((x) => x && typeof x.day === "string" && Number(x.ratio) > 0).map((x) => ({ day: x.day.slice(0, 10), ratio: Number(x.ratio) }));
      out.set(r.symbol, { readDay: r.read_day, ok: !!r.ok, payer: !!r.payer, splits, months: asJson<Array<{ m: string; close: number }>>(r.months) ?? [] });
    }
  }
  return out;
}

/** Splits found in the stored closes (price_adjustments: a close before `effective` times `factor`; 2-for-1 is 0.5). */
async function adjustmentsFor(sql: Sql, symbols: readonly string[]): Promise<Map<string, Split[]>> {
  const out = new Map<string, Split[]>();
  const rows = await sql<{ symbol: string; effective: unknown; factor: number }>`select symbol, effective, factor from price_adjustments where kind = 'split' and symbol = any(${[...symbols]}::text[])`.catch(() => []);
  for (const r of rows) if (Number(r.factor) > 0) (out.get(r.symbol) ?? out.set(r.symbol, []).get(r.symbol)!).push({ day: dayOf(r.effective), ratio: 1 / Number(r.factor) });
  return out;
}

type Ctx = {
  forecast: Map<string, { eps: number; period: string | null; day: string }>;
  target: Map<string, { mean: number; buy?: number | null; hold?: number | null; sell?: number | null; readAt: string }>;
  insider: Map<string, Array<{ filed: string; code: string; shares: number | null; price: number | null }>>;
  senate: Map<string, Array<{ filed: string; tx: string | null; lo: number | null; hi: number | null }>>;
  short: Map<string, { settle: string; shares: number | null; previous: number | null; daysToCover: number | null }>;
  mood: { day: string; rows: Map<string, { media: number | null; last7: number }> } | null;
  dividend: Map<string, { yield: number | null; day: string; why?: string | null }>;
  signals: { day: string; all: Record<string, [string, number, number?]> } | null;
  /** ratings2: the Signal card's verdict code on the session for a stock outside the $1B+ scan (the Screener's stored row). */
  cards: Map<string, number>;
  /** tabs18: the day each company's SEC filing list was last read (kv sec-form4:<symbol>, ok reads only). */
  secRead: Map<string, string>;
};

async function contextFor(sql: Sql, symbols: readonly string[], day: string): Promise<Ctx> {
  const since400 = new Date(Date.parse(`${day}T00:00:00Z`) - 400 * 86_400_000).toISOString().slice(0, 10);
  const since90 = new Date(Date.parse(`${day}T00:00:00Z`) - 90 * 86_400_000).toISOString().slice(0, 10);
  const since365 = new Date(Date.parse(`${day}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  const want = new Set(symbols);
  const forecast = new Map<string, { eps: number; period: string | null; day: string }>();
  for (const r of await sql<{ subject: string; slot: string; quoted: number; period: string | null }>`
    select distinct on (subject) subject, slot, quoted, detail->'momentum'->'year'->>'period' as period from estimates
    where kind = 'analyst-insider' and quoted is not null and slot >= ${since400} order by subject, slot desc`.catch(() => []))
    if (want.has(r.subject) && Number.isFinite(Number(r.quoted))) forecast.set(r.subject, { eps: Number(r.quoted), period: r.period ?? null, day: String(r.slot).slice(0, 10) });
  const target = new Map<string, { mean: number; buy?: number | null; hold?: number | null; sell?: number | null; readAt: string }>();
  for (const part of chunks(symbols, 800)) {
    const keys = part.flatMap((s) => [`analyst-target:${s}`, `analyst-target:${s.replace(/-/g, ".")}`]);
    for (const r of await sql<{ key: string; t: unknown }>`select key, value->'target' as t from kv where key = any(${keys}::text[])`.catch(() => [])) {
      const t = r.t == null ? null : asJson<{ mean: number; buy?: number; hold?: number; sell?: number; readAt: string } | null>(r.t);
      if (t && Number(t.mean) > 0) target.set(r.key.slice("analyst-target:".length).replace(/\./g, "-"), t);
    }
  }
  const insider = new Map<string, Array<{ filed: string; code: string; shares: number | null; price: number | null }>>();
  for (const r of await sql<{ symbol: string; filed: unknown; code: string; shares: number | null; price: number | null }>`
    select symbol, filed, code, shares, price from insider_trades where filed >= ${since90}::date and filed <= ${day}::date and code in ('P', 'S')`.catch(() => [])) {
    const s = String(r.symbol).toUpperCase().replace(/\./g, "-");
    if (want.has(s)) (insider.get(s) ?? insider.set(s, []).get(s)!).push({ filed: dayOf(r.filed), code: r.code, shares: num(r.shares), price: num(r.price) });
  }
  // tabs18: which companies the Form 4 reader has read the filing list of (as screener4's Screener does), so an empty
  // insider cell says "none filed" or "not read yet", never one for the other.
  const secRead = new Map<string, string>();
  for (const r of await sql<{ key: string; at: string | null; ok: boolean | null }>`
    select key, value->>'at' as at, (value->>'ok')::boolean as ok from kv where key like 'sec-form4:%'`.catch(() => [])) {
    const at = Number(r.at);
    if (!r.ok || !Number.isFinite(at)) continue;
    const s = String(r.key).slice("sec-form4:".length).toUpperCase().replace(/\./g, "-");
    if (want.has(s)) secRead.set(s, new Date(at).toISOString().slice(0, 10));
  }
  const senate = new Map<string, Array<{ filed: string; tx: string | null; lo: number | null; hi: number | null }>>();
  for (const r of await sql<{ ticker: string; filed: unknown; tx: string | null; lo: number | null; hi: number | null }>`
    select ticker, filed, tx, amount_lo as lo, amount_hi as hi from senate_trades where ticker is not null and filed >= ${since365}::date and filed <= ${day}::date`.catch(() => [])) {
    const s = String(r.ticker).toUpperCase().trim().replace(/\./g, "-");
    if (want.has(s)) (senate.get(s) ?? senate.set(s, []).get(s)!).push({ filed: dayOf(r.filed), tx: r.tx, lo: num(r.lo), hi: num(r.hi) });
  }
  const short = new Map<string, { settle: string; shares: number | null; previous: number | null; daysToCover: number | null }>();
  for (const r of await sql<{ symbol: string; settle: unknown; shares: number | null; previous: number | null; dtc: number | null }>`
    select distinct on (symbol) symbol, settle_date as settle, short_shares as shares, previous_shares as previous, days_to_cover as dtc
    from short_interest_reports where settle_date >= ${since90}::date and settle_date <= ${day}::date order by symbol, settle_date desc`.catch(() => [])) {
    const s = String(r.symbol).toUpperCase().replace(/\./g, "-");
    if (want.has(s)) short.set(s, { settle: dayOf(r.settle), shares: num(r.shares), previous: num(r.previous), daysToCover: num(r.dtc) });
  }
  let mood: Ctx["mood"] = null;
  const [m] = await sql<{ slot: string; rows: unknown }>`select slot, detail->'rows' as rows from estimates where kind = 'sentiment3-day' and (detail->>'skipped') is null and slot <= ${day} order by slot desc limit 1`.catch(() => []);
  if (m) {
    const rows = new Map<string, { media: number | null; last7: number }>();
    for (const r of asJson<unknown[][]>(m.rows) ?? []) {
      const s = String(r?.[0] ?? "").toUpperCase().replace(/\./g, "-");
      if (want.has(s)) rows.set(s, { media: num(r[2]), last7: Number(r[4]) || 0 });
    }
    mood = { day: String(m.slot).slice(0, 10), rows };
  }
  const dividend = new Map<string, { yield: number | null; day: string; why?: string | null }>();
  const dv = await kvGet<{ rows?: DivViewRow[] }>(sql, "dividends-view").catch(() => null);
  // audit1: the Dividends tab's own judgement of its trailing yield (dividend-yield.ts): extreme yields are not shown, specials leave the regular yield.
  for (const r of dv?.rows ?? []) {
    const y = undervaluedYield({ ...r, yT: num(r.yT) });
    dividend.set(r.s, { yield: y.yield, day: r.pDay, why: y.why });
  }
  const signals = await kvGet<{ day: string; all: Record<string, [string, number, number?]> }>(sql, "signals1-today").catch(() => null);
  // ratings2: outside the $1B+ scan the card's reading is the Screener's (screener_rows, the same rule on the same closes).
  const cards = new Map<string, number>();
  for (const r of await sql<{ symbol: string; verdict: number }>`
    select symbol, verdict from screener_rows where not in_scan and verdict is not null and day = ${day}::date`.catch(() => [])) if (want.has(String(r.symbol))) cards.set(String(r.symbol), Number(r.verdict));
  return { cards, forecast, target, insider, senate, short, mood, dividend, signals: signals && typeof signals.day === "string" && signals.all ? signals : null, secRead };
}

export type BuildDeps = { now?: number; counts?: () => Promise<ReadonlyMap<string, ListedCount>>; listings?: () => Promise<Map<string, ListingInfo>>; kinds?: () => Promise<ReadonlyMap<string, string>>; force?: boolean };

/** Builds the list from the store and writes value_rows, the summary and (once a month) the record. */
export async function buildValueView(sql: Sql, deps: BuildDeps = {}): Promise<ValueViewMeta | null> {
  const now = deps.now ?? Date.now();
  const quotes = await kvGet<Quotes>(sql, "day-quotes").catch(() => null);
  if (!quotes?.day || !quotes.rows) return null;
  const day = quotes.day;
  const info = await (deps.listings ?? listingsDefault)();
  const priced = Object.keys(quotes.rows).filter((s) => info.has(s) && Number(quotes.rows[s]?.[0]) > 0).sort();
  // tabs17: preferreds, warrants, units, rights and notes are not valued on the common's filings (view.ts NOT_COMMON_WHY).
  const { keep: symbols, out: notCommon } = notCommonShares(priced, await (deps.kinds ?? kindsDefault)().catch(() => new Map<string, string>()));
  const [sec, profiles, adjust, ctx] = await Promise.all([secFor(sql, symbols), profilesFor(sql, symbols, day), adjustmentsFor(sql, symbols), contextFor(sql, symbols, day)]);
  const { sectorFund } = await import("../swing2.ts");
  const listed = await (deps.counts ?? listedCounts)();
  const signalOn = ctx.signals && ctx.signals.day === day ? ctx.signals.all : null;
  const inputs: ValueInput[] = symbols.map((s) => {
    const i = info.get(s)!;
    const p = profiles.get(s);
    const k = sec.get(s);
    const dv = ctx.dividend.get(s);
    const sig = signalOn?.[s]?.[0];
    return {
      s, n: i.n, sector: i.sec, close: Number(quotes.rows[s][0]), day,
      fund: k?.fund ?? null, secReadAt: k?.at != null ? new Date(k.at).toISOString() : null, facts: k?.facts ?? null,
      splits: [...(p?.splits ?? []), ...(adjust.get(s) ?? [])], listed: listed.get(s) ?? null,
      months: p?.ok ? p.months : null, monthsReadDay: p?.ok ? p.readDay : null,
      dividend: dv ? { yield: dv.yield, day: dv.day, payer: true, why: dv.why ?? null } : p?.ok ? { yield: null, day: p.readDay, payer: p.payer } : null,
      forecast: ctx.forecast.get(s) ?? null,
      signal: sig === "buy" || sig === "watch" || sig === "none" || sig === "sell" ? sig : null,
    };
  });
  const { rows: ranked, notRanked: scoredOut } = rankValue(inputs);
  const notRanked = [...notCommon, ...scoredOut];
  const { splitMultiple, classSafeShares, usableShares } = await import("./score.ts");
  const { shareSpan } = await import("../pipeline12/share-change.ts");
  const rows: ValueListRow[] = ranked.map((r, i) => {
    const inp = inputs.find((x) => x.s === r.s)!;
    const t = ctx.target.get(r.s);
    const tg = targetOf(t ?? null, r.close, !!t && splitMultiple(inp.splits, String(t.readAt).slice(0, 10), day) !== 1);
    const counted = usableShares(classSafeShares(inp.fund, inp.splits));
    // pipeline12: the count on the day's shares through the splits only; a listed change of unknown kind leaves none.
    const span = counted ? shareSpan(inp.splits, counted.asOf, day) : null;
    const sharesOut = counted && span && !span.unknown.length ? counted.value * span.multiple : null;
    const mood = ctx.mood?.rows.get(r.s);
    const c: ValueContext = {
      target: tg.target, targetWhy: tg.why,
      insider: insiderOf(ctx.insider.get(r.s) ?? [], day),
      insiderRead: ctx.secRead.get(r.s) ?? null,
      senate: senateOf(ctx.senate.get(r.s) ?? [], day),
      short: shortOf(ctx.short.get(r.s) ?? null, sharesOut),
      mood: mood && ctx.mood ? { media: mood.media, last7: mood.last7, day: ctx.mood.day } : null,
    };
    // The card's own code: the scan's when it read the stock, else the Screener's. The score's tilt reads the scan only.
    const code = signalOn?.[r.s]?.[2] ?? ctx.cards.get(r.s) ?? null;
    return { ...r, rank: i + 1, fund: sectorFund(r.sector), ctx: c, verdict: valueVerdict(r, i + 1, ranked.length, code), signalVerdict: signalVerdictOf(code) };
  });

  const builtAt = new Date(now).toISOString();
  // Kept before the older build's rows go; a list that cannot be kept only leaves the page's change column without figures.
  await keepPrevious(sql, day).catch(() => undefined);
  await writeRows(sql, rows, day, builtAt);
  // sig4 (register 2026-12-24-sig4-value-list-in-force): the session's BUY names kept for the records' value part.
  await (await import("../sig4/value-in-force.server.ts")).keepValueBuys(sql, day, builtAt, rows.filter((r) => r.verdict.buy).map((r) => r.s), now).catch(() => false);
  const why: Record<string, string> = Object.fromEntries(notRanked.map((x) => [x.s, x.why]));
  await kvSet(sql, WHY_KEY, { day, at: builtAt, why });
  const group = (w: string) => w.replace(/\d{4}-\d{2}-\d{2}/g, "a date").replace(/ \([\d,]+\)/g, "").replace(/only \d+ /, "only some ").replace(/\d+ past year ends?/, "few past year ends");
  const counts = new Map<string, number>();
  for (const x of notRanked) counts.set(group(x.why), (counts.get(group(x.why)) ?? 0) + 1);
  const secAts = [...sec.values()].map((x) => x.at).filter((x): x is number => x != null).sort((a, b) => a - b);

  // The month's record: the first complete list built for a session of the month (see the head of this file).
  let record: ValueViewMeta["record"] = null;
  const settled = !!quotes.at && now - Date.parse(quotes.at) >= SETTLE_MS;
  const month = day.slice(0, 7);
  const [had] = await sql<{ slot: string; n: number; day: string }>`select slot, (detail->>'n')::int as n, detail->>'day' as day from estimates where kind = ${RECORD_KIND} and subject = 'stocks' and slot = ${month}`.catch(() => []);
  if (had) record = { month, day: had.day, n: Number(had.n) };
  else if (settled && rows.length) {
    const rec = monthRecord(day, rows);
    const wrote = await sql<{ slot: string }>`
      insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail)
      values (${RECORD_KIND}, 'stocks', ${month}, ${builtAt}::timestamptz, ${`${rec.horizonDay}T23:00:00Z`}::timestamptz, ${rec.n}::float8, ${JSON.stringify(rec)}::jsonb)
      on conflict (kind, subject, slot) do nothing returning slot`.catch(() => []);
    if (wrote.length) record = { month, day, n: rec.n };
  }

  const meta: ValueViewMeta = {
    day, at: builtAt, quotesAt: quotes.at ?? null, listed: priced.length, ranked: rows.length, notRanked: notRanked.length,
    reasons: [...counts].sort((a, b) => b[1] - a[1]),
    tiers: { passes: rows.filter((r) => r.quality.tier === "passes").length, unclear: rows.filter((r) => r.quality.tier === "unclear").length, trap: rows.filter((r) => r.quality.tier === "trap").length },
    buys: rows.filter((r) => r.verdict.buy).length,
    sectors: [...new Set(rows.map((r) => r.sector))].sort(),
    coverage: {
      ownHistory: rows.filter((r) => Object.keys(r.ownPct).length >= 3).length,
      fscore: rows.filter((r) => r.quality.fscore.value != null).length,
      altmanZ: rows.filter((r) => r.quality.altmanZ.value != null).length,
      forecast: rows.filter((r) => r.ratios.forwardPe.value != null).length,
      target: rows.filter((r) => r.ctx.target != null).length,
      signal: rows.filter((r) => r.signal != null).length,
      valueFacts: inputs.filter((x) => x.facts != null).length,
    },
    signalDay: ctx.signals?.day ?? null,
    record,
    oldestSec: secAts.length ? new Date(secAts[0]).toISOString() : null,
    newestSec: secAts.length ? new Date(secAts[secAts.length - 1]).toISOString() : null,
  };
  await kvSet(sql, VIEW_KEY, meta);
  return meta;
}

/**
 * tabs27: when this build is for a later session than the list stored, that list's ranks and verdicts are kept as the
 * previous session's. A rebuild for the same session leaves the kept one alone.
 */
async function keepPrevious(sql: Sql, day: string): Promise<void> {
  const held = await sql<{ symbol: string; rank: number; not_buy: number; day: unknown }>`
    select symbol, rank, not_buy, day::text as day from value_rows where day = (select max(day) from value_rows)`;
  const was = held.length ? dayOf(held[0].day) : null;
  if (!was || was >= day) return;
  const prev: PrevList = { day: was, of: held.length, at: Object.fromEntries(held.map((r) => [r.symbol, [Number(r.rank), Number(r.not_buy) === 0 ? 1 : 0]])) };
  await kvSet(sql, PREV_KEY, prev);
}

/** Where the symbols stood on the previous session's list; null when none is kept, or the one kept is not older than this list. */
async function previousFor(sql: Sql, symbols: readonly string[], day: string | null): Promise<ValuePrevious | null> {
  const [r] = await sql<{ day: string; of: number; at: unknown }>`
    select value->>'day' as day, (value->>'of')::int as of, (select jsonb_object_agg(s, value->'at'->s) from unnest(${[...symbols]}::text[]) as s where value->'at' ? s) as at
    from kv where key = ${PREV_KEY}`.catch(() => []);
  if (!r?.day || !day || r.day >= day) return null;
  return { day: r.day, of: Number(r.of), at: asJson<PrevList["at"] | null>(r.at) ?? {} };
}

/** value_rows: every row of this build (one statement per 400), then the older builds' rows deleted. */
async function writeRows(sql: Sql, rows: readonly ValueListRow[], day: string, builtAt: string): Promise<void> {
  const flat = rows.map((r) => ({
    symbol: r.s, day, built_at: builtAt, rank: r.rank, not_buy: r.verdict.buy ? 0 : 1, tier: r.quality.tier, score: r.score, valuation: r.valuation, signal: r.signal, name: r.n, sector: r.sector,
    close: r.close, market_value: r.marketValue, pe: r.ratios.pe.value, fwd_pe: r.ratios.forwardPe.value, ev_ebit: r.ratios.evEbit.value, ev_sales: r.ratios.evSales.value,
    pb: r.ratios.pb.value, fcf_yield: r.ratios.fcfYield.value, peg: r.ratios.peg.value, div_yield: r.ratios.dividendYield.value, fscore: r.quality.fscore.value,
    altman_z: r.quality.altmanZ.value, interest_cover: r.quality.interestCover.value, accruals: r.quality.accruals.value, dilution3y: r.quality.dilution3y.value,
    target_gap: r.ctx.target?.gap ?? null, insider_net: r.ctx.insider ? r.ctx.insider.bought - r.ctx.insider.sold : null, senate_net: r.ctx.senate ? r.ctx.senate.buys - r.ctx.senate.sells : null,
    short_pct: r.ctx.short?.pctShares ?? null, days_to_cover: r.ctx.short?.daysToCover ?? null, mood: r.ctx.mood?.media ?? null, row: r,
  }));
  for (const part of chunks(flat, 400)) {
    await sql.query(
      `insert into value_rows (symbol, day, built_at, rank, not_buy, tier, score, valuation, signal, name, sector, close, market_value, pe, fwd_pe, ev_ebit, ev_sales, pb, fcf_yield, peg, div_yield, fscore, altman_z, interest_cover, accruals, dilution3y, target_gap, insider_net, senate_net, short_pct, days_to_cover, mood, row)
       select x.symbol, x.day::date, x.built_at::timestamptz, x.rank, x.not_buy, x.tier, x.score, x.valuation, x.signal, x.name, x.sector, x.close, x.market_value, x.pe, x.fwd_pe, x.ev_ebit, x.ev_sales, x.pb, x.fcf_yield, x.peg, x.div_yield, x.fscore, x.altman_z, x.interest_cover, x.accruals, x.dilution3y, x.target_gap, x.insider_net, x.senate_net, x.short_pct, x.days_to_cover, x.mood, x.row
       from jsonb_to_recordset($1::jsonb) as x(symbol text, day text, built_at text, rank int, not_buy int, tier text, score float8, valuation float8, signal text, name text, sector text, close float8, market_value float8, pe float8, fwd_pe float8, ev_ebit float8, ev_sales float8, pb float8, fcf_yield float8, peg float8, div_yield float8, fscore float8, altman_z float8, interest_cover float8, accruals float8, dilution3y float8, target_gap float8, insider_net float8, senate_net float8, short_pct float8, days_to_cover float8, mood float8, row jsonb)
       on conflict (symbol) do update set day = excluded.day, built_at = excluded.built_at, rank = excluded.rank, not_buy = excluded.not_buy, tier = excluded.tier, score = excluded.score, valuation = excluded.valuation, signal = excluded.signal, name = excluded.name, sector = excluded.sector, close = excluded.close, market_value = excluded.market_value, pe = excluded.pe, fwd_pe = excluded.fwd_pe, ev_ebit = excluded.ev_ebit, ev_sales = excluded.ev_sales, pb = excluded.pb, fcf_yield = excluded.fcf_yield, peg = excluded.peg, div_yield = excluded.div_yield, fscore = excluded.fscore, altman_z = excluded.altman_z, interest_cover = excluded.interest_cover, accruals = excluded.accruals, dilution3y = excluded.dilution3y, target_gap = excluded.target_gap, insider_net = excluded.insider_net, senate_net = excluded.senate_net, short_pct = excluded.short_pct, days_to_cover = excluded.days_to_cover, mood = excluded.mood, row = excluded.row`,
      [JSON.stringify(part)],
    );
  }
  await sql`delete from value_rows where built_at <> ${builtAt}::timestamptz`;
}

/** The collector step: rebuilds when the closes moved on or were kept again, or the list is over six hours old. */
export async function collectValueView(sql: Sql, deps: BuildDeps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const quotes = await sql<{ day: string | null; at: string | null }>`select value->>'day' as day, value->>'at' as at from kv where key = 'day-quotes'`.catch(() => []);
  if (!quotes[0]?.day) return "value view: waiting for the first day's stored closes";
  const head = await kvGet<ValueViewMeta>(sql, VIEW_KEY).catch(() => null);
  const month = quotes[0].day.slice(0, 7);
  // A month whose record is not written yet is built again once the closes have settled (the record needs a complete list).
  const recordDue = !!head && head.record?.month !== month && !!quotes[0].at && now - Date.parse(quotes[0].at) >= SETTLE_MS && Date.parse(head.at) < Date.parse(quotes[0].at) + SETTLE_MS;
  // The Signal card's reading for this session arrived after the list was built: build again so the tilt uses it.
  const sig = await sql<{ day: string | null }>`select value->>'day' as day from kv where key = 'signals1-today'`.catch(() => []);
  const signalArrived = !!head && sig[0]?.day === quotes[0].day && head.signalDay !== quotes[0].day;
  const stale = deps.force || signalArrived || !head || head.day !== quotes[0].day || (!!quotes[0].at && !!head.quotesAt && quotes[0].at > head.quotesAt) || now - Date.parse(head.at) > REBUILD_MS || recordDue;
  if (!stale) return `value view: kept (${head!.ranked} ranked of ${head!.listed}, ${head!.day})`;
  const meta = await buildValueView(sql, deps);
  if (!meta) return "value view: waiting for the first day's stored closes";
  return `value view: ${meta.ranked} ranked of ${meta.listed} listed for ${meta.day} (${meta.tiers.passes} quality passes, ${meta.tiers.trap} value trap risk)${meta.record ? `; record ${meta.record.month} (${meta.record.n})` : "; record waits for settled closes"}`;
}

// ------------------------------------------------------------------------------------------------ the page's reads

/** The forward test's state (grade.server.ts): the first judgement once due (never rewritten), else the running count. */
export type ValueTest = { due: boolean; cohorts: number; headline: string; at: string };
export type ValuePage = { meta: ValueViewMeta | null; total: number; rows: ValueListRow[]; test: ValueTest | null; /** tabs27: absent from an older server. */ previous?: ValuePrevious | null; /** buys6: how many ranked stocks are a BUY on the pages, and what that rests on. */ strict?: { buys: number; note: string; empty: string } };
/** The previous session's list: its day, how many it ranked, and [rank, 1 = BUY] for the stocks on this page that were on it. */
export type ValuePrevious = { day: string; of: number; at: Record<string, [number, number]> };

async function testState(sql: Sql): Promise<ValueTest | null> {
  const judged = await kvGet<ValueTest>(sql, "value1-judged").catch(() => null);
  if (judged) return { due: true, cohorts: judged.cohorts, headline: judged.headline, at: judged.at };
  const run = await kvGet<ValueTest>(sql, "value1-verdict").catch(() => null);
  return run ? { due: false, cohorts: run.cohorts, headline: run.headline, at: run.at } : null;
}

/** A page of the list: filters, order and a hundred rows, from value_rows. */
export async function loadValuePage(sql: Sql, q: import("./view.ts").ValueQuery): Promise<ValuePage> {
  const [{ SQL_COLUMN, CAP_BANDS, PRICE_BANDS }, { LOW_NEAR, HIGH_NEAR }] = await Promise.all([import("./view.ts"), import("../range52.ts")]);
  const meta = await kvGet<ValueViewMeta>(sql, VIEW_KEY).catch(() => null);
  const where: string[] = [];
  const args: unknown[] = [];
  const arg = (v: unknown) => (args.push(v), `$${args.length}`);
  if (q.sector) where.push(`sector = ${arg(q.sector)}`);
  const cap = CAP_BANDS.find((b) => b.key === q.cap);
  if (cap) where.push(`market_value >= ${arg(cap.lo)}` + (Number.isFinite(cap.hi) ? ` and market_value < ${arg(cap.hi)}` : ""));
  const price = PRICE_BANDS.find((b) => b.key === q.price);
  if (price) where.push(`close >= ${arg(price.lo)}` + (Number.isFinite(price.hi) ? ` and close < ${arg(price.hi)}` : ""));
  if (q.quality) where.push(`tier = 'passes'`);
  if (q.buy) where.push(`not_buy = 0`);
  // buys6: the BUY word is the stricter rule's (one stored answer a session); not_buy is the value check, for the record.
  const [{ readStrictDays }, { emptyLine, shownNames, strictNote }, { shownWordOf }] = await Promise.all([import("../buys6/shown.server.ts"), import("../buys6/shown.ts"), import("../buys6/shown-views.ts")]);
  const strict = await readStrictDays(sql);
  const names = shownNames(strict, meta?.day ?? null).map((x) => x.symbol);
  if (q.buys) where.push(`symbol = any(${arg(names)}::text[])`);
  // tabs26: from the Screener's stored row, as the column beside it; a stock without 52 weeks of closes matches no band.
  if (q.near) {
    const place = q.near === "low" ? `s.range52 <= ${arg(LOW_NEAR)}` : q.near === "high" ? `s.range52 >= ${arg(HIGH_NEAR)}` : `s.range52 > ${arg(LOW_NEAR)} and s.range52 < ${arg(HIGH_NEAR)}`;
    where.push(`exists (select 1 from screener_rows s where s.symbol = value_rows.symbol and ${place})`);
  }
  if (q.search) where.push(`(symbol like ${arg(`%${q.search}%`)} or upper(name) like ${arg(`%${q.search}%`)})`);
  const w = where.length ? `where ${where.join(" and ")}` : "";
  // The sort column is from a fixed list (SQL_COLUMN), never from the request's text.
  const col = SQL_COLUMN[q.sort];
  const nameArg = q.sort === "verdict" ? `$${args.length + 1}` : null;
  const order = `${nameArg ? `(case when symbol = any(${nameArg}::text[]) then 0 else 1 + not_buy end)` : col} ${q.dir === "asc" ? "asc" : "desc"} nulls last, rank asc`;
  const [c] = (await sql.query(`select count(*)::int as n from value_rows ${w}`, args)) as Array<{ n: number }>;
  const rows = (await sql.query(`select row from value_rows ${w} order by ${order} limit ${q.limit} offset ${q.offset}`, nameArg ? [...args, names] : args)) as Array<{ row: unknown }>;
  const shown = rows.map((r) => asJson<ValueListRow>(r.row)).map((r) => ({ ...r, shown: shownWordOf({ symbol: r.s, day: r.day, card: r.signalVerdict?.code }, strict) }));
  const [b] = names.length ? await sql<{ n: number }>`select count(*)::int as n from value_rows where symbol = any(${names}::text[])` : [{ n: 0 }];
  return { meta, total: Number(c?.n ?? 0), rows: shown, test: await testState(sql), previous: await previousFor(sql, shown.map((r) => r.s), meta?.day ?? null), strict: { buys: Number(b?.n ?? 0), note: strictNote(strict, meta?.day ?? null), empty: emptyLine(strict, meta?.day ?? null) } };
}

export type ValueFor = { symbol: string; meta: ValueViewMeta | null; row: ValueListRow | null; why: string | null; of: number; verdict: import("./view.ts").Verdict; test: ValueTest | null };
/** One stock's row for its page's Value block, or why it is not on the list. */
export async function loadValueFor(sql: Sql, symbolIn: string): Promise<ValueFor> {
  const symbol = String(symbolIn ?? "").trim().toUpperCase().replace(/[/. ]/g, "-").slice(0, 20);
  const meta = await kvGet<ValueViewMeta>(sql, VIEW_KEY).catch(() => null);
  const [r] = await sql<{ row: unknown }>`select row from value_rows where symbol = ${symbol}`.catch(() => []);
  if (r) {
    const row = asJson<ValueListRow>(r.row);
    return { symbol, meta, row, why: null, of: meta?.ranked ?? 0, verdict: row.verdict, test: await testState(sql) };
  }
  const [w] = await sql<{ why: string | null }>`select value->'why'->>${symbol}::text as why from kv where key = ${WHY_KEY}`.catch(() => []);
  const why = w?.why ?? (meta ? "not on the site's stock lists with a stored close" : "the list has not been built yet");
  const { verdictMissing } = await import("./view.ts");
  return { symbol, meta, row: null, why, of: meta?.ranked ?? 0, verdict: verdictMissing(why), test: await testState(sql) };
}

export { VALUE_ID, HORIZON };
