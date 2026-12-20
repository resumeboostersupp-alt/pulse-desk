// The collector and grader of the exploder forward test, run against an in-memory Postgres
// (PGLite, the same engine the app falls back to) and a fake price feed that serves the cached
// Yahoo charts under data/cache/. No network: every request the code makes is answered here.
//
//   node --experimental-strip-types --test src/lib/exploder-forward.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Sql } from "./db.ts";
import { exploderForwardList } from "./exploder-forward-list.ts";
import { collectExploderForward, gradeExploderForward, PICK_KIND, WEEK_KIND, type Fetcher } from "./exploder-forward.server.ts";
import { FUNDS, gradeDay, gradeMember, parseBars, parseCloses, readStock, scoreDay, sectorFund, type Closes, type Member } from "./exploder-forward.ts";

const CACHE = fileURLToPath(new URL("../../data/cache/", import.meta.url));
const stockFile = (s: string) => `${CACHE}cheap-stocks-yahoo-${s}.json`;
const marketFile = (s: string) => `${CACHE}exploder/yahoo-${s.replace(/[^A-Za-z0-9.=-]/g, "_")}.json`;
const haveCache = existsSync(marketFile("SPY")) && existsSync(stockFile("AAPL"));
const HOST = "https://query1.finance.yahoo.com/";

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

type Feed = { fetch: Fetcher; urls: string[] };

