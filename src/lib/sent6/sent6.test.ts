import assert from "node:assert/strict";
import { test } from "node:test";
import { loadDeribitVol } from "../crypto-derivatives.server.ts";
import type { Sql } from "../db.ts";
import { setSwitch } from "../history/switches.ts";
import { openXlsx, xlsxSheet } from "../outside/activity-feeds.ts";
import { DVOL_DAYS, dvolUrl, lastDvolDays, parseDvolCandles } from "../outside/deribit-vol.ts";
import { buildLines } from "../sent4/lines.server.ts";
import { dvolSpec, KEEP } from "../sent5/keep.ts";
import { checkDays, pastMissing } from "../sent5/keep.server.ts";
import { SCE_URL } from "../sentiment-gauges.server.ts";
import { migratedDb } from "../test-pglite.ts";
import { drySheets } from "./sheets.server.ts";
import { outlineOf } from "./sheets.ts";

const DAY = 86_400_000, MIN = 60_000;
const NOW = Date.parse("2026-12-20T17:00:00Z"); // over a week back: the store turns away a reading known in the future of the real clock
/** Deribit as it answers: one candle for each UTC day whose start lies inside the span asked for. */
const candles = (from: number, to: number) => {
  const out: number[][] = [];
  for (let t = Math.ceil(from / DAY) * DAY; t <= to; t += DAY) { const v = 40 + ((t / DAY) % 9) + (to - t > 40 * DAY ? 60 : 0); out.push([t, v, v + 2, v - 2, v + 1]); }
  return { result: { data: out } };
};
function venue() {
  const spans: number[] = [];
  let calls = 0;
  const fetch = (async (input: unknown) => {
    const u = new URL(String(input));
    calls++;
    if (!u.pathname.includes("volatility_index")) return new Response(JSON.stringify({ result: [] }), { status: 200 });
    const from = Number(u.searchParams.get("start_timestamp")), to = Number(u.searchParams.get("end_timestamp"));
    if (u.searchParams.get("currency") === "BTC") spans.push(Math.round((to - from) / DAY));
    return new Response(JSON.stringify(candles(from, to)), { status: 200 });
  }) as typeof globalThis.fetch;
  return { fetch, spans, calls: () => calls };
}
const held = async (sql: Sql, coin: "BTC" | "ETH") => Number((await sql<{ n: number }>`select count(*)::int as n from observations where series_id = ${dvolSpec(coin).seriesId}`)[0]?.n);

test("sent6: a longer answer gives the panel the same four figures as the usual one", () => {
  const usual = candles(NOW - DVOL_DAYS * DAY, NOW), long = candles(NOW - KEEP.backDays * DAY, NOW);
  assert.notDeepEqual(parseDvolCandles(long), parseDvolCandles(usual), "uncut, the 30-day high would be a year's");
  assert.deepEqual(parseDvolCandles(lastDvolDays(long, NOW)), parseDvolCandles(usual));
  assert.deepEqual([lastDvolDays(null, NOW), lastDvolDays({ error: 1 }, NOW)], [null, { error: 1 }]);
  assert.equal(new URL(dvolUrl("BTC", NOW)).searchParams.get("start_timestamp"), String(NOW - 31 * DAY), "without a word on days it asks as before");
});

test("sent6: with the switch off 31 days are asked for; on, the past fills in seven reads of as many requests, then 31 again, and the lines speak", async () => {
  const sql = await migratedDb(), v = venue();
  const read = async (at: number) => { const n = v.calls(); const got = await loadDeribitVol({ sql, fetch: v.fetch, now: at }); assert.equal(v.calls() - n, 6); return got; };
  const before = (await read(NOW)).data;
  assert.deepEqual([v.spans.at(-1), await held(sql, "BTC")], [31, 0]);
  await sql`delete from kv where key = 'feed:deribit-vol'`;
  await setSwitch(sql, "mood-days", true);
  assert.deepEqual((await read(NOW)).data, before, "the page's figures do not change");
  assert.deepEqual([v.spans.at(-1), await held(sql, "BTC"), await held(sql, "ETH")], [KEEP.backDays, KEEP.perRead, KEEP.perRead]);
  let at = NOW;
  const counts: number[] = [];
  for (let i = 1; i < 7; i++) { at += 20 * MIN; await read(at); counts.push(await held(sql, "ETH")); }
  // The day 400 days back began before the hour asked from, so 399 finished days come.
  assert.deepEqual(counts, [120, 180, 240, 300, 360, 399]);
  await read(at += 20 * MIN);
  assert.equal(v.spans.at(-1), 31);
  // The next day one day more is written and nothing longer is asked for.
  await read(at += DAY);
  assert.deepEqual([v.spans.at(-1), await held(sql, "BTC")], [31, 400]);
  const [early] = await sql<{ n: number }>`select count(*)::int as n from observations where known_at < ${new Date(NOW).toISOString()}::timestamptz`;
  assert.equal(Number(early?.n), 0, "an old day is known from the day we read it");
  assert.ok((await checkDays(sql)).held.every((r) => r.known_too_early === 0));
  const lines = (await buildLines(sql, at + MIN, true)).lines.filter((l) => l.kind === "swing");
  assert.deepEqual(lines.map((l) => [l.id, l.step != null]), [["bitcoin-swing", true], ["ether-swing", true]]);
});

