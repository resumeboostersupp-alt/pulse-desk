// weak2 (W3): the input-age read (register 2026-12-23-weak2-bet-input-age-read) and the ledger rows that now say when
// their price and their slower inputs were read. Pure: made-up rows; the ledger is read as text. No network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const root = new URL("../../../", import.meta.url);
// Loaded by address so the typecheck does not follow it into the untyped research script.
const { propsLag, read, REGISTER_ID } = (await import(new URL("scripts/weak2-input-age.mjs", root).href)) as {
  propsLag: (madeAt: string) => string | null;
  read: (lines: string[], readAt: string) => Promise<any>;
  REGISTER_ID: string;
};
const src = (p: string) => readFileSync(new URL(p, root), "utf8");

test("registered first, descriptive, with the expected answer written before the read", () => {
  const e = (JSON.parse(src("research/register.json")) as { entries: Array<Record<string, string>> }).entries.find((x) => x.id === REGISTER_ID);
  assert.ok(e);
  assert.equal(e.passRule.startsWith("None: descriptive"), true);
  assert.match(e.why, /EXPECTED ANSWER, written before any outcome of these splits is read/);
  assert.match(e.data, /\[2026-12-15, 2026-12-20T21:01Z\) lag 2/);
});

test("props input lag by write time: the season record stopped at week 12 until the database copy of 2026-12-20 21:01Z", () => {
  assert.equal(propsLag("2026-12-01T20:00:00Z"), null);
  assert.equal(propsLag("2026-12-04T20:00:00Z"), "lag 0 (early)");
  assert.equal(propsLag("2026-12-10T20:00:00Z"), "lag 1");
  assert.equal(propsLag("2026-12-20T21:00:00Z"), "lag 2");
  assert.equal(propsLag("2026-12-20T21:01:00Z"), "lag 0 (late)");
});

const row = (id: number, made: string, group: string, extra: Record<string, unknown> = {}, graded = true) => JSON.stringify({ id, kind: "crowd", subject: `S${id}`, made_at: made, due_at: made, quoted: 0.5, graded_at: graded ? made : null, hit: graded ? id % 2 === 0 : null, detail: { group, ours: 0.6, ...extra } });

test("the read: per-group counts, props by lag, weather input ages; a later copy of a row wins", async () => {
  const lines = [
    row(1, "2026-12-04T10:00:00Z", "Props"),
    row(2, "2026-12-05T10:00:00Z", "Props"),
    row(3, "2026-12-10T10:00:00Z", "Props"),
    row(4, "2026-12-16T10:00:00Z", "Props", { priceAt: "2026-12-16T09:59:00Z" }),
    row(5, "2026-12-23T07:00:00Z", "Weather", { oursRaw: 0.6, forecastAt: "2026-12-23T06:30:00Z", correctionAt: "2026-12-23T01:00:00Z" }, false),
    row(6, "2026-12-22T07:00:00Z", "Weather", { oursRaw: 0.5 }, false),
    row(7, "2026-11-29T07:00:00Z", "Climate"),
    row(3, "2026-12-10T10:00:00Z", "Props", {}, true),
    JSON.stringify({ id: 8, kind: "btc15", made_at: "2026-12-04T10:00:00Z" }),
  ];
  const r = await read(lines, "2026-12-23T08:31:00Z");
  assert.equal(r.verdict, "descriptive record");
  assert.equal(r.rows, 8);
  assert.equal(r.crowdRows, 7);
  assert.deepEqual(r.groups.Props, { rows: 4, days: 4, gradedFirstDay: 4, withPriceTime: 1, firstMade: "2026-12-04T10:00:00Z", lastMade: "2026-12-16T10:00:00Z" });
  assert.equal(r.groups.Climate.rows, 1);
  assert.equal(r.props.byLag["lag 0 (early)"].n, 2);
  assert.equal(r.props.byLag["lag 1"].n, 1);
  assert.equal(r.props.byLag["lag 2"].n, 1);
  assert.equal(r.props.byLag["lag 1-2 pooled"].n, 2);
  assert.equal(r.weather.rowsWithInputTimes, 1);
  assert.equal(r.weather.forecastAge.medianMin, 30);
  assert.equal(r.weather.correctionAge.maxMin, 360);
  assert.equal(r.weather.correctionAge.over1h, 1);
  assert.equal(r.weather.correctionAge.over6h, 0);
  assert.deepEqual(r.weather.uncorrectedAfter, { rows: 1, oursEqualsRaw: 1, withRaw: 1 });
});

test("every crowd row the daily ledger writes says when its price was read; props rows say how old the season record was", () => {
  const ledger = src("src/lib/ledger.server.ts");
  const body = ledger.slice(ledger.indexOf("async function collectCrowd"), ledger.indexOf("async function recentRanges"));
  const pushes = body.split("\n").filter((l) => l.includes('rows.push(["crowd"'));
  assert.equal(pushes.length, 5, "board, Economy, Weather, Props, Politics");
  for (const l of pushes) assert.match(l, /priceAt: /, l.slice(0, 120));
  assert.match(pushes.find((l) => l.includes('group: "Props"'))!, /throughWeek: props\?\.throughWeek \?\? null, seasonAt: props\?\.seasonBuiltAt \?\? null/);
  const props = src("src/lib/props.functions.ts");
  assert.match(props, /seasonBuiltAt: nflSeason\.builtAt,\s*seasonFrom: nflSeason\.from/);
});
