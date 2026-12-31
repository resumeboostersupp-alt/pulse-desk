// earn6: the reader of the words of yearly and quarterly reports (register 2026-12-30-earn6-document-words). OFF until switched
// on (/api/jobs?mode=report-words-on). Its finders are untested: nothing it keeps is on any page.
//
// LAST IN LINE, behind the same day's papers, cause3's list and the fund reader: every request goes through the site's one SEC
// helper at the filings reader's pace, under its lease, inside its gate (window, switch, contact, the shared pause, the
// room). A 403 or 429 writes the shared pause and every SEC reader rests for a day. One request a report: its main paper.
// A company is read oldest first over its newest five reports, so the newest has four to be set against. Reports filed
// before 2025 are never asked for: 2023 and 2024 are held back, and what is older is not needed for the newest.
import type { Sql } from "../db.ts";
import { STATE_KEY as PAPERS_KEY, turn as papersTurn } from "../cause/papers.server.ts";
import { NEW_PAPERS_ROOM_BYTES, PACE_MS, SIZE_CAP_BYTES, dropLease, gate, refused, tableBytes, takeLease, type Deps as FilingDeps } from "../filings/reader.server.ts";
import { folderUrl, htmlToText } from "../smalldeals/edgar.ts";
import { KEEP, WORDS_VERSION, packMarks, readWords, unpackMarks, type Marks } from "./words.ts";

export const STATE_KEY = "report-words";
export const PER_RUN = 10, PER_DAY = 240, FIRST_RUN = 3, PROVEN = 3, FROM = "2025-01-01";
/** Reports in a row in which no part was found before the reader stops until its parser is changed (WORDS_VERSION). */
const ODD = 5;
export const ROOM_BYTES = 60 * 1024 * 1024;
const HALF = 30 * 60_000, LAST_MS = 9.5 * 60_000, LEASE_MS = 100_000;

type State = { ranAt?: string; asked?: Record<string, number>; read?: number; odd?: { v: number; n: number }; note?: string };
export type Deps = Pick<FilingDeps, "now" | "force" | "pace" | "text"> & { clock?: () => number; wait?: (ms: number) => Promise<void> };
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const readState = async (sql: Sql, key: string): Promise<State> => { const [r] = await sql<{ value: unknown }>`select value from kv where key = ${key}`; return (r ? asJson<State | null>(r.value) : null) ?? {}; };

/** Why it is not this reader's turn, or null: after cause3's reader as well, when that one is on. */
export async function turn(sql: Sql, now: number): Promise<string | null> {
  const why = await papersTurn(sql, now);
  if (why) return why;
  const { readSwitch } = await import("../history/switches.ts");
  if (!(await readSwitch(sql, "cause-papers"))) return null;
  const s = await readState(sql, PAPERS_KEY);
  return !s.ranAt || Date.parse(s.ranAt) < now - (now % HALF) ? "the companies' own news papers come first in this window" : null;
}

type Due = { accession: string; cik: string; form: string; filed: string; primary_doc: string };
/** The next reports: the company whose newest report is newest and not read, its newest five oldest first. No request. */
export async function dueRows(sql: Sql, limit: number): Promise<Due[]> {
  const rows = await sql<Due & { filed: unknown }>`
    with r as (select q.accession, q.cik, q.form, q.filed, q.primary_doc, row_number() over (partition by q.cik order by q.filed desc, q.accession desc) as k from filing_queue q where q.kind = 'periodic' and q.filed >= ${FROM}::date and q.primary_doc <> ''),
    n as (select r.*, max(r.filed) over (partition by r.cik) as newest from r where r.k <= ${KEEP.earlier + 1})
    select n.accession, n.cik, n.form, n.filed::text as filed, n.primary_doc from n where not exists (select 1 from report_words w where w.accession = n.accession and w.version = ${WORDS_VERSION})
    order by n.newest desc, n.cik, n.filed, n.accession limit ${limit}`;
  return rows.map((r) => ({ ...r, filed: String(r.filed).slice(0, 10) }));
}
async function earlierMarks(sql: Sql, r: Due): Promise<Marks[]> {
  const rows = await sql<{ form: string; h: string }>`select form, encode(hashes, 'base64') as h from report_words where cik = ${r.cik} and version = ${WORDS_VERSION} and hashes is not null and (filed, accession) < (${r.filed}::date, ${r.accession}) order by filed desc, accession desc limit ${KEEP.earlier}`;
  return rows.map((x) => unpackMarks(x.form, Buffer.from(x.h, "base64")));
}

