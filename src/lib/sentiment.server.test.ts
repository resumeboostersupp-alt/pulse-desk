// The sentiment collector step, grader and loaders against an in-memory Postgres (PGlite), with a fake feed. No network.
//   node --experimental-strip-types --test src/lib/sentiment.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { collectSentiment, freshnessTail, gradeSentiment, readSentiment, readSentimentCard, readSentimentToday, DAY_KIND, NEWS_PREFIX, SHARED_REFUSAL_KEY, TALLY_KEY, type Fetcher, type SentimentDeps } from "./sentiment.server.ts";
import { entryExit, type SentimentDay } from "./sentiment.ts";

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table screen_days (symbol text not null, day date not null, close double precision not null, ret1 double precision not null default 0,
      ret5 double precision not null default 0, ret20 double precision not null default 0, z double precision, surge boolean not null default false,
      plunge boolean not null default false, high63 boolean not null default false, low63 boolean not null default false, primary key (symbol, day));`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const DAY = "2026-12-07";
// 50 listed stocks: S0 leans puts most, S49 calls most. 40 are on the $1 billion list (S10..QBX).
// Real symbols are letters only, so the test's are too: index i is written "Q" + two letters.
const sym = (i: number) => `Q${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`;
const idx = (s: string) => (s.charCodeAt(1) - 65) * 26 + (s.charCodeAt(2) - 65);
const listed = Array.from({ length: 50 }, (_, i) => sym(i));
const gradable = listed.slice(10);
const names = new Map(listed.map((s) => [s, `${s} Inc`]));

async function storeOcc(sql: Sql, day: string, fetchedAt: string) {
  const v = Object.fromEntries(listed.map((s, i) => [s, [100 + i * 20, 1100 - i * 20]]));
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at) values ('options-day', 'occ', ${day}, ${`${day}T21:00:00Z`}::timestamptz, 50, ${JSON.stringify({ day, v, fetchedAt })}::jsonb, now())`;
}

const rss = (titles: string[], now: number) =>
  `<?xml version="1.0"?><rss><channel>${titles.map((t, i) => `<item><title>${t}</title><link>https://news.test/${encodeURIComponent(t)}/${i}</link><pubDate>${new Date(now - (i + 1) * 3600_000).toUTCString()}</pubDate></item>`).join("")}</channel></rss>`;

// Headlines are dated just before the run's clock (`at`), never by the machine's clock: a run dated before the
// machine's time would otherwise see them as future headlines and leave them out.
function fakeFeed(opts: { refuseOn?: string; calls?: string[]; at?: Date } = {}): Fetcher {
  return async (url) => {
    const s = new URL(url).searchParams.get("s")!;
    opts.calls?.push(s);
    if (s === opts.refuseOn) return new Response("slow down", { status: 429 });
    const n = idx(s);
    // Even-numbered stocks get good headlines, odd ones bad.
    const titles = n % 2 === 0 ? [`${s} beats estimates`, `${s} wins contract`, `${s} raises guidance`] : [`${s} misses`, `${s} faces probe`, `${s} plunges`];
    return new Response(rss(titles, opts.at ? opts.at.getTime() : Date.now()), { status: 200, headers: { "content-type": "application/rss+xml" } });
  };
}

const deps = (extra: Partial<SentimentDeps> = {}): SentimentDeps => ({ listed, gradable, names, extras: [], pauseMs: 0, shortReadings: async () => new Map([["QBW", { daysToCover: 6, date: "2026-11-14", change: 0.05 }]]), ...extra });

