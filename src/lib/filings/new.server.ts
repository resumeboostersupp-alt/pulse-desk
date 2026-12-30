// New filings the same day (earn2, 2026-12-30; research/earn/round2.md; pure rules in new.ts). OFF until switched on
// (/api/jobs?mode=filings-new-on); it also needs the filings reader's own switch. Called first in each window by the
// filings job (/api/jobs?filings=new), before any back year, so new papers have the pace when it is short.
//
// One call: the SEC's feed of the newest papers (at most once a window while the SEC is open), each evening the day's
// whole index, then ONE read of the list of each company that filed (its times, item numbers and file names), then the
// new papers themselves, a report with last year's paper of the same kind just before it. Every request goes through the
// site's one SEC helper, 500 ms apart, under the filings reader's lease; a 403 or 429 writes the shared pause and every
// SEC reader stops for a day, as before. Text is handed to the job and not kept.
import { gzipSync } from "node:zlib";
import { priorComparable } from "./define.ts";
import { insideEdgarHours, outsideHoursSql, trueAcceptedSql } from "./clock.ts";
import { FEED_AGAIN_MS, FEED_URL, FIVE, FIRST_DAYS, INDEX_AGAIN_MS, addDue, feedOpen, folderNames, foldersAbove, indexDays, judgeLateness, listOrder, noCounts, parseFeed, trimmed, wanted, type Counts, type Lateness, type NewState, type Seen } from "./new.ts";
import {
  CALL_MS, MAX_ANSWER_BYTES, NEW_PAPERS_ROOM_BYTES, PACE_MS, REFUSED_NOTE, SIZE_CAP_BYTES, defaultJson, defaultText, dropLease, enroll, gate, markServed, newRows, readDocument, readLists, refreshList, refused, servedDoc, tableBytes, takeLease,
  type Ctx, type Deps, type DocsAnswer, type QRow,
} from "./reader.server.ts";
import { VERSION } from "./define.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;
export const STATE_KEY = "filings-new";
const PLAIN_CAP = MAX_ANSWER_BYTES * 3;
/** Papers looked at in one call; the time and the answer's size usually stop it first. */
const PER_CALL = 40;

