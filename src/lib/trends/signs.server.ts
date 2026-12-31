// earn11: the store side of "Worth checking in its papers" (register 2026-12-31-earn11-signs-of-trouble; research/earn/round11.md).
// Worked out once a weekday after "What the numbers show", from papers' dates and kinds already held. No request to anybody, no price.
// Its switch is off by default, and it shows nothing while "What the numbers show" is off: the good trends must stand beside the signs.
import type { Sql } from "../db.ts";
import { filingPageUrl } from "../smalldeals/edgar.ts";
import { NUMBERS_KEY, readMeta as numbersMeta } from "./numbers.server.ts";
import type { StockNumbers } from "./numbers-page.ts";
import { pickedHeld } from "./picked.server.ts";
import { names, plain } from "./store.server.ts";
import { VERSION } from "../filings/define.ts";
import { statesDoubt } from "./sign-words3.ts";
import { statesWeakness } from "./sign-words4.ts";
import { DAYS, LISTED_SIGNS, SIGNS, aboutAnother, assembleSigns, hasItem, isSaid, open, papersSay, quoted, withoutSaid, type ListedSign, type Paper, type Ref, type SaidKind, type SaidSign, type Sign, type SignsMeta, type SignsRow, type StockSigns } from "./signs.ts";

export const SIGNS_META = "company-signs", SIGNS_KEY = "company-signs-stocks", LIST = 100, LOT_ROWS = 1200;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayOf = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const on = async (sql: Sql) => (await import("../history/switches.ts")).readSwitch(sql, "company-signs");
/** earn12: the company's own sentences, behind a switch of their own. */
const saidOn = async (sql: Sql) => (await import("../history/switches.ts")).readSwitch(sql, "company-signs-said");
const back = (asOf: string, days: number) => { const d = new Date(Date.parse(`${asOf}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10); return open(d) ? d : "2024-12-31"; };

/** The followed companies whose symbol is on the site's lists and belongs to one company only: a symbol held by two would name the wrong one. */
async function firms(sql: Sql): Promise<Map<string, { symbol: string; name: string | null }>> {
  const who = await names(), rows = await sql<{ cik: string; symbol: string }>`select cik, symbol from filing_companies where symbol is not null order by cik`, by = new Map<string, string[]>();
  for (const r of rows) { const s = plain(r.symbol); by.set(s, [...(by.get(s) ?? []), r.cik]); }
  const out = new Map<string, { symbol: string; name: string | null }>();
  for (const [symbol, ciks] of by) { const w = who.get(symbol), cik = ciks[0]; if (w && ciks.length === 1 && cik) out.set(cik, { symbol, name: w.name || null }); }
  return out;
}
type Row = { cik: string; accession: string; form: string; items: string; filed: unknown; period: unknown };
const toPaper = (r: Row): Paper => ({ accession: r.accession, form: r.form, items: r.items, filed: dayOf(r.filed), period: r.period == null ? null : dayOf(r.period) });
/** Late notices are only in the reader's queue; everything else is in the list of papers, or in both. */
const papersOf = async (sql: Sql, from: string, asOf: string, forms: string, ciks: readonly string[] | null): Promise<Row[]> => sql.query<Row>(
  `select distinct on (accession) * from (
     select cik, accession, form, items, filed, report_date as period from filing_queue where filed > $1::date and filed <= $2::date and form ~ $3 and ($4::text[] is null or cik = any($4::text[]))
     union all
     select cik, accession, form, items, filed, report_date as period from sec_filings where filed > $1::date and filed <= $2::date and form ~ $3 and ($4::text[] is null or cik = any($4::text[]))
   ) p order by accession, period nulls last`, [from, asOf, forms, ciks]);

/** earn12: the newest stored sentence of each kind that its finder takes, by company, and the newest later report we read. */
async function saidBy(sql: Sql, who: ReadonlyMap<string, { name: string | null }>, from: string, asOf: string): Promise<Map<string, SaidSign[]>> {
  const rows = await sql<{ cik: string; arm: string; accession: string; form: string; filed: unknown; quote: string }>`
    select e.cik, e.arm, e.accession, q.form, q.filed, e.quote from filing_events e join filing_queue q on q.accession = e.accession
    where e.arm in ('GC_NEW', 'MW_NEW') and e.quote is not null and q.filed > ${from}::date and q.filed <= ${asOf}::date order by q.filed desc, e.accession`;
  const newest = new Map<string, (typeof rows)[number]>(), out = new Map<string, SaidSign[]>();
  for (const r of rows) { const k = `${r.cik} ${r.arm}`; const f = who.get(r.cik); if (f && !newest.has(k) && !(r.arm === "GC_NEW" && aboutAnother(r.quote, f.name)) && (r.arm === "GC_NEW" ? statesDoubt(r.quote) : statesWeakness(r.quote))) newest.set(k, r); }
  if (!newest.size) return out;
  const ciks = [...new Set([...newest.values()].map((r) => r.cik))], read = new Map<string, { accession: string; form: string; filed: string; gc: number | null; mw: number | null }>();
  for (const r of await sql.query<{ cik: string; accession: string; form: string; filed: unknown; gc: number | null; mw: number | null }>(
    `select distinct on (q.cik) q.cik, q.accession, q.form, q.filed, (f.f->>'gc')::float8 as gc, (f.f->>'mw')::float8 as mw from filing_queue q join filing_features f on f.accession = q.accession and f.version = $4
     where q.cik = any($1::text[]) and q.kind = 'periodic' and q.filed > $2::date and q.filed <= $3::date and f.f ? 'gc' order by q.cik, q.filed desc, q.accession desc`, [ciks, from, asOf, VERSION])) read.set(r.cik, { ...r, filed: dayOf(r.filed) });
  for (const r of newest.values()) {
    const kind: SaidKind = r.arm === "GC_NEW" ? "doubt" : "weak", filed = dayOf(r.filed), last = read.get(r.cik), later = last && last.filed > filed ? last : null, holds = later ? (kind === "doubt" ? later.gc : later.mw) : null;
    const ref = (a: string, form: string, day: string): Ref => ({ form, day, url: filingPageUrl(r.cik, a) }), then = later ? ref(later.accession, later.form, later.filed) : null;
    out.set(r.cik, [...(out.get(r.cik) ?? []), { kind, paper: ref(r.accession, r.form, filed), quote: quoted(r.quote), after: holds === 0 ? then : null, again: holds === 1 ? then : null }]);
  }
  return out;
}

export type SignsBuilt = { ok: true; note: string; written: boolean; companies: number; bySign: Record<Sign, number>; bytes: number; ms: number };
export async function buildSigns(sql: Sql, opts: { now?: number; dry?: boolean; /** a dry count as if the sentences were on */ said?: boolean } = {}): Promise<SignsBuilt> {
  const t0 = performance.now(), now = opts.now ?? Date.now(), asOf = new Date(now).toISOString().slice(0, 10), from = back(asOf, DAYS), bySign = Object.fromEntries(SIGNS.map((k) => [k, 0])) as Record<Sign, number>, stocks: Record<string, StockSigns> = {};
  const done = (note: string, written: boolean, bytes = 0): SignsBuilt => ({ ok: true, note, written, companies: Object.keys(stocks).length, bySign, bytes, ms: Math.round(performance.now() - t0) });
  if (!opts.dry && !(await on(sql))) return done("signs in company papers: off; nothing worked out", false);
  if (!opts.dry && !(await numbersMeta(sql))) return done("signs in company papers: they wait for 'What the numbers show', which is off or not worked out; nothing written", false);
  const who = await firms(sql), numbers = new Map((await sql<{ s: string; v: unknown }>`select e.key as s, e.value as v from kv, jsonb_each(kv.value) e where kv.key = ${NUMBERS_KEY}`).map((r) => [r.s, asJson<StockNumbers>(r.v)]));
  const said = (await saidOn(sql)) || (opts.dry === true && opts.said === true) ? await saidBy(sql, who, from, asOf) : new Map<string, SaidSign[]>();
  let unsaid = 0;
  const first = (await papersOf(sql, from, asOf, "^(NT 10-[KQ]|8-K)$", null)).filter((r) => r.form !== "8-K" || hasItem(r.items, "4.02"));
  const ciks = [...who].filter(([cik, f]) => said.has(cik) || first.some((r) => r.cik === cik) || numbers.get(f.symbol)?.lines.some((l) => l.kind === "cash-low")).map(([cik]) => cik), of = new Map<string, Paper[]>();
  if (ciks.length) for (const r of await papersOf(sql, from, asOf, "^(NT 10-[KQ]|8-K|10-[KQ]T?(/A)?|[SF]-3|424B[1-8])$", ciks)) of.set(r.cik, [...(of.get(r.cik) ?? []), toPaper(r)]);
  for (const cik of ciks) {
    const f = who.get(cik)!, one = assembleSigns(f.name, papersSay(of.get(cik) ?? [], from, asOf, (a) => filingPageUrl(cik, a)), numbers.get(f.symbol) ?? null, said.get(cik));
    if (!one) continue;
    if (withoutSaid(one)) unsaid++;
    stocks[f.symbol] = one;
    for (const s of one.signs) bySign[s.kind]++;
  }
  const text = JSON.stringify(stocks), n = Object.keys(stocks).length, told = `${n} companies with a sign, ${SIGNS.map((k) => `${k} ${bySign[k]}`).join(", ")}`;
  if (opts.dry) return done(`signs in company papers (dry, nothing written): ${told}`, false, text.length);
  // An empty store never writes over lines that stand.
  if (!n) return done("signs in company papers: no sign found at any company; nothing written", false);
  const meta: SignsMeta = { v: 1, asOf, builtAt: new Date(now).toISOString(), companies: n, unsaid, bySign };
  for (const [key, value] of [[SIGNS_KEY, text], [SIGNS_META, JSON.stringify(meta)]]) await sql`insert into kv (key, value, at) values (${key}, ${value}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return done(`signs in company papers: ${told}`, true, text.length);
}

/** null while either switch is off or nothing was worked out. */
export async function readSignsMeta(sql: Sql): Promise<SignsMeta | null> {
  if (!(await on(sql)) || !(await numbersMeta(sql))) return null;
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${SIGNS_META}`, v = r ? asJson<SignsMeta>(r.value) : null;
  if (v?.v !== 1) return null;
  // Switched off, or worked out before the sentences were: they count for nothing.
  return (await saidOn(sql)) ? { ...v, bySign: { ...v.bySign, doubt: v.bySign.doubt ?? 0, weak: v.bySign.weak ?? 0 } } : { ...v, companies: v.unsaid ?? v.companies, bySign: { ...v.bySign, doubt: 0, weak: 0 } };
}
export async function readStockSigns(sql: Sql, symbol: string): Promise<{ asOf: string; stock: StockSigns } | null> {
  const meta = await readSignsMeta(sql);
  if (!meta) return null;
  const [r] = await sql<{ value: unknown }>`select value->${plain(symbol)} as value from kv where key = ${SIGNS_KEY}`;
  const whole = r?.value == null ? null : asJson<StockSigns>(r.value), stock = whole && !(await saidOn(sql)) ? withoutSaid(whole) : whole;
  return stock ? { asOf: meta.asOf, stock } : null;
}
/** The companies with one sign, its newest paper first. */
export async function readSign(sql: Sql, kind: ListedSign): Promise<SignsRow[]> {
  const all = await saidOn(sql);
  if (isSaid(kind) && !all) return [];
  const rows = await sql<{ s: string; v: unknown }>`select e.key as s, e.value as v from kv, jsonb_each(kv.value) e where kv.key = ${SIGNS_KEY} and e.value->'signs' @> ${JSON.stringify([{ kind }])}::jsonb
    order by (select max(x->'paper'->>'day') from jsonb_array_elements(e.value->'signs') x where x->>'kind' = ${kind}) desc, e.key limit ${LIST}`;
  return rows.flatMap((r) => { const v = asJson<StockSigns>(r.v), stock = all ? v : withoutSaid(v); return stock ? [{ s: r.s, ...stock }] : []; });
}

/** What the store holds of every sign the brief names, by company, over the last 365 days. Counts only. */
export async function signsHeld(sql: Sql, now = Date.now()) {
  const asOf = new Date(now).toISOString().slice(0, 10), from = back(asOf, DAYS), who = await firms(sql), by: Record<string, Set<string>> = {}, papers: Record<string, number> = {};
  const add = (kind: string, cik: string) => { (by[kind] ??= new Set()).add(cik); papers[kind] = (papers[kind] ?? 0) + 1; };
  const ITEMS: ReadonlyArray<readonly [string, string]> = [["auditor changed (4.01)", "4.01"], ["figures withdrawn (4.02)", "4.02"], ["exchange notice (3.01)", "3.01"], ["debt due sooner (2.04)", "2.04"]];
  for (const r of await papersOf(sql, from, asOf, "^(NT 10-[KQ]|8-K|[SF]-3|424B[1-8])$", null)) {
    if (!who.has(r.cik)) continue;
    if (r.form === "8-K") { for (const [name, item] of ITEMS) if (hasItem(r.items, item)) add(name, r.cik); } else add(r.form.startsWith("NT") ? "late notice" : "shares or debt on offer (S-3, F-3, 424B)", r.cik);
  }
  for (const r of await sql<{ cik: string; arm: string }>`select e.cik, e.arm from filing_events e join filing_queue q on q.accession = e.accession where q.filed > ${from}::date and q.filed <= ${asOf}::date and e.arm in ('GC_NEW', 'MW_NEW', 'AUD_RESIGN')`) if (who.has(r.cik)) add(`stored sentence ${r.arm}`, r.cik);
  const cikOf = new Map([...who].map(([cik, f]) => [f.symbol, cik]));
  for (const r of await sql<{ s: string }>`select e.key as s from kv, jsonb_each(kv.value) e where kv.key = ${NUMBERS_KEY} and e.value->'lines' @> '[{"kind":"cash-low"}]'::jsonb`) { const cik = cikOf.get(r.s); if (cik) add("cash low", cik); }
  const spread = (kinds: readonly string[]) => { const n = new Map<string, number>(); for (const k of kinds) for (const c of by[k] ?? []) n.set(c, (n.get(c) ?? 0) + 1); const v = [...n.values()]; return { one: v.filter((x) => x === 1).length, two: v.filter((x) => x === 2).length, threeOrMore: v.filter((x) => x > 2).length }; };
  return { from, asOf, followed: who.size, companies: Object.fromEntries(Object.entries(by).map(([k, s]) => [k, s.size])), papers, onThePage: spread(["late notice", "figures withdrawn (4.02)", "cash low"]), allKinds: spread(Object.keys(by)) };
}
/** earn13: why the two counts of sentences are as they are. Of the followed companies: how many have all their back years read (a stored sentence
 *  needs the report before it), how many hold a stored sentence, and how many of those the finder takes. Counts only. */
export async function sentencesHeld(sql: Sql, now = Date.now()) {
  const asOf = new Date(now).toISOString().slice(0, 10), from = back(asOf, DAYS), who = await firms(sql), of = () => ({ stored: new Set<string>(), aboutAnother: new Set<string>(), taken: new Set<string>() }), by = { doubt: of(), weak: of() };
  const done = await sql<{ cik: string }>`select cik from filing_companies where pass1_done`;
  for (const r of await sql<{ cik: string; arm: string; quote: string }>`select e.cik, e.arm, e.quote from filing_events e join filing_queue q on q.accession = e.accession
    where e.arm in ('GC_NEW', 'MW_NEW') and e.quote is not null and q.filed > ${from}::date and q.filed <= ${asOf}::date`) {
    const f = who.get(r.cik), k = r.arm === "GC_NEW" ? "doubt" as const : "weak" as const; if (!f) continue;
    by[k].stored.add(r.cik);
    if (k === "doubt" ? statesDoubt(r.quote) : statesWeakness(r.quote)) by[k][k === "doubt" && aboutAnother(r.quote, f.name) ? "aboutAnother" : "taken"].add(r.cik);
  }
  const n = (x: ReturnType<typeof of>) => ({ stored: x.stored.size, aboutAnother: x.aboutAnother.size, taken: x.taken.size });
  return { followed: who.size, backYearsRead: done.filter((r) => who.has(r.cik)).length, doubt: n(by.doubt), weak: n(by.weak) };
}
export async function signsStatus(sql: Sql, now = Date.now()) {
  const [m] = await sql<{ value: unknown }>`select value from kv where key = ${SIGNS_META}`, [b] = await sql<{ b: number | null }>`select sum(pg_column_size(value))::float8 as b from kv where key in (${SIGNS_META}, ${SIGNS_KEY})`;
  return { on: await on(sql), saidOn: await saidOn(sql), sentences: await sentencesHeld(sql, now), picked: await pickedHeld(sql), numbersOn: (await numbersMeta(sql)) != null, bytes: Number(b?.b ?? 0), built: m ? asJson<SignsMeta>(m.value) : null, listed: LISTED_SIGNS, held: await signsHeld(sql, now) };
}
/** Part two of the register entry: stored sentences on doubt or weak controls, one a company, in the lot's own order; gzipped by the route.
 *  The companies of round 7 are taken out where they are known, outside the site. Papers of 2023 and 2024 are not read. */
export async function sentenceLot(sql: Sql, sign: "doubt" | "weak") {
  const rows = await sql<{ cik: string; accession: string; form: string; filed: unknown; quote: string }>`select * from (
      select distinct on (e.cik) e.cik, e.accession, q.form, q.filed, e.quote, md5('earn11 part two|' || e.accession) as h from filing_events e join filing_queue q on q.accession = e.accession
      where e.arm = ${sign === "doubt" ? "GC_NEW" : "MW_NEW"} and e.quote is not null and ((q.filed between '2018-01-01' and '2022-12-31') or (q.filed between '2025-01-01' and '2026-12-31')) order by e.cik, md5('earn11 part two|' || e.accession)
    ) x order by h limit ${LOT_ROWS}`;
  return { registerId: "2026-12-31-earn11-signs-of-trouble", sign, rows: rows.map((r) => ({ cik: r.cik, paper: r.accession, form: r.form, filed: dayOf(r.filed), text: r.quote })) };
}
