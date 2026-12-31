// earn6: the store side of "Company documents" (register 2026-12-30-earn6-company-trends; research/earn/round6.md).
//   keepFigures   a company's first-filed figures out of the SEC file the "sec figures" step has just downloaded for its stock
//                 page. No request of its own; off until /api/jobs?mode=company-figures-on; it stops at FIGURES_ROOM.
//   build         reads the stored figures and writes what the page and the stock line show (kv). No request, no price.
import type { Sql } from "../db.ts";
import { VERSION } from "../filings/define.ts";
import { HISTORY_KEYS, type HistoryRow } from "../filings/history.ts";
import { folderUrl } from "../smalldeals/edgar.ts";
import { FIGURES_VERSION, figureRows, quartersFromFigures, type FigureRow } from "./figures.ts";
import { assemble, type Company, type StockTrend, type TrendsPage } from "./page.ts";
import { quartersFromHistory, quartersFromMeasures, type Measure, type Quarter } from "./readings.ts";

export const PAGE_KEY = "company-trends", STOCKS_KEY = "company-trends-stocks";
/** About 5.6 kB a company before the store packs it. */
export const FIGURES_ROOM = 30 * 1024 * 1024;
/** How far back the page reads: 13 quarters of a turn and the year before the first of them. */
const YEARS_BACK = 5, PER_BLOCK = 400;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayOf = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Whether figures may be kept now: the switch, and room. Asked once a pass. */
export async function mayKeep(sql: Sql): Promise<boolean> {
  const { readSwitch } = await import("../history/switches.ts");
  if (!(await readSwitch(sql, "company-figures"))) return false;
  const [b] = await sql<{ b: number }>`select pg_total_relation_size('company_figures')::float8 as b`;
  return Number(b.b) < FIGURES_ROOM;
}
export async function keepFigures(sql: Sql, symbol: string, raw: unknown): Promise<number> {
  const cik = String((raw as { cik?: unknown } | null)?.cik ?? "").replace(/^0+/, "");
  if (!/^\d{1,10}$/.test(cik)) return 0;
  const rows = figureRows(raw);
  if (!rows.length) return 0;
  await sql`insert into company_figures (cik, symbol, version, quarters, last_end, rows, read_at) values (${cik}, ${symbol}, ${FIGURES_VERSION}, ${rows.length}, ${rows.at(-1)![1]}::date, ${JSON.stringify(rows)}::jsonb, now())
    on conflict (cik) do update set symbol = excluded.symbol, version = excluded.version, quarters = excluded.quarters, last_end = excluded.last_end, rows = excluded.rows, read_at = excluded.read_at`;
  return rows.length;
}

/** Each quarter of a company from the stores; where two hold one figure, the store named first stands (history of filed figures, measures by report, the new figures). */
export function joined(...lists: Quarter[][]): Quarter[] {
  const by = new Map<string, Quarter>();
  for (const q of lists.flat()) {
    const had = by.get(q.end);
    if (!had) { by.set(q.end, q); continue; }
    const out: Record<string, unknown> = { ...had };
    for (const [k, v] of Object.entries(q)) {
      if (k === "end" || v == null) continue;
      if (k === "sales") out.sales = Object.keys(had.sales ?? {}).length ? had.sales : v;
      else if (!out[k]) out[k] = v;
    }
    by.set(q.end, out as Quarter);
  }
  return [...by.values()].sort((a, b) => (a.end < b.end ? -1 : 1));
}

export async function names(): Promise<Map<string, { name: string; industry: string | null }>> {
  const [{ universe }, { cheapUniverse }] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts")]), out = new Map<string, { name: string; industry: string | null }>();
  for (const m of [...universe.markets, ...cheapUniverse.markets] as Array<{ s: string; n?: string; ind?: string }>) { const s = plain(m.s); if (!out.has(s)) out.set(s, { name: m.n ?? "", industry: m.ind?.trim() || null }); }
  return out;
}
/** One spelling of a share class: BRK-B and BRK/B are BRK.B. */
export const plain = (s: string): string => s.trim().toUpperCase().replace(/[-/]/g, ".");

