// cause1: the back-fill of past headlines (2026-12-30-cause1-news-archive-and-its-clock; research/cause/round1.md). OFF until
// switched on (/api/jobs?mode=cause-news-on). First the windows drawn by lot; whole days, newest first, only with the second
// switch (mode=cause-news-days-on). Resumable: a window left half read goes on from the last change time it saw. It asks
// nothing before the probe has said how far back the feed goes. Its answers and notes hold counts, never a headline.
import { gzipSync } from "node:zlib";
import type { Sql } from "../db.ts";
import { asker, heldNow, keysOf, LEAST_LEFT, noteRefusal, readKv, refused, type Deps } from "./feed.server.ts";
import { mayHold, PROBE_KEY, type Probe } from "./probe.server.ts";
import { joined, pack, readPage, unpack64, type Story } from "./stories.ts";
import { dayUnits, pickUnits, readPicks, type Unit } from "./units.ts";

/** The table's room; past it whole days stop, and past a fifth more the drawn windows too. Nothing stored is ever cut. */
export const ROOM_BYTES = 150 * 1024 * 1024;
/** Tries a run at an unanswered request before it gives the run up. */
const SILENT = 3, ROOM_MS = 20_000;
type Kept = { unit: string; done: boolean; why: string | null };

export async function unitsNow(now: number, probe: Probe | null, days: boolean): Promise<{ picks: Unit[]; days: Unit[]; notHeld: number }> {
  const all = pickUnits(readPicks((await import("./picks.ts")).PICKS)), picks = probe ? all.filter((u) => mayHold(probe, u.from, u.to)) : all;
  return { picks, days: days && probe?.earliest ? dayUnits(now, probe.earliest).filter((u) => mayHold(probe, u.from, u.to)) : [], notHeld: all.length - picks.length };
}
const sizeOf = async (sql: Sql) => Number((await sql<{ b: number }>`select pg_total_relation_size('cause_news')::float8 as b`)[0].b);
const keptUnits = async (sql: Sql) => new Map((await sql<Kept>`select unit, done, why from cause_news`).map((r) => [r.unit, r]));
const switches = async (sql: Sql) => { const { readSwitch } = await import("../history/switches.ts"); return { on: await readSwitch(sql, "cause-news"), days: await readSwitch(sql, "cause-news-days") }; };

/** Counts only: what is kept, what is left and why nothing would be asked. No request. */
export async function newsStatus(sql: Sql, now = Date.now()) {
  const sw = await switches(sql), probe = await readKv<Probe>(sql, PROBE_KEY), u = await unitsNow(now, probe, true), kept = await keptUnits(sql), left = (x: Unit[]) => x.filter((z) => { const k = kept.get(z.id); return !k || (!k.done && !k.why); }).length;
  const years = await sql<{ year: string; kind: string; windows: number; stories: number; talk: number; noTicker: number; pages: number }>`select to_char(from_at, 'YYYY') as year, kind, count(*)::int as windows, sum(stories)::int as stories, sum(talk)::int as talk, sum(no_ticker)::int as "noTicker", sum(pages)::int as pages from cause_news group by 1, 2 order by 1, 2`;
  return { switches: sw, probe: probe ? { at: probe.at, complete: probe.complete, stopped: probe.stopped, earliest: probe.earliest, emptyYears: probe.emptyYears } : null, held: await heldNow(sql, now), drawn: { windows: u.picks.length, left: left(u.picks), notHeldByTheFeed: u.notHeld }, days: { windows: u.days.length, left: left(u.days) }, setAside: [...kept.values()].filter((k) => k.why).length, bytes: await sizeOf(sql), roomBytes: ROOM_BYTES, byYear: years };
}

