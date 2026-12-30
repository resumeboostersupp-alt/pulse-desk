// The store side of history-fills.ts. Store reads only: no outside request is made here.
//   /api/jobs?mode=history-fills&dry=1[&after=SYM][&all=1]     one slice of listings: what could be filled, from which store,
//                                                       and what is left. Stores nothing. `next` continues.
//   /api/jobs?mode=history-fills&run=NAME[&after=SYM]          the same, storing the fills under that run's name
//   /api/jobs?mode=history-fills-undo&run=NAME                 takes a run's rows out again
//   /api/jobs?mode=history-fills-on|history-fills-off          whether the study export reads the fills (off at first)
//   /api/jobs?mode=history-fills-check                         counts by run, store and session
import { gunzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { foreignListing, withNewerRows } from "../catalysts5/export.server.ts";
import { readPacks } from "../screener-every.server.ts";
import { BAD_SESSIONS, holesOf, planFills, type Fill, type FillStore, type Held, type RawPack } from "./history-fills.ts";

export const FILLS_KEY = "history-fills-mode";
export const FILL_BATCH = 40;
const day10 = (x: unknown) => String(x).slice(0, 10);

export async function fillsOn(sql: Sql): Promise<boolean> {
  const [r] = await sql<{ on: string | null }>`select value ->> 'on' as on from kv where key = ${FILLS_KEY}`.catch(() => []);
  return r?.on === "true";
}
export async function setFills(sql: Sql, on: boolean): Promise<{ ok: true; on: boolean }> {
  await sql`insert into kv (key, value, at) values (${FILLS_KEY}, ${JSON.stringify({ on })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true, on };
}

/** The stored fills of these listings. The caller asks only while the switch is on. */
export async function readFills(sql: Sql, symbols: readonly string[]): Promise<Map<string, Fill[]>> {
  const out = new Map<string, Fill[]>();
  if (!symbols.length) return out;
  for (const r of await sql<{ symbol: string; day: string; close: number; volume: number | null; sf: number; source: FillStore }>`
    select symbol, day::text as day, close, volume, split_factor as sf, source from history_fills where symbol = any(${[...symbols]}::text[]) order by symbol, day`) {
    const k = r.symbol.toUpperCase();
    out.set(k, [...(out.get(k) ?? []), { day: day10(r.day), close: Number(r.close), volume: r.volume == null ? null : Number(r.volume), splitFactor: Number(r.sf) || 1, source: r.source }]);
  }
  return out;
}

/** What a listing's history lacks, written down the moment it is stored, so the health page can name the session. Never throws. */
export async function noteGaps(sql: Sql, symbol: string, days: readonly string[]): Promise<string[]> {
  const missing = holesOf(days).map((h) => h.day);
  await sql`insert into history_gaps (symbol, missing) values (${symbol}, ${missing}::date[]) on conflict (symbol) do update set missing = excluded.missing, checked_at = now()`.catch(() => []);
  return missing;
}

type Slice = { packs: Map<string, RawPack>; held: Map<string, Partial<Record<FillStore, Held>>>; unreadable: number };
async function readSlice(sql: Sql, rows: ReadonlyArray<{ symbol: string; body: unknown }>): Promise<Slice> {
  const packs = new Map<string, RawPack>();
  let unreadable = 0;
  for (const r of rows) {
    try {
      const p = JSON.parse(gunzipSync(Buffer.from(r.body as Uint8Array)).toString("utf8")) as RawPack;
      packs.set(r.symbol, { d: p.d, c: p.c, vol: p.vol, sf: p.sf });
    } catch {
      unreadable++;
    }
  }
  const symbols = [...packs.keys()];
  const held: Slice["held"] = new Map(symbols.map((s) => [s, {}]));
  const eod = new Map<string, Array<{ day: string; close: number; volume: number | null; split_factor: number }>>();
  for (const r of await sql<{ symbol: string; day: string; close: number; volume: number | null; sf: number }>`select symbol, day::text as day, close, volume, split_factor as sf from marketstack_eod where symbol = any(${symbols}::text[]) order by symbol, day`)
    eod.set(r.symbol, [...(eod.get(r.symbol) ?? []), { day: day10(r.day), close: Number(r.close), volume: r.volume == null ? null : Number(r.volume), split_factor: Number(r.sf) || 1 }]);
  for (const [s, e] of eod) {
    packs.set(s, withNewerRows(packs.get(s) as RawPack, e));
    held.get(s)!.marketstack_eod = { closes: new Map(e.map((x) => [x.day, x.close])), volumes: new Map(e.map((x) => [x.day, x.volume])), factors: new Map(e.map((x) => [x.day, x.split_factor])) };
  }
  // The provider writes BRK.B, the site's own stores BRK-B.
  const site = new Map(symbols.map((s) => [s.replace(/\./g, "-"), s]));
  const daily = new Map<string, Map<string, number>>();
  for (const r of await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${[...site.keys()]}::text[])`) {
    const s = site.get(r.symbol) as string;
    daily.set(s, (daily.get(s) ?? new Map<string, number>()).set(day10(r.day), Number(r.c)));
  }
  for (const [s, closes] of daily) held.get(s)!.closes_daily = { closes };
  for (const [k, p] of await readPacks(sql, [...site.keys()])) held.get(site.get(k) as string)!.universe_bars = { closes: new Map(p.pack.d.map((d, i) => [d, p.pack.c[i]])), volumes: new Map(p.pack.d.map((d, i) => [d, p.pack.v[i] ?? null])) };
  return { packs, held, unreadable };
}

