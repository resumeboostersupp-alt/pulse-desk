// earn5: the judge of the two filings forward records on the one looks route (algo11/looks.server.ts): four parts a record
// (A1's similarity, B1's flags, B2's guidance, C1's figures), each read once on the record's own day and kept. Before that
// day only rows are counted, from estimates alone: no price table is asked. The scoring is forward-judge.ts; how rows and
// prices are read is register entry 2026-12-30-earn5-filings-forward-judge-rows ("rule n"). Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { gunzipSync } from "node:zlib";
import { detectSplits, ARMS } from "../../../scripts/filings-score-lib.mjs";
import type { Sql } from "../db.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { keptLook } from "../algo7/looks.server.ts";
import { rd } from "../algo11/cells.ts";
import { obj, once } from "../algo11/eight.server.ts";
import type { KeptOnce, OnceEntry } from "../algo11/once.server.ts";
import { algo11Params } from "../algo11/params.ts";
import { keptCloses } from "../buys8/stopped.server.ts";
import type { Pack } from "../marketstack.ts";
import { isSession, nextSession, previousSession } from "../nyse-calendar.ts";
import { checkedBars } from "../rise/bars.ts";
import { joined } from "../rise/bars.server.ts";
import { secKey } from "../sig7/one-class.ts";
import { VERSION, entrySession } from "./define.ts";
import { FIRST, MEASURES, RIGHT, lastSessionOfMonth, type FilingsRecord } from "./forward.server.ts";
import * as J from "./forward-judge.ts";

/** The day each record is judged on, from its own entry. */
export const RECORDS: ReadonlyArray<{ rec: FilingsRecord; date: string }> = [{ rec: FIRST, date: "2027-12-31" }, { rec: RIGHT, date: "2028-01-18" }];
const keyOf = (id: string, part: string) => `${algo11Params.keyPrefix}${id}#${part}:0`;
const back = (day: string, n: number) => { let d = day; for (let i = 0; i < n; i++) d = previousSession(d); return d; };
const day10 = (v: unknown) => String(v).slice(0, 10);

// ---------------------------------------------------------------- before the day: counts of rows
type Count = { slot: string; n: number; similarity: number; flags: number; guidance: number; figures: number };
async function countRows(sql: Sql, rec: FilingsRecord): Promise<Count[]> {
  const rows = await sql.query<Count>(`select slot, count(*)::int as n, count(*) filter (where jsonb_exists(r, 'sim_q'))::int as similarity, coalesce(sum(jsonb_array_length(r->'events')), 0)::int as flags,
      count(*) filter (where jsonb_exists(r, 'guidance'))::int as guidance, count(*) filter (where jsonb_exists_any(r, $2::text[]))::int as figures
    from (select slot, detail->'readings' as r from estimates where kind = $1) x group by slot order by slot`, [rec.kind, MEASURES.map((m) => `${m}_q`)]);
  return rows.map((r) => ({ slot: r.slot, n: Number(r.n), similarity: Number(r.similarity), flags: Number(r.flags), guidance: Number(r.guidance), figures: Number(r.figures) }));
}
async function countNames(sql: Sql, rec: FilingsRecord): Promise<Record<string, number>> {
  const rows = await sql<{ name: string; n: number }>`select name, count(*)::int as n from (select jsonb_array_elements_text(detail->'readings'->'events') as name from estimates where kind = ${rec.kind} and jsonb_exists(detail->'readings', 'events')
    union all select detail->'readings'->>'guidance' from estimates where kind = ${rec.kind} and jsonb_exists(detail->'readings', 'guidance')) x group by name`;
  return Object.fromEntries(rows.map((r) => [r.name, Number(r.n)]));
}

