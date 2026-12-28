// buys8: keeps a listing's last closes, its stopped-on day and why it left (stopped.ts; table stopped_listings).
// Store reads and one table's writes. No outside host is asked here: the SEC lists come from the "sec filings" step
// (history/sec-filings.server.ts), which hands over the reply of a request it makes itself.
import type { Sql } from "../db.ts";
import { pageSymbol } from "../listed-directory.ts";
import * as K from "./stopped.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const day10 = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
const dayOrNull = (v: unknown): string | null => (v == null ? null : day10(v));
const CHUNK = 200;

type Row = {
  symbol: string; leftOn: string; page: string; name: string; exchange: string; kind: string; cik: string | null; flag: string;
  closes: K.Closes | null; filings: K.Filing[]; reads: number; ending: K.Ending; endingForm: string | null; endingFiled: string | null;
  lastDay: string | null; stoppedOn: string | null; backOn: string | null; settled: boolean;
};

const fromRow = (r: Record<string, unknown>): Row => ({
  symbol: String(r.symbol), leftOn: day10(r.left_on), page: String(r.page_symbol), name: String(r.name), exchange: String(r.exchange), kind: String(r.kind), cik: r.cik == null ? null : String(r.cik), flag: String(r.flag ?? ""),
  closes: r.closes == null ? null : asJson<K.Closes>(r.closes), filings: asJson<K.Filing[]>(r.filings ?? []), reads: Number(r.filings_reads ?? 0), ending: r.ending as K.Ending, endingForm: (r.ending_form as string) ?? null, endingFiled: dayOrNull(r.ending_filed),
  lastDay: dayOrNull(r.last_day), stoppedOn: dayOrNull(r.stopped_on), backOn: dayOrNull(r.back_on), settled: Boolean(r.settled),
});
async function openRows(sql: Sql): Promise<Row[]> {
  return (await sql<Record<string, unknown>>`
    select symbol, left_on::text as left_on, page_symbol, name, exchange, kind, cik, flag, closes, filings, filings_reads, ending, ending_form, ending_filed::text as ending_filed,
      last_day::text as last_day, stopped_on::text as stopped_on, back_on::text as back_on, settled from stopped_listings where not settled order by left_on, symbol`).map(fromRow);
}

/** Listings the listing files dropped that have no row yet (a ticker change is not one: its company still trades). */
async function newRows(sql: Sql): Promise<Row[]> {
  const rows = await sql<{ symbol: string; day: string; detail: unknown }>`
    select e.symbol, e.day::text as day, e.detail from listing_events e
    where e.event = 'delisted' and e.detail->>'kind' = any(${[...K.KEPT_KINDS]}::text[])
      and not exists (select 1 from stopped_listings s where s.symbol = e.symbol and s.left_on = e.day) order by e.day, e.symbol`;
  if (!rows.length) return [];
  const ids = await sql<{ value: string; cik: string; valid_from: string; valid_to: string | null }>`
    select i.value, s.cik, i.valid_from::text as valid_from, i.valid_to::text as valid_to from security_ids i join securities s on s.security_id = i.security_id
    where i.scheme = 'ticker' and s.cik is not null and i.value = any(${[...new Set(rows.map((r) => r.symbol))]}::text[]) order by i.valid_from`;
  const flags = await sql<{ at: string; body: unknown }>`select known_at::text as at, body from snapshots where dataset = 'listing-flags' order by known_at`;
  return rows.map((r) => {
    const d = asJson<{ name?: string; exchange?: string; kind?: string }>(r.detail), leftOn = day10(r.day);
    // The holder on the last day it was listed: the id row that began before it left and had not ended earlier.
    const id = ids.filter((x) => x.value === r.symbol && day10(x.valid_from) < leftOn && (x.valid_to == null || day10(x.valid_to) >= leftOn)).at(-1);
    const seen = flags.filter((f) => day10(f.at) <= leftOn).map((f) => asJson<Record<string, string>>(f.body)[r.symbol]).filter(Boolean);
    return {
      symbol: r.symbol, leftOn, page: pageSymbol(r.symbol), name: d.name ?? "", exchange: d.exchange ?? "", kind: d.kind ?? "", cik: id ? String(id.cik) : null, flag: String(seen.at(-1) ?? ""),
      closes: null, filings: [], reads: 0, ending: "none" as const, endingForm: null, endingFiled: null, lastDay: null, stoppedOn: null, backOn: null, settled: false,
    };
  });
}

