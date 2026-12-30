// The SEC filing list and Form 4 transactions kept as history (datafound stage C; migration 0089, pure parts in
// digest.ts). Two ways in:
//   1. keepFilings / keepInsider are called with what the site's existing readers already fetched (cheap context and
//      insider filings): no extra request.
//   2. runSecBackfill, the collector step "sec filings", OFF until the owner switches it on (switches.ts): the scan's companies the store does not hold yet, one filing
//      list each (data.sec.gov/submissions), paced 250 ms apart, at most BACKFILL_PER_RUN a run, through the site's
//      one SEC request helper (contact header; a 403 or 429 writes the shared SEC pause and every SEC reader stops
//      for a day). Nothing is asked without the contact header. It stops when the table passes SIZE_CAP_BYTES.
//      sig16 (owner yes 2026-12-26): it keeps each list's SIC code (and its words) from the same reply, in its own kv
//      state, for the blank-check corpus test (register 2026-12-26-sig16-corpus-sic-source); the trust band's companies
//      ($9.50 to $12.50 on the newest Screener session) go first. Past the cap it asks only the band's companies whose
//      code is not kept, for the code alone (no filing stored), at the same count a run and the same pace.
import { digestFilings, insiderRows } from "./digest.ts";
import type { Form4Doc, Form4Ref } from "../outside/sec-form4.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const BACKFILL_KEY = "sec-filings-backfill";
export const BACKFILL_PER_RUN = 30;
/** A company whose list was read is asked again after this long (new filings come in through the daily readers). */
const AGAIN_MS = 30 * 86_400_000;
export const SIZE_CAP_BYTES = 600 * 1024 * 1024;
const CHUNK = 2000;
/** buys8: how many of a run's lists may be those of companies that left the exchanges. */
export const ENDING_PER_RUN = 10;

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

type Deps = { force?: boolean; submissions?: (cik: string) => Promise<unknown | null>; pace?: () => Promise<void>; now?: number; contact?: boolean; cap?: number };

/** sig16: the SIC code a filing list states and its words, as the backfill keeps them ([code, words]; a list stating no code keeps [null, null]). */
export type KeptSic = [string | null, string | null];
export type BackfillState = { read?: Record<string, number>; sic?: Record<string, KeptSic> };

/** The SIC code and its words from a submissions reply (the Form 4 reader's reading of the same fields, insider-filings.server.ts). */
export function sicOfList(json: unknown): KeptSic {
  const head = (json ?? {}) as { sic?: unknown; sicDescription?: unknown };
  const code = typeof head.sic === "string" && /^\d{3,4}$/.test(head.sic.trim()) ? head.sic.trim() : typeof head.sic === "number" && Number.isInteger(head.sic) && head.sic > 0 ? String(head.sic) : null;
  return [code, code && typeof head.sicDescription === "string" ? head.sicDescription.slice(0, 80) : null];
}

/** sig16: the CIKs of the trust band's stocks and ADRs on the newest Screener session (sig12 hand.ts's $9.50 to $12.50), through the security master. */
export async function bandCiks(sql: Sql): Promise<Set<string>> {
  const { TRUST_HIGH, TRUST_LOW } = await import("../sig12/hand.ts");
  const rows = await sql<{ cik: string }>`
    select distinct s.cik from screener_rows r
    join security_ids i on i.scheme = 'yahoo' and i.valid_to is null and upper(i.value) = r.symbol
    join securities s on s.security_id = i.security_id
    where r.day = (select max(day) from screener_rows where kind in ('stock', 'adr')) and r.kind in ('stock', 'adr')
      and r.close >= ${TRUST_LOW} and r.close <= ${TRUST_HIGH} and s.cik is not null`;
  return new Set(rows.map((r) => String(r.cik)));
}

/** The order the backfill asks in: the band's companies whose code is not kept (or that are due), then the other due companies; past the cap, the first group only. */
export function backfillQueue(ciks: readonly string[], band: ReadonlySet<string>, state: BackfillState, now: number, full: boolean): string[] {
  const read = state.read ?? {};
  const sic = state.sic ?? {};
  const due = (c: string) => !(read[c] && now - read[c] < AGAIN_MS);
  const first = ciks.filter((c) => band.has(c) && (!(c in sic) || (!full && due(c))));
  if (full) return first;
  const ahead = new Set(first);
  return [...first, ...ciks.filter((c) => !ahead.has(c) && due(c))];
}

