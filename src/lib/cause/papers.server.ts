// cause3 (2026-12-30-cause3-companies-own-words; research/cause/round3.md): the reader of the companies' own news papers.
// OFF until switched on (/api/jobs?mode=cause-papers-on), and it reads only papers put on its list by hand
// (/api/jobs?papers=enroll). For the project's own research: its words leave the site by one route behind the cron secret
// and are on no page, in no log and in no note.
//
// LAST IN LINE. Every request goes through the site's one SEC helper at the filings reader's own pace, under its lease,
// inside its gate (window, switch, contact, the shared pause, the room). It asks nothing
//   before minute 8 of a half hour: the filings job makes its last call before then, so its papers never wait for these;
//   unless the same-day reader has run in this very window and left nothing: no new paper, no list still to be read.
// A 403 or 429 writes the shared pause, as everywhere, and every SEC reader rests for a day; a paper refused with 403 is
// set aside for good. A run asks for PER_RUN papers at most, a UTC day PER_DAY, counted here; until PROVEN papers have
// been read well, FIRST_RUN a run. Papers of 2023 and 2024 are never on the list.
import { gzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { acceptedAt, trueAcceptedSql } from "../filings/clock.ts";
import { readState } from "../filings/new.server.ts";
import { NEW_PAPERS_ROOM_BYTES, PACE_MS, REFUSED_NOTE, SIZE_CAP_BYTES, dropLease, gate, newRows, refused, tableBytes, takeLease, type Deps as FilingDeps } from "../filings/reader.server.ts";
import { reactionSession } from "../history/digest.ts";
import { LISTS, MOST_BYTES, PAPERS_VERSION, SUBJECTS_SQL, closedDay, daysFrom, isWanted, itemsOf, minutesOff, pack, paperUrl, readSoFar, unpack, wordsOf, type Day, type List } from "./papers.ts";

export const STATE_KEY = "cause-papers";
export const PER_RUN = 30, PER_DAY = 900, FIRST_RUN = 3, PROVEN = 3;
/** Answers in a row that are not in the expected shape before the reader stops until its parser is changed (PAPERS_VERSION). */
const ODD = 5;
/** Its share of the filings' room: about 1 kB a paper, so 25,000 papers. */
export const ROOM_BYTES = 30 * 1024 * 1024;
/** The minutes of a half hour it may ask in. */
export const FROM_MINUTE = 8, LAST_MS = 9.5 * 60_000;
const HALF = 30 * 60_000, LEASE_MS = 100_000;

export type State = { ranAt?: string; asked?: Record<string, number>; read?: number; odd?: { v: number; n: number }; note?: string };
export type Deps = Pick<FilingDeps, "now" | "force" | "pace"> & { clock?: () => number; wait?: (ms: number) => Promise<void>; read?: (url: string) => Promise<{ status: number; body: string }> };

export async function readOwn(sql: Sql): Promise<State> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${STATE_KEY}`;
  const v = typeof r?.value === "string" ? JSON.parse(r.value) : r?.value;
  return v && typeof v === "object" ? (v as State) : {};
}
const keepOwn = (sql: Sql, s: State) => {
  const asked = Object.fromEntries(Object.entries(s.asked ?? {}).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, 30));
  return sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify({ ...s, asked })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
};
const ownBytes = async (sql: Sql) => Number((await sql<{ b: number }>`select pg_total_relation_size('cause_papers')::float8 as b`)[0].b);

/** One paper: the file as far as it is needed, then the line is dropped. */
async function defaultRead(url: string): Promise<{ status: number; body: string }> {
  const { secRequest } = await import("../outside/sec-facts.ts");
  const seen: { status?: number } = {}, res = await secRequest(url, fetch, 20_000, "text/plain", seen);
  if (!res?.body) return { status: seen.status ?? 0, body: "" };
  const from = res.body.getReader(), text = new TextDecoder();
  let body = "", looked = 0;
  for (;;) {
    const { done, value } = await from.read();
    if (value) body += text.decode(value, { stream: true });
    if (done) break;
    if (body.length - looked < 65_536) continue;
    looked = body.length;
    if (body.length >= MOST_BYTES || readSoFar(body).done) { await from.cancel().catch(() => undefined); break; }
  }
  return { status: 200, body };
}

// ---------------------------------------------------------------- the list of papers

export type Found = { accession: string; cik: string; year: string; items: string[] };
/** The stored papers that could first move their stock on the days given, each once, in the days' order. No request. */
export async function papersFor(sql: Sql, days: readonly Day[]): Promise<{ found: Found[]; daysWithPaper: number; unknown: number }> {
  const names = [...new Set(days.map((d) => d.s))];
  // the site's lists write a share class with a dash, the days with a dot
  const who = await sql<{ cik: string; s: string }>`select ltrim(s.cik, '0') as cik, replace(upper(i.value), '-', '.') as s from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo' and i.valid_to is null where s.cik is not null and s.kind in ('s', 'a') and replace(upper(i.value), '-', '.') = any(${names}::text[])`;
  const cikOf = new Map(who.map((w) => [w.s, w.cik])), ciks = [...new Set(cikOf.values())], on = new Map<string, Found[]>();
  for (let i = 0; i < ciks.length; i += 400) {
    const rows = await sql.query<{ cik: string; accession: string; items: string; at: unknown }>(`select f.cik, f.accession, f.items, ${trueAcceptedSql("f")} as at from sec_filings f where f.cik = any($1::text[]) and ${SUBJECTS_SQL} and f.accepted_at is not null and not (f.filed between '2023-01-01' and '2024-12-31')`, [ciks.slice(i, i + 400)]);
    for (const r of rows) {
      const at = r.at instanceof Date ? r.at.getTime() : Date.parse(String(r.at));
      if (!Number.isFinite(at)) continue;
      const day = reactionSession(at);
      if (closedDay(day) || closedDay(new Date(at).toISOString().slice(0, 10))) continue;
      const k = `${r.cik}|${day}`;
      (on.get(k) ?? on.set(k, []).get(k)!).push({ accession: r.accession, cik: r.cik, year: day.slice(0, 4), items: itemsOf(r.items) });
    }
  }
  const found = new Map<string, Found>();
  let daysWithPaper = 0;
  for (const d of days) {
    const cik = cikOf.get(d.s);
    const mine = cik ? [...new Set([d.from, d.to])].flatMap((x) => on.get(`${cik}|${x}`) ?? []) : [];
    if (mine.length) daysWithPaper++;
    for (const p of mine) if (!found.has(p.accession)) found.set(p.accession, p);
  }
  return { found: [...found.values()], daysWithPaper, unknown: names.filter((s) => !cikOf.has(s)).length };
}
const tally = <T,>(l: readonly T[], f: (x: T) => string[]): Record<string, number> => { const o: Record<string, number> = {}; for (const x of l) for (const k of f(x)) o[k] = (o[k] ?? 0) + 1; return Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))); };

