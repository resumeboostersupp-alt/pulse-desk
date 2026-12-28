// sig19: where a kept SEC copy meets the second source (registers 2026-12-28-sig19-revenue-not-known-when-wrong,
// -total-revenue-tag-rule, -records-on-wrong-revenue-note; the rules are in revenue.ts). Store only: nothing here asks
// the SEC or any other host for anything.
import type { Sql } from "../db.ts";
import type { Fundamentals } from "../outside/sec-facts.ts";
import type { ValueFacts } from "../value/facts.ts";
import { fnv1a } from "../signals/forward.ts";
import { against, putBack, readByRule, RULE_ON, settled, chooseRevenue, type OtherQuarter, type RevTags } from "./revenue.ts";
import { figuresSettled, putBackFigures } from "../sig20/figures.ts";
import type { Split } from "../value/score.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const SEC = "sec-fundamentals:";
const SECOND = ["cheap-growth-figs:", "growth-any-figs:"] as const;
const dash = (s: string) => s.replace(/\./g, "-");
type KeptCopy = { at: number; data: Fundamentals | null; value?: ValueFacts | null };

const newestOf = (q: readonly OtherQuarter[] | undefined) => (q ?? []).reduce((a, x) => (x.revenue && x.end > a ? x.end : a), "");
/** The second source's quarters by the SEC's spelling; of its two stored readers, the one with the newer quarter. All companies when `symbols` is null. */
export async function secondSource(sql: Sql, symbols: readonly string[] | null): Promise<Map<string, OtherQuarter[]>> {
  const out = new Map<string, OtherQuarter[]>();
  const names = symbols && [...new Set(symbols.flatMap((s) => [s, dash(s), s.replace(/-/g, ".")]))];
  for (const prefix of SECOND) {
    const rows = names
      ? await sql<{ s: string; q: unknown }>`select substr(key, ${prefix.length + 1}::int) as s, value->'figures'->'quarters' as q from kv where key = any(${names.map((s) => prefix + s)}::text[])`
      : await sql<{ s: string; q: unknown }>`select substr(key, ${prefix.length + 1}::int) as s, value->'figures'->'quarters' as q from kv where key like ${`${prefix}%`}`;
    for (const r of rows) {
      const list = asJson<unknown>(r.q);
      if (!Array.isArray(list)) continue;
      const q = (list as OtherQuarter[]).filter((x) => x && typeof x.end === "string").map((x) => ({ end: x.end, revenue: x.revenue ?? null }));
      const s = dash(r.s);
      if (newestOf(q) > newestOf(out.get(s))) out.set(s, q);
    }
  }
  return out;
}

/** The copy just read from the SEC, checked before it is kept. A second source that cannot be read leaves the two other checks. */
export async function checkedCopy<C extends KeptCopy>(sql: Sql, sym: string, copy: C, splits: readonly Split[] = []): Promise<C> {
  if (!copy.data) return copy;
  const other = await secondSource(sql, [sym]).then((m) => m.get(dash(sym)) ?? null).catch(() => null);
  return whole(copy as C & { data: Fundamentals }, other, splits);
}
/** Sales first (sig19, audit30), then the other worked-out figures (sig20), from the figures as filed each time. */
const whole = <C extends KeptCopy & { data: Fundamentals }>(copy: C, other: readonly OtherQuarter[] | null, splits: readonly Split[]): C => figuresSettled(settled(putBackFigures(copy), other), splits);
/** The splits the site holds, by the SEC's spelling (company-fundamentals.server.ts splitsHeld, for many at once). */
async function splitsOf(sql: Sql, symbols: readonly string[]): Promise<Map<string, Split[]>> {
  const out = new Map<string, Split[]>(), dots = symbols.map((s) => s.replace(/-/g, "."));
  const rows = await sql<{ s: string; day: string; factor: number }>`
    select symbol as s, day::text as day, factor from marketstack_splits where symbol = any(${dots}::text[]) and factor > 0
    union all
    select replace(p.symbol, '-', '.'), e->>'day', (e->>'ratio')::float8
      from dividend_profiles p, jsonb_array_elements(case when jsonb_typeof(p.splits) = 'array' then p.splits else '[]'::jsonb end) e
      where replace(p.symbol, '-', '.') = any(${dots}::text[])`.catch(() => []);
  for (const r of rows) if (Number(r.factor) > 0 && /^\d{4}-\d{2}-\d{2}/.test(String(r.day))) out.set(dash(r.s), [...(out.get(dash(r.s)) ?? []), { day: String(r.day).slice(0, 10), ratio: Number(r.factor) }]);
  return out;
}