/** What the filing stores hold for these companies, beside what a row already keeps. */
async function storedFilings(sql: Sql, rows: readonly Row[]): Promise<Map<Row, K.Filing[]>> {
  const ciks = [...new Set(rows.flatMap((r) => (r.cik ? [r.cik] : [])))], syms = [...new Set(rows.flatMap((r) => [r.symbol, r.page]))];
  const out = new Map<Row, K.Filing[]>(rows.map((r) => [r, [...r.filings]]));
  const from = K.plusDays(rows.reduce((a, r) => (r.leftOn < a ? r.leftOn : a), rows[0].leftOn), -K.BEFORE_DAYS);
  const sec = ciks.length ? await sql<{ cik: string; form: string; filed: string; items: string; accession: string }>`select cik, form, filed::text as filed, items, accession from sec_filings where cik = any(${ciks}::text[]) and filed >= ${from}::date and form = '8-K'` : [];
  const typed = await sql<{ symbol: string; form: string; day: string; items: string[]; accession: string }>`select symbol, form, day::text as day, items, accession from catalyst_filings where symbol = any(${syms}::text[]) and day >= ${from}::date`;
  for (const r of rows) {
    const list = out.get(r)!;
    if (r.cik) for (const f of sec) if (f.cik === r.cik) list.push([f.form, day10(f.filed), f.items ?? "", f.accession]);
    for (const f of typed) if (f.symbol === r.symbol || f.symbol === r.page) list.push([f.form, day10(f.day), (f.items ?? []).join(","), f.accession]);
  }
  return out;
}

const COLS = "symbol, left_on, page_symbol, name, exchange, kind, cik, flag, last_day, last_close, stopped_on, closes, filings, ending, ending_form, ending_filed, back_on, settled";
async function write(sql: Sql, rows: readonly Row[]): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) {
    const part = rows.slice(i, i + CHUNK).map((r) => ({
      symbol: r.symbol, left_on: r.leftOn, page_symbol: r.page, name: r.name, exchange: r.exchange, kind: r.kind, cik: r.cik, flag: r.flag, last_day: r.lastDay, last_close: r.closes?.c.at(-1) ?? null, stopped_on: r.stoppedOn,
      closes: r.closes, filings: r.filings, ending: r.ending, ending_form: r.endingForm, ending_filed: r.endingFiled, back_on: r.backOn, settled: r.settled,
    }));
    await sql.query(
      `insert into stopped_listings (${COLS}) select ${COLS} from jsonb_to_recordset($1::jsonb)
         as x(symbol text, left_on date, page_symbol text, name text, exchange text, kind text, cik text, flag text, last_day date, last_close float8, stopped_on date, closes jsonb, filings jsonb, ending text, ending_form text, ending_filed date, back_on date, settled boolean)
       on conflict (symbol, left_on) do update set last_day = excluded.last_day, last_close = excluded.last_close, stopped_on = excluded.stopped_on, closes = excluded.closes, filings = excluded.filings,
         ending = excluded.ending, ending_form = excluded.ending_form, ending_filed = excluded.ending_filed, back_on = excluded.back_on, settled = excluded.settled, updated_at = now()`,
      [JSON.stringify(part)],
    );
  }
}

function setEnding(r: Row, filings: readonly K.Filing[]): void {
  r.filings = K.endingFilings(filings, r.leftOn);
  const e = K.endingOf({ name: r.name, flag: r.flag, leftOn: r.leftOn, filings: r.filings });
  r.ending = e.ending;
  r.endingForm = e.form;
  r.endingFiled = e.filed;
}