/** Counts the papers of a list and, with `go`, puts those not there yet on the reader's list. No request to the SEC. */
export async function enroll(sql: Sql, list: List, text: string, go: boolean) {
  const days = daysFrom(text), { found, daysWithPaper, unknown } = await papersFor(sql, days);
  const had = new Set((await sql<{ accession: string }>`select accession from cause_papers`).map((r) => r.accession)), fresh = found.filter((f) => !had.has(f.accession));
  if (go) for (let i = 0; i < fresh.length; i += 2000)
    await sql.query(`insert into cause_papers (accession, cik, list, ord) select accession, cik, $2::smallint, ord from jsonb_to_recordset($1::jsonb) as x(accession text, cik text, ord int) on conflict (accession) do nothing`, [JSON.stringify(fresh.slice(i, i + 2000).map((f, k) => ({ accession: f.accession, cik: f.cik, ord: i + k }))), LISTS[list]]);
  return { list, dry: !go, stockDays: days.length, stockDaysWithPaper: daysWithPaper, stocksNotKnown: unknown, papers: found.length, notYetOnTheList: fresh.length, requests: fresh.length, byYear: tally(found, (f) => [f.year]), bySubject: tally(found, (f) => f.items) };
}

// ---------------------------------------------------------------- one run

/** Why it is not this reader's turn, or null. */
export async function turn(sql: Sql, now: number, force = false): Promise<string | null> {
  const into = now % HALF;
  if (!force && (into < FROM_MINUTE * 60_000 || into >= LAST_MS)) return "it asks only from minute 8 of a half hour, after the other filing readers";
  const { readSwitch } = await import("../history/switches.ts");
  if (!(await readSwitch(sql, "filings-new"))) return "it comes after the same day's papers, and their reader is off";
  const s = await readState(sql);
  if (!s.ranAt || Date.parse(s.ranAt) < now - into) return "the reader of the same day's papers has not finished in this window";
  if ((s.due ?? []).some((d) => d.t === 0)) return "the same day's papers are still being looked for";
  if ((await newRows(sql, now, 1)).length) return "the same day's papers are still being read";
  return null;
}

