// buys7: writes and grades the ten fastest revenue accelerations' shadow record (accel.ts; registers
// 2026-12-28-buys7-ten-fastest-forward-60 and -120). Runs inside the learn5-card call of learn1-ratings.yml. Store only,
// no outside host. Its notes and its kv card hold counts, never a return: returns are read at the registered looks only.
import type { Sql } from "../db.ts";
import { lastClosedSession, sessionsBetween } from "../nyse-calendar.ts";
import { secKey } from "../sig7/one-class.ts";
import { sessionAfter } from "../signals/forward.ts";
import * as A from "./accel.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const day10 = (v: unknown) => String(v).slice(0, 10);

/** The session's tradable companies: blank checks out by name, one share class a company. */
export async function universeOn(sql: Sql, day: string): Promise<A.Company[]> {
  const { blankCheckName } = await import("../sig12/hand.ts");
  const rows = await sql<{ symbol: string; name: string; close: number; liquidity: string | null; dollar_vol: number | null; dv_basis: string | null; bars: number; in_scan: boolean }>`
    select symbol, name, close, liquidity, dollar_vol, dv_basis, bars, in_scan from screener_rows
    where day = ${day}::date and kind in ('stock', 'adr') and close >= ${A.A1.close}::float8 and dollar_vol >= ${A.A1.dv}::float8 and dv_basis = 'usual'`;
  // A $1B+ stock's own pack is short by design; its closes are in closes_daily.
  const scan = rows.filter((r) => r.in_scan).map((r) => String(r.symbol));
  const held = new Map((scan.length ? await sql<{ symbol: string; n: number }>`select symbol, count(*)::int as n from closes_daily where symbol = any(${scan}::text[]) and day <= ${day}::date group by symbol` : []).map((r) => [String(r.symbol), Number(r.n)]));
  const list = rows.map((r) => ({ symbol: String(r.symbol), close: Number(r.close), dollarVol: Number(r.dollar_vol), dvBasis: r.dv_basis, liquidity: r.liquidity ?? null, bars: Math.max(Number(r.bars ?? 0), held.get(String(r.symbol)) ?? 0), blankCheck: blankCheckName(r.name) }));
  return (await (await import("../sig7/one-class.server.ts")).oneClassOf(sql, list.filter(A.inUniverse))).kept;
}

/**
 * The kept copy of each company's own filings, only what the list reads. sig19, audit30: revenue set aside for the pages is read
 * here as filed: the list's registered input rule (audit29) is its only one.
 */
export async function keptReports(sql: Sql, symbols: readonly string[]): Promise<Map<string, A.KeptReport>> {
  const out = new Map<string, A.KeptReport>();
  if (!symbols.length) return out;
  const by = new Map(symbols.map((s) => [`sec-fundamentals:${secKey(s)}`, s]));
  const rows = await sql<{ key: string; at: string | null; filed: string | null; newest: string | null; q: unknown }>`
    select key, value->>'at' as at, value->'data'->>'filed' as filed, value->'data'->'latest'->>'end' as newest,
      (select jsonb_agg(jsonb_build_array(x->'end', coalesce(h.r->1, w.rev, x->'revenue'), coalesce(w.ocf, x->'operatingCashFlow'))) from jsonb_array_elements(case when jsonb_typeof(value->'data'->'quarters') = 'array' then value->'data'->'quarters' else '[]'::jsonb end) x
        left join lateral (select r from jsonb_array_elements(case when jsonb_typeof(kv.value->'data'->'held'->'quarters') = 'array' then kv.value->'data'->'held'->'quarters' when jsonb_typeof(kv.value->'data'->'off'->'quarters') = 'array' then kv.value->'data'->'off'->'quarters' else '[]'::jsonb end) r where r->0 = x->'end' limit 1) h on true
        left join lateral (select (jsonb_agg(c->2) filter (where c->>1 = 'revenue'))->0 as rev, (jsonb_agg(c->2) filter (where c->>1 = 'operatingCashFlow'))->0 as ocf
          from jsonb_array_elements(case when jsonb_typeof(kv.value->'data'->'wrong'->'cells') = 'array' then kv.value->'data'->'wrong'->'cells' else '[]'::jsonb end) c where c->>0 = 'q:' || (x->>'end')) w on true) as q
    from kv where key = any(${[...by.keys()]}::text[])`;
  for (const r of rows) {
    const at = r.at == null ? NaN : Number(r.at);
    out.set(by.get(String(r.key))!, { at: Number.isFinite(at) ? at : null, filed: r.filed ? day10(r.filed) : null, newestEnd: r.newest ? day10(r.newest) : null, quarters: (asJson<Array<[string, number | null, number | null]> | null>(r.q) ?? []).map(([e, v, c]) => [day10(e), v == null ? null : Number(v), c == null ? null : Number(c)]) });
  }
  return out;
}