// ---------------------------------------------------------------- on the day: the rows and the prices
/** Listing changes of these symbols since `from`: the new ticker, and the day another company had the old one (rule 9). */
async function changes(sql: Sql, symbols: readonly string[], from: string) {
  const by = new Map(symbols.map((s) => [secKey(s), s])), to = new Map<string, { sym: string; day: string }>(), gone = new Map<string, string>(), cut = new Map<string, string>();
  const spell = [...new Set([...by.keys()].flatMap((k) => [k, k.replace(/-/g, ".")]))];
  for (const e of await sql<{ day: string; symbol: string; event: string; detail: unknown }>`select day::text as day, symbol, event, detail from listing_events where symbol = any(${spell}::text[]) and day >= ${from}::date order by day, event`) {
    const s = by.get(secKey(e.symbol)), d = obj(e.detail) as { to?: string; from?: string; name?: string };
    if (!s) continue;
    if (e.event === "ticker-change" && d.to && secKey(d.to) !== secKey(s) && !to.has(s)) to.set(s, { sym: secKey(d.to), day: day10(e.day) });
    if (e.event === "delisted") gone.set(s, d.name ?? "");
    if ((e.event === "listed" || (e.event === "ticker-change" && d.from)) && !cut.has(s) && (to.has(s) || (gone.has(s) && (d.name ?? "") !== gone.get(s)))) cut.set(s, day10(e.day));
  }
  return { to, cut };
}
type Series = Map<string, number>;
async function closesOf(sql: Sql, symbols: readonly string[], from: string, end: string): Promise<Map<string, Series>> {
  const out = new Map<string, Series>();
  for (let i = 0; i < symbols.length; i += 300) {
    const rows = await sql<{ symbol: string; d: string[]; c: number[] }>`select symbol, array_agg(day::text order by day) as d, array_agg((close * adj_factor)::float8 order by day) as c from closes_daily where symbol = any(${symbols.slice(i, i + 300)}::text[]) and day between ${from}::date and ${end}::date group by symbol`;
    for (const r of rows) out.set(r.symbol, new Map(r.d.map((d, k) => [day10(d), Number(r.c[k])])));
  }
  return out;
}
/** Each session's open as a multiple of its own close, and as paid, from the Marketstack store through the checked reader (rule 6). */
async function opensOf(sql: Sql, symbols: readonly string[], from: string, end: string): Promise<Map<string, Map<string, { ratio: number; paid: number }>>> {
  const out = new Map<string, Map<string, { ratio: number; paid: number }>>();
  for (let i = 0; i < symbols.length; i += 60) {
    const part = symbols.slice(i, i + 60);
    const packs = new Map((await sql<{ symbol: string; body: unknown }>`select symbol, body from marketstack_bars where symbol = any(${part}::text[])`).map((r) => [r.symbol, r.body]));
    const rows = new Map<string, Parameters<typeof joined>[1][number][]>();
    for (const r of await sql<Parameters<typeof joined>[1][number]>`select symbol, day::text as day, open, high, low, close, volume, split_factor from marketstack_eod where symbol = any(${part}::text[]) and day <= ${end}::date order by symbol, day`) rows.set(r.symbol, [...(rows.get(r.symbol) ?? []), r]);
    for (const s of part) {
      const body = packs.get(s), pack = body ? (JSON.parse(gunzipSync(Buffer.from(body as Uint8Array)).toString("utf8")) as Pack) : ({ d: [], o: [], h: [], l: [], c: [], vol: [], sf: [] } as unknown as Pack);
      const input = joined(pack, rows.get(s) ?? []);
      if (!input.d.length) continue;
      const paid = new Map(input.d.map((d, k) => [day10(d), input.o?.[k] ?? null])), b = checkedBars(s, input), m = new Map<string, { ratio: number; paid: number }>();
      b.d.forEach((d, k) => { const o = b.o[k], p = paid.get(d); if (d >= from && d <= end && o != null && p != null && p > 0) m.set(d, { ratio: o / b.c[k], paid: p }); });
      out.set(s, m);
    }
  }
  return out;
}

type Loaded = { rows: J.Row[]; m: J.Market; end: string; lastCloses: { now: number; before: number }; earlier: Array<{ day: string; cik: string; arm: string }>; missed: { sessions: string[]; monthEnds: string[] }; followed: { renamed: number; tickerReused: number } };
const rowsBefore = async (sql: Sql, rec: FilingsRecord, date: string): Promise<J.Row[]> =>
  (await sql<{ slot: string; cik: string; r: unknown }>`select slot, detail->>'cik' as cik, detail->'readings' as r from estimates where kind = ${rec.kind} and slot < ${date} order by slot, subject`).map((r) => ({ day: r.slot, cik: r.cik, readings: obj(r.r) as J.Readings }));