/** Of these companies, those whose kept revenue is set aside (by the symbol asked). */
export async function revenueHeld(sql: Sql, symbols: readonly string[]): Promise<Set<string>> {
  if (!symbols.length) return new Set();
  const by = new Map(symbols.map((s) => [`${SEC}${dash(s.toUpperCase())}`, s]));
  const rows = await sql<{ key: string }>`select key from kv where key = any(${[...by.keys()]}::text[]) and jsonb_typeof(value->'data'->'held') = 'object'`;
  return new Set(rows.map((r) => by.get(r.key)!));
}

// ------------------------------------------------------------------ the copies already kept, worked through once

export const SWEEP_KEY = "sig19-revenue-sweep";
/** Raise when the check or RULE_ON changes: the kept copies are worked through again, from the store. */
export const SWEEP_VERSION = 3;
export const SWEEP_PER_PASS = 600;
type Sweep = { v: number; after: string; read: number; changed: number; done: boolean };

/** One pass over the kept copies. Null when they have all been checked. */
export async function sweepCopies(sql: Sql, perPass = SWEEP_PER_PASS): Promise<string | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${SWEEP_KEY}`;
  const was = row ? asJson<Sweep>(row.value) : null;
  const st: Sweep = was?.v === SWEEP_VERSION ? was : { v: SWEEP_VERSION, after: SEC, read: 0, changed: 0, done: false };
  if (st.done) return null;
  const keys = (await sql<{ key: string }>`select key from kv where key like ${`${SEC}%`} and key > ${st.after} order by key limit ${perPass}::int`).map((r) => r.key);
  const names = keys.map((k) => k.slice(SEC.length)), [other, splits] = await Promise.all([secondSource(sql, names), splitsOf(sql, names)]);
  for (let i = 0; i < keys.length; i += 100) {
    for (const r of await sql<{ key: string; value: unknown }>`select key, value from kv where key = any(${keys.slice(i, i + 100)}::text[])`) {
      const copy = asJson<KeptCopy>(r.value), s = r.key.slice(SEC.length);
      if (!copy?.data || !Array.isArray(copy.data.quarters) || !Array.isArray(copy.data.years)) continue;
      const next = whole(copy as KeptCopy & { data: Fundamentals }, other.get(s) ?? null, splits.get(s) ?? []);
      const marked = (d: Fundamentals) => d.held || d.off || d.wrong;
      if (!RULE_ON && !marked(copy.data) && !marked(next.data)) continue;
      // Only over the copy that was read: one written by the SEC reader meanwhile was checked as it was written.
      const put = await sql<{ key: string }>`update kv set value = ${JSON.stringify(next)}::jsonb where key = ${r.key} and value->>'at' = ${String(copy.at)} returning key`;
      if (put.length) st.changed++;
    }
  }
  st.read += keys.length;
  st.after = keys.at(-1) ?? st.after;
  st.done = keys.length < perPass;
  await sql`insert into kv (key, value, at) values (${SWEEP_KEY}, ${JSON.stringify(st)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  if (!st.read) return null;
  return `${keys.length} kept copies checked for part-only revenue (${st.read} so far, ${st.changed} set aside)${st.done ? "; all checked" : ""}`;
}

// ------------------------------------------------------------------ owner-only counts (/api/collect?only=audit1&family=sig19)

async function sectors(): Promise<Map<string, string>> {
  const [{ universe }, { cheapUniverse }, { listingSymbol }] = await Promise.all([import("../universe-data.ts"), import("../cheap-universe-data.ts"), import("../day-listing.ts")]);
  const out = new Map<string, string>();
  for (const m of [...cheapUniverse.markets, ...universe.markets]) { const s = dash(listingSymbol(m.s)); out.set(s, m.sec || out.get(s) || ""); }
  return out;
}
const sectorIn = (m: ReadonlyMap<string, string>, s: string) => m.get(s) || "not known";
const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };

