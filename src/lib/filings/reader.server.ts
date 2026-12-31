// The company filings reader (filings, 2026-12-14; research/filings-plan.md; register family filings-2026-12-14).
//
// The deployed server is the ONLY SEC reader: every request goes through the site's one SEC helper (secRequest: the
// declared contact header, nothing asked without it; a 403 or 429 throws SecRefused, which writes kv `sec-refusal` and
// pauses every SEC reader on the site for a day; this file never clears it). Requests are 500 ms apart (2 a second),
// one reader at a time (a kv lease), only inside the database window (minutes 0-9 and 30-39 of each hour), only while
// the switch is on (/api/jobs?mode=filings-on).
//
// What the server does: reads each company's filing lists, then hands the GitHub Actions job (filings-features.yml)
// the plain text of each document it asks for, gzipped (a Vercel answer is capped at 4.5 MB; each answer here stops at
// MAX_ANSWER_BYTES). The raw text is never stored. The Actions job computes the registered features and posts them back
// (storeBatch). Pass 1 reads filings from 2018 on, company by company; pass 2 then reads 2001 to 2018.
import { cleanPicked, type PickedRow } from "../trends/picked.ts";
import { cleanNames, type NamesRow } from "../trends/report-names.ts";
import { gzipSync } from "node:zlib";
import { HISTORY_ASKED_TWICE, HISTORY_VERSION, HISTORY_WITH_SALES, cleanHistory, storedVersion, type HistoryRow } from "./history.ts";
import { trueAccepted, trueAcceptedSql } from "./clock.ts";
import { PASS1_FROM, PASS2_FROM, PASS2_TO, VERSION, digestQueue, entrySession, olderPages, type QueueRow } from "./define.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const LEASE_KEY = "filings-lease";
export const PACE_MS = 500;
export const CALL_MS = 50_000;
export const MAX_ANSWER_BYTES = 3_000_000;
/** Plain bytes of one facts answer. Dates and figures compress better than text; the sales headings (buys10) must not cut the 40 companies short. */
const FACTS_PLAIN_CAP = MAX_ANSWER_BYTES * 4;
/** A document larger than this (raw) is not read: the full-text submission of an old filing can run to 50 MB. */
export const MAX_DOC_BYTES = 25_000_000;
/**
 * 400 MB until 2026-12-30, for an estimate of 250 MB; raised by the owner's yes of that day. Measured then: about 325 MB with
 * 155,188 filings done and 90,264 waiting, so about 420 MB for 2018 on; the years before 2018 are estimated at 210 MB more
 * (research/earn/round1.md).
 */
export const SIZE_CAP_BYTES = 700 * 1024 * 1024;
/** earn1 (2026-12-30): past the cap the reader stops for new papers too, so back years stop this far short of it. earn2: every back year, not only those before 2018. */
export const NEW_PAPERS_ROOM_BYTES = 60 * 1024 * 1024;
/** A served document whose features have not come back after this long is served again (at most three times). */
const RESERVE_MS = 2 * 3600_000;
const FACTS_AGAIN_MS = 90 * 86_400_000;
/**
 * buys2 (2026-12-27): a company's filing list used to be read once and never again, so no 10-Q or 10-K filed after that
 * day ever entered the store. Lists are now read again when this old: one request a company a week, and its figures are
 * read again when the list holds a new 10-Q or 10-K.
 */
export const LISTS_AGAIN_MS = 7 * 86_400_000;
export const HISTORY_CAP_BYTES = 150 * 1024 * 1024;
/** Companies a facts call may take (lists plus facts is two or three requests each at 2 a second: about 40 in 50 s). */
export const FACTS_PER_CALL = 40;
const TABLES = ["filing_companies", "filing_queue", "filing_features", "filing_sections", "filing_changes", "filing_events"];

export type Deps = {
  now?: number;
  /** The text of a sec.gov address (null when not 200); throws SecRefused on 403/429. */
  text?: (url: string) => Promise<string | null>;
  /** The JSON of a sec.gov address. */
  json?: (url: string) => Promise<unknown | null>;
  pace?: () => Promise<void>;
  /** Skip the window, switch and contact checks (tests). */
  force?: boolean;
  until?: number;
  /** The tables' cap (tests). */
  capBytes?: number;
};

const cik10 = (cik: string) => String(Number(cik)).padStart(10, "0");
const cikPlain = (cik: string) => String(Number(cik));
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

export async function defaultText(url: string): Promise<string | null> {
  const { secRequest } = await import("../outside/sec-facts.ts");
  const res = await secRequest(url, fetch, 30_000, "text/html,text/plain,application/xml");
  if (!res) return null;
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_DOC_BYTES) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const body = await res.text();
  return body.length > MAX_DOC_BYTES ? null : body;
}
export async function defaultJson(url: string): Promise<unknown | null> {
  const { secRequest } = await import("../outside/sec-facts.ts");
  const res = await secRequest(url, fetch, 30_000);
  return res ? res.json() : null;
}

export async function takeLease(sql: Sql, now: number, ms = 70_000): Promise<boolean> {
  const got = await sql<{ key: string }>`
    insert into kv (key, value, at) values (${LEASE_KEY}, ${JSON.stringify({ until: now + ms })}::jsonb, now())
    on conflict (key) do update set value = excluded.value, at = excluded.at
    where coalesce((kv.value->>'until')::bigint, 0) < ${now}
    returning key`;
  return got.length > 0;
}
export async function dropLease(sql: Sql): Promise<void> {
  await sql`update kv set value = ${JSON.stringify({ until: 0 })}::jsonb where key = ${LEASE_KEY}`.catch(() => undefined);
}

/** The filings tables' size on disk, indexes and all. */
export async function tableBytes(sql: Sql): Promise<number> {
  const [size] = await sql<{ b: number }>`select coalesce(sum(pg_total_relation_size(t::regclass)), 0)::float8 as b from unnest(${TABLES}::text[]) as t`;
  return Number(size?.b ?? 0);
}

