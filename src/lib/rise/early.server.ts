// rise3-a: the collector step "filings before 2019" (research/rise/backfill-plan.md). OFF until the owner switches it on
// (/api/jobs?mode=filings-before-2019-on). Each run takes the next companies, those of EARLY_FIRST first, reads each one's
// filing list and then only the older pages that touch 2011 to 2018, keeps [day, kind] in one packed row and forgets the
// page. Every request goes through the site's one SEC helper, 250 ms apart, with the contact header; a 403 or 429 writes
// the shared pause and every SEC reader stops for a day. Its answers are counts.
import type { Sql } from "../db.ts";
import { trueAcceptedSql } from "../filings/clock.ts";
import { EARLY_FIRST } from "./early-first.ts";
import * as E from "./early.ts";

/** Most companies a run (the plan's step 1); the time limit usually comes first. */
export const PER_RUN = 120;
/** A company with more older pages than this (banks that file notes daily) is marked and left out: it would eat whole runs. */
export const MOST_PAGES = 15;
/** A company not read in full is asked again after three days, and not a fifth time. */
export const AGAIN_MS = 3 * 86_400_000, TRIES = 4;
export const SIZE_CAP_BYTES = 40 * 1024 * 1024;
/** Time left under which no further request starts (one request may take 15 s before it is given up). */
const ROOM_MS = 5_000;
/** This many companies in a row whose list does not answer end the run: the SEC or the way to it is down, not the companies. */
const SILENT = 3;
const TOO_MANY = "too many pages";
/** A company one of whose pages the SEC refused (403). It waits as any company not read in full does. */
export const REFUSED = "the SEC refused a page (403)";
/** earn3: a company whose times do not fit the SEC's hours is marked, never kept with days worked out from them. */
export const CLOCK_DOUBT = "times outside the SEC's hours";

type Deps = { now?: number; clock?: () => number; contact?: boolean; list?: (cik10: string) => Promise<unknown | null>; page?: (name: string) => Promise<unknown | null>; pace?: () => Promise<void>; cap?: number };
type Company = { cik: string; first: boolean };

/** Today's listed stocks and ADRs with an SEC number whose stored prices begin by 2018, the first list's ahead. */
async function companies(sql: Sql): Promise<Company[]> {
  const rows = await sql<{ cik: string; names: string[] }>`
    select s.cik, array_agg(distinct b.symbol) as names from securities s
    join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo' and i.valid_to is null
    join marketstack_bars b on b.symbol = replace(upper(i.value), '-', '.')
    where s.active and s.kind in ('s', 'a') and s.cik is not null and b.first_day <= ${E.STUDY_TO}::date
    group by s.cik order by s.cik`;
  const all = rows.map((r) => ({ cik: String(r.cik), first: r.names.some((x) => EARLY_FIRST.has(x)) }));
  return [...all.filter((c) => c.first), ...all.filter((c) => !c.first)];
}
/**
 * How a kept row's days were worked out. 1: from the SEC's times read 4 to 5 hours late (every row written before earn3);
 * 2: from the right ones. Only days are kept, so a row of 1 cannot be mended: its company is read again.
 */
export const CLOCK = 2;
type Held = { cik: string; why: string | null; tries: number; at: number; old?: boolean };
async function held(sql: Sql): Promise<Map<string, Held>> {
  const rows = await sql<{ cik: string; why: string | null; tries: number; at: number; clock: number }>`select cik, why, tries, clock, (extract(epoch from read_at) * 1000)::float8 as at from early_filings`;
  return new Map(rows.map((r) => [String(r.cik), { cik: String(r.cik), why: r.why, tries: Number(r.tries), at: Number(r.at), old: Number(r.clock) < CLOCK }]));
}
/** Companies never asked or read on the late clock, then those not read in full that are due again. */
export function queue(all: readonly Company[], have: ReadonlyMap<string, Held>, now: number): string[] {
  const again = (h: Held) => h.why != null && h.why !== TOO_MANY && h.tries < TRIES && now - h.at >= AGAIN_MS;
  const unread = (c: Company) => { const h = have.get(c.cik); return h == null || h.old === true; };
  return [...all.filter(unread), ...all.filter((c) => { const h = have.get(c.cik); return h != null && !unread(c) && again(h); })].map((c) => c.cik);
}

const sizeOf = async (sql: Sql) => Number((await sql<{ b: number }>`select pg_total_relation_size('early_filings')::float8 as b`)[0].b);