/** The collector step "sec filings". */
export async function runSecBackfill(sql: Sql, until: number, deps: Deps = {}): Promise<string> {
  const now = deps.now ?? Date.now();
  const { OFF_WORDS, readSwitch } = await import("./switches.ts");
  if (!deps.force && !(await readSwitch(sql, "sec-filings"))) return `sec filings: ${OFF_WORDS} (switch: /api/jobs?mode=sec-filings-on)`;
  const { secHeaders } = await import("../outside/sec-contact.ts");
  if (!(deps.contact ?? secHeaders() != null)) return "sec filings: not asked (no SEC contact header set)";
  const { secPausedAt, noteSecRefusal } = await import("../company-fundamentals.server.ts");
  if ((await secPausedAt(sql, now)) != null) return "sec filings: the SEC paused reads after a refusal";
  const capWords = `the table is past ${(deps.cap ?? SIZE_CAP_BYTES) / 1024 / 1024} MB; the backfill stops (owner decision to raise it)`;
  const full = (await secFilingsCap(sql, deps.cap)).full;
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${BACKFILL_KEY}`;
  const raw = kept?.value;
  const state = ((typeof raw === "string" ? JSON.parse(raw) : raw) as BackfillState | null) ?? {};
  const read = state.read ?? {};
  const sic = state.sic ?? {};
  // The scan's companies (active stocks and ADRs with a CIK), in CIK order; the trust band's first (sig16).
  const todo = await sql<{ cik: string }>`
    select s.cik from securities s
    where s.active and s.kind in ('s', 'a') and s.cik is not null
    group by s.cik order by s.cik`;
  const band = await bandCiks(sql).catch(() => new Set<string>());
  const ciks = todo.map((r) => r.cik);
  // buys8: companies that left the exchanges come first, at most ENDING_PER_RUN of the run's lists, also past the cap
  // (their lists go to stopped_listings, a few forms each; sec_filings does not grow). The count a run does not change.
  const today = new Date(now).toISOString().slice(0, 10);
  const { endingListsDue, noteEndingList } = await import("../buys8/stopped.server.ts");
  const ending = await endingListsDue(sql, today, ENDING_PER_RUN).catch(() => [] as string[]);
  const endingSet = new Set(ending);
  const due = [...ending, ...backfillQueue(ciks, band, { read, sic }, now, full).filter((c) => !endingSet.has(c))];
  const bandLeft = (q: readonly string[]) => q.filter((c) => band.has(c) && !(c in sic)).length;
  if (full && !due.length) return `sec filings: ${capWords}; the band's SIC codes are kept (${ciks.filter((c) => band.has(c)).length} companies)`;
  if (!due.length) return `sec filings: all ${todo.length} companies read in the last 30 days`;
  const { fetchSubmissions, makePacer } = await import("../outside/sec-form4.ts");
  const { SecRefused } = await import("../outside/sec-facts.ts");
  const submissions = deps.submissions ?? ((cik: string) => fetchSubmissions(cik));
  const pace = deps.pace ?? makePacer(250);
  let asked = 0;
  let added = 0;
  let empty = 0;
  let codes = 0;
  let ended = 0;
  let stop = "";
  let on: string | null = null;
  try {
    for (const cik of due.slice(0, BACKFILL_PER_RUN)) {
      if (until - Date.now() < 4_000) {
        stop = "; out of time";
        break;
      }
      await pace();
      asked++;
      on = cik;
      const json = await submissions(cik.padStart(10, "0"));
      if (endingSet.has(cik)) {
        await noteEndingList(sql, cik, json ?? null, today);
        ended++;
        continue;
      }
      if (json) {
        // Past the cap the list is asked for its code only: nothing is added to sec_filings, and the company stays due.
        if (!full) added += await keepFilings(sql, cik, json);
        sic[cik] = sicOfList(json);
        if (sic[cik][0]) codes++;
      } else {
        empty++;
        // Past the cap a list the SEC does not answer is kept as "no code", so the band lane cannot ask it every run.
        if (full) sic[cik] = [null, null];
      }
      if (!full) read[cik] = now;
    }
  } catch (e) {
    if (e instanceof SecRefused) {
      await noteSecRefusal(sql, now, e.status);
      // audit32: a refused list is kept as "not answered", or it would be first in line again after the pause.
      if (e.status === 403 && on) {
        if (endingSet.has(on)) await noteEndingList(sql, on, null, today);
        else {
          read[on] = now;
          sic[on] ??= [null, null];
        }
      }
      stop = `; the SEC refused (${e.status}): every SEC reader paused for a day`;
    } else stop = "; a read did not answer";
  }
  await sql`insert into kv (key, value, at) values (${BACKFILL_KEY}, ${JSON.stringify({ read, sic })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  const band$ = `${bandLeft(due)} of ${ciks.filter((c) => band.has(c)).length} $9.50-$12.50 companies without a kept SIC code left`;
  const ended$ = ended ? `; ${ended} lists of companies that left the exchanges read for why` : "";
  if (full) return `sec filings: ${capWords}: ${asked - ended} band companies asked for their SIC code only (no filing stored), ${codes} codes kept, ${empty} lists not read, ${band$}${ended$}${stop}`;
  return `sec filings: ${asked} companies asked, ${added} filings added, ${codes} SIC codes kept, ${empty} lists not read, ${due.length - asked} left (${band$})${ended$}${stop}`;
}

