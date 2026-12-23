// Parsers and plain-words readings for Nasdaq's estimate-momentum and insider-trades answers, on answers saved
// from api.nasdaq.com on 2026-12-02 (data/fixtures/analyst-insider/), and the collector against an in-memory
// Postgres and a fake fetch. No network.
//
//   node --experimental-strip-types --test src/lib/analyst-insider.test.ts
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Sql } from "./db.ts";
import {
  buildSnapshot,
  dayFrom,
  monthEarlierOf,
  newTradesOf,
  noteFor,
  numberFrom,
  nyDay,
  parseInsider,
  parseMomentum,
  readingFor,
  SNAPSHOT_KIND,
  type Snapshot,
} from "./analyst-insider.ts";
import { collectAnalystInsider, dueSymbols, loadAnalystInsiderFrom, notesFor, REFUSAL_KEY, SHARED_REFUSAL_KEY } from "./analyst-insider.server.ts";

const DIR = fileURLToPath(new URL("../../data/fixtures/analyst-insider/", import.meta.url));
const fixture = (name: string) => JSON.parse(readFileSync(`${DIR}${name}`, "utf8")) as unknown;
const MOMENTUM = fixture("AAPL-estimate-momentum.json");
const INSIDER = fixture("AAPL-insider-trades.json");
const NONE = fixture("SPY-estimate-momentum.json");

test("numbers and dates as Nasdaq writes them", () => {
  assert.equal(numberFrom("946,322"), 946322);
  assert.equal(numberFrom("(946,322)"), -946322);
  assert.equal(numberFrom("$356.26"), 356.26);
  assert.equal(numberFrom("-1.5"), -1.5);
  assert.equal(numberFrom(2.94), 2.94);
  assert.equal(numberFrom(""), null);
  assert.equal(numberFrom("(12"), null);
  assert.equal(numberFrom("n/a"), null);
  assert.equal(dayFrom("11/27/2026"), "2026-11-27");
  assert.equal(dayFrom("1/5/2026"), "2026-01-05");
  assert.equal(dayFrom("2026-11-27"), null);
});

test("estimate momentum: the saved AAPL answer", () => {
  const p = parseMomentum(MOMENTUM);
  assert.equal(p.status, "ok");
  if (p.status !== "ok") return;
  assert.deepEqual(p.value.year, { period: "Sep 2027", now: 9.45, weekAgo: 9.45, monthAgo: 9.53 });
  assert.deepEqual(p.value.quarter, { period: "Dec 2026", now: 2.94, weekAgo: 2.94, monthAgo: 2.91 });
  assert.equal(p.value.raisedYear, 4);
  assert.equal(p.value.loweredYear, 7);
  assert.equal(p.value.raisedQuarter, 4);
  assert.equal(p.value.loweredQuarter, 2);
});

test("estimate momentum: Nasdaq's no-record answer (a fund) is 'none'; other shapes are unreadable", () => {
  assert.deepEqual(parseMomentum(NONE), { status: "none" });
  assert.deepEqual(parseMomentum({ data: null, status: { bCodeMessage: null } }), { status: "unreadable" });
  assert.deepEqual(parseMomentum("<html>"), { status: "unreadable" });
  assert.deepEqual(parseMomentum({ data: { changeInConsensus: {}, estimatesChanged: {} } }), { status: "unreadable" });
  assert.deepEqual(parseInsider(NONE), { status: "none" });
});

test("insider trades: the saved AAPL answer", () => {
  const p = parseInsider(INSIDER);
  assert.equal(p.status, "ok");
  if (p.status !== "ok") return;
  assert.deepEqual(p.value.summary.m3, { buys: 0, sells: 29, trades: 29, sharesBought: 0, sharesSold: 946322, net: -946322 });
  assert.deepEqual(p.value.summary.m12, { buys: 0, sells: 51, trades: 51, sharesBought: 0, sharesSold: 1609900, net: -1609900 });
  assert.equal(p.value.summary.totalRecords, 120);
  assert.equal(p.value.trades.length, 15);
  assert.deepEqual(p.value.trades[0], { who: "KHAN SABIH", role: "Officer", day: "2026-11-27", kind: "Sell", shares: 55000, price: 356.26 });
  // A $0.00 price or a blank one is no price.
  assert.ok(p.value.trades.some((t) => t.kind === "Disposition (Non Open Market)" && t.price === null));
  assert.ok(p.value.trades.some((t) => t.kind === "Option Execute" && t.price === null));
});