test("the step reads the top fifth inside the window, writes the session's record once, and builds today's lists", async () => {
  const sql = await memoryDb();
  await storeOcc(sql, DAY, "2026-12-07T21:30:00.000Z");
  const calls: string[] = [];
  const now = new Date("2026-12-07T22:00:00.000Z");
  const note = await collectSentiment(sql, { now, budgetMs: 60_000, deps: deps({ fetch: fakeFeed({ calls, at: now }) }) });
  assert.match(note, /test wrote 2026-12-07: 10 of 10 top-fifth read, 5 with good headlines/);
  // Top fifth of 50 = S40..QBX, all gradable; then the bottom fifth's gradable (none: S0..QAJ are not on the $1B list).
  assert.deepEqual(calls.slice(0, 10).sort(), gradable.slice(30).sort());
  assert.equal(calls.length, 10);
  const [row] = await sql<{ detail: SentimentDay }>`select detail from estimates where kind = ${DAY_KIND} and slot = ${DAY}`;
  assert.equal(row.detail.members.length, 40);
  assert.equal(row.detail.candidates, 10);
  assert.equal(row.detail.b.length, 10);
  // A second run in the window writes nothing new and reads nothing again.
  await collectSentiment(sql, { now: new Date("2026-12-07T23:00:00.000Z"), deps: deps({ fetch: fakeFeed({ calls, at: new Date("2026-12-07T23:00:00.000Z") }) }) });
  assert.equal(calls.length, 10);
  const [n] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${DAY_KIND}`;
  assert.equal(n.n, 1);
  const today = await readSentimentToday(sql);
  assert.equal(today.today?.day, DAY);
  assert.equal(today.today?.readTop, 10);
  assert.deepEqual(today.today?.bullish.map((x) => x.symbol), ["QBW", "QBU", "QBS", "QBQ", "QBO"]);
  assert.ok(today.evidence.options);
});

test("a refusal is recorded in the shared record and stops every later read; a shut window writes what was read", async () => {
  const sql = await memoryDb();
  await storeOcc(sql, DAY, "2026-12-07T21:30:00.000Z");
  const calls: string[] = [];
  // Reads go highest call share first: indexes 49, 48, then 47 refuses.
  const note = await collectSentiment(sql, { now: new Date("2026-12-07T22:00:00.000Z"), budgetMs: 60_000, deps: deps({ fetch: fakeFeed({ calls, refuseOn: "QBV", at: new Date("2026-12-07T22:00:00.000Z") }) }) });
  assert.match(note, /stopped/);
  assert.deepEqual(calls, ["QBX", "QBW", "QBV"]);
  const [ref] = await sql<{ value: Record<string, { status: number }> }>`select value from kv where key = ${SHARED_REFUSAL_KEY}`;
  assert.equal(ref.value["feeds.finance.yahoo.com"].status, 429);
  await collectSentiment(sql, { now: new Date("2026-12-07T23:00:00.000Z"), deps: deps({ fetch: fakeFeed({ calls, at: new Date("2026-12-07T23:00:00.000Z") }) }) });
  assert.equal(calls.length, 3);
  // After the window shuts (13:30 UTC on the next session) the record is written with the two read.
  const shut = await collectSentiment(sql, { now: new Date("2026-12-08T14:00:00.000Z"), deps: deps({ fetch: fakeFeed({ calls, at: new Date("2026-12-08T14:00:00.000Z") }) }) });
  assert.match(shut, /2 of 10 top-fifth read/);
  assert.equal(calls.length, 3);
});

test("before the first day nothing is written; a session missed entirely is recorded as missed", async () => {
  const sql = await memoryDb();
  await storeOcc(sql, "2026-12-04", "2026-12-04T21:30:00.000Z");
  const early = await collectSentiment(sql, { now: new Date("2026-12-04T22:00:00.000Z"), deps: deps({ fetch: fakeFeed({ at: new Date("2026-12-04T22:00:00.000Z") }) }) });
  assert.match(early, /starts with the 2026-12-07 session/);
  await storeOcc(sql, DAY, "2026-12-07T21:30:00.000Z");
  await storeOcc(sql, "2026-12-08", "2026-12-08T21:30:00.000Z");
  const note = await collectSentiment(sql, { now: new Date("2026-12-08T22:00:00.000Z"), budgetMs: 60_000, deps: deps({ fetch: fakeFeed({ at: new Date("2026-12-08T22:00:00.000Z") }) }) });
  assert.match(note, /1 missed session recorded as missed/);
  const rows = await sql<{ slot: string; detail: SentimentDay }>`select slot, detail from estimates where kind = ${DAY_KIND} order by slot`;
  assert.deepEqual(rows.map((r) => r.slot), [DAY, "2026-12-08"]);
  assert.ok(rows[0].detail.skipped);
});

test("grading waits for the exit close in screen_days, then grades once and keeps the tally", async () => {
  const sql = await memoryDb();
  await storeOcc(sql, DAY, "2026-12-07T21:30:00.000Z");
  await collectSentiment(sql, { now: new Date("2026-12-07T22:00:00.000Z"), budgetMs: 60_000, deps: deps({ fetch: fakeFeed({ at: new Date("2026-12-07T22:00:00.000Z") }) }) });
  const { entry, exit } = entryExit(DAY);
  const before = await gradeSentiment(sql, new Date(`${entry}T22:00:00Z`));
  assert.match(before, /0 graded/);
  for (const s of gradable) {
    const n = idx(s);
    await sql`insert into screen_days (symbol, day, close) values (${s}, ${entry}::date, 10), (${s}, ${exit}::date, ${n % 2 === 0 ? 11 : 10})`;
  }
  const after = await gradeSentiment(sql, new Date(`${exit}T22:00:00Z`));
  // Ten top-fifth stocks are under the rule's 30, so the session is graded but does not count.
  assert.match(after, /1 graded, 0 counted, collecting/);
  const [row] = await sql<{ outcome: { base: number; nBase: number; rets: Record<string, number> } }>`select outcome from estimates where kind = ${DAY_KIND}`;
  assert.equal(row.outcome.nBase, 40);
  assert.ok(Math.abs(row.outcome.rets.QBW - 0.1) < 1e-9);
  assert.equal(row.outcome.rets.QBV, 0);
  assert.ok(Math.abs(row.outcome.base - 0.05) < 1e-9);
  const [tally] = await sql<{ value: { counted: number; graded: number; written: number; status: string } }>`select value from kv where key = ${TALLY_KEY}`;
  assert.deepEqual([tally.value.written, tally.value.graded, tally.value.counted, tally.value.status], [1, 1, 0, "collecting"]);
  assert.match(await gradeSentiment(sql, new Date(`${exit}T23:00:00Z`)), /0 graded/);
});

test("the loaders read factors from the store; the card reads a stale stock once and honours a refusal", async () => {
  const sql = await memoryDb();
  await storeOcc(sql, DAY, "2026-12-07T21:30:00.000Z");
  const set = await readSentiment(sql, ["qbw", "QAB", "NOPE", "bad!"], deps());
  assert.deepEqual(Object.keys(set.rows).sort(), ["NOPE", "QAB", "QBW"]);
  assert.equal(set.rows.QBW.options.label, "calls-heavy");
  assert.equal(set.rows.QAB.options.label, "puts-heavy");
  assert.equal(set.rows.QBW.media.tone, "–");
  assert.equal(set.rows.QBW.short.label, "heavily shorted");
  assert.equal(set.rows.NOPE.options.label, "–");
  const calls: string[] = [];
  const card = await readSentimentCard(sql, "QBW", deps({ fetch: fakeFeed({ calls }) }), new Date());
  assert.equal(calls.length, 1);
  assert.equal(card.row.media.tone, "leaning good");
  assert.equal(card.row.agreement, "Factors agree bullish");
  assert.equal(card.headlines.length, 3);
  // Fresh now: not read again.
  await readSentimentCard(sql, "QBW", deps({ fetch: fakeFeed({ calls }) }), new Date());
  assert.equal(calls.length, 1);
  // A stock on no list is never read.
  await readSentimentCard(sql, "ZZZZ", deps({ fetch: fakeFeed({ calls }) }), new Date());
  assert.equal(calls.length, 1);
  await sql`insert into kv (key, value) values (${SHARED_REFUSAL_KEY}, ${JSON.stringify({ "feeds.finance.yahoo.com": { status: 429, at: "2026-12-07T00:00:00Z" } })}::jsonb)`;
  const refused = await readSentimentCard(sql, "QAC", deps({ fetch: fakeFeed({ calls }) }), new Date());
  assert.equal(calls.length, 1);
  assert.match(refused.readNote ?? "", /refused/);
  const [stored] = await sql<{ n: number }>`select count(*)::int as n from kv where key like ${`${NEWS_PREFIX}%`}`;
  assert.equal(stored.n, 1);
});

// sentiment5 (2026-12-22-sentiment5-inputs-fresh-and-matched, rule 1): the largest stocks whose stored read is over a day
// old are read AFTER the options lists, oldest first, inside the same caps; the session's record is unchanged.
test("the freshness tail: after the lists, the largest stocks read over a day ago, oldest first, never before the record's candidates", async () => {
  const now = Date.parse("2026-12-07T22:00:00.000Z");
  const at = (h: number) => new Date(now - h * 3600_000).toISOString();
  const reads: Record<string, string | null> = { BIGA: at(30), BIGB: at(2), BIGC: null, BIGD: at(80), QBX: at(100) };
  assert.deepEqual(freshnessTail(["BIGA", "BIGB", "BIGC", "BIGD", "QBX"], ["QBX"], (s) => reads[s] ?? null, now), ["BIGC", "BIGD", "BIGA"]);

  const sql = await memoryDb();
  await storeOcc(sql, DAY, "2026-12-07T21:30:00.000Z");
  await sql`insert into kv (key, value) values (${NEWS_PREFIX + "QAA"}, ${JSON.stringify({ readAt: at(3), items: [] })}::jsonb)`;
  const calls: string[] = [];
  const note = await collectSentiment(sql, { now: new Date(now), budgetMs: 60_000, deps: deps({ fetch: fakeFeed({ calls, at: new Date(now) }), largest: ["QAA", "QAB", "QBX"] }) });
  // The ten top-fifth candidates first (QBX among them, so it is not read twice), then QAB; QAA was read 3 hours ago.
  assert.deepEqual(calls.slice(0, 10).sort(), gradable.slice(30).sort());
  assert.deepEqual(calls.slice(10), ["QAB"]);
  assert.match(note, /test wrote 2026-12-07: 10 of 10 top-fifth read/);
  assert.match(note, /largest-stock tail 1 read, 0 over a day old left/);
});