async function buildList(sql: Sql, day: string): Promise<A.ListDetail | string> {
  const { unread } = await (await import("../screener-opps.server.ts")).sessionCoverage(sql, day);
  if (unread) return `waits: ${unread}`;
  const companies = await universeOn(sql, day);
  const d = A.listOf(day, companies, await keptReports(sql, companies.map((c) => c.symbol)));
  return d;
}
const tooFew = (d: A.ListDetail) => (d.counts.ok < A.A1.minCompanies ? `waits: ${d.counts.ok} of ${d.counts.universe} tradable companies have a report that can be read, ${A.A1.minCompanies} needed` : null);

/** One row a list, only for the newest closed session, written once. */
export async function writeAccel(sql: Sql, day: string): Promise<string> {
  const [had] = await sql<{ last: string | null }>`select max(slot::text) as last from estimates where kind = ${A.LIST_KIND} and subject = 'stocks'`;
  const last = had?.last ? day10(had.last) : null;
  if (!A.listDue(last, day)) return last ? `next list ${sessionAfter(last, A.A1.every)}` : `first list ${A.A1.firstSession}`;
  const d = await buildList(sql, day);
  if (typeof d === "string") return d;
  const wait = tooFew(d);
  if (wait) return wait;
  const due = new Date(Date.parse(`${sessionAfter(day, A.HORIZONS[A.HORIZONS.length - 1])}T21:00:00Z`)).toISOString();
  const ins = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail)
    values (${A.LIST_KIND}, 'stocks', ${day}, ${due}::timestamptz, ${d.names.length}::float8, ${JSON.stringify(d)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
  return ins.length ? `${day} written (${d.names.length} names; ${d.counts.accelerating} speeding up of ${d.counts.ok} readable, ${d.counts.universe} tradable)` : `${day} already written`;
}

/** What the store holds of each company from the list's session to a few sessions past the horizon. */
export async function windowsOf(sql: Sql, symbols: readonly string[], day: string, h: string): Promise<Map<string, A.Window>> {
  const out = new Map<string, A.Window>();
  if (!symbols.length) return out;
  const { storedSplits } = await import("../sig2/pack-splits.server.ts");
  const { readPacks } = await import("../screener-every.server.ts");
  // Listing changes since the list (kept by the exchange's symbol files, whose spelling may use a dot).
  const by = new Map(symbols.map((s) => [secKey(s), s]));
  const spell = [...new Set([...by.keys()].flatMap((k) => [k, k.replace(/-/g, ".")]))];
  const to = new Map<string, string>(), cut = new Map<string, string>(), gone = new Map<string, { day: string; name: string }>();
  for (const e of await sql<{ day: string; symbol: string; event: string; detail: unknown }>`select day::text as day, symbol, event, detail from listing_events where symbol = any(${spell}::text[]) and day > ${day}::date and day <= ${h}::date order by day, event`) {
    const s = by.get(secKey(e.symbol)), d = asJson<{ to?: string; name?: string }>(e.detail);
    if (!s) continue;
    if (e.event === "ticker-change" && d.to && !to.has(s)) to.set(s, secKey(d.to));
    if (e.event === "delisted") gone.set(s, { day: day10(e.day), name: d.name ?? "" });
    // The ticker went to another company: nothing after the first one left is its price.
    const g = gone.get(s);
    if (e.event === "listed" && g && !cut.has(s) && (d.name ?? "") !== g.name) cut.set(s, g.day);
  }
  const all = [...new Set([...symbols, ...to.values()])];
  const daily = new Map<string, Array<[string, number]>>();
  for (const r of await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${all}::text[]) and day >= ${day}::date order by symbol, day`) daily.set(String(r.symbol), [...(daily.get(String(r.symbol)) ?? []), [day10(r.day), Number(r.c)]]);
  const packs = new Map<string, Array<[string, number]>>();
  for (let i = 0; i < all.length; i += 500) for (const [s, p] of await readPacks(sql, all.slice(i, i + 500))) packs.set(s, p.pack.d.map((d, k): [string, number] => [d, Number(p.pack.c[k])]).filter(([d, c]) => d >= day && c > 0));
  const splits = await storedSplits(sql, all, day, h);
  const read = (s: string): { closes: Array<[string, number]>; adjusted: boolean } => {
    const a = daily.get(s) ?? [], b = packs.get(s) ?? [];
    const reach = (x: Array<[string, number]>) => (x[0]?.[0] === day ? x.filter(([d]) => d <= h).length : 0);
    return reach(a) > 0 && reach(a) >= reach(b) ? { closes: a, adjusted: true } : b.length || !a.length ? { closes: b, adjusted: false } : { closes: a, adjusted: true };
  };
  for (const s of symbols) {
    const mine = read(s), next = to.has(s) ? read(to.get(s)!) : null;
    let closes = mine.closes, adjusted = mine.adjusted, sp = splits.get(s) ?? [];
    if (cut.has(s)) closes = closes.filter(([d]) => d < cut.get(s)!);
    if (next?.closes.length) {
      if (next.closes[0][0] === day) ({ closes, adjusted } = next);
      else {
        const end = closes.at(-1)?.[0] ?? day;
        closes = [...closes, ...next.closes.filter(([d]) => d > end)];
        adjusted = adjusted && next.adjusted;
      }
      sp = [...sp, ...(splits.get(to.get(s)!) ?? [])];
    }
    out.set(s, { closes: closes.filter(([d]) => d <= h), adjusted, laterThan: closes.at(-1)?.[0] ?? null, splits: sp, renamed: Boolean(next?.closes.length) });
  }
  return out;
}

export async function gradeAccel(sql: Sql, o: { stored: string | null; until: number }): Promise<{ graded: number; waiting: number }> {
  const { spyOn } = await import("../screener-forward.server.ts");
  let graded = 0, waiting = 0;
  if (!o.stored) return { graded, waiting };
  const lists = (await sql<{ id: number; slot: string }>`select id, slot::text as slot from estimates where kind = ${A.LIST_KIND} and subject = 'stocks' and graded_at is null order by slot`).map((r) => ({ id: r.id, day: day10(r.slot) }));
  for (const h of A.HORIZONS) {
    const done = new Set((await sql<{ slot: string }>`select slot::text as slot from estimates where kind = ${A.outcomeKind(h)} and subject = 'stocks'`).map((r) => day10(r.slot)));
    for (const { id, day } of lists) {
      if (done.has(day)) continue;
      const hd = sessionAfter(day, h);
      if (hd > o.stored || Date.now() > o.until) { waiting++; continue; }
      const [got] = await sql<{ detail: unknown }>`select detail from estimates where id = ${id}`;
      const d = asJson<A.ListDetail>(got.detail);
      const windows = await windowsOf(sql, [...d.names, ...d.base].map((x) => x[0]), day, hd);
      if (A.shareAt(d, hd, windows) < A.A1.decided && sessionsBetween(hd, o.stored) < A.A1.waitSessions) { waiting++; continue; }
      const spy = await spyOn(sql, [day, hd]);
      const out = A.gradeList(d, h, hd, windows, [spy.get(day) ?? null, spy.get(hd) ?? null]);
      if (!out) { waiting++; continue; }
      await sql`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, outcome, detail)
        values (${A.outcomeKind(h)}, 'stocks', ${day}, now(), now(), ${out.rule.n}::float8, ${JSON.stringify(out)}::jsonb, ${JSON.stringify({ registerId: out.registerId, day })}::jsonb) on conflict (kind, subject, slot) do nothing`;
      if (h === A.HORIZONS[A.HORIZONS.length - 1]) await sql`update estimates set graded_at = now() where id = ${id} and graded_at is null`;
      graded++;
    }
  }
  return { graded, waiting };
}

/** Counts only: what may be read before a look. */
export async function accelCard(sql: Sql): Promise<A.AccelCard> {
  const days = (await sql<{ day: string }>`select slot::text as day from estimates where kind = ${A.LIST_KIND} and subject = 'stocks' order by slot`).map((r) => day10(r.day));
  const [n] = days.length ? await sql<{ c: unknown }>`select detail->'counts' as c from estimates where kind = ${A.LIST_KIND} and subject = 'stocks' order by slot desc limit 1` : [];
  const graded: Record<string, number> = {}, stopped: Record<string, number> = {};
  for (const h of A.HORIZONS) {
    const [k] = await sql<{ n: number; s: number }>`select count(*)::int as n, coalesce(sum((outcome->'rule'->'counts'->>'stopped')::int), 0)::int as s from estimates where kind = ${A.outcomeKind(h)} and subject = 'stocks'`;
    graded[h] = Number(k?.n ?? 0);
    stopped[h] = Number(k?.s ?? 0);
  }
  return { registerIds: A.HORIZONS.map(A.registerIdOf), written: days.length, firstDay: days[0] ?? null, lastDay: days.at(-1) ?? null, newest: n ? asJson<A.ListDetail["counts"]>(n.c) : null, graded, stopped };
}

/** The learn5-card call's step: write the newest closed session's list when due, grade what is due, keep the counts. */
export async function runAccel(sql: Sql, now: Date = new Date()): Promise<string> {
  const wrote = await writeAccel(sql, lastClosedSession(now.getTime(), 15));
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const g = await gradeAccel(sql, { stored: latest?.day ? day10(latest.day) : null, until: Date.now() + 15_000 });
  const card = await accelCard(sql);
  if (card.written) await sql`insert into kv (key, value, at) values (${A.CARD_KEY}, ${JSON.stringify(card)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `ten fastest accelerations (shadow): ${wrote}; graded ${g.graded}, waiting ${g.waiting}`;
}

/** /api/jobs?mode=buys7-dry: the list the newest closed session would get and the counts behind it. Writes nothing. */
export async function accelDry(sql: Sql, now: Date = new Date()): Promise<{ ok: boolean; day: string; note: string; names: string[]; counts: A.ListDetail["counts"] | null; partRevenue: number | null; card: A.AccelCard }> {
  const day = lastClosedSession(now.getTime(), 15);
  const d = await buildList(sql, day);
  const card = await accelCard(sql);
  if (typeof d === "string") return { ok: false, day, note: d, names: [], counts: null, partRevenue: null, card };
  return { ok: true, day, note: tooFew(d) ?? "enough companies for a list", names: d.names.map((x) => x[0]), counts: d.counts, partRevenue: d.counts.left[A.PART_REVENUE] ?? 0, card };
}
