// earn8: the store side of "What the numbers show" (register 2026-12-31-earn8-number-trends; research/earn/round8.md). Two switches, both
// off: number-figures keeps six more figures out of the SEC file already downloaded for each stock page; number-trends works the lines
// out and shows them. No request to anybody, no price.
import type { Sql } from "../db.ts";
import { VERSION } from "../filings/define.ts";
import type { HistoryRow } from "../filings/history.ts";
import { folderUrl } from "../smalldeals/edgar.ts";
import type { FigureRow } from "./figures.ts";
import { MORE_VERSION, moreRows, type MoreRow } from "./figures-more.ts";
import { JUDGED_NOW, knownDay, leftOut, quartersOf, readAt, type Kind, type Q } from "./numbers.ts";
import { SHOWN, shownOf, type NumbersMeta, type NumbersRow, type Shown, type StockNumbers } from "./numbers-page.ts";
import { TURN, daysBetween } from "./rule.ts";
import { names, plain } from "./store.server.ts";
import { addDays, quarterBefore, quarterEnd, quarterOf } from "./across.ts";
import { WAVE, daysFor, readingsOf, yearBefore } from "./waves.ts";

export const META_KEY = "number-trends", NUMBERS_KEY = "number-trends-stocks";
export const MORE_ROOM = 12 * 1024 * 1024, LIST = 100;
const YEARS_BACK = 5, PER_BLOCK = 400;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayOf = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const on = async (sql: Sql, id: "number-figures" | "number-trends") => (await import("../history/switches.ts")).readSwitch(sql, id);

export async function mayKeepMore(sql: Sql): Promise<boolean> {
  if (!(await on(sql, "number-figures"))) return false;
  const [b] = await sql<{ b: number }>`select pg_total_relation_size('company_figures_more')::float8 as b`;
  return Number(b.b) < MORE_ROOM;
}
export async function keepMore(sql: Sql, symbol: string, raw: unknown): Promise<number> {
  const cik = String((raw as { cik?: unknown } | null)?.cik ?? "").replace(/^0+/, "");
  if (!/^\d{1,10}$/.test(cik)) return 0;
  const rows = moreRows(raw);
  if (!rows.length) return 0;
  await sql`insert into company_figures_more (cik, symbol, version, rows, read_at) values (${cik}, ${symbol}, ${MORE_VERSION}, ${JSON.stringify(rows)}::jsonb, now())
    on conflict (cik) do update set symbol = excluded.symbol, version = excluded.version, rows = excluded.rows, read_at = excluded.read_at`;
  return rows.length;
}

/** One company at its newest quarter-end: null when that is not fresh, or its line of quarters is too short to say anything. */
export function stockOf(qs: readonly Q[], name: string | null, asOf: string): StockNumbers | null {
  const t = qs.length - 1, day = t < 0 ? null : knownDay(qs, t), filed = t < 0 ? null : qs[t].ni?.[1];
  if (!day || !filed || filed > asOf || daysBetween(filed, asOf) > TURN.freshDays) return null;
  const r = readAt(qs, t), unread = SHOWN.filter((k) => !(r.readable as readonly Kind[]).includes(k));
  return unread.length < SHOWN.length ? { name, end: qs[t].end, filed, unread, lines: shownOf(r.found).map((f) => ({ kind: f.kind, from: { ...f.from, url: null }, to: { ...f.to, url: null } })) } : null;
}