/** What is set aside now, by reason and sector, and how many of those companies each list still holds or shows. */
export async function heldCounts(sql: Sql, sectorOf?: ReadonlyMap<string, string>) {
  const sec = sectorOf ?? (await sectors());
  const [n] = await sql<{ copies: number; tags: number }>`select count(*)::int as copies, count(*) filter (where value->'data'->'revTags' is not null)::int as tags from kv where key like ${`${SEC}%`} and jsonb_typeof(value->'data'->'quarters') = 'array'`;
  const [aside] = await sql<{ n: number; mended: number }>`select count(*)::int as n, count(*) filter (where value->'data'->'off'->'ttm' is distinct from value->'data'->'ttm'->'revenue')::int as mended from kv where key like ${`${SEC}%`} and jsonb_typeof(value->'data'->'off') = 'object'`;
  const rows = await sql<{ s: string; why: string; named: boolean }>`select substr(key, ${SEC.length + 1}::int) as s, value->'data'->'held'->>'why' as why, jsonb_typeof(value->'data'->'held'->'other') = 'object' as named
    from kv where key like ${`${SEC}%`} and jsonb_typeof(value->'data'->'held') = 'object'`;
  const byWhy: Record<string, number> = {}, bySector: Record<string, number> = {};
  for (const r of rows) { bump(byWhy, r.why); bump(bySector, sectorIn(sec, r.s)); }
  const held = new Set(rows.map((r) => r.s));
  const list = await sql<{ s: string; tier: string; sector: string; day: string; not_buy: number }>`select symbol as s, tier, sector, day::text as day, not_buy from value_rows`.catch(() => []);
  const on = list.filter((r) => held.has(dash(r.s)));
  const [why] = await sql<{ value: unknown }>`select value from kv where key = ${"value1-not-ranked"}`.catch(() => []);
  const [sweep] = await sql<{ value: unknown }>`select value from kv where key = ${SWEEP_KEY}`;
  const [board] = await sql<{ value: unknown }>`select value from kv where key = 'explosive-board'`;
  const onBoard = (asJson<{ rows?: Array<{ s?: string }> } | null>(board?.value ?? null)?.rows ?? []).filter((r) => typeof r.s === "string" && held.has(dash(r.s)));
  const undervalued = { day: list[0]?.day ?? null, rows: list.length, heldStillOn: on.length, bySector: {} as Record<string, number>, byTier: {} as Record<string, number>, buys: on.filter((r) => Number(r.not_buy) === 0).length, leftFor: 0 };
  for (const r of on) { bump(undervalued.bySector, r.sector || "Unclassified"); bump(undervalued.byTier, r.tier); }
  undervalued.leftFor = Object.values(asJson<{ why?: Record<string, string> } | null>(why?.value ?? null)?.why ?? {}).filter((w) => w.startsWith(NOT_KNOWN)).length;
  return { ok: true, copies: Number(n.copies), withTagFigures: Number(n.tags), held: rows.length, showSecondSource: rows.filter((r) => r.named).length, byWhy, bySector, quartersOnly: { copies: Number(aside.n), twelveMonthsFromTheYear: Number(aside.mended) }, undervalued, explosiveBoard: onBoard.length, sweep: sweep ? { ...asJson<Sweep>(sweep.value), after: undefined } : null };
}
/** How the Undervalued list's reason starts for a company whose revenue is set aside (value/score.ts). */
export const NOT_KNOWN = "revenue not known";

/** The registered halves: even is the work half, odd is held out. */
export const heldOut = (symbol: string): boolean => fnv1a(symbol, 20261228) % 2 === 1;
type Agree = { compared: number; before: number; after: number; better: number; worse: number; noFigure: number };
const agree = (): Agree => ({ compared: 0, before: 0, after: 0, better: 0, worse: 0, noFigure: 0 });
export const READY = { share: 0.8, companies: 300 } as const;