export type Run = { ok: boolean; note: string; requests: number; read: number; aside: number; left: number; refused: boolean };
export async function runPapers(sql: Sql, deps: Deps = {}): Promise<Run> {
  const clock = deps.clock ?? Date.now, wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))), now = deps.now ?? clock();
  const no = (why: string): Run => ({ ok: true, note: `companies' own words: ${why}`, requests: 0, read: 0, aside: 0, left: 0, refused: false });
  const { OFF_WORDS, readSwitch } = await import("../history/switches.ts");
  if (!(await readSwitch(sql, "cause-papers"))) return no(`${OFF_WORDS} (/api/jobs?mode=cause-papers-on)`);
  const why = (await gate(sql, now, { force: deps.force })) ?? (await turn(sql, now));
  if (why) return no(why);
  const bytes = await ownBytes(sql);
  if (bytes > ROOM_BYTES) return no(`its table is past ${ROOM_BYTES / 1048576} MB; it stops`);
  if ((await tableBytes(sql)) + bytes > SIZE_CAP_BYTES - NEW_PAPERS_ROOM_BYTES) return no("the room left for filings is kept for new papers");
  const s = await readOwn(sql), today = new Date(now).toISOString().slice(0, 10), used = s.asked?.[today] ?? 0;
  if (s.odd?.v === PAPERS_VERSION && s.odd.n >= ODD) return no("the SEC's files are not in the expected shape; it waits for a mended parser");
  const may = Math.min((s.read ?? 0) < PROVEN ? FIRST_RUN : PER_RUN, PER_DAY - used);
  if (may <= 0) return no(`the day's ${PER_DAY} requests are used`);
  const end = now - (now % HALF) + LAST_MS;
  // the filings job's last call may still hold the lease: wait for it, never past this window's turn
  while (!(await takeLease(sql, clock(), LEASE_MS))) { if (clock() + 3000 >= end) return no("another filings read is running"); await wait(3000); }
  const { makePacer } = await import("../outside/sec-form4.ts"), pace = deps.pace ?? makePacer(PACE_MS), read = deps.read ?? defaultRead;
  let requests = 0, done = 0, aside = 0, silent = 0, stop = "", isRefused = false, failed = false, odd = s.odd?.v === PAPERS_VERSION ? s.odd.n : 0;
  const setAside = async (accession: string, note: string) => { aside++; await sql`update cause_papers set status = 'aside', why = ${note}, read_at = now() where accession = ${accession}`; };
  try {
    const rows = await sql.query<{ accession: string; cik: string; form: string; items: string; accepted_raw: string | null }>(`select p.accession, p.cik, f.form, f.items, f.accepted_raw from cause_papers p join sec_filings f on f.accession = p.accession where p.status = 'due' and not (f.filed between '2023-01-01' and '2024-12-31') order by p.list, p.ord limit $1`, [may]);
    for (const r of rows) {
      if (clock() >= end) { stop = "out of time"; break; }
      const url = isWanted(r.form, r.items) ? paperUrl(r.cik, r.accession) : null;
      if (!url) { await setAside(r.accession, "not a paper of this list"); continue; }
      await pace();
      requests++;
      let got: { status: number; body: string };
      try { got = await read(url); } catch (e) {
        const { SecRefused } = await import("../outside/sec-facts.ts");
        if (e instanceof SecRefused) { if (e.status === 403) await setAside(r.accession, REFUSED_NOTE); throw e; }
        got = { status: 0, body: "" };
      }
      if (got.status === 404) { await setAside(r.accession, "the SEC has no such file"); continue; }
      if (got.status !== 200) { if (++silent >= 3) { stop = "three requests in a row without an answer"; break; } continue; }
      silent = 0;
      const seen = readSoFar(got.body, true), w = wordsOf(seen);
      if (!w) { await setAside(r.accession, seen.docs ? "no words found in it" : "not in the expected shape"); if (!seen.docs && ++odd >= ODD) { stop = "five answers in a row not in the expected shape"; break; } continue; }
      odd = 0;
      await sql`update cause_papers set status = 'done', why = null, off_min = ${minutesOff(seen.taken, acceptedAt(r.accepted_raw))}, words = decode(${pack(w).toString("base64")}, 'base64'), read_at = now() where accession = ${r.accession}`;
      done++;
    }
  } catch (e) {
    const r = await refused(sql, now, e);
    if (r) { stop = r; isRefused = true; } else { failed = true; stop = `a read failed: ${e instanceof Error ? e.message.slice(0, 120) : "error"}`; }
  } finally {
    const note = `${requests} requests, ${done} papers read, ${aside} set aside${stop ? `; ${stop}` : ""}`;
    await keepOwn(sql, { ...s, ranAt: new Date(now).toISOString(), asked: { ...(s.asked ?? {}), [today]: used + requests }, read: (s.read ?? 0) + done, odd: { v: PAPERS_VERSION, n: odd }, note }).catch(() => undefined);
    await dropLease(sql);
  }
  const [l] = await sql<{ n: number }>`select count(*)::int as n from cause_papers where status = 'due'`;
  return { ok: !failed, note: `companies' own words: ${requests} requests, ${done} papers read, ${aside} set aside, ${l.n} left${stop ? `; ${stop}` : ""}`, requests, read: done, aside, left: Number(l.n), refused: isRefused };
}

