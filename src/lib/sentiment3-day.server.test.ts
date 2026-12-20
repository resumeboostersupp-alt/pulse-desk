// The daily sentiment record's writer, grader and board read, against an in-memory Postgres (PGlite). No network.
//   node --experimental-strip-types --test src/lib/sentiment3-day.server.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { collectSentiment3Day, gradeRecord, gradeSentiment3Day, loadSentimentBoard, S3_TALLY_KEY } from "./sentiment3-day.server.ts";
import { FLAG, S3_DAY_KIND, type S3Day } from "./sentiment3-day.ts";

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table screen_days (symbol text not null, day date not null, close double precision not null, primary key (symbol, day));
    create table news_items (id bigserial primary key, source text not null, url text not null, title text not null, snippet text,
      published timestamptz, fetched timestamptz not null default now(), tickers text[], coins text[]);`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const D = "2026-12-15";
const uni = {
  stocks: [
    { symbol: "ACME", name: "Acme Robotics Inc.", flags: FLAG.graded },
    { symbol: "TINY", name: "Tiny Therapeutics Inc.", flags: FLAG.under10 },
  ],
  others: [{ symbol: "CL=F", kind: "futures" as const, name: "Crude oil", flags: FLAG.graded }],
};

test("writes the session's record once inside its window, marks gaps missed, and boards read it", async () => {
  const sql = await memoryDb();
  const at = (h: number) => new Date(Date.parse(`${D}T21:00:00Z`) - h * 3_600_000).toISOString();
  for (const [title, source, h] of [
    ["Acme Robotics beats estimates and raises guidance", "cnbc", 2],
    ["Acme Robotics wins large Army contract", "benzinga", 30],
    ["Acme Robotics shares rise after upbeat outlook", "benzinga", 80],
    ["Acme Robotics Announces Quarterly Dividend", "prnewswire", 5],
  ] as const) await sql`insert into news_items (source, url, title, snippet, published, fetched, tickers) values (${source}, ${`https://n.test/${encodeURIComponent(title)}`}, ${title}, ${""}, ${at(h)}::timestamptz, ${at(h)}::timestamptz, ${["ACME"]}::text[])`;
  await sql`insert into news_items (source, url, title, snippet, published, fetched) values (${"cnbc"}, ${"https://n.test/oil"}, ${"Oil prices jump as OPEC extends output cuts"}, ${""}, ${at(3)}::timestamptz, ${at(3)}::timestamptz)`;

  // Before the first record day: nothing.
  assert.match(await collectSentiment3Day(sql, { now: new Date("2026-12-11T23:00:00Z"), universe: uni }), /records start with/);
  // Session D (Tue) written after its close; Dec 14 (Mon) had no run, so it is written as missed.
  const note = await collectSentiment3Day(sql, { now: new Date(`${D}T22:00:00Z`), universe: uni });
  assert.match(note, /wrote 2026-12-15 with 3 assets/);
  assert.match(note, /1 earlier session written as missed/);
  assert.match(await collectSentiment3Day(sql, { now: new Date(`${D}T23:00:00Z`), universe: uni }), /already written/);
  const recs = await sql<{ slot: string; detail: S3Day }>`select slot, detail from estimates where kind = ${S3_DAY_KIND} order by slot`;
  assert.deepEqual(recs.map((r) => r.slot), ["2026-12-14", D]);
  assert.ok(recs[0].detail.skipped);
  const acme = recs[1].detail.rows.find((r) => r[0] === "ACME")!;
  assert.equal(acme[3], 3, "three independent stories counted; the release is not");
  assert.equal(acme[10], 1, "one counted story since the last close");
  const tiny = recs[1].detail.rows.find((r) => r[0] === "TINY")!;
  assert.equal(tiny[11] & FLAG.under10, FLAG.under10);
  assert.ok(recs[1].detail.rows.some((r) => r[0] === "CL=F" && r[1] === "f"));

  const board = await loadSentimentBoard(sql);
  assert.equal(board!.day, D);
  assert.equal(board!.earlierDay, null);
  assert.equal(board!.rows.find((r) => r.symbol === "ACME")!.name, "ACME", "names come from the site's lists; a test symbol has none");
  assert.ok(board!.summary.byClass.find((c) => c.cls === "e"));

  // The first run after the next open: a missing session is written SKIPPED, never late.
  const sql2 = await memoryDb();
  assert.match(await collectSentiment3Day(sql2, { now: new Date("2026-12-16T15:00:00Z"), universe: uni }), /2026-12-15 missed/);
});

test("grading: closes from screen_days with SPY as benchmark, futures from the breakout records; tally kept in kv", async () => {
  const sql = await memoryDb();
  const rec: S3Day = { day: "2026-12-15", writtenAt: "", version: 1, rows: [["ACME", "e", 40, 4, 2, 30, 2, [null, null, null, null, null, null, null], 0, 1, 1, FLAG.graded], ["CL=F", "f", null, 0, 0, 20, 1, [null, null, null, null, 20, null, null], 0, 0, 0, FLAG.graded], ["TINY", "e", null, 0, 0, null, 0, [null, null, null, null, null, null, null], 0, 0, 0, FLAG.under10]] };
  const closes = new Map<string, Map<string, number>>([
    ["ACME", new Map([["2026-12-08", 95], ["2026-12-15", 100], ["2026-12-22", 110], ["2027-01-14", 120]])],
    ["SPY", new Map([["2026-12-08", 100], ["2026-12-15", 100], ["2026-12-22", 101], ["2027-01-14", 102]])],
    ["CL=F", new Map([["2026-12-15", 70], ["2026-12-22", 63]])],
  ]);
  const out = gradeRecord(rec, closes, "now");
  assert.equal(out.r5.ACME, 0.09);
  assert.equal(out.r20.ACME, 0.18);
  assert.equal(out.pre5.ACME, Math.round((100 / 95 - 1) * 1e5) / 1e5);
  assert.equal(out.r5["CL=F"], -0.1);
  assert.equal(out.r20["CL=F"], undefined);
  assert.ok(!("TINY" in out.r5), "off the graded universe");

  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${S3_DAY_KIND}, ${"day"}, ${rec.day}, now(), 3, ${JSON.stringify(rec)}::jsonb)`;
  assert.match(await gradeSentiment3Day(sql, new Date("2027-01-02T12:00:00Z")), /0 graded/, "the 20th session is not stored yet");
  for (const [d, c] of closes.get("ACME")!) await sql`insert into screen_days (symbol, day, close) values (${"ACME"}, ${d}::date, ${c})`;
  for (const [d, c] of closes.get("SPY")!) await sql`insert into screen_days (symbol, day, close) values (${"SPY"}, ${d}::date, ${c})`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${"breakout-day"}, ${"day"}, ${"2026-12-15"}, now(), 1, ${JSON.stringify({ day: "2026-12-15", ids: ["CL=F"], closes: [70] })}::jsonb)`;
  assert.match(await gradeSentiment3Day(sql, new Date("2027-01-15T12:00:00Z")), /1 graded; collecting/);
  const [kept] = await sql<{ value: { status: string; graded: number } }>`select value from kv where key = ${S3_TALLY_KEY}`;
  assert.equal(kept.value.status, "collecting");
  assert.equal(kept.value.graded, 1);
});