/** What the step would do and what it has done: counts only, no request. */
export async function earlyStatus(sql: Sql, now = Date.now()) {
  const { readSwitch } = await import("../history/switches.ts");
  const { secHeaders } = await import("../outside/sec-contact.ts");
  const { secPausedAt } = await import("../company-fundamentals.server.ts");
  const all = await companies(sql), have = await held(sql), due = queue(all, have, now), full = (c: Company) => { const h = have.get(c.cik); return h != null && h.why === null && !h.old; }, first = all.filter((c) => c.first);
  const [t] = await sql<{ rows: number; n: number; pages: number }>`select count(*)::int as rows, coalesce(sum(n), 0)::int as n, coalesce(sum(pages_read), 0)::int as pages from early_filings`;
  const why = await sql<{ why: string; n: number }>`select why, count(*)::int as n from early_filings where why is not null group by why order by why`;
  return {
    on: await readSwitch(sql, "filings-before-2019"), contactSet: secHeaders() != null, secPaused: (await secPausedAt(sql, now)) != null,
    companies: all.length, readInFull: all.filter(full).length, firstList: { names: EARLY_FIRST.size, companies: first.length, readInFull: first.filter(full).length },
    readAgainForTheClock: all.filter((c) => have.get(c.cik)?.old).length, dueNow: due.length, leastRequestsLeft: due.length, notReadInFull: Object.fromEntries(why.map((r) => [r.why, Number(r.n)])),
    kept: { rows: Number(t.rows), daysAndKinds: Number(t.n), olderPagesRead: Number(t.pages), bytes: await sizeOf(sql) },
  };
}

/** The collector step. */
export async function runEarlyFilings(sql: Sql, until: number, deps: Deps = {}): Promise<string> {
  const say = (s: string) => `filings before 2019: ${s}`, clock = deps.clock ?? Date.now, now = deps.now ?? Date.now();
  const { OFF_WORDS, readSwitch } = await import("../history/switches.ts");
  if (!(await readSwitch(sql, "filings-before-2019"))) return say(`${OFF_WORDS} (switch: /api/jobs?mode=filings-before-2019-on)`);
  const { secHeaders } = await import("../outside/sec-contact.ts");
  if (!(deps.contact ?? secHeaders() != null)) return say("not asked (no SEC contact header set)");
  const { noteSecRefusal, secPausedAt } = await import("../company-fundamentals.server.ts");
  if ((await secPausedAt(sql, now)) != null) return say("the SEC paused reads after a refusal");
  const cap = deps.cap ?? SIZE_CAP_BYTES;
  if ((await sizeOf(sql)) > cap) return say(`the table is past ${Math.round(cap / 1048576)} MB; the step stops`);
  const due = queue(await companies(sql), await held(sql), now);
  if (!due.length) return say("every company is read, or waits to be asked again");
  const { fetchSubmissions, makePacer } = await import("../outside/sec-form4.ts");
  const { SecRefused, secRequest } = await import("../outside/sec-facts.ts");
  const list = deps.list ?? ((c: string) => fetchSubmissions(c)), pace = deps.pace ?? makePacer(250);
  const page = deps.page ?? (async (name: string) => { const r = await secRequest(`https://data.sec.gov/submissions/${name}`); return r ? r.json() : null; });
  let asking: string | null = null, silent = 0, requests = 0, whole = 0, kept = 0, timed = 0, outside = 0, stop = "";
  const marked: Record<string, number> = {};
  /** One request in its turn. "late" when no time is left; null when it did not answer. A refusal is thrown on. */
  const ask = async (get: () => Promise<unknown | null>): Promise<unknown | null | "late"> => {
    await pace();
    if (until - clock() < ROOM_MS) return "late";
    requests++;
    try { return await get(); } catch (e) { if (e instanceof SecRefused) throw e; return null; }
  };
  try {
    for (const cik of due.slice(0, PER_RUN)) {
      asking = cik;
      const cik10 = cik.padStart(10, "0"), json = await ask(() => list(cik10));
      if (json === "late") { stop = "; out of time"; break; }
      const pages = json == null ? null : E.olderPages(cik10, json), hours: E.Hours = { timed: 0, outside: 0 }, recent = pages && E.readPage((json as { filings: { recent: unknown } }).filings.recent, hours), want = pages ? E.studyPages(pages) : [];
      const rows = [...(recent ?? [])];
      let read = 0, late = false, why: string | null = json == null ? "list not read" : !pages || !recent ? "list not understood" : want.length > MOST_PAGES ? TOO_MANY : null;
      for (const p of why ? [] : want) {
        const got = await ask(() => page(p.name));
        if (got === "late") { late = true; break; }
        const r = got == null ? null : E.readPage(got, hours);
        if (!r) { why = got == null ? "page not read" : "page not understood"; break; }
        rows.push(...r);
        read++;
      }
      // Out of time inside a company: nothing is written, and it is first again on the next run.
      if (late) { stop = "; out of time"; break; }
      if (!why && E.clockWrong(hours)) why = CLOCK_DOUBT;
      timed += hours.timed; outside += hours.outside;
      const body = why ? "" : E.pack(rows), n = why ? 0 : E.distinct(rows).length;
      await sql`
        insert into early_filings (cik, pages_listed, pages_read, tries, why, whole_2019, n, body, read_at, clock)
        values (${cik}, ${pages ? want.length : null}, ${read}, 1, ${why}, ${!why && E.whole2019(pages!)}, ${n}, ${body}, ${new Date(now).toISOString()}::timestamptz, ${CLOCK})
        on conflict (cik) do update set pages_listed = excluded.pages_listed, pages_read = excluded.pages_read, tries = case when early_filings.clock < excluded.clock then 1 else early_filings.tries + 1 end, clock = excluded.clock, why = excluded.why,
          whole_2019 = excluded.whole_2019, n = excluded.n, body = excluded.body, read_at = excluded.read_at`;
      if (why) marked[why] = (marked[why] ?? 0) + 1;
      else { whole++; kept += n; }
      silent = why === "list not read" ? silent + 1 : 0;
      if (silent === SILENT) { stop = `; ${SILENT} lists in a row did not answer, so the run ended`; break; }
    }
  } catch (e) {
    if (!(e instanceof SecRefused)) throw e;
    await noteSecRefusal(sql, now, e.status, e);
    // Marked, so it waits its turn like any company not read: first in line again, it would stop every SEC reader each day.
    if (e.status === 403 && asking) {
      await sql`
        insert into early_filings (cik, pages_listed, pages_read, tries, why, whole_2019, n, body, read_at, clock)
        values (${asking}, null, 0, 1, ${REFUSED}, false, 0, '', ${new Date(now).toISOString()}::timestamptz, ${CLOCK})
        on conflict (cik) do update set pages_read = 0, tries = case when early_filings.clock < excluded.clock then 1 else early_filings.tries + 1 end, clock = excluded.clock, why = excluded.why, whole_2019 = false, n = 0, body = '', read_at = excluded.read_at`;
      marked[REFUSED] = 1;
    }
    stop = `; the SEC refused (${e.status}): every SEC reader paused for a day`;
  }
  const bad = Object.entries(marked).map(([k, n]) => `, ${n} marked (${k})`).join("");
  return say(`${requests} requests, ${whole} companies read in full, ${kept} days and kinds kept${bad}, ${outside} of ${timed} times outside the SEC's hours, ${due.length - whole - Object.values(marked).reduce((a, b) => a + b, 0)} left${stop}`);
}