const yearsBack = (asOf: string) => `${Number(asOf.slice(0, 4)) - YEARS_BACK}${asOf.slice(4, 8)}01`;
type Who = Awaited<ReturnType<typeof names>>;
/** The companies followed whose figures mean what the rules think they mean. */
const followed = async (sql: Sql, who: Who) => (await sql<{ cik: string; symbol: string }>`select c.cik, upper(c.symbol) as symbol from filing_companies c where c.symbol is not null order by 1`).filter((c) => !leftOut(who.get(plain(c.symbol))?.industry));
/** Every quarter-end since `from` of some companies, out of the four stores. */
async function quartersFor(sql: Sql, ciks: readonly string[], from: string): Promise<Map<string, Q[]>> {
  const [hist, meas, figs, more] = await Promise.all([
    sql<{ cik: string; rows: unknown }>`select h.cik, (select jsonb_agg(r) from jsonb_array_elements(h.rows) r where r->>1 >= ${from}) as rows from filing_history h where h.cik = any(${ciks}::text[])`,
    sql<{ cik: string; filed: unknown; e: string; run: number }>`select q.cik, q.filed, f.f->>'xbrl_end' as e, (f.f->>'runway_months')::float8 as run
      from filing_queue q join filing_features f on f.accession = q.accession and f.version = ${VERSION} where q.cik = any(${ciks}::text[]) and q.kind = 'periodic' and q.filed >= ${from}::date and f.f ? 'xbrl_end' and f.f->>'runway_months' is not null order by q.filed`,
    sql<{ cik: string; rows: unknown }>`select cik, rows from company_figures where cik = any(${ciks}::text[])`,
    sql<{ cik: string; rows: unknown }>`select cik, rows from company_figures_more where cik = any(${ciks}::text[])`,
  ]);
  const H = new Map(hist.map((r) => [r.cik, asJson<HistoryRow[] | null>(r.rows) ?? []])), F = new Map(figs.map((r) => [r.cik, asJson<FigureRow[]>(r.rows)])), O = new Map(more.map((r) => [r.cik, asJson<MoreRow[]>(r.rows)]));
  return new Map(ciks.map((cik) => [cik, quartersOf(H.get(cik) ?? [], meas.filter((m) => m.cik === cik).map((m) => ({ filed: dayOf(m.filed), end: m.e, months: m.run })), F.get(cik) ?? [], O.get(cik) ?? [])]));
}