export async function readState(sql: Sql): Promise<NewState> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${STATE_KEY}`;
  const v = typeof r?.value === "string" ? JSON.parse(r.value) : r?.value;
  return v && typeof v === "object" ? (v as NewState) : {};
}
const saveState = (sql: Sql, s: NewState, now: number) =>
  sql`insert into kv (key, value, at) values (${STATE_KEY}, ${JSON.stringify(trimmed(s, now))}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;

/** The rows of companies carried here, and of those the papers the site does not hold. A paper two companies share is held under either. */
async function ours(sql: Sql, rows: readonly Seen[]): Promise<{ named: number; missing: Seen[] }> {
  if (!rows.length) return { named: 0, missing: [] };
  const mine = new Set((await sql<{ cik: string }>`select cik from filing_companies where cik = any(${[...new Set(rows.map((r) => r.cik))]}::text[])`).map((r) => r.cik));
  const named = new Map<string, Seen>();
  for (const r of rows) if (mine.has(r.cik) && !named.has(r.accession)) named.set(r.accession, r);
  const held = await heldOf(sql, [...named.keys()]);
  return { named: named.size, missing: [...named.values()].filter((r) => !held.has(r.accession)) };
}
async function heldOf(sql: Sql, accs: readonly string[]): Promise<Set<string>> {
  if (!accs.length) return new Set();
  const got = await sql<{ accession: string }>`
    select accession from sec_filings where accession = any(${[...accs]}::text[]) union select accession from filing_queue where accession = any(${[...accs]}::text[])`;
  return new Set(got.map((r) => r.accession));
}

/** When the switch was last set (0 when it never was). */
async function switchedAt(sql: Sql): Promise<number> {
  const { SWITCHES } = await import("../history/switches.ts");
  const [r] = await sql<{ at: unknown }>`select at from kv where key = ${SWITCHES["filings-new"].key}`;
  return r?.at ? new Date(r.at as string).getTime() : 0;
}

export async function serveNew(sql: Sql, deps: Deps = {}): Promise<DocsAnswer> {
  const now = deps.now ?? Date.now(), until = deps.until ?? Date.now() + CALL_MS;
  const no = (why: string): DocsAnswer => ({ ran: false, why, served: 0, requests: 0, bytes: 0, stop: why, refused: /refused/.test(why) });
  if (!deps.force) {
    const { OFF_WORDS, readSwitch } = await import("../history/switches.ts");
    if (!(await readSwitch(sql, "filings-new"))) return no(`${OFF_WORDS} (/api/jobs?mode=filings-new-on)`);
  }
  const why = await gate(sql, now, deps);
  if (why) return no(why);
  if (!(await takeLease(sql, now))) return no("another filings read is running");
  const { makePacer } = await import("../outside/sec-form4.ts");
  const pace = deps.pace ?? makePacer(PACE_MS), text = deps.text ?? defaultText, json = deps.json ?? defaultJson;
  const s = await readState(sql), at = new Date(now).toISOString(), today = at.slice(0, 10);
  const asked: Counts = { ...noCounts(), ...(s.asked?.[today] ?? {}) };
  let requests = 0;
  const ctxFor = (what: keyof Counts): Ctx => ({ sql, now, pace, text: (u) => (asked[what]++, requests++, text(u)), json: (u) => (asked[what]++, requests++, json(u)) });
  const lines: string[] = [], notes: string[] = [];
  let bytes = 0, served = 0, left = 0, stop = "", isRefused = false, askingFeed = false;
  const room = (ms: number) => Date.now() < until - ms;
  try {
    await enroll(sql);
    // 1. the feed of the newest papers
    if (s.feedRefused && (await switchedAt(sql)) > Date.parse(s.feedRefused)) delete s.feedRefused;
    if (feedOpen(now) && !s.feedRefused && !(s.feed && now - Date.parse(s.feed.at) < FEED_AGAIN_MS)) {
      await pace();
      askingFeed = true;
      const xml = await ctxFor("feed").text(FEED_URL);
      askingFeed = false;
      if (xml != null) {
        const f = parseFeed(xml), o = await ours(sql, f.rows);
        s.feed = { at, items: f.items, read: f.read, ours: o.named };
        s.due = addDue(s.due ?? [], o.missing, "feed", at);
        notes.push(`feed: ${f.items} papers, ${o.named} of our companies, ${o.missing.length} new`);
      } else notes.push("the feed did not answer");
    }
    // 2. the evening's index of the whole day, only for days its folder names (a missing file answers 403, which reads as a refusal)
    const { dailyIndexUrl, dailyListingUrl, parseDailyIndex, parseDailyListing } = await import("../smalldeals/edgar.ts");
    const folders = new Map<string, Set<string> | null>();
    const looked = s.lookedAt ? now - Date.parse(s.lookedAt) : Infinity;
    for (const day of looked < INDEX_AGAIN_MS ? [] : indexDays(now, s.lastDay ?? null)) {
      if (!room(15_000)) break;
      const folder = dailyListingUrl(day)!;
      if (s.folder !== folder && !folders.has(folder)) {
        let there = true;
        for (const up of foldersAbove(day)) {
          await pace();
          if (!folderNames(await ctxFor("index").json(up.url))?.has(up.must)) { there = false; break; }
        }
        if (!there) { s.lookedAt = at; notes.push(`no folder for ${day} yet`); break; }
        s.folder = folder;
      }
      if (!folders.has(folder)) {
        await pace();
        folders.set(folder, parseDailyListing(await ctxFor("index").json(folder)));
      }
      const named = folders.get(folder);
      if (!named) { notes.push("the folder of daily indexes was not read"); break; }
      if (!named.has(day)) {
        // A later day is out: this one was a holiday. Otherwise it is not published yet, and the next window looks again.
        if (![...named].some((d) => d > day)) { s.lookedAt = at; notes.push(`the index of ${day} is not out yet`); break; }
        s.noIndex = [...(s.noIndex ?? []), day];
        s.lastDay = day;
        continue;
      }
      await pace();
      const body = await ctxFor("index").text(dailyIndexUrl(day)!);
      if (body == null) break;
      const all = parseDailyIndex(body);
      if (!all.length) { notes.push(`the index of ${day} could not be read`); break; }
      const o = await ours(sql, all.filter((r) => wanted(r.form)));
      s.days = { ...(s.days ?? {}), [day]: { named: o.named, held: o.named - o.missing.length, at } };
      s.due = addDue(s.due ?? [], o.missing, "index", at);
      s.lastDay = day;
      notes.push(`index ${day}: ${o.named} papers of our companies, ${o.missing.length} not held`);
    }
    // 3. the list of each company that filed: one request brings every paper it filed since the last read
    let lists = 0;
    const read = new Set<string>();
    for (const cik of listOrder(s.due ?? [])) {
      if (!room(12_000)) break;
      const [co] = await sql<{ listed: boolean }>`select lists1_at is not null as listed from filing_companies where cik = ${cik}`;
      const got = co?.listed ? await refreshList(ctxFor("lists"), cik) : await readLists(ctxFor("lists"), cik, 1).then((r) => (r.ok ? { rows: r.rows, periodic: 0 } : null));
      read.add(cik);
      lists++;
      // The weekly read of this list is due a week from now; a new report also has the company's figures read again.
      if (got) await sql`update filing_companies set lists1_at = now(), facts_at = case when ${got.periodic > 0} then null else facts_at end where cik = ${cik}`;
    }
    if (s.due?.length) {
      // Another reader of the site may have brought one in: every paper still looked for is checked, not only those read now.
      const held = await heldOf(sql, s.due.map((d) => d.a));
      s.due = (s.due ?? []).filter((d) => !held.has(d.a)).map((d) => (read.has(d.c) ? { ...d, t: d.t + 1 } : d));
      notes.push(`${lists} companies' lists read, ${held.size} papers found`);
    }
    // 4. the papers, newest first, each report with last year's paper before it
    const rows = await newRows(sql, now, PER_CALL);
    left = rows.length;
    const add = (o: object) => { const l = JSON.stringify(o); lines.push(l); bytes += l.length; };
    for (const r of rows) {
      if (!room(r.kind === "periodic" ? 8_000 : 4_000) || bytes >= PLAIN_CAP) break;
      if (r.kind === "periodic") {
        const f = String(servedDoc(r, { text: null, doc: null }).filed);
        const earlier = await sql<QRow>`select q.*, null::text as symbol from filing_queue q where q.cik = ${r.cik} and q.kind = 'periodic' and q.filed between ${f}::date - 430 and ${f}::date - 300 and q.note is distinct from ${REFUSED_NOTE}`;
        const prior = priorComparable({ ...r, filed: f }, earlier.map((e) => ({ ...e, filed: servedDoc(e, { text: null, doc: null }).filed })));
        if (prior) {
          const got = await readDocument(ctxFor("lastYear"), prior);
          if (got.text != null) add({ ...servedDoc(prior, got), compareOnly: true });
        }
      }
      const got = await readDocument(ctxFor("papers"), r);
      add({ ...servedDoc(r, got), ...(r.early ? { early: true } : {}) });
      await markServed(sql, r, got);
      served++;
      left--;
    }
    const lists2 = listOrder(s.due ?? []).filter((c) => !read.has(c)).length;
    left += lists2;
    stop = left ? (bytes >= PLAIN_CAP ? "answer size" : "out of time") : "no new paper waiting";
    s.ranAt = new Date(Math.max(now, 0)).toISOString();
  } catch (e) {
    const r = await refused(sql, now, e);
    if (r) { stop = askingFeed ? `the feed of the newest papers: ${r}` : r; isRefused = true; if (askingFeed) s.feedRefused = at; }
    else stop = `a read failed: ${e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120)}`;
  } finally {
    s.asked = { ...(s.asked ?? {}), [today]: asked };
    await saveState(sql, s, now).catch(() => undefined);
    await dropLease(sql);
  }
  const said = [stop, ...notes].join("; ");
  const head = JSON.stringify({ summary: true, served, left, requests, stop: said, refused: isRefused, version: VERSION });
  const body = gzipSync(Buffer.from([head, ...lines].join("\n") + "\n", "utf8"));
  return { ran: true, served, requests, bytes: body.length, stop: said, refused: isRefused, body };
}

// ---------------------------------------------------------------- lateness, gaps

type Late = { n: number; median: number | null; worst: number | null; which: string | null };
const late = (r: Record<string, unknown> | undefined): Late => ({ n: Number(r?.n ?? 0), median: r?.median == null ? null : Number(r.median), worst: r?.worst == null ? null : Number(r.worst), which: r?.which == null ? null : String(r.which) });

/**
 * How late new filings are, measured: hours from the SEC taking a paper in (its clock read right, clock.ts) to its row
 * here, and to its text being read. Since the switch went on, at most the last seven days; with the switch off, the last
 * fourteen, so there is a "before". Papers of companies that joined the site after the paper are left out.
 */
export async function lateness(sql: Sql, now: number): Promise<Lateness> {
  const { SWITCHES, switchOn } = await import("../history/switches.ts");
  const [sw] = await sql<{ value: unknown; at: unknown }>`select value, at from kv where key = ${SWITCHES["filings-new"].key}`;
  const on = switchOn(sw?.value ?? null), s = await readState(sql);
  const sinceMs = on ? Math.max(now - 7 * 86_400_000, new Date(sw?.at as string).getTime()) : now - 14 * 86_400_000;
  const since = new Date(sinceMs).toISOString(), sinceDay = since.slice(0, 10), T = trueAcceptedSql("f");
  const figures = `count(*)::int as n, percentile_cont(0.5) within group (order by h) as median, max(h) as worst, (array_agg(which order by h desc))[1] as which`;
  const [listed] = await sql.query<Record<string, unknown>>(
    `select ${figures}, count(*) filter (where off)::int as off from (
       select greatest(extract(epoch from f.first_seen - ${T}) / 3600.0, 0)::float8 as h, coalesce(c.symbol, c.cik) || ' ' || f.form as which, ${outsideHoursSql("f")} as off
       from sec_filings f join filing_companies c on c.cik = f.cik and c.first_seen < ${T}
       where f.form = any($1::text[]) and f.filed >= $2::date and ${T} >= $3::timestamptz) x`,
    [[...FIVE], sinceDay, since],
  );
  const [read] = await sql.query<Record<string, unknown>>(
    `select ${figures} from (
       select greatest(extract(epoch from f.done_at - ${T}) / 3600.0, 0)::float8 as h, coalesce(c.symbol, c.cik) || ' ' || f.form as which
       from filing_queue f join filing_companies c on c.cik = f.cik and c.first_seen < ${T}
       where f.kind in ('periodic', 'pr') and f.status = 'done' and f.done_at is not null and f.filed >= $1::date and ${T} >= $2::timestamptz) x`,
    [sinceDay, since],
  );
  const [wait] = await sql<{ n: number }>`
    select count(*)::int as n from filing_queue where pass = 1 and kind in ('periodic', 'pr') and filed >= ${sinceDay}::date and first_seen >= ${since}::timestamptz and first_seen < ${new Date(now - 86_400_000).toISOString()}::timestamptz
      and (status = 'due' or (status = 'served' and tries < 3))`;
  const { secPausedAt } = await import("../company-fundamentals.server.ts");
  // Named a day ago or more and still missing. A paper named today may simply not be in its company's list yet.
  const gaps = (s.due ?? []).filter((d) => now - Date.parse(d.at) > 86_400_000);
  return {
    on, since: on || listed?.n ? since : null, paused: (await secPausedAt(sql, now)) != null, full: (await tableBytes(sql)) > SIZE_CAP_BYTES,
    listed: late(listed), read: late(read), unreadOverADay: Number(wait?.n ?? 0), gaps: gaps.length, gapNames: gaps.slice(0, 5).map((d) => `company ${d.c} ${d.f}`),
    ranAt: s.ranAt ?? null, lastDay: s.lastDay ?? null, indexBehind: on && (s.lastDay || now - sinceMs > 86_400_000) ? indexDays(now - 3 * 3600_000, s.lastDay ?? null).length : 0,
    feedUnreadable: !!s.feed && s.feed.read === 0, feedRefused: !!s.feedRefused, outsideHours: Number(listed?.off ?? 0),
  };
}

let kept: { at: number; v: Lateness } | null = null;
/** For the pages: worked out at most every ten minutes on a server. */
export async function keptLateness(sql: Sql, now = Date.now()): Promise<Lateness> {
  if (kept && now >= kept.at && now - kept.at < 600_000) return kept.v;
  const v = await lateness(sql, now);
  kept = { at: now, v };
  return v;
}
export const forgetLateness = () => { kept = null; };

/** The health page's block: the level, one sentence and the figures behind it. Public: counts, ages and ticker names. */
export async function newFilingsHealth(sql: Sql, now: number) {
  const l = await keptLateness(sql, now);
  return { ...judgeLateness(l, now), ...l };
}

// ---------------------------------------------------------------- the dry route

/** What switching it on would ask and store, from the store alone: no outside request, nothing written. */
export async function newDry(sql: Sql, now: number): Promise<Record<string, unknown>> {
  const { readSwitch } = await import("../history/switches.ts");
  const s = await readState(sql), l = await lateness(sql, now);
  const year = new Date(now - 365 * 86_400_000).toISOString().slice(0, 10), nowDay = new Date(now).toISOString().slice(0, 10);
  // Lists read a day: the companies with a paper of the five kinds, day by day, over the last year.
  const [lists] = await sql<{ days: number; mean: number; busiest: number }>`
    select count(*)::int as days, avg(n)::float8 as mean, max(n)::int as busiest from (select filed, count(distinct cik)::int as n from sec_filings where form = any(${[...FIVE]}::text[]) and filed >= ${year}::date and filed < ${nowDay}::date group by filed having count(distinct cik) >= 20) d`;
  const kinds = await sql<{ kind: string; n: number; busiest: number }>`
    select kind, sum(n)::int as n, max(n)::int as busiest from (select kind, filed, count(*)::int as n from filing_queue where filed >= ${year}::date and filed < ${nowDay}::date group by 1, 2) d group by kind order by kind`;
  const waiting = await newRows(sql, now, 100_000), bytes = await tableBytes(sql);
  const cost = { periodic: 3, pr: 2, auditor: 2, event: 0 } as Record<string, number>;
  const perYear = Object.fromEntries(kinds.map((k) => [k.kind, Number(k.n)]));
  const papersADay = kinds.reduce((a, k) => a + Number(k.n) * (cost[k.kind] ?? 0), 0) / Math.max(1, Number(lists?.days ?? 0));
  const [w] = await sql<{ row: number | null; papers: number; rows: number }>`
    select avg(pg_column_size(c.added) + pg_column_size(c.removed) + 120)::float8 as row, count(distinct c.accession)::int as papers, count(*)::int as rows from filing_changes c join filing_queue q on q.accession = c.accession where q.kind = 'periodic' and q.filed >= ${year}::date`;
  // A report: its changed sentences as measured, and 1.8 kB for its queue row, figures and section sizes. A release: 1.7 kB in all.
  const report = (w?.papers ? (Number(w.row) * Number(w.rows)) / Number(w.papers) : 0) + 1800;
  const yearBytes = (perYear.periodic ?? 0) * report + (perYear.pr ?? 0) * 1700 + ((perYear.auditor ?? 0) + (perYear.event ?? 0)) * 600;
  const roomForNew = Math.max(0, SIZE_CAP_BYTES - Math.max(bytes, 0));
  return {
    on: await readSwitch(sql, "filings-new"), readerOn: await readSwitch(sql, "filings"), clockCheck: { outsideHours: l.outsideHours, of: l.listed.n, nowInside: insideEdgarHours(now) },
    aWeekday: { feed: 33, index: "2 to 6", listsMean: Math.round(Number(lists?.mean ?? 0)), listsBusiest: Number(lists?.busiest ?? 0), papersMean: Math.round(papersADay), papersBusiest: kinds.reduce((a, k) => a + Number(k.busiest) * (cost[k.kind] ?? 0), 0), days: Number(lists?.days ?? 0) },
    once: { indexDays: indexDays(now, s.lastDay ?? null).length, daysBack: FIRST_DAYS, papersWaiting: waiting.length, requestsForThem: waiting.reduce((a, r) => a + (cost[r.kind] ?? 0), 0) },
    asked: s.asked ?? {}, days: s.days ?? {}, feed: s.feed ?? null, stillToFind: (s.due ?? []).length,
    room: { bytes, capBytes: SIZE_CAP_BYTES, backYearsStopAt: SIZE_CAP_BYTES - NEW_PAPERS_ROOM_BYTES, bytesAReport: Math.round(report), bytesAYear: Math.round(yearBytes), daysOfRoomNow: yearBytes ? Math.round((roomForNew / yearBytes) * 365) : null, daysOfRoomKept: yearBytes ? Math.round((NEW_PAPERS_ROOM_BYTES / yearBytes) * 365) : null },
    lateness: l, judged: judgeLateness(l, now),
  };
}