export type Run = { ok: boolean; note: string; requests: number; read: number; aside: number; refused: boolean };
export async function runWords(sql: Sql, deps: Deps = {}): Promise<Run> {
  const clock = deps.clock ?? Date.now, wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))), now = deps.now ?? clock();
  const no = (why: string): Run => ({ ok: true, note: `words of the reports: ${why}`, requests: 0, read: 0, aside: 0, refused: false });
  const { OFF_WORDS, readSwitch } = await import("../history/switches.ts");
  if (!(await readSwitch(sql, "report-words"))) return no(`${OFF_WORDS} (/api/jobs?mode=report-words-on)`);
  const closed = await gate(sql, now, { force: deps.force });
  if (closed) return no(closed);
  const end = now - (now % HALF) + LAST_MS;
  let why = await turn(sql, now);
  // cause3's reader starts at the same minute: its run is waited for, never past this window's turn
  while (why && /come first/.test(why) && clock() + 5_000 < end) { await wait(5_000); why = await turn(sql, clock()); }
  if (why) return no(why);
  const [b] = await sql<{ b: number }>`select pg_total_relation_size('report_words')::float8 as b`, bytes = Number(b.b);
  if (bytes > ROOM_BYTES) return no(`its table is past ${ROOM_BYTES / 1048576} MB; it stops`);
  if ((await tableBytes(sql)) + bytes > SIZE_CAP_BYTES - NEW_PAPERS_ROOM_BYTES) return no("the room left for filings is kept for new papers");
  const s = await readState(sql, STATE_KEY), today = new Date(now).toISOString().slice(0, 10), used = s.asked?.[today] ?? 0;
  if (s.odd?.v === WORDS_VERSION && s.odd.n >= ODD) return no("the reports are not in the expected shape; it waits for a mended parser");
  const may = Math.min((s.read ?? 0) < PROVEN ? FIRST_RUN : PER_RUN, PER_DAY - used);
  if (may <= 0) return no(`the day's ${PER_DAY} requests are used`);
  while (!(await takeLease(sql, clock(), LEASE_MS))) { if (clock() + 3000 >= end) return no("another filings read is running"); await wait(3000); }
  let requests = 0, read = 0, aside = 0, silent = 0, stop = "", isRefused = false, failed = false, odd = s.odd?.v === WORDS_VERSION ? s.odd.n : 0;
  const setAside = (r: Due, note: string) => { aside++; return sql`insert into report_words (accession, cik, form, filed, version, status, why) values (${r.accession}, ${r.cik}, ${r.form}, ${r.filed}::date, ${WORDS_VERSION}, 'aside', ${note}) on conflict (accession) do update set version = excluded.version, status = excluded.status, why = excluded.why, read_at = now()`; };
  try {
    const { makePacer } = await import("../outside/sec-form4.ts"), pace = deps.pace ?? makePacer(PACE_MS), text = deps.text ?? (await import("../filings/reader.server.ts")).defaultText;
    for (const r of await dueRows(sql, may)) {
      if (clock() + 5_000 >= end) { stop = "out of time"; break; }
      const folder = folderUrl(r.cik, r.accession), name = r.primary_doc.replace(/^.*\//, "");
      if (!folder || !/^[\w.-]+\.(htm|html|txt)$/i.test(name)) { await setAside(r, "no readable main paper"); continue; }
      await pace();
      requests++;
      let raw: string | null;
      try { raw = await text(`${folder}/${name}`); } catch (e) {
        const { SecRefused } = await import("../outside/sec-facts.ts");
        if (e instanceof SecRefused && e.status === 403) await setAside(r, "refused by the SEC; not asked for again");
        throw e;
      }
      if (raw == null) { if (++silent >= 3) { stop = "three requests in a row without an answer"; break; } await setAside(r, "missing, or too large to read"); continue; }
      silent = 0;
      const w = readWords(htmlToText(raw), r.form, await earlierMarks(sql, r));
      if (!w) { await setAside(r, "none of its parts was found"); if (++odd >= ODD) { stop = "five reports in a row not in the expected shape"; break; } continue; }
      odd = 0;
      await sql`insert into report_words (accession, cik, form, filed, version, status, compared, n, passages, hashes) values (${r.accession}, ${r.cik}, ${r.form}, ${r.filed}::date, ${WORDS_VERSION}, 'done', ${w.compared}, ${JSON.stringify(w.n)}::jsonb, ${JSON.stringify(w.passages)}::jsonb, decode(${packMarks(w.marks).toString("base64")}, 'base64'))
        on conflict (accession) do update set version = excluded.version, status = excluded.status, why = null, compared = excluded.compared, n = excluded.n, passages = excluded.passages, hashes = excluded.hashes, read_at = now()`;
      await sql`update report_words set hashes = null where cik = ${r.cik} and hashes is not null and accession not in (select accession from report_words where cik = ${r.cik} and hashes is not null order by filed desc, accession desc limit ${KEEP.earlier})`;
      read++;
    }
  } catch (e) {
    const r = await refused(sql, now, e);
    if (r) { stop = r; isRefused = true; } else { failed = true; stop = `a read failed: ${e instanceof Error ? e.message.slice(0, 120) : "error"}`; }
  } finally {
    const note = `${requests} requests, ${read} reports read, ${aside} set aside${stop ? `; ${stop}` : ""}`, asked = Object.fromEntries(Object.entries({ ...(s.asked ?? {}), [today]: used + requests }).sort(([x], [y]) => (x < y ? 1 : -1)).slice(0, 30));
    await sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify({ ranAt: new Date(now).toISOString(), asked, read: (s.read ?? 0) + read, odd: { v: WORDS_VERSION, n: odd }, note })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
    await dropLease(sql);
  }
  return { ok: !failed, note: `words of the reports: ${requests} requests, ${read} reports read, ${aside} set aside${stop ? `; ${stop}` : ""}`, requests, read, aside, refused: isRefused };
}