test("each trade keeps the time it was first seen; a repeat listing adds nothing", () => {
  const p = parseInsider(INSIDER);
  if (p.status !== "ok") throw new Error("fixture");
  const first = newTradesOf(p.value.trades, new Set(), "2026-12-02T21:00:00.000Z");
  assert.equal(first.length, 15);
  assert.ok(first.every((t) => t[6] === "2026-12-02T21:00:00.000Z"));
  const seen = new Set(first.map((t) => `${t[0]}|${t[2]}|${t[3]}|${t[4]}|${t[5] ?? ""}`));
  assert.equal(newTradesOf(p.value.trades, seen, "2026-12-03T21:00:00.000Z").length, 0);
});

const snap = (day: string, m: unknown = MOMENTUM, i: unknown = INSIDER) => buildSnapshot({ symbol: "AAPL", day, firstSeen: `${day}T21:00:00.000Z`, momentum: parseMomentum(m), insider: parseInsider(i), seenBefore: new Set() }) as Snapshot;

test("reading: fiscal-year forecast fell over the month, 4 raised and 7 lowered; insiders net sellers", () => {
  const r = readingFor(snap("2026-12-02"));
  assert.deepEqual(r.estimates, { basis: "year", period: "Sep 2027", from: 9.53, to: 9.45, direction: "down", raised: 4, lowered: 7 });
  assert.deepEqual(r.insider, { buys: 0, sells: 29, netShares: -946322, direction: "sold" });
  assert.equal(r.ownMonth, null);
  const note = noteFor(r);
  assert.match(note, /fiscal year ending Sep 2027 fell over the past month, from \$9\.53 to \$9\.45/);
  assert.match(note, /4 analysts raised their forecast and 7 analysts lowered it/);
  assert.match(note, /no purchases on the open market and 29 sales, a net 946,322 shares sold/);
  assert.match(note, /not a forecast of the share price/);
  assert.doesNotMatch(note, /\b(buy|sell) (this|the stock)\b|should|signal|bullish|bearish/i);
});