/** Every listing newly gone gets its row, and every open row its newest closes, ending and stopped-on day. Rows that did not change are not written. */
export async function keepStopped(sql: Sql, today: string): Promise<string> {
  const fresh = await newRows(sql), isNew = new Set(fresh), rows = [...(await openRows(sql)), ...fresh];
  if (!rows.length) return "stopped listings: none to keep";
  const syms = [...new Set(rows.map((r) => r.symbol))], pages = [...new Set(rows.map((r) => r.page))];
  const arrivals = await sql<{ symbol: string; day: string; detail: unknown }>`
    select symbol, day::text as day, detail from listing_events where symbol = any(${syms}::text[]) and (event = 'listed' or (event = 'ticker-change' and detail->>'from' is not null))`;
  const { readPacks } = await import("../screener-every.server.ts");
  const packs = new Map<string, K.Closes>(), daily = new Map<string, K.Closes>();
  for (let i = 0; i < pages.length; i += CHUNK) {
    const part = pages.slice(i, i + CHUNK);
    for (const [s, p] of await readPacks(sql, part)) packs.set(s, { d: p.pack.d, c: p.pack.c, v: p.pack.v, basis: "as stored", store: "pack" });
    for (const r of await sql<{ symbol: string; day: string; c: number; v: number | null }>`select symbol, day::text as day, close * adj_factor as c, volume as v from closes_daily where symbol = any(${part}::text[]) order by symbol, day`) {
      const x = daily.get(r.symbol) ?? { d: [], c: [], v: [], basis: "adjusted" as const, store: "daily" as const };
      x.d.push(day10(r.day));
      x.c.push(Number(r.c));
      x.v.push(r.v == null ? null : Number(r.v));
      daily.set(r.symbol, x);
    }
  }
  const filed = await storedFilings(sql, rows);
  const changed: Row[] = [];
  let stopped = 0;
  for (const r of rows) {
    const was = JSON.stringify(r);
    const { backOn, cut } = K.afterLeaving(r.name, r.leftOn, arrivals.filter((a) => a.symbol === r.symbol).map((a) => ({ day: day10(a.day), name: asJson<{ name?: string }>(a.detail).name ?? "" })));
    // Once the ticker is another company's, a pack that runs past that day may hold the newcomer's own past: not read.
    const pack = packs.get(r.page) ?? null;
    const got = K.bestCloses([cut && pack && pack.d.at(-1)! >= cut ? null : pack, daily.get(r.page) ?? null], cut);
    if (K.replaces(r.closes, got)) r.closes = got;
    r.lastDay = r.closes?.d.at(-1) ?? null;
    r.backOn = backOn;
    const s = K.settle({ leftOn: r.leftOn, lastDay: r.lastDay, backOn, cut, today });
    r.settled = s.settled;
    r.stoppedOn = s.stoppedOn;
    if (s.stoppedOn) stopped++;
    setEnding(r, filed.get(r)!);
    if (isNew.has(r) || JSON.stringify(r) !== was) changed.push(r);
  }
  await write(sql, changed);
  return `stopped listings: ${fresh.length} new, ${rows.length} watched, ${changed.length} written, ${stopped} settled as stopped, ${rows.filter((r) => !r.closes).length} with no stored close`;
}

// ------------------------------------------------------------------ the SEC list, handed over by the "sec filings" step

/** Companies that left and whose filing list is due (2, 15 and 50 days after), oldest first; one entry a company. */
export async function endingListsDue(sql: Sql, today: string, limit: number): Promise<string[]> {
  const rows = await sql<{ cik: string; left_on: string; reads: number }>`select cik, left_on::text as left_on, filings_reads as reads from stopped_listings
    where cik is not null and kind in ('s', 'a') and back_on is null and filings_reads < ${K.LIST_DAYS.length} order by left_on, symbol`;
  return [...new Set(rows.filter((r) => K.listDueOn(day10(r.left_on), Number(r.reads), today)).map((r) => r.cik))].slice(0, limit);
}

/** One company's filing list into its rows. `json` null: the SEC had no list; counted as a read so it is not asked every run. */
export async function noteEndingList(sql: Sql, cik: string, json: unknown, today: string): Promise<void> {
  const rows = (await sql<Record<string, unknown>>`select symbol, left_on::text as left_on, page_symbol, name, exchange, kind, cik, flag, filings, filings_reads, ending, ending_form, ending_filed::text as ending_filed,
    settled from stopped_listings where cik = ${cik} and back_on is null`).map(fromRow);
  for (const r of rows) {
    if (!K.listDueOn(r.leftOn, r.reads, today)) continue;
    setEnding(r, [...r.filings, ...K.filingsOfList(json, r.leftOn)]);
    await sql`update stopped_listings set filings = ${JSON.stringify(r.filings)}::jsonb, ending = ${r.ending}, ending_form = ${r.endingForm}, ending_filed = ${r.endingFiled}::date, filings_reads = filings_reads + 1, filings_at = now(), updated_at = now()
      where symbol = ${r.symbol} and left_on = ${r.leftOn}::date`;
  }
}

/** The kept closes of these listings (page spelling) that left after `day`: what a grader reads when the live store no longer holds them. */
export async function keptCloses(sql: Sql, pages: readonly string[], day: string): Promise<Map<string, K.Closes>> {
  const out = new Map<string, K.Closes>();
  if (!pages.length) return out;
  for (const r of await sql<{ page_symbol: string; closes: unknown }>`select distinct on (page_symbol) page_symbol, closes from stopped_listings
    where page_symbol = any(${[...pages]}::text[]) and left_on > ${day}::date and back_on is null and closes is not null order by page_symbol, left_on`) out.set(r.page_symbol, asJson<K.Closes>(r.closes));
  return out;
}