/** Counts only: no words. */
export async function wordsStatus(sql: Sql, now = Date.now()) {
  const { readSwitch } = await import("../history/switches.ts"), s = await readState(sql, STATE_KEY);
  const [t] = await sql<{ done: number; aside: number; compared: number; b: number; each: number | null; firms: number }>`select count(*) filter (where status = 'done')::int as done, count(*) filter (where status = 'aside')::int as aside, count(*) filter (where compared >= 2)::int as compared, pg_total_relation_size('report_words')::float8 as b, avg(octet_length(passages::text) + octet_length(n::text) + coalesce(octet_length(hashes), 0))::float8 as each, count(distinct cik)::int as firms from report_words`;
  return { on: await readSwitch(sql, "report-words"), turn: (await turn(sql, now)) ?? "its turn", read: Number(t.done), aside: Number(t.aside), compared: Number(t.compared), companies: Number(t.firms), bytes: Number(t.b), roomBytes: ROOM_BYTES, bytesEach: t.each == null ? null : Math.round(Number(t.each)), asked: s.asked ?? {}, ceiling: { aRun: PER_RUN, aDay: PER_DAY }, lastRun: s.ranAt ? { at: s.ranAt, note: s.note } : null };
}
/** The kept passages WITH their words, 500 reports at a time, for the corpus outside the repository. Never in a log. */
export async function passagesPart(sql: Sql, after: string): Promise<{ next: string | null; reports: Array<{ a: string; cik: string; form: string; filed: string; passages: unknown }> }> {
  const rows = await sql<{ accession: string; cik: string; form: string; filed: unknown; passages: unknown }>`select accession, cik, form, filed::text as filed, passages from report_words where status = 'done' and accession > ${after} order by accession limit 500`;
  return { next: rows.length === 500 ? rows[499].accession : null, reports: rows.map((r) => ({ a: r.accession, cik: r.cik, form: r.form, filed: String(r.filed).slice(0, 10), passages: asJson(r.passages) })) };
}
