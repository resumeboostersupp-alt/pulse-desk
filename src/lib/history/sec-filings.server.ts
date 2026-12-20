// The SEC filing list and Form 4 transactions kept as history (datafound stage C; migration 0089, pure parts in
// digest.ts). Two ways in:
//   1. keepFilings / keepInsider are called with what the site's existing readers already fetched (cheap context and
//      insider filings): no extra request.
//   2. runSecBackfill, the collector step "sec filings", OFF until the owner switches it on (switches.ts): the scan's companies the store does not hold yet, one filing
//      list each (data.sec.gov/submissions), paced 250 ms apart, at most BACKFILL_PER_RUN a run, through the site's
//      one SEC request helper (contact header; a 403 or 429 writes the shared SEC pause and every SEC reader stops
//      for a day). Nothing is asked without the contact header. It stops when the table passes SIZE_CAP_BYTES.
import { digestFilings, insiderRows } from "./digest.ts";
import type { Form4Doc, Form4Ref } from "../outside/sec-form4.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const BACKFILL_KEY = "sec-filings-backfill";
export const BACKFILL_PER_RUN = 30;
/** A company whose list was read is asked again after this long (new filings come in through the daily readers). */
const AGAIN_MS = 30 * 86_400_000;
export const SIZE_CAP_BYTES = 400 * 1024 * 1024;
const CHUNK = 2000;

/**
 * The size of sec_filings against SIZE_CAP_BYTES. Every backfill that stores whole filing lists asks this first and
 * pauses past the cap (pipeline2, 2026-12-19: the small-deals 12-month backfill called keepFilings directly and grew
 * the table about 72 MB a day past the cap the history backfill keeps). Stored rows are kept; only growth stops.
 */
export async function secFilingsCap(sql: Sql, cap: number = SIZE_CAP_BYTES): Promise<{ full: boolean; bytes: number; cap: number; words: string }> {
  const [size] = await sql<{ b: number }>`select pg_total_relation_size('sec_filings')::float8 as b`.catch(() => [{ b: 0 }]);
  const bytes = Number(size?.b ?? 0);
  const mb = (n: number) => Math.round(n / 1048576);
  const full = bytes > cap;
  return { full, bytes, cap, words: full ? `the stored filing lists are ${mb(bytes)} MB, past the ${mb(cap)} MB cap: new lists paused (stored rows kept; raising the cap is an integrator decision)` : `the stored filing lists are ${mb(bytes)} MB of the ${mb(cap)} MB cap` };
}

export async function keepFilings(sql: Sql, cik: string, json: unknown): Promise<number> {
  // pipeline3: sec_filings' declared shape (ingest/door.ts SEC_FILING); a malformed accession or an impossible date is
  // quarantined, never stored (the accession is the table's key, so a bad one would sit there for good).
  const [{ SEC_FILING, sortAtDoor }, { quarantine }] = await Promise.all([import("../ingest/door.ts"), import("../ingest/door.server.ts")]);
  const door = sortAtDoor(SEC_FILING, digestFilings(cik, json), { now: Date.now() });
  if (door.bad.length) await quarantine(sql, SEC_FILING.dataset, "sec-submissions", door.bad);
  const rows = door.good;
  let n = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const got = await sql.query(
      `insert into sec_filings (cik, accession, form, filed, accepted_at, accepted_raw, report_date, items, primary_doc)
       select cik, accession, form, filed, accepted_at, accepted_raw, report_date, items, primary_doc from jsonb_to_recordset($1::jsonb)
         as x(cik text, accession text, form text, filed date, accepted_at timestamptz, accepted_raw text, report_date date, items text, primary_doc text)
       on conflict (accession) do nothing returning accession`,
      [JSON.stringify(rows.slice(i, i + CHUNK))],
    );
    n += (got as unknown[]).length;
  }
  // owneryes (owner 2026-12-14, companies' own newsrooms): the company's website from the same record, kept once.
  const nr = await import("../smalldeals/newsrooms.server.ts");
  await nr.noteSite(sql, cik, nr.siteFromSubmissions(json), "sec").catch(() => undefined);
  return n;
}