/** The registered corpus: agreement with the second source before and after the rule. The held-out half is only counted until it is ready. */
export async function corpus(sql: Sql, sectorOf?: ReadonlyMap<string, string>) {
  const sec = sectorOf ?? (await sectors());
  const other = await secondSource(sql, null);
  const work = { all: agree(), bySector: {} as Record<string, Agree>, chosen: {} as Record<string, Record<string, number>>, worse: [] as string[] };
  const held = { all: agree(), bySector: {} as Record<string, Agree>, chosen: {} as Record<string, Record<string, number>>, worse: [] as string[] };
  let comparable = 0, withTags = 0, periodsLost = 0, after = SEC;
  for (;;) {
    const rows = await sql<{ key: string; value: unknown }>`select key, jsonb_build_object('at', value->'at', 'data', value->'data') as value from kv where key like ${`${SEC}%`} and key > ${after} order by key limit 400`;
    if (!rows.length) break;
    after = rows.at(-1)!.key;
    for (const r of rows) {
      const s = r.key.slice(SEC.length), q = other.get(s);
      const copy = asJson<KeptCopy>(r.value);
      if (!q || !copy.data || !Array.isArray(copy.data.quarters)) continue;
      const filed = putBack(putBackFigures(copy as KeptCopy & { data: Fundamentals }));
      const before = against(filed.data.quarters, q);
      if (!before) continue;
      comparable++;
      if (!copy.data.revTags) continue;
      withTags++;
      const x = heldOut(s) ? held : work;
      const read = readByRule(filed);
      // The same quarter is compared by both; no figure for it by the rule counts as not agreeing.
      const same = read.data.quarters.filter((p) => p.end === before.end);
      const got = same[0]?.revenue == null ? null : against(same, q);
      const [was, is] = [before.off == null, got != null && got.off == null];
      for (const a of [x.all, (x.bySector[sectorIn(sec, s)] ??= agree())]) {
        a.compared++;
        if (was) a.before++;
        if (is) a.after++;
        if (is && !was) a.better++;
        if (was && !is) a.worse++;
        if (got == null) a.noFigure++;
      }
      bump((x.chosen[sectorIn(sec, s)] ??= {}), chooseRevenue(copy.data.revTags as RevTags)?.kind ?? "none");
      if (was && !is) x.worse.push(s);
      if (x === work) periodsLost += filed.data.quarters.filter((p, i) => p.revenue != null && read.data.quarters[i].revenue == null).length;
    }
  }
  const ready = held.all.compared >= READY.companies && comparable > 0 && withTags >= READY.share * comparable;
  return { ok: true, comparable, withTags, ready, work: { ...work, periodsLost }, heldOut: ready ? { ...held, verdict: judge(held) } : { compared: held.all.compared, note: `not read: needs ${READY.companies} companies here and tag figures for ${READY.share * 100}% of the comparable copies` } };
}
/** The registered pass rule on the held-out half. */
export function judge(h: { all: Agree; bySector: Record<string, Agree> }): { passed: boolean; higher: boolean; fewWorse: boolean; noSectorFalls: boolean } {
  const higher = h.all.after > h.all.before, fewWorse = h.all.worse * 5 <= h.all.better;
  const noSectorFalls = Object.values(h.bySector).every((a) => a.compared < 20 || (a.before - a.after) / a.compared <= 0.02);
  return { passed: higher && fewWorse && noSectorFalls, higher, fewWorse, noSectorFalls };
}
/** The companies a stored record names: [symbol, ...] rows (value1) or { s } rows (buys7). */
const symbolsIn = (d: unknown): string[] => (((d as { names?: unknown[] } | null)?.names ?? []) as unknown[]).map((x) => String(Array.isArray(x) ? x[0] : (x as { s?: unknown } | null)?.s ?? ""));

export async function runSig19(sql: Sql, params: URLSearchParams): Promise<unknown> {
  const step = params.get("step");
  if (step === "held") return heldCounts(sql);
  if (step === "corpus") return corpus(sql);
  if (step === "records") return recordsCount(sql);
  return { ok: false, error: "step must be held, corpus or records" };
}

/** Rows already written that rest on a company whose revenue is set aside today. Counted, never changed. */
export async function recordsCount(sql: Sql) {
  const held = new Set((await sql<{ s: string }>`select substr(key, ${SEC.length + 1}::int) as s from kv where key like ${`${SEC}%`} and jsonb_typeof(value->'data'->'held') = 'object'`).map((r) => r.s));
  const count = (all: readonly string[]) => ({ names: all.length, setAside: all.filter((s) => held.has(dash(s))).length });
  const out: Array<{ kind: string; slot: string; names: number; setAside: number }> = [];
  for (const r of await sql<{ kind: string; slot: string; detail: unknown }>`select kind, slot::text as slot, detail from estimates where kind = any(${["value1-month", "buys7-accel-list"]}::text[]) order by kind, slot`) out.push({ kind: r.kind, slot: r.slot, ...count(symbolsIn(asJson<unknown>(r.detail))) });
  const est = await sql<{ s: string }>`select subject as s from estimates where kind = 'revgrowth-est'`;
  if (est.length) out.push({ kind: "revgrowth-est", slot: "all", ...count(est.map((r) => r.s)) });
  return { ok: true, companiesSetAside: held.size, records: out };
}