export type NumbersBuilt = { ok: true; note: string; written: boolean; companies: number; read: number; byKind: Record<Shown, number>; bytes: number; ms: number };
export async function buildNumbers(sql: Sql, opts: { now?: number; dry?: boolean } = {}): Promise<NumbersBuilt> {
  const t0 = performance.now(), now = opts.now ?? Date.now(), asOf = new Date(now).toISOString().slice(0, 10), from = yearsBack(asOf);
  const byKind = Object.fromEntries(SHOWN.map((k) => [k, 0])) as Record<Shown, number>, stocks: Record<string, StockNumbers> = {}, done = (note: string, written: boolean, companies: number, bytes = 0): NumbersBuilt => ({ ok: true, note, written, companies, read: Object.keys(stocks).length, byKind, bytes, ms: Math.round(performance.now() - t0) });
  if (!opts.dry && !(await on(sql, "number-trends"))) return done("what the numbers show: off; nothing worked out", false, 0);
  const who = await names(), list = await followed(sql, who);
  let companies = 0;
  for (let i = 0; i < list.length; i += PER_BLOCK) {
    const block = list.slice(i, i + PER_BLOCK), held = await quartersFor(sql, block.map((c) => c.cik), from);
    for (const c of block) {
      const qs = held.get(c.cik) ?? [];
      if (!qs.length) continue;
      companies++;
      const one = stockOf(qs, who.get(plain(c.symbol))?.name || null, asOf);
      if (!one) continue;
      stocks[plain(c.symbol)] = one;
      for (const l of one.lines) byKind[l.kind]++;
    }
    await links(sql, block.flatMap((c) => { const s = stocks[plain(c.symbol)]; return s ? s.lines.map((l) => [c.cik, l] as const) : []; }));
  }
  const text = JSON.stringify(stocks), read = Object.keys(stocks).length, told = `${companies} companies held, ${read} read, ${SHOWN.map((k) => `${k} ${byKind[k]}`).join(", ")}`;
  if (opts.dry) return done(`what the numbers show (dry, nothing written): ${told}`, false, companies, text.length);
  // An empty store never writes over lines that stand.
  if (!read) return done("what the numbers show: no company could be read; nothing written", false, companies);
  const meta: NumbersMeta = { v: 1, asOf, builtAt: new Date(now).toISOString(), companies, read, byKind };
  for (const [key, value] of [[NUMBERS_KEY, text], [META_KEY, JSON.stringify(meta)]]) await sql`insert into kv (key, value, at) values (${key}, ${value}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return done(`what the numbers show: ${told}`, true, companies, text.length);
}

/** The report behind each figure, by company and day filed. */
async function links(sql: Sql, lines: ReadonlyArray<readonly [cik: string, line: StockNumbers["lines"][number]]>): Promise<void> {
  const want = [...new Set(lines.flatMap(([cik, l]) => [`${cik}|${l.from.day}`, `${cik}|${l.to.day}`]))].map((k) => k.split("|")), url = new Map<string, string | null>();
  if (!want.length) return;
  for (const r of await sql.query<{ cik: string; filed: unknown; accession: string }>(`select distinct on (f.cik, f.filed) f.cik, f.filed, f.accession from sec_filings f join unnest($1::text[], $2::date[]) as x(c, d) on f.cik = x.c and f.filed = x.d where f.form ~ '^10-[KQ]' order by f.cik, f.filed, (f.form like '%/A'), f.accession`, [want.map((w) => w[0]), want.map((w) => w[1])])) url.set(`${r.cik}|${dayOf(r.filed)}`, folderUrl(r.cik, r.accession));
  for (const [cik, l] of lines) for (const m of [l.from, l.to]) m.url = url.get(`${cik}|${m.day}`) ?? null;
}

export async function readMeta(sql: Sql): Promise<NumbersMeta | null> {
  if (!(await on(sql, "number-trends"))) return null;
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${META_KEY}`, v = r ? asJson<NumbersMeta>(r.value) : null;
  return v?.v === 1 ? v : null;
}
/** null while it is off or was never worked out; `stock` null: this company's figures do not allow a line. */
export async function readStockNumbers(sql: Sql, symbol: string): Promise<{ stock: StockNumbers | null } | null> {
  if (!(await readMeta(sql))) return null;
  const [r] = await sql<{ value: unknown }>`select value->${plain(symbol)} as value from kv where key = ${NUMBERS_KEY}`;
  return { stock: r?.value == null ? null : asJson<StockNumbers>(r.value) };
}
/** The companies that show one trend, newest report first. */
export async function readKind(sql: Sql, kind: Shown): Promise<NumbersRow[]> {
  const rows = await sql<{ s: string; v: unknown }>`select e.key as s, e.value as v from kv, jsonb_each(kv.value) e where kv.key = ${NUMBERS_KEY} and e.value->'lines' @> ${JSON.stringify([{ kind }])}::jsonb order by e.value->>'filed' desc, e.key limit ${LIST}`;
  return rows.map((r) => ({ s: r.s, ...asJson<StockNumbers>(r.v) }));
}
export async function numbersStatus(sql: Sql) {
  const [f] = await sql<{ n: number; b: number; newest: unknown }>`select count(*)::int as n, pg_total_relation_size('company_figures_more')::float8 as b, max(read_at) as newest from company_figures_more`;
  const [h] = await sql<{ history: number; months: number; kept: number; kv: number | null }>`select (select count(*) from filing_history)::int as history, (select count(distinct q.cik) from filing_queue q join filing_features f on f.accession = q.accession and f.version = ${VERSION} where f.f->>'runway_months' is not null)::int as months, (select count(*) from company_figures)::int as kept, (select sum(pg_column_size(value)) from kv where key in (${META_KEY}, ${NUMBERS_KEY}))::float8 as kv`;
  const show = await on(sql, "number-trends"), [m] = await sql<{ value: unknown }>`select value from kv where key = ${META_KEY}`;
  return { figures: { on: await on(sql, "number-figures"), companies: Number(f.n), bytes: Number(f.b), room: MORE_ROOM, newest: f.newest == null ? null : String(f.newest) }, held: { history: Number(h.history), monthsOfCash: Number(h.months), keptFigures: Number(h.kept) }, partTwo: { waits: Math.max(0, 1000 - Number(h.kept)), judged: JUDGED_NOW.length }, show: { on: show, bytes: h.kv == null ? 0 : Number(h.kv), built: m ? asJson<NumbersMeta>(m.value) : null } };
}
/** earn9: how many companies can be read, by industry and kind, in the newest quarter that has mostly been reported and a year before; and how
 *  many have a kept new sentence. Counts only: it says of no industry whether a trend is there, and writes nothing. */