/**
 * The plan's check before use: for 2019, where the site's own store holds filings too, the packed days and kinds must
 * match the stored ones. Both sides on the right clock: rows packed on the late one are left out until read again, and
 * the store's times are read from the SEC's own text, mended or not. Only companies whose pages read hold all of 2019, and that the store holds in 2019. Counts only.
 */
export async function check2019(sql: Sql) {
  const rows = await sql<{ cik: string; body: string }>`select cik, body from early_filings where why is null and whole_2019 and clock = ${CLOCK} order by cik`;
  const sum = { both: 0, packedOnly: 0, storedOnly: 0 };
  let compared = 0, alike = 0, notStored = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const part = rows.slice(i, i + 200), stored = new Map<string, E.DayKind[]>();
    const got = await sql.query<{ cik: string; form: string; items: string | null; filed: string; at: string | null }>(`
      select cik, form, items, filed::text as filed, to_char(${trueAcceptedSql("f")} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at from sec_filings f
      where cik = any($1::text[]) and filed between '2019-01-01' and '2019-12-31'`, [part.map((r) => r.cik)]);
    for (const r of got) {
      const day = E.sessionOf(r.at, r.filed), of = stored.get(r.cik) ?? stored.set(r.cik, []).get(r.cik)!;
      for (const k of E.kindsOf(r.form, r.items ?? "")) of.push([day, k]);
    }
    for (const r of part) {
      const s = stored.get(r.cik);
      if (!s) { notStored++; continue; }
      const c = E.compare2019(E.unpack(r.body), s);
      compared++;
      if (!c.packedOnly && !c.storedOnly) alike++;
      sum.both += c.both; sum.packedOnly += c.packedOnly; sum.storedOnly += c.storedOnly;
    }
  }
  return { companiesWith2019: rows.length, notInTheStore: notStored, compared, alike, daysAndKinds: sum, matches: compared > 0 && alike === compared };
}