// ---------------------------------------------------------------- counts, and the words for our own research

/** Counts only. */
export async function papersStatus(sql: Sql, now = Date.now()) {
  const { readSwitch } = await import("../history/switches.ts");
  const s = await readOwn(sql), bytes = await ownBytes(sql);
  const lists = await sql<{ list: number; status: string; n: number }>`select list, status, count(*)::int as n from cause_papers group by 1, 2 order by 1, 2`;
  const years = await sql<{ year: string; read: number; release: number }>`select to_char(f.filed, 'YYYY') as year, count(*)::int as read, count(*) filter (where p.words is not null)::int as release from cause_papers p join sec_filings f on f.accession = p.accession where p.status = 'done' group by 1 order by 1`;
  const why = await sql<{ why: string; n: number }>`select why, count(*)::int as n from cause_papers where status = 'aside' group by 1 order by 2 desc`;
  const [t] = await sql<{ held: number; same: number; most: number | null; words: number | null }>`select count(off_min)::int as held, count(*) filter (where abs(off_min) <= 1)::int as same, max(abs(off_min))::int as most, avg(octet_length(words))::float8 as words from cause_papers`;
  const left = lists.filter((l) => l.status === "due").reduce((n, l) => n + Number(l.n), 0);
  return { on: await readSwitch(sql, "cause-papers"), turn: (await turn(sql, now)) ?? "its turn", lists: lists.map((l) => ({ ...l, list: (Object.keys(LISTS) as List[]).find((k) => LISTS[k] === Number(l.list)) })), read: years.map((y) => ({ year: y.year, papers: Number(y.read) })), setAside: why, clock: { compared: Number(t.held), sameMinute: Number(t.same), mostMinutesApart: t.most }, asked: s.asked ?? {}, ceiling: { aRun: PER_RUN, aDay: PER_DAY }, daysLeftAtTheCeiling: Math.ceil(left / PER_DAY), lastRun: s.ranAt ? { at: s.ranAt, note: s.note } : null, bytes, roomBytes: ROOM_BYTES, bytesOfWordsAPaper: t.words == null ? null : Math.round(Number(t.words)) };
}

export const PER_PART = 500;
/** The papers read, WITH their words, gzipped, 500 at a time by number, for a folder outside the repository. It does not say which list a paper is on or what its stock did: the reader who labels them must not know. */
export async function papersPart(sql: Sql, after: string): Promise<Buffer> {
  const rows = await sql.query<{ accession: string; cik: string; items: string; at: unknown; words: string }>(`select p.accession, p.cik, f.items, ${trueAcceptedSql("f")} as at, encode(p.words, 'base64') as words from cause_papers p join sec_filings f on f.accession = p.accession where p.status = 'done' and p.accession > $1 order by p.accession limit $2`, [after, PER_PART]);
  return gzipSync(Buffer.from(JSON.stringify({ v: PAPERS_VERSION, next: rows.length === PER_PART ? rows[rows.length - 1].accession : null, papers: rows.map((r) => ({ a: r.accession, cik: r.cik, items: itemsOf(r.items), at: new Date(r.at instanceof Date ? r.at : String(r.at)).toISOString(), ...unpack(Buffer.from(r.words, "base64")) })) }), "utf8"));
}