export async function industriesHeld(sql: Sql, now = Date.now()) {
  const asOf = new Date(now).toISOString().slice(0, 10), from = yearsBack(asOf), who = await names(), list = await followed(sql, who);
  // the newest quarter that ended at least 45 days ago; a year before it is read at the same number of days after its end
  let quarter = quarterOf(addDays(asOf, 45)); while (addDays(quarterEnd(quarter), 45) > asOf) quarter = quarterBefore(quarter);
  const days = daysFor(quarter, asOf), by = new Map<string, Record<Shown, [now: number, then: number, both: number]> & { words: [number, number] }>();
  const row = (industry: string) => { let r = by.get(industry); if (!r) by.set(industry, (r = { ...(Object.fromEntries(SHOWN.map((k) => [k, [0, 0, 0]])) as Record<Shown, [number, number, number]>), words: [0, 0] })); return r; };
  const industryOf = new Map(list.map((c) => [c.cik, who.get(plain(c.symbol))!.industry!]));
  if (days) for (let i = 0; i < list.length; i += PER_BLOCK) for (const [cik, qs] of await quartersFor(sql, list.slice(i, i + PER_BLOCK).map((c) => c.cik), from)) {
    const r = readingsOf(qs), a = r.get(quarter)?.kinds, b = r.get(yearBefore(quarter))?.kinds;
    for (const k of SHOWN) { const x = a?.[k] != null && a[k]!.day <= days.now, y = b?.[k] != null && b[k]!.day <= days.then; if (x || y) { const c = row(industryOf.get(cik)!)[k]; c[0] += +x; c[1] += +y; c[2] += +(x && y); } }
  }
  const said = await sql<{ cik: string; now: boolean; then: boolean }>`select q.cik, bool_or(q.filed > ${addDays(asOf, -100)}::date) as now, bool_or(q.filed <= ${addDays(asOf, -365)}::date) as then
    from filing_queue q where q.kind = 'periodic' and q.filed <= ${asOf}::date and (q.filed > ${addDays(asOf, -100)}::date or (q.filed > ${addDays(asOf, -465)}::date and q.filed <= ${addDays(asOf, -365)}::date))
      and exists (select 1 from filing_changes c where c.accession = q.accession and c.added <> '[]'::jsonb) group by q.cik`;
  for (const s of said) { const i = industryOf.get(s.cik); if (i) { const w = row(i).words; w[0] += +s.now; w[1] += +s.then; } }
  const rows = [...by].map(([industry, r]) => ({ industry, ...r })), enough = Object.fromEntries(SHOWN.map((k) => [k, rows.filter((r) => r[k][0] >= WAVE.least && r[k][2] >= WAVE.least).length])) as Record<Shown, number>;
  return { quarter, days, least: WAVE.least, industries: rows.length, enough, enoughWords: rows.filter((r) => r.words[0] >= WAVE.least && r.words[1] >= WAVE.least).length, rows: rows.filter((r) => SHOWN.some((k) => r[k][0] >= 5) || r.words[0] >= 5).sort((a, b) => b["cash-low"][0] - a["cash-low"][0] || (a.industry < b.industry ? -1 : 1)) };
}
/** The six kept figures, 500 companies at a time, gzipped by the route: for part two of the entry, beside ?trends=part. */
export async function morePart(sql: Sql, after: string): Promise<{ next: string | null; companies: Array<{ cik: string; symbol: string; rows: unknown }> }> {
  const rows = await sql<{ cik: string; symbol: string; rows: unknown }>`select cik, symbol, rows from company_figures_more where cik > ${after} order by cik limit 500`;
  return { next: rows.length === 500 ? rows[499].cik : null, companies: rows.map((r) => ({ ...r, rows: asJson(r.rows) })) };
}