/** Serves cached charts; `refuseAt` answers that request number (1-based) with a 429; `unknown` gets a 404; `blip` gets an empty reply the first time only. */
function feed(refuseAt: number | null = null, unknown: string | null = null, blip: string | null = null): Feed {
  const urls: string[] = [];
  let blipped = false;
  const fetcher: Fetcher = async (url) => {
    urls.push(url);
    if (refuseAt != null && urls.length >= refuseAt) return new Response("slow down", { status: 429, headers: { "content-type": "text/plain" } });
    const symbol = decodeURIComponent(new URL(url).pathname.split("/").pop()!);
    if (symbol === blip && !blipped) {
      blipped = true;
      return new Response(JSON.stringify({ chart: { result: [] } }), { status: 200, headers: { "content-type": "application/json" } });
    }
    const file = ["SPY", ...FUNDS].includes(symbol) ? marketFile(symbol) : stockFile(symbol);
    if (symbol === unknown || !existsSync(file)) return new Response(JSON.stringify({ chart: { result: null, error: { code: "Not Found" } } }), { status: 404, headers: { "content-type": "application/json" } });
    return new Response(readFileSync(file, "utf8"), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { fetch: fetcher, urls };
}

/** A fixed spread of the frozen list: every 61st symbol with a cache file. */
function fixtureSymbols(): string[] {
  const all = [...new Set(exploderForwardList.markets.map((m) => m[0]))].sort();
  const out: string[] = [];
  for (let k = 0; k < all.length && out.length < 50; k += 61) if (existsSync(stockFile(all[k]))) out.push(all[k]);
  return out;
}

const D = "2026-08-28"; // a Friday inside the cache, with 60 later sessions in it

test("the collector spreads the read over runs and writes the picks before the open", { skip: !haveCache, timeout: 120_000 }, async () => {
  const sql = await memoryDb();
  const symbols = fixtureSymbols();
  const unknown = symbols[1];
  const f = feed(null, unknown);
  const now = new Date(`${D}T22:00:00Z`);
  const notes: string[] = [];
  let slicesSeen = 0;
  for (let run = 0; run < 200; run++) {
    const note = await collectExploderForward(sql, { now, budgetMs: 3, fetch: f.fetch, pauseMs: 0, symbols });
    notes.push(note);
    const keys = await sql<{ key: string }>`select key from kv where key like ${"exploder-forward-readings:%"}`;
    slicesSeen = Math.max(slicesSeen, keys.length);
    if (/wrote|skipped/.test(note)) break;
  }
  assert.match(notes[notes.length - 1], new RegExp(`exploder-forward wrote ${D}`), notes.join("\n"));
  assert.ok(notes.length > 2, "more than one run");
  assert.ok(slicesSeen > 1, "readings were kept in kv between runs");
  assert.ok(f.urls.every((u) => u.startsWith(HOST) && u.includes("interval=1d&range=2y")), "one host, 2-year daily charts");
  assert.equal(f.urls.length, 1 + FUNDS.length + symbols.length, "one request a symbol");
  // Readings are deleted once the picks are written; a repeat run does nothing.
  assert.equal((await sql`select key from kv where key like ${"exploder-forward-readings:%"}`).length, 0);
  assert.match(await collectExploderForward(sql, { now, fetch: f.fetch, pauseMs: 0, symbols }), /done/);

  // The written list is the one computed directly from the same files.
  const spy = parseCloses(JSON.parse(readFileSync(marketFile("SPY"), "utf8")));
  const funds: Record<string, Closes> = {};
  for (const fd of FUNDS) funds[fd] = parseCloses(JSON.parse(readFileSync(marketFile(fd), "utf8")));
  const sectors = new Map(exploderForwardList.markets.map((m) => [m[0], m[2]]));
  const members: Member[] = [];
  for (const s of symbols) {
    if (s === unknown) continue;
    const fund = sectorFund(sectors.get(s) ?? "");
    const r = readStock(parseBars(JSON.parse(readFileSync(stockFile(s), "utf8"))), D, spy, fund ? funds[fund] : null);
    if (r.status === "eligible") members.push({ symbol: s, close: r.close, reading: r.reading });
  }
  const direct = scoreDay(members, D);
  const [week] = await sql<{ quoted: number; detail: { eligible: number; picks: string[]; symbols: string[]; closes: number[]; noData: number } }>`select quoted, detail from estimates where kind = ${WEEK_KIND} and slot = ${D}`;
  assert.equal(week.detail.eligible, members.length);
  // explosive-v2 rides this read (register 2026-12-07-explosive-v2-forward): its week is aligned to this week's members,
  // made from the same bars, and its readings are gone once written.
  const [v2] = await sql<{ detail: { symbols: string[]; v1: number[]; v2: number[]; flags: string[]; stage: string; covered: number } }>`select detail from estimates where kind = ${"explosive-v2-week"} and slot = ${D}`;
  assert.ok(v2, "the explosive-v2 week is written beside the exploder week");
  assert.deepEqual(v2.detail.symbols, week.detail.symbols);
  assert.equal(v2.detail.covered, members.length);
  assert.equal(v2.detail.stage.length, members.length);
  assert.ok(v2.detail.flags.every((f) => f.length === 5));
  assert.deepEqual(v2.detail.v1, direct.ranked.map((r) => r.score).length ? week.detail.symbols.map((s) => Math.round(direct.ranked.find((r) => r.symbol === s)!.score * 1e4) / 1e4) : []);
  assert.equal((await sql`select key from kv where key like ${"explosive-v2-readings:%"}`).length, 0);
  assert.equal(week.detail.noData, 1, "the symbol with no chart is counted as unknown to the feed");
  assert.deepEqual(week.detail.picks, direct.picks.map((p) => p.symbol));
  assert.deepEqual(week.detail.symbols, members.map((m) => m.symbol));
  const picks = await sql<{ subject: string; quoted: number; detail: { score: number; rank: number } }>`select subject, quoted, detail from estimates where kind = ${PICK_KIND} and slot = ${D} order by (detail->>'rank')::int`;
  assert.equal(picks.length, Math.floor(members.length * 0.1));
  picks.forEach((p, k) => {
    assert.equal(p.subject, direct.picks[k].symbol);
    assert.equal(p.detail.score, direct.picks[k].score);
    assert.equal(p.quoted, direct.picks[k].close);
  });

  // Grading: one series per eligible stock, spread over runs, then the tally. One stock's first reply is empty
  // (audit M19): it is read again, not graded as a fall to nothing.
  const later = new Date("2026-12-02T12:00:00Z");
  const g = feed(null, null, week.detail.symbols[0]);
  const gradeNotes: string[] = [];
  for (let run = 0; run < 200; run++) {
    const note = await gradeExploderForward(sql, { now: later, budgetMs: 3, fetch: g.fetch, pauseMs: 0 });
    gradeNotes.push(note);
    if (/graded|nothing/.test(note)) break;
  }
  assert.match(gradeNotes[gradeNotes.length - 1], new RegExp(`graded ${D}`), gradeNotes.join("\n"));
  assert.ok(g.urls.every((u) => u.startsWith(HOST)));
  const [graded] = await sql<{ outcome: { g: string; s: string; e: string; c: string; r: number[] } }>`select outcome from estimates where kind = ${WEEK_KIND} and slot = ${D}`;
  const G = gradeDay(spy, D)!;
  assert.equal(graded.outcome.g, G);
  assert.equal(graded.outcome.s[0], gradeMember(parseCloses(JSON.parse(readFileSync(stockFile(week.detail.symbols[0]), "utf8"))), D, G).status, "an empty reply is retried");
  assert.notEqual(graded.outcome.s[0], "n");
  week.detail.symbols.forEach((s, k) => {
    const o = gradeMember(parseCloses(JSON.parse(readFileSync(stockFile(s), "utf8"))), D, G);
    assert.equal(graded.outcome.e[k], o.explode ? "1" : "0", s);
    assert.equal(graded.outcome.c[k], o.collapse ? "1" : "0", s);
    assert.equal(graded.outcome.r[k], Math.round(o.ret60 * 1e6) / 1e6, s);
  });
  const ungradedPicks = await sql`select subject from estimates where kind = ${PICK_KIND} and slot = ${D} and (graded_at is null or hit is null)`;
  assert.equal(ungradedPicks.length, 0);
  const [tally] = await sql<{ value: { weeksGraded: number; status: string; picks: { n: number } } }>`select value from kv where key = ${"exploder-forward-tally"}`;
  assert.equal(tally.value.weeksGraded, 1);
  assert.equal(tally.value.status, "collecting");
  assert.equal(tally.value.picks.n, picks.length);
  assert.match(await gradeExploderForward(sql, { now: later, fetch: g.fetch, pauseMs: 0 }), /nothing to grade/);
});

test("a 429 stops the reads for a day and skips the week; no other host is tried", { skip: !haveCache }, async () => {
  const sql = await memoryDb();
  const f = feed(20);
  const now = new Date(`${D}T22:00:00Z`);
  let note = "";
  for (let run = 0; run < 50 && !/skipped|stopped/.test(note); run++) note = await collectExploderForward(sql, { now, budgetMs: 50, fetch: f.fetch, pauseMs: 0, symbols: fixtureSymbols() });
  assert.match(note, /skipped 2026-08-28: the price feed refused a request \(429\)/);
  assert.equal(f.urls.length, 20, "no request after the refusal");
  assert.ok(f.urls.every((u) => u.startsWith(HOST)));
  const [row] = await sql<{ detail: { skipped: boolean; reason: string } }>`select detail from estimates where kind = ${WEEK_KIND} and slot = ${D}`;
  assert.equal(row.detail.skipped, true);
  assert.equal((await sql`select 1 from estimates where kind = ${PICK_KIND}`).length, 0);
  const again = await collectExploderForward(sql, { now: new Date(`${D}T23:00:00Z`), fetch: f.fetch, pauseMs: 0 });
  assert.match(again, /skipped/);
  assert.equal(f.urls.length, 20);
  assert.match(await gradeExploderForward(sql, { now: new Date(`${D}T23:00:00Z`), fetch: f.fetch }), /paused/);
});

test("a list not complete before the next open is skipped and counted", { skip: !haveCache }, async () => {
  const sql = await memoryDb();
  const f = feed();
  const symbols = fixtureSymbols();
  await collectExploderForward(sql, { now: new Date(`${D}T22:00:00Z`), budgetMs: 1, fetch: f.fetch, pauseMs: 0, symbols });
  const note = await collectExploderForward(sql, { now: new Date("2026-08-31T13:30:00Z"), fetch: f.fetch, pauseMs: 0, symbols });
  assert.match(note, /skipped 2026-08-28: the list was not complete before the next session opened/);
  assert.equal((await sql`select key from kv where key like ${"exploder-forward-readings:%"}`).length, 0);
});

test("weeks no run reached are written as skipped", async () => {
  const sql = await memoryDb();
  const f = feed();
  // The window for 2026-12-18 is open; nothing was written for 12-04 and 12-11.
  await collectExploderForward(sql, { now: new Date("2026-12-18T22:00:00Z"), budgetMs: 1, fetch: f.fetch, pauseMs: 0, symbols: [] });
  const rows = await sql<{ slot: string; detail: { skipped?: boolean; reason?: string } }>`select slot, detail from estimates where kind = ${WEEK_KIND} order by slot`;
  assert.deepEqual(rows.map((r) => r.slot), ["2026-12-04", "2026-12-11"]);
  assert.ok(rows.every((r) => r.detail.skipped && /no collector run/.test(r.detail.reason ?? "")));
  // A window that has already shut when the first run comes is skipped too.
  const late = await collectExploderForward(sql, { now: new Date("2026-12-23T12:00:00Z"), fetch: f.fetch, pauseMs: 0, symbols: [] });
  assert.match(late, /skipped 2026-12-18/);
});