async function load(sql: Sql, rec: FilingsRecord, date: string): Promise<Loaded> {
  const end = previousSession(date), rows = await rowsBefore(sql, rec, date);
  if (!rows.length) throw new Error("the record holds no rows");
  const start = back(rows[0].day, 254), days: string[] = [];
  for (let d = start; d <= end; d = nextSession(d)) days.push(d);
  const companies = (await sql<{ cik: string; symbol: string }>`select cik, symbol from filing_companies where symbol is not null order by cik`).map((c) => ({ cik: c.cik, symbol: String(c.symbol) }));
  const { to, cut } = await changes(sql, companies.map((c) => c.symbol), rows[0].day);
  const all = [...new Set([...companies.map((c) => c.symbol), ...[...to.values()].map((x) => x.sym)])];
  const closes = await closesOf(sql, all, start, end), kept = await keptCloses(sql, [...cut.keys()], rows[0].day);
  const opens = await opensOf(sql, all.filter((s) => closes.has(s) || kept.has(s)), start, end);
  const shares = new Map<string, Array<{ at: string; shares: number }>>();
  for (const r of await sql.query<{ cik: string; at: string; n: number }>(`select f.cik, to_char(${rec.at("q")} at time zone 'America/New_York', 'YYYY-MM-DD') as at, (f.f->>'shares_out')::float8 as n
      from filing_features f join filing_queue q on q.accession = f.accession where f.version = $1 and jsonb_typeof(f.f->'shares_out') = 'number' and jsonb_exists(f.f, 'shares_at') and ${rec.at("q")} is not null order by ${rec.at("q")}`, [VERSION])) shares.set(r.cik, [...(shares.get(r.cik) ?? []), { at: r.at, shares: Number(r.n) }]);
  const stocks = new Map<string, J.Stock>();
  let renamed = 0;
  for (const { cik, symbol } of companies) {
    const stop = cut.get(symbol), copy = stop ? kept.get(symbol) : undefined;
    let mine: Series = copy ? new Map(copy.d.map((d, k) => [d, copy.c[k]])) : (closes.get(symbol) ?? new Map());
    if (stop) mine = new Map([...mine].filter(([d]) => d < stop));
    const src = new Map<string, string>([...mine.keys()].map((d) => [d, symbol])), next = to.get(symbol), more = next ? closes.get(next.sym) : undefined;
    if (next && more) {
      const lastOld = [...mine.keys()].filter((d) => d < next.day).sort().at(-1), firstNew = [...more.keys()].filter((d) => d >= next.day && (!lastOld || d > lastOld)).sort()[0];
      const step = lastOld && firstNew ? more.get(firstNew)! / mine.get(lastOld)! : 1;
      if (firstNew && step < 3 && step > 1 / 3) {
        renamed++;
        for (const d of [...mine.keys()]) if (d >= firstNew) { mine.delete(d); src.delete(d); }
        for (const [d, c] of more) if (d >= firstNew) { mine.set(d, c); src.set(d, next.sym); }
      }
    }
    if (!mine.size) continue;
    const ser = shares.get(cik) ?? [], open = days.map((d) => (mine.has(d) ? opens.get(src.get(d)!)?.get(d) : undefined));
    stocks.set(cik, { close: days.map((d) => mine.get(d) ?? null), open: days.map((d, i) => (open[i] ? open[i]!.ratio * mine.get(d)! : null)), paid: open.map((o) => o?.paid ?? null), shares: ser, splits: detectSplits(ser) });
  }
  const held = (i: number) => [...stocks.values()].filter((s) => s.close[i] != null).length, n = days.length - 1;
  // The stored papers: what came before the record (rule 11), and the sessions a run missed (rule 12).
  const papers = [
    ...(await sql.query<{ cik: string; arm: string; at: unknown }>(`select e.cik, e.arm, ${rec.at("q")} as at from filing_events e join filing_queue q on q.accession = e.accession where ${rec.at("q")} is not null order by e.accession, e.arm`)),
    ...(await sql.query<{ cik: string; arm: string; at: unknown }>(`select f.cik, f.f->>'guidance' as arm, ${rec.at("q")} as at from filing_features f join filing_queue q on q.accession = f.accession where f.version = $1 and q.kind = 'pr' and f.f->>'guidance' in ('RAISED', 'CUT') and q.filed >= $2::date - 10 and ${rec.at("q")} is not null`, [VERSION, rec.from])),
  ].map((p) => ({ cik: p.cik, arm: p.arm, day: entrySession(new Date(p.at as string).getTime()) }));
  const written = new Set(rows.map((r) => r.day)), known = new Set(companies.map((c) => c.cik)), months = new Set(rows.filter((r) => r.readings.sim_q != null).map((r) => r.day));
  const inside = days.filter((d) => d >= rec.from);
  return {
    rows, m: J.market({ days, stocks }), end, lastCloses: { now: held(n), before: held(n - 5) },
    earlier: papers.filter((p) => p.day < rec.from && ARMS.includes(p.arm)),
    missed: { sessions: [...new Set(papers.filter((p) => p.day >= rec.from && p.day <= end && known.has(p.cik) && !written.has(p.day)).map((p) => p.day))].sort(), monthEnds: inside.filter((d) => isSession(d) && lastSessionOfMonth(d) && !months.has(d)) },
    followed: { renamed, tickerReused: cut.size },
  };
}