export type Built = { ok: true; note: string; companies: number; turns: number; industries: number; withFigures: number; bytes: number; ms: number };
export async function build(sql: Sql, now = Date.now()): Promise<Built> {
  const t0 = performance.now(), asOf = new Date(now).toISOString().slice(0, 10), from = `${Number(asOf.slice(0, 4)) - YEARS_BACK}${asOf.slice(4, 8)}01`, who = await names();
  const list = await sql<{ cik: string; symbol: string }>`select c.cik, upper(c.symbol) as symbol from filing_companies c where c.symbol is not null order by 1`;
  // the scan's own lists do not name every company; the register of securities does
  const legal = new Map((await sql<{ cik: string; name: string }>`select distinct on (ltrim(cik, '0')) ltrim(cik, '0') as cik, name from securities where cik is not null and name <> '' and kind in ('s', 'a') order by ltrim(cik, '0'), active desc, security_id`).map((r) => [r.cik, r.name]));
  const cos: Company[] = []; let withFigures = 0;
  for (let i = 0; i < list.length; i += PER_BLOCK) {
    const part = list.slice(i, i + PER_BLOCK), ciks = part.map((p) => p.cik);
    const [figs, hist, meas] = await Promise.all([
      sql<{ cik: string; rows: unknown }>`select cik, rows from company_figures where cik = any(${ciks}::text[])`,
      sql<{ cik: string; rows: unknown }>`select h.cik, (select jsonb_agg(r) from jsonb_array_elements(h.rows) r where r->>1 >= ${from}) as rows from filing_history h where h.cik = any(${ciks}::text[])`,
      sql<{ cik: string; filed: unknown; e: string | null; run: number | null; debt: number | null; sh: number | null }>`select q.cik, q.filed, f.f->>'xbrl_end' as e, (f.f->>'runway_months')::float8 as run, (f.f->>'debt_assets')::float8 as debt, (f.f->>'share_chg_12m')::float8 as sh
        from filing_queue q join filing_features f on f.accession = q.accession and f.version = ${VERSION} where q.cik = any(${ciks}::text[]) and q.kind = 'periodic' and q.filed >= ${from}::date and f.f ? 'xbrl_end' order by q.filed`,
    ]);
    const F = new Map(figs.map((r) => [r.cik, quartersFromFigures(asJson<FigureRow[]>(r.rows))])), H = new Map(hist.map((r) => [r.cik, quartersFromHistory(asJson<HistoryRow[] | null>(r.rows) ?? [], HISTORY_KEYS.indexOf("ttm_ni"))])), M = new Map<string, Measure[]>();
    for (const m of meas) (M.get(m.cik) ?? M.set(m.cik, []).get(m.cik)!).push({ filed: dayOf(m.filed), end: m.e, runway_months: m.run, debt_assets: m.debt, share_chg_12m: m.sh });
    withFigures += F.size;
    for (const p of part) {
      const quarters = joined(H.get(p.cik) ?? [], quartersFromMeasures(M.get(p.cik) ?? []), F.get(p.cik) ?? []), w = who.get(plain(p.symbol));
      if (quarters.length) cos.push({ cik: p.cik, symbol: plain(p.symbol), name: w?.name || legal.get(p.cik) || null, industry: w?.industry ?? null, quarters });
    }
  }
  const { page, stocks } = assemble(cos, asOf, new Date(now).toISOString());
  await links(sql, page);
  // An empty store (a reader's fault, a new database) never writes over a page that stands.
  if (!cos.length) return { ok: true, note: "company documents: no stored figures; nothing written", companies: 0, turns: 0, industries: 0, withFigures, bytes: 0, ms: Math.round(performance.now() - t0) };
  const text = JSON.stringify(page), each = JSON.stringify(stocks);
  for (const [key, value] of [[PAGE_KEY, text], [STOCKS_KEY, each]]) await sql`insert into kv (key, value, at) values (${key}, ${value}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const ms = Math.round(performance.now() - t0);
  return { ok: true, note: `company documents: ${cos.length} companies read, ${page.turns.length} fresh turns, ${page.industries.length} industries, in ${ms} ms`, companies: cos.length, turns: page.turns.length, industries: page.industries.length, withFigures, bytes: text.length + each.length, ms };
}

/** The papers behind each turn: the report of the turn's quarter and that of the low or high, by company and day filed. */
async function links(sql: Sql, page: TrendsPage): Promise<void> {
  const want = [...new Set(page.turns.flatMap((t) => [`${t.cik}|${t.filed}`, `${t.cik}|${t.lowFiled}`]))].map((k) => k.split("|")), url = new Map<string, string | null>();
  for (let i = 0; i < want.length; i += 500) {
    const part = want.slice(i, i + 500), rows = await sql.query<{ cik: string; filed: unknown; accession: string }>(`select distinct on (f.cik, f.filed) f.cik, f.filed, f.accession from sec_filings f join unnest($1::text[], $2::date[]) as x(c, d) on f.cik = x.c and f.filed = x.d where f.form ~ '^10-[KQ]' order by f.cik, f.filed, (f.form like '%/A'), f.accession`, [part.map((p) => p[0]), part.map((p) => p[1])]);
    for (const r of rows) url.set(`${r.cik}|${dayOf(r.filed)}`, folderUrl(r.cik, r.accession));
  }
  for (const t of page.turns) { t.url = url.get(`${t.cik}|${t.filed}`) ?? null; t.lowUrl = url.get(`${t.cik}|${t.lowFiled}`) ?? null; }
}

export async function readPage(sql: Sql): Promise<TrendsPage | null> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${PAGE_KEY}`;
  const v = r ? asJson<TrendsPage>(r.value) : null;
  return v?.v === 1 ? v : null;
}
/** null: the page was never built. */
export async function readStock(sql: Sql, symbol: string): Promise<{ trend: StockTrend | null } | null> {
  const [r] = await sql<{ value: unknown }>`select value->${plain(symbol)} as value from kv where key = ${STOCKS_KEY}`;
  return r ? { trend: r.value == null ? null : asJson<StockTrend>(r.value) } : null;
}
export async function status(sql: Sql) {
  const { readSwitch } = await import("../history/switches.ts"), page = await readPage(sql);
  const [f] = await sql<{ n: number; b: number; newest: unknown; q: number | null }>`select count(*)::int as n, pg_total_relation_size('company_figures')::float8 as b, max(read_at) as newest, avg(quarters)::float8 as q from company_figures`;
  return { figures: { on: await readSwitch(sql, "company-figures"), companies: Number(f.n), quartersEach: f.q == null ? null : Math.round(Number(f.q)), bytes: Number(f.b), room: FIGURES_ROOM, newest: f.newest == null ? null : String(f.newest) }, page: page ? { builtAt: page.builtAt, companies: page.companies, read: page.read, reported: page.reported, quarter: page.quarter, turns: page.turns.length, industries: page.industries.length } : null };
}
/** The kept figures, 500 companies at a time, for the counts of the next round (first-filed figures of listed companies: public facts). */
export async function part(sql: Sql, after: string): Promise<{ next: string | null; companies: Array<{ cik: string; symbol: string; rows: unknown }> }> {
  const rows = await sql<{ cik: string; symbol: string; rows: unknown }>`select cik, symbol, rows from company_figures where cik > ${after} order by cik limit 500`;
  return { next: rows.length === 500 ? rows[499].cik : null, companies: rows.map((r) => ({ ...r, rows: asJson(r.rows) })) };
}
