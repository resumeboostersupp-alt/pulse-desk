// The sentiment gauges' readers and collector, and the tone v2 / attention records, against an in-memory Postgres
// (PGlite) with fake hosts. No network.
//   node --experimental-strip-types --test src/lib/sentiment-gauges.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "./db.ts";
import { countTagPage, loadMastodon, loadVixFamily, MASTODON_TAGS, PUTCALL_KEY, tagsDue, updatePutCall } from "./sentiment-gauges.server.ts";
import { collectSentimentV2, gradeSentimentV2, readV2Tallies } from "./sentiment-v2.server.ts";
import { V2_KIND, v2Dates, type V2Day } from "./sentiment-v2.ts";

const fx = (name: string) => readFileSync(new URL(`./__fixtures__/sentiment2/${name}`, import.meta.url), "utf8");

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table screen_days (symbol text not null, day date not null, close double precision not null, primary key (symbol, day));`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const occ = (sql: Sql, day: string, v: Record<string, [number, number]>, fetchedAt = `${day}T22:00:00Z`) =>
  sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values ('options-day', 'occ', ${day}, ${`${day}T21:00:00Z`}::timestamptz, 1, ${JSON.stringify({ day, v, fetchedAt })}::jsonb)`;

test("put/call: each stored OCC day once, totals over every underlying", async () => {
  const sql = await memoryDb();
  await occ(sql, "2026-12-04", { A: [100, 50], B: [100, 150] });
  await occ(sql, "2026-12-07", { A: [300, 30] });
  assert.deepEqual(await updatePutCall(sql), { added: 2, kept: 2 });
  assert.deepEqual(await updatePutCall(sql), { added: 0, kept: 2 });
  const [row] = await sql<{ value: { days: Array<[string, number, number, number]> } }>`select value from kv where key = ${PUTCALL_KEY}`;
  assert.deepEqual(row.value.days.map((d) => [d[0], d[1]]), [["2026-12-04", 1], ["2026-12-07", 0.1]]);
});

test("Mastodon: counts only, the tags due first, a refusal pauses the host for a day", async () => {
  const now = Date.parse("2026-12-07T18:00:00Z");
  assert.deepEqual(countTagPage(JSON.parse(fx("mastodon-tag.json")), now), { n24: 3, capped: false });
  assert.equal(countTagPage({ error: "x" }, now), null);
  assert.equal(tagsDue(null, now).length, 6);
  const sql = await memoryDb();
  const asked: string[] = [];
  const fetch = (async (url: string) => {
    asked.push(new URL(url).pathname);
    return new Response(fx("mastodon-tag.json"), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  const v = await loadMastodon({ sql, fetch, now, pauseMs: 0 });
  assert.equal(Object.keys(v.data!).length, 6);
  assert.ok(asked.every((p) => p.startsWith("/api/v1/timelines/tag/")));
  const stored = JSON.stringify((await sql<{ value: unknown }>`select value from kv where key = 'feed:sentiment-mastodon'`)[0].value);
  assert.ok(!stored.includes("created_at") && !stored.includes("content"), "no post fields kept");
  // Four hours later: the remaining four tags are due and the first six are carried forward.
  const v2 = await loadMastodon({ sql, fetch, now: now + 4 * 3600_000, pauseMs: 0 });
  assert.equal(Object.keys(v2.data!).length, MASTODON_TAGS.length);
  const refusing = (async () => new Response("no", { status: 429 })) as typeof globalThis.fetch;
  const v3 = await loadMastodon({ sql, fetch: refusing, now: now + 20 * 3600_000, pauseMs: 0 });
  assert.match(v3.note!, /turned a request down/);
  const calls: string[] = [];
  await loadMastodon({ sql, fetch: (async (u: string) => (calls.push(u), new Response("[]"))) as typeof globalThis.fetch, now: now + 22 * 3600_000, pauseMs: 0 });
  assert.equal(calls.length, 0, "paused for a day");
});

test("VIX family: five daily series from the Yahoo reader", async () => {
  const sql = await memoryDb();
  const urls: string[] = [];
  const fetch = (async (url: string) => (urls.push(url), new Response(fx("yahoo-vix.json"), { status: 200 }))) as typeof globalThis.fetch;
  const v = await loadVixFamily({ sql, fetch, now: Date.parse("2026-12-07T18:00:00Z") });
  assert.equal(urls.length, 5);
  assert.ok(urls.every((u) => u.startsWith("https://query1.finance.yahoo.com/v8/finance/chart/") && u.includes("interval=1d") && !u.includes("range=max")));
  assert.equal(v.data!["^VIX"].length, 5);
});

test("tone v2 / attention records: written once after the window shuts, before the entry close; graded from screen_days", async () => {
  const sql = await memoryDb();
  const day = "2026-12-08";
  await occ(sql, "2026-12-07", { AAA: [1, 1] }); // before the first day: never written
  await occ(sql, day, { AAA: [1, 1] }, `${day}T22:00:00Z`);
  const readAt = `${day}T23:30:00Z`;
  const syms = Array.from({ length: 36 }, (_, i) => `T${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`);
  for (const [i, s] of syms.entries()) {
    const good = i % 2 === 0;
    const items = [0, 1, 2].map((h) => ({ title: `${s} ${good ? ["beats estimates", "wins contract", "raises guidance"][h] : ["misses estimates", "faces probe", "cuts guidance"][h]}`, url: `https://n.test/${s}/${h}`, date: new Date(Date.parse(readAt) - (h + 1) * 3600_000).toISOString() }));
    await sql`insert into kv (key, value) values (${`sentiment-news:${s}`}, ${JSON.stringify({ readAt, items })}::jsonb)`;
  }
  // Window still open.
  assert.match(await collectSentimentV2(sql, { now: new Date(`${day}T23:45:00Z`), symbols: syms }), /window still open/);
  const note = await collectSentimentV2(sql, { now: new Date("2026-12-09T14:00:00Z"), symbols: syms });
  assert.match(note, /wrote 2026-12-08 with 36 stocks/);
  assert.match(await collectSentimentV2(sql, { now: new Date("2026-12-09T15:00:00Z"), symbols: syms }), /already written/);
  const [rec] = await sql<{ detail: V2Day }>`select detail from estimates where kind = ${V2_KIND}`;
  assert.equal(rec.detail.entries.length, 36);
  // Closes: good-headline stocks rise 10%, the others fall 5%.
  const { entry, exit5, exit20 } = v2Dates(day);
  for (const [i, s] of syms.entries()) {
    for (const [d, c] of [[entry, 10], [exit5, 10.5], [exit20, i % 2 === 0 ? 11 : 9.5]] as const) await sql`insert into screen_days (symbol, day, close) values (${s}, ${d}::date, ${c})`;
  }
  assert.match(await gradeSentimentV2(sql, new Date(`${exit20}T23:00:00Z`)), /1 graded; tone 1 counted \(collecting\)/);
  const t = await readV2Tallies(sql);
  assert.ok(t!.tone.mean! > 0.1);
  assert.equal(t!.accel.counted, 0); // nobody has 10 earlier days read
});

test("a record first attempted after the entry close is marked missed", async () => {
  const sql = await memoryDb();
  await occ(sql, "2026-12-08", {});
  assert.match(await collectSentimentV2(sql, { now: new Date("2026-12-09T22:00:00Z"), symbols: [] }), /missed/);
  const [rec] = await sql<{ detail: V2Day }>`select detail from estimates where kind = ${V2_KIND}`;
  assert.ok(rec.detail.skipped);
});