/** Why nothing may be asked now, or null when the reader may run. */
export async function gate(sql: Sql, now: number, deps: Deps = {}): Promise<string | null> {
  if (!deps.force) {
    const { tickWindowOpen } = await import("../tick-window.ts");
    if (!tickWindowOpen(new Date(now))) return "outside the database window";
    const { readSwitch, OFF_WORDS } = await import("../history/switches.ts");
    if (!(await readSwitch(sql, "filings"))) return `${OFF_WORDS} (/api/jobs?mode=filings-on)`;
    const { secHeaders } = await import("../outside/sec-contact.ts");
    if (!secHeaders()) return "no SEC contact header set; nothing is asked";
  }
  const { secPausedAt } = await import("../company-fundamentals.server.ts");
  const paused = await secPausedAt(sql, now);
  if (paused != null) return `the SEC refused a request; every SEC reader is paused until ${new Date(paused + 86_400_000).toISOString().slice(0, 16)}Z`;
  if ((await tableBytes(sql)) > SIZE_CAP_BYTES) return `the filings tables are past ${SIZE_CAP_BYTES / 1048576} MB; the reader stops (an integrator decision to raise it)`;
  return null;
}

export async function refused(sql: Sql, now: number, e: unknown): Promise<string | null> {
  const { SecRefused } = await import("../outside/sec-facts.ts");
  if (!(e instanceof SecRefused)) return null;
  const { noteSecRefusal } = await import("../company-fundamentals.server.ts");
  await noteSecRefusal(sql, now, e.status, e);
  return `the SEC refused (${e.status}): every SEC reader is paused for a day`;
}

/** The scan's companies (active stocks and ADRs with a CIK) not yet in filing_companies are added, in CIK order. */
export async function enroll(sql: Sql): Promise<number> {
  const got = await sql<{ cik: string }>`
    insert into filing_companies (cik, symbol)
    select c.cik, c.symbol from (
      select distinct on (ltrim(s.cik, '0')) ltrim(s.cik, '0') as cik, i.value as symbol
      from securities s left join security_ids i on i.security_id = s.security_id and i.scheme = 'ticker' and i.valid_to is null
      where s.active and s.kind in ('s', 'a') and s.cik is not null and ltrim(s.cik, '0') <> ''
      order by ltrim(s.cik, '0'), i.value
    ) c
    on conflict (cik) do nothing returning cik`;
  return got.length;
}

async function insertQueue(sql: Sql, rows: readonly QueueRow[], pass: number): Promise<number> {
  if (!rows.length) return 0;
  const got = await sql.query(
    `insert into filing_queue (accession, cik, form, kind, filed, accepted_at, accepted_raw, report_date, items, primary_doc, pass)
     select accession, cik, form, kind, filed, accepted_at, accepted_raw, report_date, items, primary_doc, $2::smallint from jsonb_to_recordset($1::jsonb)
       as x(accession text, cik text, form text, kind text, filed date, accepted_at timestamptz, accepted_raw text, report_date date, items text, primary_doc text)
     on conflict (accession) do nothing returning accession`,
    [JSON.stringify(rows), pass],
  );
  return (got as unknown[]).length;
}

/**
 * earn3: rows queued before the SEC's own text of the time was kept beside it take both from a list that is read anyway,
 * so papers sec_filings does not hold are mended without a request of their own.
 */
async function mendQueue(sql: Sql, cik: string, rows: readonly QueueRow[]): Promise<void> {
  const known = rows.filter((r) => r.accepted_at);
  if (known.length) await sql.query(
    `update filing_queue q set accepted_raw = x.accepted_raw, accepted_at = x.accepted_at from jsonb_to_recordset($1::jsonb) as x(accession text, accepted_raw text, accepted_at timestamptz)
     where q.accession = x.accession and q.cik = $2 and q.accepted_raw is null`,
    [JSON.stringify(known.map((r) => ({ accession: r.accession, accepted_raw: r.accepted_raw, accepted_at: r.accepted_at }))), cik],
  );
}

export type Ctx = { sql: Sql; now: number; text: (url: string) => Promise<string | null>; json: (url: string) => Promise<unknown | null>; pace: () => Promise<void> };

/** Reads a company's filing lists for a pass: the main file, and the older pages that reach back into the pass's years. */
export async function readLists(ctx: Ctx, cik: string, pass: 1 | 2): Promise<{ rows: number; requests: number; ok: boolean }> {
  const from = pass === 1 ? PASS1_FROM : PASS2_FROM;
  const to = pass === 1 ? "9999-12-31" : PASS2_TO;
  await ctx.pace();
  const main = await ctx.json(`https://data.sec.gov/submissions/CIK${cik10(cik)}.json`);
  let requests = 1;
  if (!main) return { rows: 0, requests, ok: false };
  if (pass === 1) {
    // The site's filing history store keeps what this read already holds (no extra request).
    const { keepFilings } = await import("../history/sec-filings.server.ts");
    await keepFilings(ctx.sql, cikPlain(cik), main).catch(() => 0);
  }
  const listed = digestQueue(cik, main, from, to);
  let rows = await insertQueue(ctx.sql, listed, pass);
  await mendQueue(ctx.sql, cikPlain(cik), listed);
  for (const name of olderPages(main, from)) {
    await ctx.pace();
    requests++;
    const page = await ctx.json(`https://data.sec.gov/submissions/${name}`);
    if (page) rows += await insertQueue(ctx.sql, digestQueue(cik, page, from, to), pass);
  }
  return { rows, requests, ok: true };
}

/** Reads the newest page of a company's list again and queues what is new. Returns the new rows, or null when it could not be read. */
export async function refreshList(ctx: Ctx, cik: string): Promise<{ rows: number; periodic: number } | null> {
  await ctx.pace();
  const main = await ctx.json(`https://data.sec.gov/submissions/CIK${cik10(cik)}.json`);
  if (!main) return null;
  const { keepFilings } = await import("../history/sec-filings.server.ts");
  await keepFilings(ctx.sql, cikPlain(cik), main).catch(() => 0);
  const all = digestQueue(cik, main, PASS1_FROM);
  const had = new Set((await ctx.sql<{ accession: string }>`select accession from filing_queue where cik = ${cik}`).map((r) => r.accession));
  const fresh = all.filter((r) => !had.has(r.accession));
  const rows = await insertQueue(ctx.sql, fresh, 1);
  await mendQueue(ctx.sql, cikPlain(cik), all);
  return { rows, periodic: fresh.filter((r) => r.kind === "periodic").length };
}