export type FillReport = {
  dry: boolean; run: string | null; listings: number; unreadable: number; withHoles: number; holes: number;
  filled: Record<string, number>; left: Record<string, number>;
  /** Listings with a session still missing, by year: one request asks one listing for a span of days. */
  leftListings: Record<string, number>;
  bySession: Record<string, { filled: number; left: number }>; stored: number; next: string | null;
};

/** One bounded slice, in symbol order after `after`. `all`: every hole, not only the sessions many listings lack. */
export async function fillHistory(sql: Sql, opts: { run: string | null; after?: string; all?: boolean; until: number; now?: () => number }): Promise<FillReport> {
  const now = opts.now ?? Date.now;
  const only = opts.all ? undefined : new Set(BAD_SESSIONS);
  const out: FillReport = { dry: !opts.run, run: opts.run, listings: 0, unreadable: 0, withHoles: 0, holes: 0, filled: {}, left: {}, leftListings: {}, bySession: {}, stored: 0, next: null };
  const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
  let after = opts.after ?? "";
  for (;;) {
    const rows = await sql<{ symbol: string; body: unknown }>`select symbol, body from marketstack_bars where symbol > ${after} and n > 0 order by symbol limit ${FILL_BATCH}`;
    if (!rows.length) return out;
    after = rows[rows.length - 1].symbol;
    const s = await readSlice(sql, rows.filter((r) => !foreignListing(r.symbol)));
    out.unreadable += s.unreadable;
    const add: Array<Fill & { symbol: string }> = [];
    const gaps: Array<{ symbol: string; missing: string[] }> = [];
    for (const [symbol, pack] of s.packs) {
      out.listings++;
      const r = planFills(pack, s.held.get(symbol) ?? {}, only);
      if (r.fills.length + r.left.length) out.withHoles++;
      out.holes += r.fills.length + r.left.length;
      for (const f of r.fills) {
        bump(out.filled, f.source);
        (out.bySession[f.day] ??= { filled: 0, left: 0 }).filled++;
        add.push({ ...f, symbol });
      }
      for (const l of r.left) {
        bump(out.left, l.why);
        (out.bySession[l.day] ??= { filled: 0, left: 0 }).left++;
      }
      for (const y of new Set(r.left.map((l) => l.day.slice(0, 4)))) bump(out.leftListings, y);
      const got = new Set(r.fills.map((f) => f.day));
      gaps.push({ symbol, missing: holesOf(pack.d).map((h) => h.day).filter((d) => !got.has(d)) });
    }
    if (opts.run) {
      if (add.length) {
        const w = await sql`
          insert into history_fills (symbol, day, close, volume, split_factor, source, run)
          select r.symbol, r.day::date, r.close, r.volume, r."splitFactor", r.source, ${opts.run} from jsonb_to_recordset(${JSON.stringify(add)}::jsonb) as r(symbol text, day text, close float8, volume float8, "splitFactor" float8, source text)
          on conflict (symbol, day) do nothing returning 1 as w`;
        out.stored += w.length;
      }
      if (gaps.length) await sql`
        insert into history_gaps (symbol, missing)
        select r.symbol, array(select jsonb_array_elements_text(r.missing)::date) from jsonb_to_recordset(${JSON.stringify(gaps)}::jsonb) as r(symbol text, missing jsonb)
        on conflict (symbol) do update set missing = excluded.missing, checked_at = now()`;
    }
    if (now() >= opts.until) return { ...out, next: after };
  }
}

/** Takes a run's rows out. The gap list is emptied too: the next run, or the next stored history, writes it again. */
export async function undoFills(sql: Sql, run: string): Promise<{ ok: true; run: string; removed: number }> {
  const rows = await sql`delete from history_fills where run = ${run} returning 1 as w`;
  if (rows.length) await sql`delete from history_gaps`;
  return { ok: true, run, removed: rows.length };
}

export async function checkFills(sql: Sql): Promise<Record<string, unknown>> {
  return {
    on: await fillsOn(sql),
    runs: await sql`select run, source, count(*)::int as n, count(distinct symbol)::int as listings, min(day)::text as first, max(day)::text as last from history_fills group by run, source order by run, source`,
    sessions: await sql`select day::text as day, count(*)::int as n from history_fills group by day order by day`,
    stillMissing: await sql`select d::date::text as day, count(*)::int as n from history_gaps g, unnest(g.missing) as d group by d order by count(*) desc, d limit 40`,
    listingsChecked: Number((await sql<{ n: number }>`select count(*)::int as n from history_gaps`)[0]?.n ?? 0),
  };
}