/** One run. Never says a headline or a key; one line of counts. */
export async function runNews(sql: Sql, until: number, deps: Deps = {}): Promise<{ note: string; requests: number; done: number; stopped: string | null }> {
  const now = deps.now ?? Date.now, off = (note: string) => ({ note: `past headlines: ${note}`, requests: 0, done: 0, stopped: null }), sw = await switches(sql);
  if (!sw.on) return off("built, off (switch: /api/jobs?mode=cause-news-on)");
  const probe = await readKv<Probe>(sql, PROBE_KEY);
  if (!probe?.complete) return off("waits for the probe (/api/jobs?cause=probe&go=1)");
  const keys = keysOf(deps), why = await heldNow(sql, now());
  if (!keys || why) return off(why ?? "the site has no key for this feed");
  const bytes = await sizeOf(sql);
  if (bytes > ROOM_BYTES * 1.2) return off("the table is past its room; the step stops");
  const u = await unitsNow(now(), probe, sw.days && bytes <= ROOM_BYTES), kept = await keptUnits(sql), due = [...u.picks, ...u.days].filter((x) => { const k = kept.get(x.id); return !k || (!k.done && !k.why); });
  const f = asker(keys, deps);
  let done = 0, stories = 0, stopped: string | null = null, silent = 0;
  for (const x of due) {
    if (until - now() < ROOM_MS) { stopped = "out of time"; break; }
    const [had] = await sql<{ body: string | null; resume_at: unknown; pages: number; none: number }>`select encode(body, 'base64') as body, resume_at, pages, no_ticker as none from cause_news where unit = ${x.id}`;
    let all: Story[] = had?.body ? unpack64(had.body) : [], pages = Number(had?.pages ?? 0), token: string | null = null, whole = false, aside: string | null = null, got = 0;
    const none = new Set<number>(), from = had?.resume_at ? new Date(String(had.resume_at instanceof Date ? had.resume_at.toISOString() : had.resume_at)).toISOString() : x.from;
    let last = Date.parse(from);
    for (;;) {
      if (until - now() < ROOM_MS) { stopped = "out of time"; break; }
      const a = await f.ask({ start: from, end: x.to, symbols: x.symbols, token });
      if (refused(a.status)) { await noteRefusal(sql, a.status, now()); stopped = `refused (${a.status}); nothing is asked for six hours`; break; }
      if (a.status === 400 || a.status === 422) { aside = `the feed called the request wrong (${a.status})`; break; }
      const page = a.status === 200 ? readPage(a.body, x.symbols) : null;
      if (!page) { if (++silent >= SILENT) { stopped = `${SILENT} requests in a row without a usable answer`; break; } continue; }
      silent = 0; pages++; got++;
      // a story with no US stock on it can stand beside no move: counted, not kept
      for (const s of page.stories) { last = Math.max(last, s.changed * 1000); if (!s.t.length) none.add(s.id); }
      all = joined(all, page.stories.filter((s) => s.t.length));
      if (!page.next) { whole = true; break; }
      if (page.next === token) { aside = "the feed gave the same page twice"; break; }
      token = page.next;
      if (a.left != null && a.left < LEAST_LEFT) { stopped = "less than half of the minute's allowance was left"; break; }
    }
    if (got || aside) {
      // a window that starts again at the last second seen meets that second's stories twice: they are joined by number
      await sql`insert into cause_news (unit, kind, from_at, to_at, symbols, stories, talk, no_ticker, pages, done, resume_at, why, body, read_at)
        values (${x.id}, ${x.kind}, ${x.from}::timestamptz, ${x.to}::timestamptz, ${x.symbols}::text[], ${all.length}, ${all.filter((s) => s.talk).length}, ${Number(had?.none ?? 0) + none.size}, ${pages}, ${whole}, ${whole ? null : new Date(last).toISOString()}::timestamptz, ${aside}, decode(${pack(all).toString("base64")}, 'base64'), ${new Date(now()).toISOString()}::timestamptz)
        on conflict (unit) do update set stories = excluded.stories, talk = excluded.talk, no_ticker = excluded.no_ticker, pages = excluded.pages, done = excluded.done, resume_at = excluded.resume_at, why = excluded.why, body = excluded.body, read_at = excluded.read_at`;
      if (whole) { done++; stories += all.length; }
    }
    if (stopped) break;
  }
  return { note: `past headlines: ${f.count()} requests, ${done} windows read whole (${stories} stories), ${due.length - done} left${stopped ? `; ${stopped}` : ""}`, requests: f.count(), done, stopped };
}

export const PER_PART = 100;
/** The kept windows for our own research, gzipped, 100 at a time in the order of their names. Behind the cron secret only; its answer goes to a folder outside the repository. */
export async function newsPart(sql: Sql, after: string): Promise<Buffer> {
  const rows = await sql<{ unit: string; from: string; to: string; symbols: string[]; done: boolean; body: string | null }>`select unit, from_at::text as from, to_at::text as to, symbols, done, encode(body, 'base64') as body from cause_news where unit > ${after} and why is null order by unit limit ${PER_PART}`;
  return gzipSync(Buffer.from(JSON.stringify({ v: 1, next: rows.length === PER_PART ? rows[rows.length - 1].unit : null, windows: rows.map(({ body, ...r }) => ({ ...r, stories: body ? unpack64(body) : [] })) }), "utf8"));
}
