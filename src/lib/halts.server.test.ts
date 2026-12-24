// The halts collector, loader and notes, run against an in-memory Postgres (PGlite, the same engine the app falls
// back to) and a fake fetch that serves the saved real feed. No network: every request is answered here.
//
//   node --experimental-strip-types --test src/lib/halts.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";
import { collectHalts, loadHalts, notesFor } from "./halts.server.ts";
import { HALTS_URL } from "./halts.ts";

const FEED = readFileSync(new URL("../../data/fixtures/nasdaq-halts/tradehalts-2026-12-02.xml", import.meta.url), "utf8");
const CODES_PAGE = readFileSync(new URL("../../data/fixtures/nasdaq-halts/halt-codes-page-2026-12-02.html", import.meta.url), "utf8");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

type Answer = { status: number; type: string; body: string; headers?: Record<string, string> };
function fakeFetch(answers: Answer[]) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const f = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    return new Response(a.body, { status: a.status, headers: { "content-type": a.type, ...(a.headers ?? {}) } });
  }) as typeof fetch;
  return { f, calls };
}
const xml = (body = FEED): Answer => ({ status: 200, type: "text/xml", body });

// 4:22 p.m. New York on Wednesday 2 December 2026, a minute after the saved feed's pubDate.
const T0 = new Date("2026-12-02T21:23:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const kv = async (sql: Sql, key: string) => (await sql<{ value: Record<string, unknown> }>`select value from kv where key = ${key}`)[0]?.value ?? null;

test("first read stores every halt once with when it was first seen; pacing refuses a second read", async () => {
  const sql = await memoryDb();
  const { f, calls } = fakeFetch([xml()]);
  const note = await collectHalts(sql, T0, f);
  assert.match(note, /^halts: 85 listed, 85 new, 0 restart times filled in, 0 older than 60 days removed$/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, HALTS_URL);
  assert.equal(new Headers(calls[0].init?.headers).get("user-agent"), "PulseDesk/1.0");
  assert.equal(calls[0].init?.redirect, "manual");
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = 'halt' and graded_at is not null`;
  assert.equal(n, 85);

  // A minute later (inside the 5-minute trading-day spacing): no request.
  const again = await collectHalts(sql, at(60_000), f);
  assert.match(again, /next allowed after 5 min/);
  assert.equal(calls.length, 1);

  // 4:22 p.m. counts as the trading day (until 8 p.m.), so 5 minutes later is allowed.
  await collectHalts(sql, at(5 * 60_000), f);
  assert.equal(calls.length, 2);
});

test("a restart time filled in later never changes when the halt was first seen", async () => {
  const sql = await memoryDb();
  // First read: OPTT has no restart time.
  await collectHalts(sql, T0, fakeFetch([xml()]).f);
  const before = (await sql<{ made_at: string; detail: Record<string, unknown> }>`select made_at::text, detail from estimates where kind = 'halt' and subject = 'OPTT'`)[0];
  assert.equal(before.detail.resumption, null);
  // Second read 10 minutes later: the same halt now carries a restart, and its name changed in the feed.
  const lifted = FEED.replace(
    /(<ndaq:IssueSymbol>OPTT<\/ndaq:IssueSymbol>[\s\S]*?)<ndaq:ResumptionDate \/>\s*<ndaq:ResumptionQuoteTime \/>\s*<ndaq:ResumptionTradeTime \/>/,
    "$1<ndaq:ResumptionDate>12/03/2026</ndaq:ResumptionDate><ndaq:ResumptionQuoteTime>09:25:00</ndaq:ResumptionQuoteTime><ndaq:ResumptionTradeTime>09:30:00</ndaq:ResumptionTradeTime>",
  );
  assert.notEqual(lifted, FEED, "the fixture edit applied");
  const note = await collectHalts(sql, at(10 * 60_000), fakeFetch([xml(lifted)]).f);
  assert.match(note, /0 new, 1 restart times filled in/);
  const after = (await sql<{ made_at: string; detail: Record<string, unknown> }>`select made_at::text, detail from estimates where kind = 'halt' and subject = 'OPTT'`)[0];
  assert.equal(after.made_at, before.made_at);
  assert.equal(after.detail.firstSeen, before.detail.firstSeen);
  assert.deepEqual((after.detail.resumption as { tradeTime: string }).tradeTime, "09:30:00");
  assert.ok(String(after.detail.resumptionFirstSeen) > String(before.detail.firstSeen));
  // The same answer again changes nothing.
  const same = await collectHalts(sql, at(20 * 60_000), fakeFetch([xml(lifted)]).f);
  assert.match(same, /0 new, 0 restart times filled in/);
});

for (const [label, answer] of [
  ["a 403", { status: 403, type: "text/plain", body: "no" }],
  ["a 429", { status: 429, type: "text/plain", body: "slow down" }],
  ["a redirect", { status: 302, type: "text/plain", body: "" }],
  ["a challenge page with status 200", { status: 200, type: "text/html; charset=utf-8", body: CODES_PAGE }],
  // audit20: a challenge sent with a server-error status still pauses (cf-mitigated).
  ["a challenge sent with a 503", { status: 503, type: "text/html", body: "<!DOCTYPE html><html>Just a moment</html>", headers: { "cf-mitigated": "challenge" } }],
] as Array<[string, Answer]>) {
  test(`${label} pauses the host and nothing is asked again`, async () => {
    const sql = await memoryDb();
    const { f, calls } = fakeFetch([answer, xml()]);
    const note = await collectHalts(sql, T0, f);
    assert.match(note, /paused, nothing else tried/);
    const state = await kv(sql, "halts-state");
    assert.ok(state?.paused);
    // audit20: a web page's pause keeps its type and first words (scripts and tags dropped), for judging the next one.
    const paused = state.paused as { type?: string; sample?: string };
    if (/html/.test(answer.type)) assert.ok(paused.type?.includes("text/html") && (paused.sample ?? "").length > 0 && !/<|function\(/.test(paused.sample ?? ""), JSON.stringify(paused).slice(0, 300));
    // Hours later: still no request.
    const later = await collectHalts(sql, at(6 * 3600_000), f);
    assert.match(later, /paused since/);
    assert.equal(calls.length, 1);
    // The loader shows the pause in a sentence.
    const board = await loadHalts(at(6 * 3600_000), sql);
    assert.ok(board.paused?.why);
    assert.equal(board.halts.length, 0);
  });
}

test("audit20: a server's own error page (503, a web page) is only noted, and the next allowed read tries again", async () => {
  const sql = await memoryDb();
  const { f, calls } = fakeFetch([{ status: 503, type: "text/html; charset=utf-8", body: "<!DOCTYPE html><html><body>Service Unavailable</body></html>" }, xml()]);
  assert.match(await collectHalts(sql, T0, f), /unexpected answer \(503, text\/html/);
  assert.equal((await kv(sql, "halts-state"))?.paused, undefined, "not paused");
  assert.match(await collectHalts(sql, at(5 * 60_000), f), /85 new/);
  assert.equal(calls.length, 2);
});

test("audit20: a pause already stored is kept: the host is still not asked", async () => {
  const sql = await memoryDb();
  const { f, calls } = fakeFetch([xml()]);
  await sql.query(`insert into kv (key, value, at) values ('halts-state', $1::jsonb, now())`, [JSON.stringify({ paused: { status: 503, at: T0.toISOString(), why: "answered with a web page instead of the feed" } })]);
  assert.match(await collectHalts(sql, at(3600_000), f), /paused since/);
  assert.equal(calls.length, 0);
});

test("a server error or no answer is only noted, and the next allowed read tries again", async () => {
  const sql = await memoryDb();
  const { f, calls } = fakeFetch([{ status: 503, type: "text/plain", body: "busy" }, xml()]);
  assert.match(await collectHalts(sql, T0, f), /unexpected answer \(503/);
  assert.equal((await kv(sql, "halts-state"))?.paused, undefined);
  assert.match(await collectHalts(sql, at(5 * 60_000), f), /85 new/);
  assert.equal(calls.length, 2);
  const thrower = (async () => {
    throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
  }) as typeof fetch;
  assert.match(await collectHalts(sql, at(10 * 60_000), thrower), /no answer \(TimeoutError\)/);
  assert.equal((await kv(sql, "halts-state"))?.paused, undefined);
});

test("at night and at weekends reads are an hour apart", async () => {
  const sql = await memoryDb();
  const sat = new Date("2026-12-05T15:00:00Z");
  const { f, calls } = fakeFetch([xml()]);
  await collectHalts(sql, sat, f);
  await collectHalts(sql, new Date(sat.getTime() + 30 * 60_000), f);
  assert.equal(calls.length, 1);
  await collectHalts(sql, new Date(sat.getTime() + 60 * 60_000), f);
  assert.equal(calls.length, 2);
});

test("loader: today's halts newest first, the site's own stocks marked, older open halts listed apart", async () => {
  const sql = await memoryDb();
  await collectHalts(sql, T0, fakeFetch([xml()]).f);
  const board = await loadHalts(at(60_000), sql);
  assert.equal(board.day, "2026-12-02");
  assert.equal(board.isToday, true);
  assert.equal(board.halts.length, 67);
  assert.equal(board.halts[0].symbol, "AKAN");
  for (let i = 1; i < board.halts.length; i++) assert.ok(board.halts[i - 1].haltAt >= board.halts[i].haltAt);
  assert.ok(board.stillHalted.every((h) => h.haltDate !== "2026-12-02" && h.resumption == null && h.stillListed));
  assert.ok(board.stillHalted.some((h) => h.symbol === "SVA"));
  assert.equal(board.lastRead?.items, 85);
  assert.equal(board.recordSince, "2026-12-02");
  // The site's list is real (src/lib/universe-data.ts); whatever it marks must be on it, by symbolKey spelling.
  const { universe } = await import("./universe-data.ts");
  const list = new Set(universe.markets.map((m) => m.s.toUpperCase().replace(/[./ ]/g, "-")));
  for (const h of [...board.halts, ...board.stillHalted]) assert.equal(h.inUniverse, list.has(h.symbol.toUpperCase().replace(/[./ ]/g, "-")), h.symbol);
});

test("notes: plain words per symbol, null when nothing is stored, bad symbols ignored", async () => {
  const sql = await memoryDb();
  await collectHalts(sql, T0, fakeFetch([xml()]).f);
  const notes = await notesFor(["qspc", "AAPL", "OPTT", "'; drop table kv; --"], at(60_000), sql);
  assert.deepEqual(Object.keys(notes).sort(), ["AAPL", "OPTT", "QSPC"]);
  assert.equal(notes.AAPL, null);
  assert.match(notes.QSPC ?? "", /^Trading in QSPC was stopped today at 10:58 a\.m\. New York time: .* This site has recorded 2 stops for it since 2 December\.$/);
  assert.match(notes.OPTT ?? "", /No restart time had been posted when this site last read the feed\.$/);
});

test("60-day roll: old rows go unless the latest read still lists them; kv stays one small row each", async () => {
  const sql = await memoryDb();
  await collectHalts(sql, T0, fakeFetch([xml()]).f);
  // 61 days later the feed lists only SVA (the 2019 halt that was never lifted).
  const onlySva = FEED.replace(/<item>(?:(?!<\/item>)[\s\S])*?<\/item>/g, (it) => (it.includes("<ndaq:IssueSymbol>SVA<") ? it : ""));
  const later = at(61 * 86400_000);
  const note = await collectHalts(sql, later, fakeFetch([xml(onlySva)]).f);
  assert.match(note, /1 listed, 0 new, 0 restart times filled in, 84 older than 60 days removed/);
  const left = await sql<{ subject: string; made_at: string }>`select subject, made_at::text from estimates where kind = 'halt'`;
  assert.deepEqual(left.map((r) => r.subject), ["SVA"]);
  // Its first-seen time is the first read's, not the later one.
  assert.ok(Date.parse(left[0].made_at) < T0.getTime() + 60_000);
  const keys = await sql<{ key: string }>`select key from kv order by key`;
  assert.deepEqual(keys.map((k) => k.key), ["halts-feed", "halts-state"]);
  assert.deepEqual((await kv(sql, "halts-feed"))?.keys, ["SVA|2019-02-22T16:02:01"]);
});