export async function keepInsider(sql: Sql, symbol: string, cik: string | null, refs: readonly Form4Ref[], docs: Record<string, Form4Doc | null>): Promise<number> {
  const rows = insiderRows(symbol, cik, refs, docs);
  if (!rows.length) return 0;
  const got = await sql.query(
    `insert into insider_trades (accession, seq, symbol, cik, filed, owner, role, trade_day, code, acquired, shares, price, owned_after, direct, plan)
     select accession, seq, symbol, cik, filed, owner, role, trade_day, code, acquired, shares, price, owned_after, direct, plan from jsonb_to_recordset($1::jsonb)
       as x(accession text, seq int, symbol text, cik text, filed date, owner text, role text, trade_day date, code text, acquired boolean, shares float8, price float8, owned_after float8, direct boolean, plan boolean)
     on conflict (accession, seq) do nothing returning accession`,
    [JSON.stringify(rows)],
  );
  return (got as unknown[]).length;
}

type Deps = { force?: boolean; submissions?: (cik: string) => Promise<unknown | null>; pace?: () => Promise<void>; now?: number; contact?: boolean };

/** The collector step "sec filings". */
export async function runSecBackfill(sql: Sql, until: number, deps: Deps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const { OFF_WORDS, readSwitch } = await import("./switches.ts");
  if (!deps.force && !(await readSwitch(sql, "sec-filings"))) return `sec filings: ${OFF_WORDS} (switch: /api/jobs?mode=sec-filings-on)`;
  const { secHeaders } = await import("../outside/sec-contact.ts");
  if (!(deps.contact ?? secHeaders() != null)) return "sec filings: not asked (no SEC contact header set)";
  const { secPausedAt, noteSecRefusal } = await import("../company-fundamentals.server.ts");
  if ((await secPausedAt(sql, now)) != null) return "sec filings: the SEC paused reads after a refusal";
  if ((await secFilingsCap(sql)).full) return `sec filings: the table is past ${SIZE_CAP_BYTES / 1024 / 1024} MB; the backfill stops (owner decision to raise it)`;
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${BACKFILL_KEY}`;
  const raw = kept?.value;
  const state = ((typeof raw === "string" ? JSON.parse(raw) : raw) as { read?: Record<string, number> } | null) ?? {};
  const read = state.read ?? {};
  // The scan's companies (active stocks and ADRs with a CIK), in CIK order.
  const todo = await sql<{ cik: string }>`
    select s.cik from securities s
    where s.active and s.kind in ('s', 'a') and s.cik is not null
    group by s.cik order by s.cik`;
  const due = todo.map((r) => r.cik).filter((c) => !(read[c] && now - read[c] < AGAIN_MS));
  if (!due.length) return `sec filings: all ${todo.length} companies read in the last 30 days`;
  const { fetchSubmissions, makePacer } = await import("../outside/sec-form4.ts");
  const { SecRefused } = await import("../outside/sec-facts.ts");
  const submissions = deps.submissions ?? ((cik: string) => fetchSubmissions(cik));
  const pace = deps.pace ?? makePacer(250);
  let asked = 0;
  let added = 0;
  let empty = 0;
  let stop = "";
  try {
    for (const cik of due.slice(0, BACKFILL_PER_RUN)) {
      if (until - Date.now() < 4_000) {
        stop = "; out of time";
        break;
      }
      await pace();
      asked++;
      const json = await submissions(cik.padStart(10, "0"));
      if (json) added += await keepFilings(sql, cik, json);
      else empty++;
      read[cik] = now;
    }
  } catch (e) {
    if (e instanceof SecRefused) {
      await noteSecRefusal(sql, now, e.status);
      stop = `; the SEC refused (${e.status}): every SEC reader paused for a day`;
    } else stop = "; a read did not answer";
  }
  await sql`insert into kv (key, value, at) values (${BACKFILL_KEY}, ${JSON.stringify({ read })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `sec filings: ${asked} companies asked, ${added} filings added, ${empty} lists not read, ${due.length - asked} left${stop}`;
}