const pc = (a: number, b: number) => (b ? Math.floor((1000 * a) / b) / 10 : 0);
export function filingsForwardJudges(sql: Sql, now: number, check: J.GuidanceCheck | null = J.guidanceCheck): OnceEntry[] {
  return RECORDS.flatMap(({ rec, date }) => {
    const counted = once(() => countRows(sql, rec)), names = once(() => countNames(sql, rec)), loaded = once(() => load(sql, rec, date));
    return J.PARTS.map((part): OnceEntry => {
      const out = once(async (): Promise<J.Scored> => {
        // A failed check by hand voids the guidance reading; no price is read for it.
        if (part === "guidance" && !check!.pass) return J.voidGuidance(await rowsBefore(sql, rec, date), check!);
        const l = await loaded();
        return part === "similarity" ? J.scoreSimilarity(l.m, l.rows) : part === "figures" ? J.scoreFigures(l.m, l.rows) : part === "flags" ? J.scoreFlags(l.m, l.rows, l.earlier) : J.scoreGuidance(l.m, l.rows, check!);
      });
      return {
        id: rec.registerId, part, date, bar: "own",
        counts: async (): Promise<Counts> => {
          const c = (await counted()).filter((x) => x[part] > 0), today = new Date(now).toISOString().slice(0, 10), sum = (xs: Count[]) => xs.reduce((a, x) => a + x[part], 0), event = part === "flags" || part === "guidance";
          const over = back(previousSession(today < date ? today : date), J.JUDGED[part] - (event ? 1 : 0)), n = await names(), of = part === "flags" ? ARMS : part === "guidance" ? ["RAISED", "CUT"] : [];
          return { units: sum(c), graded: sum(c.filter((x) => x.slot <= over)), dueDays: c.length, note: `${event ? `${of.map((a) => `${a} ${n[a] ?? 0}`).join(", ")}; the floor is ${J.FLOOR[part]} each` : `${c.length} month ends; the floor is ${J.FLOOR[part]}`}. "graded" counts rows whose ${J.JUDGED[part]} sessions are over; no price is read before ${date}` };
        },
        waits: async () => {
          if (part === "guidance" && !check) return "due, but the 300 releases the entry asks to be labelled by hand before any price is read are not labelled";
          if (rec !== FIRST && !(await keptLook(sql, keyOf(FIRST.registerId, part)))) return "due, but the first record's answer, which is said beside this one, is not kept yet";
          if (part === "guidance" && !check!.pass) return null;
          const l = await loaded(), { now: have, before } = l.lastCloses;
          if (!(before > 0) || have < J.STORED_SHARE * before) return `due, but the closes of ${l.end} are stored for ${have} of the ${before} stocks that had one five sessions earlier`;
          const o = J.openShare(l.m, part, l.rows);
          if (o.sessions && (!o.celled || o.opened < J.STORED_SHARE * o.celled)) return `due, but opening prices are stored for ${pc(o.opened, o.celled)}% of the stocks on the ${o.sessions} entry sessions it needs, under ${100 * J.STORED_SHARE}%`;
          return null;
        },
        cell: async () => (await out()).cell,
        also: async () => {
          const s = await out(), voided = part === "guidance" && !check!.pass, l = voided ? null : await loaded();
          const first = rec === FIRST ? null : await keptLook<KeptOnce>(sql, keyOf(FIRST.registerId, part));
          return {
            readings: s.readings, ...s.counted, familyArms: 14,
            ...(l ? { closesReadThrough: l.end, opensStored: { ...J.openShare(l.m, part, l.rows) }, missedByARun: l.missed, listings: l.followed, universe: { companiesWithCloses: l.m.book.stocks.size, companiesInACellADay: rd(cellsADay(l, part), 0) } } : {}),
            twoRecords: rec === FIRST ? `the second record (${RIGHT.registerId}) is judged on ${RECORDS[1].date}; the two are never pooled` : J.besideFirst(s.cell.own ?? {}, first?.cell.own ?? {}),
            ...(first ? { firstRecord: (first.also as { readings?: unknown } | undefined)?.readings ?? null } : {}),
          };
        },
      };
    });
  });
}
function cellsADay(l: Loaded, part: J.Part): number | null {
  const n = [...new Set(J.rowsOf(part, l.rows).map((r) => r.day))].map((d) => J.decision(l.m, part, d)).filter((t) => t >= 0 && l.m.over(t, J.JUDGED[part])).map((t) => l.m.cellsAt(t).size);
  return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null;
}