export type ServedDoc = {
  accession: string; cik: string; symbol: string | null; form: string; kind: string; filed: string; accepted_at: string | null; report_date: string | null; items: string;
  /** Plain text of the document read (main paper, or EX-99.1 for a results 8-K); null for an event or when none could be read. */
  text: string | null; doc: string | null; note?: string;
  /** earn2: last year's paper of the same kind, sent just before the new one so "what changed" can be worked out. Nothing of it is stored again. */
  compareOnly?: true;
  /** earn2: a new paper of a company whose back years are not read yet. Its warnings wait for its turn in the company's order. */
  early?: true;
};

export type QRow = { accession: string; cik: string; form: string; kind: string; filed: unknown; accepted_at: unknown; accepted_raw?: unknown; report_date: unknown; items: string; primary_doc: string; symbol: string | null };
const day = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));
const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

/** The note of a paper the SEC refused (403). It is not asked for again: the same first paper would stop every SEC reader each day. */
export const REFUSED_NOTE = "the SEC refused this paper (403)";
/** Reads the one document a queue row needs, as plain text. A paper refused with 403 is set aside by name; the shared pause is written by the caller as before. */
export async function readDocument(ctx: Ctx, r: QRow): Promise<{ text: string | null; doc: string | null; note?: string }> {
  try {
    return await documentOf(ctx, r);
  } catch (e) {
    const { SecRefused } = await import("../outside/sec-facts.ts");
    if (e instanceof SecRefused && e.status === 403) await ctx.sql`update filing_queue set status = case when status = 'done' then 'done' else 'skip' end, note = ${REFUSED_NOTE} where accession = ${r.accession}`;
    throw e;
  }
}
async function documentOf(ctx: Ctx, r: QRow): Promise<{ text: string | null; doc: string | null; note?: string }> {
  if (r.kind === "event") return { text: null, doc: null };
  const { folderUrl, filingIndexUrl, parseFilingIndex, mainDocument, htmlToText } = await import("../smalldeals/edgar.ts");
  const folder = folderUrl(r.cik, r.accession);
  if (!folder) return { text: null, doc: null, note: "bad address" };
  let name: string | null = r.kind === "periodic" && r.primary_doc ? r.primary_doc.replace(/^.*\//, "") : null;
  if (!name) {
    const idx = filingIndexUrl(r.cik, r.accession);
    if (!idx) return { text: null, doc: null, note: "bad address" };
    await ctx.pace();
    const page = await ctx.text(idx);
    if (!page) return { text: null, doc: null, note: "no filing index" };
    const docs = parseFilingIndex(page);
    const pick = r.kind === "pr" ? docs.find((d) => /^EX-99\.?1$/i.test(d.type) && /\.(htm|html|txt)$/i.test(d.name)) ?? docs.find((d) => /^EX-99/i.test(d.type) && /\.(htm|html|txt)$/i.test(d.name)) : mainDocument(docs, r.form.replace(/405$/, ""));
    name = pick?.name ?? null;
    if (!name) return { text: null, doc: null, note: r.kind === "pr" ? "no EX-99 press release" : "no main paper" };
  }
  await ctx.pace();
  const raw = await ctx.text(`${folder}/${name}`);
  if (raw == null) return { text: null, doc: name, note: "document not read (missing or too large)" };
  return { text: htmlToText(raw), doc: name };
}

export function servedDoc(r: QRow, got: { text: string | null; doc: string | null; note?: string }): ServedDoc {
  return { accession: r.accession, cik: r.cik, symbol: r.symbol, form: r.form, kind: r.kind, filed: day(r.filed), accepted_at: trueAccepted(r), report_date: r.report_date ? day(r.report_date) : null, items: r.items, text: got.text, doc: got.doc, ...(got.note ? { note: got.note } : {}) };
}
export async function markServed(sql: Sql, r: QRow, got: { text: string | null; note?: string }): Promise<void> {
  const status = got.text == null && r.kind !== "event" ? "skip" : "served";
  await sql`update filing_queue set status = case when ${status} = 'skip' and tries >= 2 then 'skip' else 'served' end, tries = tries + 1, served_at = now(), note = ${got.note ?? null} where accession = ${r.accession}`;
}

/** earn2: how new a paper must be to be read ahead of the companies' back years. */
export const NEW_DAYS = 45;
/** The note of a paper read ahead of its company's back years: it is read once more in its turn, for the warnings that need them. */
export const EARLY = "read ahead of its turn";
export type NewRow = QRow & { early: boolean };
/**
 * earn2: the new papers not read yet, the company with the newest first, each company's in filing order. For a company
 * whose back years are not read, only its reports and releases: the registered warnings are "new since the last paper",
 * which only the company's own order can say.
 */
export async function newRows(sql: Sql, now: number, limit: number): Promise<NewRow[]> {
  const from = new Date(now - NEW_DAYS * 86_400_000).toISOString().slice(0, 10);
  return sql<NewRow>`
    with n as materialized (
      select q.* from filing_queue q where q.pass = 1 and q.filed >= ${from}::date
        and (q.status = 'due' or (q.status = 'served' and q.served_at < ${new Date(now - RESERVE_MS).toISOString()}::timestamptz and q.tries < 3))
    ), e as (
      select n.*, exists (select 1 from filing_queue o where o.cik = n.cik and o.pass = 1 and o.filed < ${from}::date
        and (o.status = 'due' or (o.status = 'served' and o.tries < 3) or (o.status = 'done' and o.note = ${EARLY}))) as early from n
    )
    select e.*, c.symbol from e left join filing_companies c on c.cik = e.cik where not (e.early and e.kind in ('event', 'auditor'))
    order by max(coalesce(e.accepted_at, e.filed::timestamptz)) over (partition by e.cik) desc, e.cik, e.filed, e.accession limit ${limit}`;
}

export type DocsAnswer = { ran: boolean; why?: string; served: number; requests: number; bytes: number; stop: string; refused: boolean; body?: Buffer };

/**
 * One call of the docs route: documents of the current company (lists read first when needed), in filing order,
 * until the call's time or the answer's size runs out. The answer is gzipped NDJSON: a summary line, then one
 * ServedDoc per line. `only` serves the named accessions again (the Actions job's year-earlier match, at most 6).
 */
export async function serveDocs(sql: Sql, deps: Deps = {}, only?: readonly string[]): Promise<DocsAnswer> {
  const now = deps.now ?? Date.now();
  const until = deps.until ?? Date.now() + CALL_MS;
  const why = await gate(sql, now, deps);
  if (why) return { ran: false, why, served: 0, requests: 0, bytes: 0, stop: why, refused: /refused/.test(why) };
  if (!(await takeLease(sql, now))) return { ran: false, why: "another filings read is running", served: 0, requests: 0, bytes: 0, stop: "lease", refused: false };
  const { makePacer } = await import("../outside/sec-form4.ts");
  const ctx: Ctx = { sql, now, text: deps.text ?? defaultText, json: deps.json ?? defaultJson, pace: deps.pace ?? makePacer(PACE_MS) };
  const lines: string[] = [];
  let bytes = 0;
  let requests = 0;
  let served = 0;
  let stop = "";
  let isRefused = false;
  const countingCtx: Ctx = {
    ...ctx,
    text: async (u) => (requests++, ctx.text(u)),
    json: async (u) => (requests++, ctx.json(u)),
  };
  const emit = async (r: QRow, got: { text: string | null; doc: string | null; note?: string }) => {
    const early = (r as Partial<NewRow>).early === true;
    const line = JSON.stringify({ ...servedDoc(r, got), ...(early ? { early } : {}) });
    lines.push(line);
    bytes += line.length;
    served++;
    await markServed(sql, r, got);
  };
  // Raw text compresses about 4:1; stop adding at the cap of plain bytes that keeps the gzip under MAX_ANSWER_BYTES.
  const PLAIN_CAP = MAX_ANSWER_BYTES * 3;
  const waiting = new Set<string>();
  try {
    await enroll(sql);
    if (only?.length) {
      const rows = await sql<QRow>`select q.*, c.symbol from filing_queue q left join filing_companies c on c.cik = q.cik where q.accession = any(${[...only].slice(0, 6)}::text[])`;
      for (const r of rows) {
        if (Date.now() >= until - 3_000 || bytes >= PLAIN_CAP) break;
        await emit(r, await readDocument(countingCtx, r));
      }
    } else {
      // earn2: the last of the room is for new papers. Short of it, the back years wait and only new papers are read.
      const short = (await tableBytes(sql)) > (deps.capBytes ?? SIZE_CAP_BYTES) - NEW_PAPERS_ROOM_BYTES;
      if (short) {
        for (const r of await newRows(sql, now, 40)) {
          if (Date.now() >= until - 3_000 || bytes >= PLAIN_CAP) break;
          await emit(r, await readDocument(countingCtx, r));
        }
        if (Date.now() < until - 3_000 && bytes < PLAIN_CAP) stop = "the back years wait: the room left is kept for new papers";
      }
      while (!short && Date.now() < until - 3_000 && bytes < PLAIN_CAP) {
        const pass1 = (await sql<{ n: number }>`select count(*)::int as n from filing_companies where not pass1_done and not (cik = any(${[...waiting]}::text[]))`)[0]?.n ?? 0;
        const pass: 1 | 2 = pass1 > 0 ? 1 : 2;
        const doneCol = pass === 1 ? "pass1_done" : "pass2_done";
        const listCol = pass === 1 ? "lists1_at" : "lists2_at";
        const [co] = await sql.query<{ cik: string; symbol: string | null; listed: boolean }>(
          `select c.cik, c.symbol, c.${listCol} is not null as listed from filing_companies c where not c.${doneCol} and not (c.cik = any($1::text[])) order by c.cik limit 1`,
          [[...waiting]],
        );
        if (!co) {
          stop = waiting.size ? "the rest is with the Actions job" : "every company's filings are read";
          break;
        }
        if (!co.listed) {
          const got = await readLists(countingCtx, co.cik, pass);
          if (pass === 1) await sql`update filing_companies set lists1_at = now() where cik = ${co.cik}`;
          else await sql`update filing_companies set lists2_at = now() where cik = ${co.cik}`;
          if (!got.ok) {
            await sql.query(`update filing_companies set ${pass === 1 ? "pass1_done" : "pass2_done"} = true where cik = $1`, [co.cik]);
            continue;
          }
        }
        const rows = await sql<QRow>`
          select q.*, ${co.symbol} as symbol from filing_queue q
          where q.cik = ${co.cik} and q.pass = ${pass}
            and (q.status = 'due' or (q.status = 'served' and q.served_at < ${new Date(now - RESERVE_MS).toISOString()}::timestamptz and q.tries < 3) or (q.status = 'done' and q.note = ${EARLY}))
          order by q.filed, q.accession limit 25`;
        if (!rows.length) {
          const [open] = await sql<{ n: number }>`select count(*)::int as n from filing_queue where cik = ${co.cik} and pass = ${pass} and status = 'served' and tries < 3`;
          // Pass 2 ends with the company's 2018 papers read once more, so their year-earlier match (2017) is made.
          if (pass === 2 && Number(open?.n ?? 0) === 0) {
            const again = await sql`update filing_queue set pass = 2, status = 'due', tries = 0 where cik = ${co.cik} and pass = 1 and kind = 'periodic' and filed <= ${PASS2_TO}::date and note is distinct from ${REFUSED_NOTE} returning accession`;
            if (again.length) continue;
          }
          if (Number(open?.n ?? 0) === 0) await sql.query(`update filing_companies set ${pass === 1 ? "pass1_done" : "pass2_done"} = true where cik = $1`, [co.cik]);
          // Everything of this company is with the Actions job: go on to the next one this call.
          else waiting.add(co.cik);
          continue;
        }
        for (const r of rows) {
          if (Date.now() >= until - 3_000 || bytes >= PLAIN_CAP) break;
          await emit(r, await readDocument(countingCtx, r));
        }
      }
    }
    if (!stop) stop = bytes >= PLAIN_CAP ? "answer size" : "out of time";
  } catch (e) {
    const r = await refused(sql, now, e);
    if (r) {
      stop = r;
      isRefused = true;
    } else stop = `a read failed: ${e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120)}`;
  } finally {
    await dropLease(sql);
  }
  const head = JSON.stringify({ summary: true, served, requests, stop, refused: isRefused, version: VERSION });
  const body = gzipSync(Buffer.from([head, ...lines].join("\n") + "\n", "utf8"));
  return { ran: true, served, requests, bytes: body.length, stop, refused: isRefused, body };
}

/** `history`: the job also computes the company's figures day by day (src/lib/filings/history.ts) and posts them back. */
export type FactsLine = { cik: string; symbol: string | null; history?: true; /** the sales headings `compact` does not hold (xbrl.ts compactTags) */ sales?: unknown; compact: unknown; filings: Array<{ accession: string; form: string; filed: string; accepted_at: string | null; report_date: string | null }> };

/**
 * One call of the facts route: compact XBRL facts, one companyfacts read a company, newest need first.
 *
 * learn7 (2026-12-21): a company's facts used to wait until the docs pass had reached it (its lists read), and the
 * docs pass reads every 10-K, 10-Q and results release of a company before the next one, about 60 documents each. So
 * after six days the figures (quality and value: F-score, gross profitability, accruals, asset growth, interest cover,
 * debt to assets, share issuance) were stored for 110 of 5,488 companies. Now a company whose lists are not read yet has
 * them read here first (the same readLists the docs pass uses, so the docs pass later skips that step), then its facts:
 * two or three requests a company at the same pace instead of about sixty, so the figures reach every company in days.
 * Companies whose lists are read come first; the rest follow in CIK order, as the docs pass would take them.
 */
export async function serveFacts(sql: Sql, deps: Deps = {}): Promise<DocsAnswer> {
  const now = deps.now ?? Date.now();
  const until = deps.until ?? Date.now() + CALL_MS;
  const why = await gate(sql, now, deps);
  if (why) return { ran: false, why, served: 0, requests: 0, bytes: 0, stop: why, refused: /refused/.test(why) };
  if (!(await takeLease(sql, now))) return { ran: false, why: "another filings read is running", served: 0, requests: 0, bytes: 0, stop: "lease", refused: false };
  const { makePacer } = await import("../outside/sec-form4.ts");
  const { compactFacts, compactTags } = await import("./xbrl.ts");
  const { REVENUE_EVIDENCE_TAGS } = await import("../sig19/revenue.ts");
  const json = deps.json ?? defaultJson;
  const pace = deps.pace ?? makePacer(PACE_MS);
  const lines: string[] = [];
  let bytes = 0;
  let requests = 0;
  let listed = 0;
  let refreshed = 0;
  let newer = 0;
  let stop = "";
  let isRefused = false;
  const ctx: Ctx = { sql, now, text: deps.text ?? defaultText, json: async (u) => (requests++, json(u)), pace };
  try {
    await enroll(sql);
    // A company with no lists and pass 1 marked done had its lists fail in the docs pass: nothing to map facts to.
    const history = await historyOpen(sql);
    const factsOld = new Date(now - FACTS_AGAIN_MS).toISOString();
    const listsOld = new Date(now - LISTS_AGAIN_MS).toISOString();
    // First companies never read, then lists a week old (oldest first), then (switch on) figures back to 2009 not yet held,
    // and last of all the companies whose rows were kept before they carried sales by heading (buys10): one more read each.
    const due = await sql<{ cik: string; symbol: string | null; listed: boolean; stale: boolean; facts: boolean }>`
      select c.cik, c.symbol, c.lists1_at is not null as listed, coalesce(c.lists1_at < ${listsOld}::timestamptz, false) as stale,
        (c.facts_at is null or c.facts_at < ${factsOld}::timestamptz or (${history} and c.facts_status = 'ok' and h.cik is null)) as facts
      from filing_companies c left join filing_history h on h.cik = c.cik
      where (c.facts_at is null or c.facts_at < ${factsOld}::timestamptz or c.lists1_at < ${listsOld}::timestamptz or (${history} and c.facts_status = 'ok' and h.cik is null) or (${history} and c.facts_status = 'ok' and h.version = ${HISTORY_VERSION} and h.days > 0))
        and not (c.lists1_at is null and c.pass1_done)
      order by not coalesce(c.facts_at is null or c.facts_at < ${factsOld}::timestamptz or c.lists1_at < ${listsOld}::timestamptz or h.cik is null, false), (c.facts_at is not null), (c.lists1_at is null), coalesce(c.lists1_at >= ${listsOld}::timestamptz, true), c.lists1_at, c.cik limit ${FACTS_PER_CALL}`;
    for (const c of due) {
      if (Date.now() >= until - 5_000 || bytes >= FACTS_PLAIN_CAP) break;
      if (!c.listed) {
        const got = await readLists(ctx, c.cik, 1);
        listed++;
        await sql`update filing_companies set lists1_at = now() where cik = ${c.cik}`;
        if (!got.ok) {
          // As the docs pass does when a company's lists cannot be read.
          await sql`update filing_companies set pass1_done = true, facts_at = now(), facts_status = 'none' where cik = ${c.cik}`;
          continue;
        }
        if (Date.now() >= until - 5_000) break;
      } else if (c.stale) {
        const got = await refreshList(ctx, c.cik);
        refreshed++;
        await sql`update filing_companies set lists1_at = now() where cik = ${c.cik}`;
        // New papers are due again in the docs pass, which passes over a company marked done.
        if (got?.rows) await sql`update filing_companies set pass1_done = false where cik = ${c.cik}`;
        if (got?.periodic) newer++;
        if (!c.facts && !got?.periodic) continue;
        if (Date.now() >= until - 5_000) {
          // The list now reads as fresh: mark the figures as still to read, so the next call takes them.
          await sql`update filing_companies set facts_at = null where cik = ${c.cik}`;
          break;
        }
      }
      await pace();
      requests++;
      const file = await json(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik10(c.cik)}.json`);
      const compact = file ? compactFacts(file) : null;
      await sql`update filing_companies set facts_at = now(), facts_status = ${compact && Object.keys(compact).length ? "ok" : "none"} where cik = ${c.cik}`;
      if (!compact || !Object.keys(compact).length) continue;
      const filings = await sql<{ accession: string; form: string; filed: unknown; accepted_at: unknown; accepted_raw: unknown; report_date: unknown }>`select accession, form, filed, accepted_at, accepted_raw, report_date from filing_queue where cik = ${c.cik} and kind = 'periodic' order by filed`;
      const line = JSON.stringify({ cik: c.cik, symbol: c.symbol, ...(history ? { history: true as const, sales: compactTags(file, REVENUE_EVIDENCE_TAGS) } : {}), compact, filings: filings.map((f) => ({ accession: f.accession, form: f.form, filed: day(f.filed), accepted_at: trueAccepted(f), report_date: f.report_date ? day(f.report_date) : null })) } satisfies FactsLine);
      lines.push(line);
      bytes += line.length;
    }
    stop = `${bytes >= FACTS_PLAIN_CAP ? "answer size" : due.length ? "out of time or list done" : "no company due"}${listed ? ` (lists read first for ${listed} companies)` : ""}${refreshed ? ` (lists read again for ${refreshed}, ${newer} with a new 10-Q or 10-K)` : ""}`;
  } catch (e) {
    const r = await refused(sql, now, e);
    if (r) {
      stop = r;
      isRefused = true;
    } else stop = `a read failed: ${e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120)}`;
  } finally {
    await dropLease(sql);
  }
  const head = JSON.stringify({ summary: true, served: lines.length, requests, stop, refused: isRefused, version: VERSION });
  const body = gzipSync(Buffer.from([head, ...lines].join("\n") + "\n", "utf8"));
  return { ran: true, served: lines.length, requests, bytes: body.length, stop, refused: isRefused, body };
}

// ---------------------------------------------------------------- the store call (POST from the Actions job)

export type StoreBatch = {
  version: string;
  docs: Array<{ accession: string; status: "done" | "skip"; note?: string }>;
  features: Array<{ accession: string; cik: string; entry_session: string | null; f: Record<string, number | string | null> }>;
  sections: Array<{ accession: string; section: string; words: number; sentences: number; sha: string }>;
  changes: Array<{ accession: string; section: string; prior: string; shareNew: number | null; added: string[]; removed: string[] }>;
  events: Array<{ accession: string; arm: string; cik: string; entry_session: string | null; quote: string | null }>;
  /** Figures day by day (src/lib/filings/history.ts), stored only while the filings-history switch is on. */
  history: Array<{ cik: string; rows: HistoryRow[] }>;
  /** earn12: the sentence that states doubt or weak controls, picked from the whole report (src/lib/trends/picked.ts); kept only while its switch is on. */
  said?: PickedRow[];
  /** earn13: the few sentences that name another listed company (src/lib/trends/report-names.ts); kept only while its switch is on. */
  names?: NamesRow[];
};

const ACC = /^\d{10}-\d{2}-\d{6}$/;
const DAYRX = /^\d{4}-\d{2}-\d{2}$/;
export const ARMS = new Set(["GC_NEW", "MW_NEW", "RESTATE", "LATE", "AUD_RESIGN", "GC", "MW"]);
const SECTIONS = new Set(["DOC", "1A", "3", "7", "9A", "Q2", "QII1", "QII1A", "PR"]);
const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);

/** The batch as the store keeps it, or null when it is not one (anything malformed is dropped, not guessed). */
export function cleanBatch(raw: unknown): StoreBatch | null {
  const b = raw as Partial<StoreBatch> | null;
  if (!b || typeof b !== "object" || b.version !== VERSION) return null;
  const arr = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]).slice(0, 5000) : []);
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  const out: StoreBatch = {
    version: VERSION,
    docs: arr<StoreBatch["docs"][number]>(b.docs).filter((d) => ACC.test(String(d?.accession)) && (d.status === "done" || d.status === "skip")).map((d) => ({ accession: d.accession, status: d.status, note: d.note ? clip(d.note, 200) : undefined })),
    features: arr<StoreBatch["features"][number]>(b.features).filter((x) => ACC.test(String(x?.accession)) && /^\d{1,10}$/.test(String(x?.cik)) && x.f && typeof x.f === "object").map((x) => {
      const f: Record<string, number | string | null> = {};
      for (const [k, v] of Object.entries(x.f).slice(0, 60)) if (/^[a-z][a-z0-9_]{0,40}$/.test(k)) f[k] = typeof v === "string" ? clip(v, 40) : num(v);
      return { accession: x.accession, cik: String(Number(x.cik)), entry_session: DAYRX.test(String(x.entry_session)) ? String(x.entry_session) : null, f };
    }),
    sections: arr<StoreBatch["sections"][number]>(b.sections).filter((x) => ACC.test(String(x?.accession)) && SECTIONS.has(String(x.section)) && Number.isInteger(x.words) && Number.isInteger(x.sentences)).map((x) => ({ accession: x.accession, section: x.section, words: x.words, sentences: x.sentences, sha: clip(x.sha, 64) })),
    changes: arr<StoreBatch["changes"][number]>(b.changes).filter((x) => ACC.test(String(x?.accession)) && ACC.test(String(x?.prior)) && SECTIONS.has(String(x.section))).map((x) => ({ accession: x.accession, section: x.section, prior: x.prior, shareNew: num(x.shareNew), added: arr<string>(x.added).slice(0, 5).map((s) => clip(s, 600)), removed: arr<string>(x.removed).slice(0, 5).map((s) => clip(s, 600)) })),
    events: arr<StoreBatch["events"][number]>(b.events).filter((x) => ACC.test(String(x?.accession)) && ARMS.has(String(x.arm)) && /^\d{1,10}$/.test(String(x?.cik))).map((x) => ({ accession: x.accession, arm: x.arm, cik: String(Number(x.cik)), entry_session: DAYRX.test(String(x.entry_session)) ? String(x.entry_session) : null, quote: x.quote ? clip(x.quote, 600) : null })),
    history: arr<{ cik: string; v: string; rows: unknown }>(b.history).filter((x) => /^\d{1,10}$/.test(String(x?.cik)) && x.v === HISTORY_VERSION).flatMap((x) => {
      const rows = cleanHistory(x.rows);
      // An empty list says the company was read and has nothing to keep; rows that are not history rows are dropped.
      return rows ? [{ cik: String(Number(x.cik)), rows }] : [];
    }),
    said: cleanPicked(arr<unknown>((b as { said?: unknown }).said)),
    names: cleanNames(arr<unknown>((b as { names?: unknown }).names)),
  };
  return out;
}

/** Writes a cleaned batch. Feature objects are merged per filing (text and figures arrive in different calls). */
export async function storeBatch(sql: Sql, b: StoreBatch): Promise<Record<string, number>> {
  const j = (x: unknown) => JSON.stringify(x);
  const n = (r: unknown) => (r as unknown[]).length;
  const features = b.features.length
    ? n(await sql.query(
        `insert into filing_features (accession, version, cik, known_at, entry_session, f)
         select x.accession, $2, x.cik, ${trueAcceptedSql("q")}, x.entry_session, x.f from jsonb_to_recordset($1::jsonb) as x(accession text, cik text, entry_session date, f jsonb)
           join filing_queue q on q.accession = x.accession
         on conflict (accession, version) do update set f = filing_features.f || excluded.f, entry_session = coalesce(excluded.entry_session, filing_features.entry_session), written_at = now()
         returning accession`,
        [j(b.features), VERSION],
      ))
    : 0;
  const sections = b.sections.length
    ? n(await sql.query(
        `insert into filing_sections (accession, section, words, sentences, sha) select accession, section, words, sentences, sha from jsonb_to_recordset($1::jsonb) as x(accession text, section text, words int, sentences int, sha text)
         on conflict (accession, section) do update set words = excluded.words, sentences = excluded.sentences, sha = excluded.sha returning accession`,
        [j(b.sections)],
      ))
    : 0;
  const changes = b.changes.length
    ? n(await sql.query(
        `insert into filing_changes (accession, section, prior_accession, share_new, added, removed) select accession, section, prior, "shareNew", added, removed from jsonb_to_recordset($1::jsonb) as x(accession text, section text, prior text, "shareNew" float8, added jsonb, removed jsonb)
         on conflict (accession, section) do update set prior_accession = excluded.prior_accession, share_new = excluded.share_new, added = excluded.added, removed = excluded.removed, written_at = now() returning accession`,
        [j(b.changes)],
      ))
    : 0;
  const events = b.events.length
    ? n(await sql.query(
        `insert into filing_events (accession, arm, cik, accepted_at, entry_session, quote)
         select x.accession, x.arm, x.cik, ${trueAcceptedSql("q")}, x.entry_session, x.quote from jsonb_to_recordset($1::jsonb) as x(accession text, arm text, cik text, entry_session date, quote text)
           join filing_queue q on q.accession = x.accession
         on conflict (accession, arm) do nothing returning accession`,
        [j(b.events)],
      ))
    : 0;
  const docs = b.docs.length
    ? n(await sql.query(
        `update filing_queue q set status = x.status, done_at = coalesce(q.done_at, now()), note = coalesce(x.note, q.note) from jsonb_to_recordset($1::jsonb) as x(accession text, status text, note text) where q.accession = x.accession returning q.accession`,
        [j(b.docs)],
      ))
    : 0;
  let history = 0;
  if (b.history.length && (await historyOpen(sql)))
    for (const h of b.history) {
      await sql`
        insert into filing_history (cik, version, days, first_day, last_day, rows, read_at)
        values (${h.cik}, ${storedVersion(h.rows)}, ${h.rows.length}, ${h.rows[0]?.[0] ?? null}::date, ${h.rows.at(-1)?.[0] ?? null}::date, ${j(h.rows)}::jsonb, now())
        on conflict (cik) do update set version = case when excluded.version = ${HISTORY_VERSION} and filing_history.version = ${HISTORY_VERSION} and filing_history.days > 0 then ${HISTORY_ASKED_TWICE} else excluded.version end, days = excluded.days, first_day = excluded.first_day, last_day = excluded.last_day, rows = excluded.rows, read_at = now()
          where excluded.days > 0 or filing_history.days = 0`; // an empty read never replaces kept figures
      // ... and a company asked again that gave nothing new is not asked a third time.
      if (!h.rows.length) await sql`update filing_history set version = ${HISTORY_ASKED_TWICE} where cik = ${h.cik} and days > 0 and version = ${HISTORY_VERSION}`;
      history++;
    }
  const said = b.said?.length ? await (await import("../trends/picked.server.ts")).keepPicked(sql, b.said) : 0;
  const names = b.names?.length ? await (await import("../trends/report-names.server.ts")).keepNames(sql, b.names) : 0;
  return { features, sections, changes, events, docs, ...(history ? { history } : {}), ...(said ? { said } : {}), ...(names ? { names } : {}) };
}

// ---------------------------------------------------------------- figures back to 2009 (buys2)

/** Whether the job should compute and send figures day by day: the owner's switch, and room under the table's own cap. */
async function historyOpen(sql: Sql): Promise<boolean> {
  const { readSwitch } = await import("../history/switches.ts");
  if (!(await readSwitch(sql, "filings-history"))) return false;
  const [s] = await sql<{ b: number }>`select pg_total_relation_size('filing_history'::regclass)::float8 as b`;
  return Number(s?.b ?? 0) <= HISTORY_CAP_BYTES;
}

/** What switching the history on would ask, and where it stands. Asks no outside host and writes nothing. */
export async function historyDry(sql: Sql): Promise<Record<string, unknown>> {
  const { readSwitch } = await import("../history/switches.ts");
  const [n] = await sql<{ due: number; held: number; empty: number; again: number; sales: number; days: number; first: unknown; last: unknown; bytes: number }>`
    select (select count(*) from filing_companies c where c.facts_status = 'ok' and not exists (select 1 from filing_history h where h.cik = c.cik))::int as due,
      (select count(*) from filing_history where days > 0)::int as held, (select count(*) from filing_history where days = 0)::int as empty,
      (select count(*) from filing_history h join filing_companies c on c.cik = h.cik where c.facts_status = 'ok' and h.days > 0 and h.version = ${HISTORY_VERSION})::int as again,
      (select count(*) from filing_history where days > 0 and version = ${HISTORY_WITH_SALES})::int as sales, (select coalesce(sum(days), 0) from filing_history)::int as days,
      (select min(first_day) from filing_history) as first, (select max(last_day) from filing_history) as last, pg_total_relation_size('filing_history'::regclass)::float8 as bytes`;
  const due = Number(n?.due ?? 0), held = Number(n?.held ?? 0), again = Number(n?.again ?? 0), bytes = Number(n?.bytes ?? 0);
  return {
    on: await readSwitch(sql, "filings-history"), readerOn: await readSwitch(sql, "filings"), requestsLeft: due, companiesHeld: held, companiesWithNone: Number(n?.empty ?? 0), companyDays: Number(n?.days ?? 0),
    // rows with every sales heading's twelve months, and the companies kept before that, read once more after all others
    companiesWithSales: Number(n?.sales ?? 0), readAgainLeft: again,
    from: n?.first ? day(n.first) : null, to: n?.last ? day(n.last) : null, bytes, bytesWhenFull: held ? Math.round((bytes / held) * (held + due)) : null, capBytes: HISTORY_CAP_BYTES,
    halfHoursLeft: Math.ceil((due + again) / FACTS_PER_CALL),
  };
}

export const HISTORY_EXPORT_COMPANIES = 500, HISTORY_EXPORT_WITH_SALES = 150;
/** One part of the history export: gzipped JSON lines, a company a line, in CIK order; null past the end. Without `withSales` the rows are the four values the registered study reads. */
export async function historyPart(sql: Sql, part: number, withSales = false): Promise<Buffer | null> {
  const size = withSales ? HISTORY_EXPORT_WITH_SALES : HISTORY_EXPORT_COMPANIES;
  const rows = await sql<{ cik: string; symbol: string | null; version: string; rows: unknown }>`
    select h.cik, c.symbol, h.version, h.rows from filing_history h left join filing_companies c on c.cik = h.cik
    order by h.cik offset ${part * size} limit ${size}`;
  if (!rows.length) return null;
  return gzipSync(Buffer.from(rows.map((r) => JSON.stringify({ cik: r.cik, symbol: r.symbol, v: r.version, rows: withSales ? asJson(r.rows) : asJson<HistoryRow[]>(r.rows).map((x) => x.slice(0, 4)) })).join("\n") + "\n", "utf8"));
}

// ---------------------------------------------------------------- status and export

export async function filingsStatus(sql: Sql, now: number): Promise<Record<string, unknown>> {
  const { readSwitch } = await import("../history/switches.ts");
  const { secPausedAt } = await import("../company-fundamentals.server.ts");
  const [cos] = await sql<Record<string, number>>`select count(*)::int as companies, count(*) filter (where lists1_at is not null)::int as lists1, count(*) filter (where pass1_done)::int as pass1_done, count(*) filter (where lists2_at is not null)::int as lists2, count(*) filter (where pass2_done)::int as pass2_done, count(*) filter (where facts_status = 'ok')::int as facts_ok from filing_companies`;
  const queue = await sql<{ pass: number; status: string; kind: string; n: number }>`select pass, status, kind, count(*)::int as n from filing_queue group by 1, 2, 3 order by 1, 2, 3`;
  const [feat] = await sql<{ n: number; newest: unknown }>`select count(*)::int as n, max(written_at) as newest from filing_features`;
  const [ev] = await sql<{ n: number }>`select count(*)::int as n from filing_events`;
  const [secCov] = await sql<{ n: number; of: number }>`select (select count(distinct cik) from sec_filings)::int as n, (select count(distinct ltrim(cik, '0')) from securities where active and kind in ('s', 'a') and cik is not null)::int as of`;
  // earn1: what the registered tests still wait for, counted by the papers their own dates name (scripts/filings-score-lib.mjs
  // readiness). "Every company marked done" is never true for long: a company with a new paper is marked open again.
  const [w] = await sql<Record<string, number>>`
    select count(*) filter (where q.pass = 1 and q.kind in ('periodic', 'auditor', 'event') and q.filed <= '2026-10-31')::int as papers, count(*) filter (where q.pass = 1 and q.kind = 'pr' and q.filed <= '2026-09-30')::int as releases,
      count(*) filter (where q.pass = 2)::int as older, (select count(*) from filing_companies where lists1_at is null)::int as "listsUnread", (select count(*) from filing_companies where lists2_at is null)::int as "olderListsUnread", (select count(*) from filing_companies where facts_at is null)::int as "factsUnread",
      (select count(*) from filing_companies where facts_status = 'ok' and lists2_at > facts_at)::int as "figuresBeforeOlderLists"
    from filing_queue q where q.status = 'due' or (q.status = 'served' and q.tries < 3) or (q.status = 'done' and q.note = ${EARLY})`;
  const paused = await secPausedAt(sql, now);
  return {
    waiting: { papers: Number(w?.papers ?? 0), releases: Number(w?.releases ?? 0), older: Number(w?.older ?? 0), listsUnread: Number(w?.listsUnread ?? 0), olderListsUnread: Number(w?.olderListsUnread ?? 0), factsUnread: Number(w?.factsUnread ?? 0), figuresBeforeOlderLists: Number(w?.figuresBeforeOlderLists ?? 0) },
    bytes: await tableBytes(sql), capBytes: SIZE_CAP_BYTES,
    on: await readSwitch(sql, "filings"), pausedUntil: paused != null ? new Date(paused + 86_400_000).toISOString() : null,
    companies: cos, queue, features: { rows: feat?.n ?? 0, newest: iso(feat?.newest) }, events: ev?.n ?? 0,
    secFilingLists: { companiesHeld: secCov?.n ?? 0, of: secCov?.of ?? 0 },
  };
}

export const EXPORT_ROWS = 20_000;

/** One part of the scoring export: every filing with features or an event (a late notice has only the event), its facts, gzipped JSON lines, in accession order. */
export async function exportPart(sql: Sql, part: number): Promise<Buffer | null> {
  const rows = await sql<Record<string, unknown>>`
    select q.accession, q.cik, c.symbol, q.form, q.kind, q.filed, q.accepted_at, q.accepted_raw, q.report_date,
      coalesce(f.entry_session, (select min(e.entry_session) from filing_events e where e.accession = q.accession)) as entry_session,
      coalesce(f.f, '{}'::jsonb) as f
    from filing_queue q
    left join filing_features f on f.accession = q.accession and f.version = ${VERSION}
    left join filing_companies c on c.cik = q.cik
    where f.accession is not null or exists (select 1 from filing_events e where e.accession = q.accession)
    order by q.accession offset ${part * EXPORT_ROWS} limit ${EXPORT_ROWS}`;
  if (!rows.length) return null;
  const evs = await sql<Record<string, unknown>>`select accession, arm, entry_session from filing_events where accession = any(${rows.map((r) => String(r.accession))}::text[])`;
  const byAcc = new Map<string, string[]>();
  for (const e of evs) byAcc.set(String(e.accession), [...(byAcc.get(String(e.accession)) ?? []), String(e.arm)]);
  // The time and the session are worked out here, so the export is right whether or not a row's columns are mended yet.
  const lines = rows.map(({ accepted_raw, ...r }) => { const at = trueAccepted({ accepted_at: r.accepted_at, accepted_raw }); return JSON.stringify({ ...r, filed: day(r.filed), accepted_at: at, report_date: r.report_date ? day(r.report_date) : null, entry_session: r.entry_session ? (at ? entrySession(Date.parse(at)) : day(r.entry_session)) : null, f: asJson(r.f), arms: byAcc.get(String(r.accession)) ?? [] }); });
  return gzipSync(Buffer.from(lines.join("\n") + "\n", "utf8"));
}