test("reading: own month comparison only within 28 to 45 days and the same fiscal period", () => {
  const old = snap("2026-11-01");
  old.momentum!.year.now = 9.6;
  const all = [old, snap("2026-11-20"), snap("2026-10-01")];
  const earlier = monthEarlierOf(all, "2026-12-02");
  assert.equal(earlier?.day, "2026-11-01");
  const r = readingFor(snap("2026-12-02"), earlier);
  assert.deepEqual(r.ownMonth, { fromDay: "2026-11-01", from: 9.6, to: 9.45, direction: "down", period: "Sep 2027" });
  assert.match(noteFor(r), /This site's own copy from November 1, 2026 showed \$9\.60, so it has fallen since then/);
  old.momentum!.year.period = "Sep 2026";
  assert.equal(readingFor(snap("2026-12-02"), old).ownMonth, null);
});

test("reading: no analyst record and no trades says so plainly", () => {
  const s = buildSnapshot({ symbol: "XYZ", day: "2026-12-02", firstSeen: "2026-12-02T21:00:00Z", momentum: parseMomentum(NONE), insider: parseInsider(NONE), seenBefore: new Set() })!;
  assert.match(noteFor(readingFor(s)), /Nasdaq had no analyst forecasts or insider trades for XYZ/);
  assert.equal(buildSnapshot({ symbol: "XYZ", day: "2026-12-02", firstSeen: "x", momentum: { status: "unreadable" }, insider: parseInsider(INSIDER), seenBefore: new Set() }), null);
});

test("New York day and the rotation order", () => {
  assert.equal(nyDay(Date.parse("2026-12-03T03:00:00Z")), "2026-12-02");
  assert.equal(nyDay(Date.parse("2026-12-03T06:00:00Z")), "2026-12-03");
  const now = Date.parse("2026-12-02T20:00:00Z");
  const due = dueSymbols(["AAPL", "MSFT", "NVDA", "TINY", "FAIL"], new Set(["AAPL"]), new Map([["MSFT", "2026-12-01"], ["NVDA", "2026-11-30"]]), { TINY: { at: "2026-11-30T00:00:00Z", none: true }, FAIL: { at: "2026-12-02T18:00:00Z" } }, now);
  assert.deepEqual(due, ["NVDA", "MSFT"]);
});

// ------------------------------------------------------------------ the collector, with a fake database and fetch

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

function fakeFetch(answer: (url: string) => { status: number; body: unknown; type?: string }, seen: Array<{ url: string; ua: string }>): typeof fetch {
  return (async (url: string, init?: { headers?: Record<string, string> }) => {
    seen.push({ url: String(url), ua: init?.headers?.["User-Agent"] ?? "" });
    const a = answer(String(url));
    return new Response(typeof a.body === "string" ? a.body : JSON.stringify(a.body), { status: a.status, headers: { "content-type": a.type ?? "application/json; charset=utf-8" } });
  }) as unknown as typeof fetch;
}

const nasdaqAnswer = (url: string) => {
  if (/\/SPY\//.test(url) || /\/NONE\//.test(url)) return { status: 200, body: NONE };
  return { status: 200, body: /estimate-momentum/.test(url) ? MOMENTUM : INSIDER };
};

test("collector: bounded per run, one snapshot a day, first-seen kept, trades stored once, resumes next run", async () => {
  const sql = await memoryDb();
  const seen: Array<{ url: string; ua: string }> = [];
  const symbols = ["AAPL", "MSFT", "NVDA", "AMZN", "META", "TSLA", "AMD", "NONE", "SPY", "BRK-B"];
  const now = new Date("2026-12-02T21:00:00Z");
  const note1 = await collectAnalystInsider(sql, now, fakeFetch(nasdaqAnswer, seen), { symbols, gapMs: 0 });
  assert.match(note1, /12 requests, 6 stored for 2026-12-02/);
  assert.equal(seen.length, 12);
  assert.ok(seen.every((s) => s.url.startsWith("https://api.nasdaq.com/api/") && s.ua === "Mozilla/5.0 (compatible; PulseDesk/1.0)"));
  assert.ok(!seen.some((s) => /SPY/.test(s.url)), "funds are never asked");
  const rows1 = await sql<{ subject: string; made_at: string; detail: Snapshot }>`select subject, made_at::text, detail from estimates where kind = ${SNAPSHOT_KIND}`;
  assert.equal(rows1.length, 6);
  const firstSeen = rows1.find((r) => r.subject === "AAPL")!.detail.firstSeen;

  const note2 = await collectAnalystInsider(sql, new Date("2026-12-02T21:15:00Z"), fakeFetch(nasdaqAnswer, seen), { symbols, gapMs: 0 });
  assert.match(note2, /stored for 2026-12-02, 1 with no Nasdaq record/);
  assert.ok(seen.some((s) => s.url.includes("/BRK.B/")), "share classes use Nasdaq's dot");
  const note3 = await collectAnalystInsider(sql, new Date("2026-12-02T21:30:00Z"), fakeFetch(nasdaqAnswer, seen), { symbols, gapMs: 0 });
  assert.match(note3, /nothing due, 8 of 9 stocks read for 2026-12-02/);
  const again = await sql<{ detail: Snapshot }>`select detail from estimates where kind = ${SNAPSHOT_KIND} and subject = 'AAPL'`;
  assert.equal(again.length, 1);
  assert.equal(again[0].detail.firstSeen, firstSeen, "the first read of the day is never overwritten");

  // Next day: the same trades are not stored again.
  await collectAnalystInsider(sql, new Date("2026-12-03T21:00:00Z"), fakeFetch(nasdaqAnswer, seen), { symbols: ["AAPL"], gapMs: 0 });
  const next = await sql<{ detail: Snapshot }>`select detail from estimates where kind = ${SNAPSHOT_KIND} and subject = 'AAPL' and slot = '2026-12-03'`;
  assert.equal(next[0].detail.newTrades.length, 0);
  assert.equal(next[0].detail.tradesListed, 15);

  const notes = await notesFor(["aapl", "ZZZZ", "bad symbol!"], sql, new Date("2026-12-03T22:00:00Z"));
  assert.deepEqual(Object.keys(notes).sort(), ["AAPL", "ZZZZ"]);
  assert.match(notes.AAPL ?? "", /Read from Nasdaq on December 3, 2026/);
  assert.equal(notes.ZZZZ, null);

  const board = await loadAnalystInsiderFrom(sql, new Date("2026-12-03T22:00:00Z"));
  assert.equal(board.rows.length, 8);
  assert.equal(board.rows.find((r) => r.symbol === "AAPL")?.day, "2026-12-03");
  assert.equal(board.refusal, null);
});

test("collector: a 429 or a web page stops the run, is recorded for both Nasdaq readers, and nothing is asked again", async () => {
  for (const refusal of [{ status: 429, body: {} }, { status: 200, body: "<!doctype html><html>challenge</html>", type: "text/html" }]) {
    const sql = await memoryDb();
    const seen: Array<{ url: string; ua: string }> = [];
    const note = await collectAnalystInsider(sql, new Date("2026-12-02T21:00:00Z"), fakeFetch(() => refusal, seen), { symbols: ["AAPL", "MSFT"], gapMs: 0 });
    assert.match(note, /stopped: api\.nasdaq\.com refused/);
    assert.equal(seen.length, 1);
    const [own] = await sql<{ value: { host: string; status: number } }>`select value from kv where key = ${REFUSAL_KEY}`;
    assert.equal(own.value.host, "api.nasdaq.com");
    const [shared] = await sql<{ value: Record<string, unknown> }>`select value from kv where key = ${SHARED_REFUSAL_KEY}`;
    assert.ok(shared.value["api.nasdaq.com"]);
    const later = await collectAnalystInsider(sql, new Date("2026-12-04T21:00:00Z"), fakeFetch(nasdaqAnswer, seen), { symbols: ["AAPL"], gapMs: 0 });
    assert.match(later, /not asked again until a person clears it/);
    assert.equal(seen.length, 1);
  }
});

test("collector: cheap-growth's own Nasdaq refusal stops this reader too", async () => {
  const sql = await memoryDb();
  await sql`insert into kv (key, value) values (${SHARED_REFUSAL_KEY}, ${JSON.stringify({ "api.nasdaq.com": { status: 403, at: "2026-12-01T00:00:00Z" } })}::jsonb)`;
  const seen: Array<{ url: string; ua: string }> = [];
  const note = await collectAnalystInsider(sql, new Date("2026-12-02T21:00:00Z"), fakeFetch(nasdaqAnswer, seen), { symbols: ["AAPL"], gapMs: 0 });
  assert.match(note, /refused \(403\) on 2026-12-01/);
  assert.equal(seen.length, 0);
});

test("collector: a failed read stores nothing and waits; snapshots past 400 days are deleted", async () => {
  const sql = await memoryDb();
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values (${SNAPSHOT_KIND}, 'OLD', '2025-10-01', now(), '{}'::jsonb)`;
  const seen: Array<{ url: string; ua: string }> = [];
  const note = await collectAnalystInsider(sql, new Date("2026-12-02T21:00:00Z"), fakeFetch(() => ({ status: 500, body: {} }), seen), { symbols: ["AAPL"], gapMs: 0 });
  assert.match(note, /1 unreadable/);
  assert.equal((await sql`select 1 from estimates where kind = ${SNAPSHOT_KIND}`).length, 0);
  const soon = await collectAnalystInsider(sql, new Date("2026-12-02T22:00:00Z"), fakeFetch(nasdaqAnswer, seen), { symbols: ["AAPL"], gapMs: 0 });
  assert.match(soon, /nothing due/);
});

// ------------------------------------------------------------------ review additions

test("review: odd or missing fields give nulls, never wrong numbers", () => {
  assert.equal(numberFrom("1,2,3"), null);
  assert.equal(numberFrom("12,34"), null);
  assert.equal(numberFrom("1,234,567"), 1234567);
  assert.equal(numberFrom(true), null);
  assert.equal(numberFrom(null), null);
  assert.equal(numberFrom(Number.NaN), null);
  // Momentum with string, missing and negative fields.
  const odd = structuredClone(MOMENTUM) as { data: { changeInConsensus: Record<string, unknown>; estimatesChanged: Record<string, unknown> } };
  odd.data.changeInConsensus.monthData = { qtrMean: "N/A" };
  delete odd.data.changeInConsensus.fiscalYearEndText;
  odd.data.estimatesChanged.yearDataUp = { changeValue: "-3" };
  odd.data.estimatesChanged.yearDataDown = { changeValue: "2.5" };
  const p = parseMomentum(odd);
  assert.equal(p.status, "ok");
  if (p.status !== "ok") return;
  assert.deepEqual(p.value.year, { period: null, now: 9.45, weekAgo: 9.45, monthAgo: null });
  assert.equal(p.value.quarter.monthAgo, null);
  assert.equal(p.value.raisedYear, null);
  assert.equal(p.value.loweredYear, null);
  // No month-ago figure for either period: no estimate reading at all.
  const s = buildSnapshot({ symbol: "AAPL", day: "2026-12-02", firstSeen: "2026-12-02T21:00:00Z", momentum: p, insider: parseInsider(INSIDER), seenBefore: new Set() })!;
  assert.equal(readingFor(s).estimates, null);
  // Insider counts written as blanks give no insider reading.
  const blank = structuredClone(INSIDER) as { data: { numberOfTrades: { rows: Array<Record<string, string>> } } };
  for (const r of blank.data.numberOfTrades.rows) r.months3 = "";
  const pi = parseInsider(blank);
  assert.equal(pi.status, "ok");
  const si = buildSnapshot({ symbol: "AAPL", day: "2026-12-02", firstSeen: "2026-12-02T21:00:00Z", momentum: parseMomentum(MOMENTUM), insider: pi, seenBefore: new Set() })!;
  assert.equal(readingFor(si).insider, null);
});

test("review: no own-month comparison when the fiscal period is unknown on both copies", () => {
  const noPeriod = (day: string, now: number) => {
    const s = snap(day);
    s.momentum!.year.period = null;
    s.momentum!.year.now = now;
    return s;
  };
  const latest = noPeriod("2026-12-02", 9.45);
  latest.momentum!.year.monthAgo = 9.53;
  assert.equal(readingFor(latest, noPeriod("2026-11-01", 5)).ownMonth, null);
});

test("review: a copy without forecasts does not hide an older one that has them", async () => {
  const sql = await memoryDb();
  const withM = snap("2026-11-01");
  withM.momentum!.year.now = 9.6;
  const without = { ...snap("2026-11-03"), momentum: null, momentumStatus: "none" as const };
  for (const s of [withM, without, snap("2026-12-02")]) {
    await sql`insert into estimates (kind, subject, slot, due_at, detail, graded_at) values (${SNAPSHOT_KIND}, 'AAPL', ${s.day}, now(), ${JSON.stringify(s)}::jsonb, now())`;
  }
  const notes = await notesFor(["AAPL"], sql, new Date("2026-12-02T22:00:00Z"));
  assert.match(notes.AAPL ?? "", /This site's own copy from November 1, 2026 showed \$9\.60/);
});

test("review: every reader-facing sentence avoids advice and prediction words", () => {
  const texts = [noteFor(readingFor(snap("2026-12-02")))];
  const quiet = structuredClone(INSIDER) as { data: { numberOfTrades: { rows: Array<Record<string, string>> }; numberOfSharesTraded: { rows: Array<Record<string, string>> } } };
  for (const r of quiet.data.numberOfTrades.rows) r.months3 = "0";
  for (const r of quiet.data.numberOfSharesTraded.rows) r.months3 = "0";
  texts.push(noteFor(readingFor(snap("2026-12-02", MOMENTUM, quiet))));
  const s = buildSnapshot({ symbol: "XYZ", day: "2026-12-02", firstSeen: "2026-12-02T21:00:00Z", momentum: parseMomentum(NONE), insider: parseInsider(NONE), seenBefore: new Set() })!;
  texts.push(noteFor(readingFor(s)));
  const source = readFileSync(fileURLToPath(new URL("../components/analyst-insider-body.tsx", import.meta.url)), "utf8");
  for (const t of [...texts, source]) {
    assert.doesNotMatch(t, /\bshould\b|\bsignal|bullish|bearish|\bpredict|\bwill (rise|fall|go)|\bconsensus\b|\bEPS\b|\bmomentum\b(?![-"])|\bn\/a\b/i, t.slice(0, 80));
  }
  assert.match(texts[1], /reported no purchases or sales in the last three months/);
});

// dataaudit W9 (2026-12-12): the site's own gate answer was written down as a new refusal, dated that day.
import { refusalInForce } from "./analyst-insider.server.ts";
test("the refusal a page states is the earliest one, and the gate's own answer writes no new record", async () => {
  const rec = (at: string) => ({ host: "api.nasdaq.com", status: 403, at });
  assert.equal(refusalInForce([rec("2026-12-12T13:07:00.000Z"), rec("2026-12-08T14:00:00.000Z")], null)?.at.slice(0, 10), "2026-12-08");
  assert.equal(refusalInForce([rec("2026-12-12T13:07:00.000Z"), null], "2026-12-08")?.at.slice(0, 10), "2026-12-08", "was Dec 12");
  assert.equal(refusalInForce([rec("2026-12-01T00:00:00Z")], "2026-12-08")?.at.slice(0, 10), "2026-12-01");
  assert.equal(refusalInForce([null, undefined], "2026-12-08"), null);
  const sql = await memoryDb();
  const gate = (async () => new Response("{}", { status: 403, headers: { "content-type": "application/json", "x-pulse-gate": "refused-host" } })) as unknown as typeof fetch;
  const note = await collectAnalystInsider(sql, new Date("2026-12-12T13:07:00Z"), gate, { symbols: ["AAPL"], gapMs: 0 });
  assert.match(note, /on this site's refused list, nothing was asked/);
  const rows = await sql<{ key: string }>`select key from kv where key in (${REFUSAL_KEY}, ${SHARED_REFUSAL_KEY})`;
  assert.equal(rows.length, 0, "no refusal record, so no new date");
});