test("sent6: a source that holds fewer days is asked for the long answer once a day, not at every read", async () => {
  const sql = await migratedDb(), v = venue();
  await setSwitch(sql, "mood-days", true);
  const short = (async (input: unknown) => {
    const u = new URL(String(input));
    if (u.pathname.includes("volatility_index")) { await v.fetch(u.href); return new Response(JSON.stringify(candles(NOW - 45 * DAY, NOW)), { status: 200 }); }
    return v.fetch(u.href);
  }) as typeof globalThis.fetch;
  for (const at of [NOW, NOW + 20 * MIN, NOW + 40 * MIN]) await loadDeribitVol({ sql, fetch: short, now: at });
  assert.deepEqual(v.spans, [400, 31, 31]);
  assert.equal(await pastMissing(sql, dvolSpec("BTC"), DVOL_DAYS, NOW + DAY), true);
});

/** A zip whose files are kept as they are, the least a workbook needs. */
function zip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], dir: Uint8Array[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), body = enc.encode(text), h = new DataView(new ArrayBuffer(30)), d = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x04034b50, true); h.setUint16(26, n.length, true);
    d.setUint32(0, 0x02014b50, true); d.setUint32(20, body.length, true); d.setUint16(28, n.length, true); d.setUint32(42, at, true);
    parts.push(new Uint8Array(h.buffer), n, body); dir.push(new Uint8Array(d.buffer), n);
    at += 30 + n.length + body.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(10, Object.keys(files).length, true); end.setUint32(16, at, true);
  return new Uint8Array(Buffer.concat([...parts, ...dir, new Uint8Array(end.buffer)]));
}
const month = (i: number) => new Date(Date.UTC(2013, 5 + i, 1)).toISOString().slice(0, 7).replace("-", "");
const sheet = (n: number) => `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="B2" t="s"><v>1</v></c></row>${Array.from({ length: n }, (_, i) => `<row r="${i + 3}"><c r="A${i + 3}"><v>${month(i)}</v></c><c r="B${i + 3}"><v>${3.5 + i}</v></c></row>`).join("")}</sheetData></worksheet>`;
const book = () => zip({
  "xl/workbook.xml": `<workbook><sheets><sheet name="Made &amp; up" sheetId="1" r:id="rId1"/><sheet name="Short" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>`,
  "xl/sharedStrings.xml": `<sst><si><t>A made-up question</t></si><si><t>Median</t></si></sst>`,
  "xl/worksheets/sheet1.xml": sheet(40), "xl/worksheets/sheet2.xml": sheet(24),
});

test("sent6: a workbook opened once gives each sheet the rows the one-sheet reader gives", async () => {
  const b = await openXlsx(book());
  assert.deepEqual(b?.names, ["Made & up", "Short"]);
  assert.deepEqual(b?.rows("Short"), await xlsxSheet(book(), "Short"));
  assert.equal(b?.rows("Not there"), null);
});

test("sent6: an outline tells names, months and headings, and no reading", () => {
  const o = outlineOf("x", [{ A: "Words" }, {}, { B: "Median", C: "2024" }, { A: "201306", B: "3.5" }, { A: "201307", B: "-4e1", C: "n/a" }]);
  assert.deepEqual(o, { name: "x", rows: 4, columns: 3, months: 2, first: "201306", last: "201307", enough: false, head: [["Words"], ["Median", "#"], ["201306", "#"], ["201307", "#", "n/a"]] });
});

test("sent6: the dry read asks once, stores nothing, and does not ask while the site's own reader is paused or after a refusal", async () => {
  const sql = await migratedDb(), asked: string[] = [];
  const answer = (make: () => Response) => (async (u: unknown) => { asked.push(String(u)); return make(); }) as typeof globalThis.fetch;
  const rows = async () => Number((await sql<{ n: number }>`select (select count(*) from kv)::int + (select count(*) from observations)::int as n`)[0]?.n);
  const n = await rows();
  const got = await drySheets(sql, { fetch: answer(() => new Response(book() as BodyInit, { status: 200 })), now: NOW });
  assert.ok("sheets" in got && got.ok);
  assert.deepEqual(got.sheets.map((s) => [s.name, s.months, s.enough]), [["Made & up", 40, true], ["Short", 24, false]]);
  assert.doesNotMatch(JSON.stringify(got.sheets), /\d\.5/);
  assert.deepEqual([asked, await rows()], [[SCE_URL], n]);
  const no = await drySheets(sql, { fetch: answer(() => new Response("no", { status: 403 })), now: NOW });
  assert.ok("refused" in no && no.refused === 403);
  await sql`insert into kv (key, value, at) values ('feed:sentiment-sce', ${JSON.stringify({ pausedAt: NOW - DAY / 2 })}::jsonb, now())`;
  asked.length = 0;
  assert.match(String((await drySheets(sql, { fetch: answer(() => new Response("")), now: NOW }) as { note?: string }).note), /not asked/);
  assert.equal(asked.length, 0);
});
