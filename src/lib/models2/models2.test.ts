// models2 (prediction models audit, round 2, 2026-12-24): the station-shifted forward voices (wx-fwd-shift-v1), the NFL
// favourite rows' tie rule, the Weather challenger's silent rows saying why, the forward counts naming models1's
// challenger, and the Props season record's age guard. In-memory Postgres and source checks; no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aliasImports, DB_STUB, migratedDb } from "../test-pglite.ts";
import { models2Params } from "./params.ts";
import { missesFor, shiftedVoice, type VoiceMiss } from "./voice-shift.ts";
import { gradeLineRow } from "./nfl-tie.ts";
import { seasonBehind, seasonBehindText } from "./season-age.ts";
import { challengerCounts, WEAK3_FORWARD_FROM, type CountRow } from "../weak4/forward-counts.ts";
import { rangeChances, FORWARD_SPREAD } from "../weather-forward.ts";

aliasImports({ "@/lib/db": DB_STUB });
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const DAY = 86400_000;
const now = Date.now();
const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
// The climate day D the forward log writes for: the UTC date after the write.
const D = dateOf(now + DAY);
const ranges = [
  { label: "47° or below", lo: -Infinity, hi: 47 },
  { label: "48° to 49°", lo: 48, hi: 49 },
  { label: "50° to 51°", lo: 50, hi: 51 },
  { label: "52° to 53°", lo: 52, hi: 53 },
  { label: "54° or above", lo: 54, hi: Infinity },
];
/** A voice's earlier rows at a station: `k` days before D, figure `c`, reading `y`, settled `gradedAgoH` hours ago. */
const miss = (k: number, c: number, y: number, gradedAgoH = 24): VoiceMiss => ({ slot: dateOf(Date.parse(`${D}T00:00:00Z`) - k * DAY), center: c, reading: y, gradedAt: new Date(now - gradedAgoH * 3600_000).toISOString() });

test("wx-fwd-shift-v1's frozen figures", () => {
  const p = models2Params.voices;
  assert.equal(p.registerId, "2026-12-24-models2-weather-voices-station-shift-forward");
  assert.equal(p.version, "wx-fwd-shift-v1");
  assert.deepEqual([...p.voices], ["nbm", "hrrr"]);
  assert.equal(p.windowDays, 21);
  assert.equal(p.minMisses, 7);
  assert.equal(p.minSpread, FORWARD_SPREAD);
  assert.equal(p.maxSpread, 6);
  const reg = JSON.parse(read("../../../research/register.json")) as { entries: Array<{ id: string; newVersionOf?: string }> };
  const e = reg.entries.find((x) => x.id === p.registerId);
  assert.ok(e, "registered");
  assert.match(String(e!.newVersionOf), /2026-12-02-weather-forward-nbm/);
});

test("the shift: only that voice's misses for D-22 to D-2, settled before the write", () => {
  const rows = [
    miss(1, 50, 53), // D-1: not settled when D is written
    miss(2, 50, 53),
    miss(22, 50, 53),
    miss(23, 50, 99), // outside the 21 days
    miss(5, 50, 99, -1), // settled after the write
  ];
  assert.deepEqual(missesFor(D, now, rows), [3, 3]);
});

test("the shift moves the centre by the mean miss and widens the spread to the misses' sd, within 2.5 to 6 F", () => {
  const steady = [2, 3, 4, 5, 6, 7, 8].map((k) => miss(k, 48, 51)); // HRRR-like: 3 F cold every day
  const r = shiftedVoice("hrrr", ranges, 49, D, now, steady);
  assert.equal(r.why, null);
  const s = r.shifted!;
  assert.equal(s.v, "wx-fwd-shift-v1");
  assert.equal(s.shift, 3);
  assert.equal(s.n, 7);
  assert.equal(s.spread, 2.5, "a steady miss keeps the frozen 2.5 F floor");
  assert.equal(s.center, 52);
  assert.equal(s.pick, "52° to 53°");
  // Before: the frozen voice names 48° to 49° at 49 F; after, the shifted one names the range the misses point to.
  const before = rangeChances(ranges, 49, FORWARD_SPREAD);
  assert.equal(ranges[before.indexOf(Math.max(...before))].label, "48° to 49°");
  assert.ok(Math.abs(s.chances.reduce((a, b) => a + b, 0) - 1) < 1e-5);
  const wild = [2, 3, 4, 5, 6, 7, 8].map((k, i) => miss(k, 50, i % 2 ? 70 : 30));
  assert.equal(shiftedVoice("nbm", ranges, 50, D, now, wild).shifted!.spread, 6, "capped at 6 F");
});

test("silent, with why: too few misses, or the Weather Service's own figure (not shifted)", () => {
  const six = [2, 3, 4, 5, 6, 7].map((k) => miss(k, 50, 51));
  assert.equal(shiftedVoice("nbm", ranges, 50, D, now, six).shifted, null);
  assert.match(String(shiftedVoice("nbm", ranges, 50, D, now, six).why), /6 misses/);
  assert.equal(shiftedVoice("nws", ranges, 50, D, now, six.concat(miss(8, 50, 51))).why, "voice not shifted");
});

test("never reads the price: the shift module names no crowd or quote field", () => {
  const src = read("./voice-shift.ts").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(src, /\bcrowd\b|\bquoted\b|\bprice\b/);
});

test("the forward log writes the shifted voice beside the frozen one, whose figure, spread and pick are unchanged", () => {
  const src = read("../weather-forward.server.ts");
  assert.match(src, /const misses = await voiceMisses\(sql, date, now\)/);
  assert.match(src, /voice === "nws" \? null : shiftedVoice\(voice, ranges!, Math\.round\(figure \* 10\) \/ 10, date, now, misses\.get\(`\$\{st\.station\}\|\$\{voice\}`\) \?\? \[\]\)/);
  assert.match(src, /center: Math\.round\(figure \* 10\) \/ 10, spread: FORWARD_SPREAD, pick: pick\?\.label \?\? null, ranges, source, madeAt, \.\.\.\(shift \?/);
});

test("the misses read: that voice's settled rows at the station, D-22 to D-2, none settled after the write", async () => {
  const sql = await migratedDb();
  (globalThis as { __testSql__?: unknown }).__testSql__ = sql;
  const { voiceMisses } = await import("./voice-shift.server.ts");
  const slot = (k: number) => dateOf(Date.parse(`${D}T00:00:00Z`) - k * DAY);
  const put = async (subject: string, k: number, center: number, reading: number | null, gradedAgoH: number | null) =>
    sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, outcome) values ('weather-fwd', ${subject}, ${slot(k)}, now(), 0.5, ${JSON.stringify({ center })}::jsonb, ${gradedAgoH == null ? null : new Date(now - gradedAgoH * 3600_000).toISOString()}::timestamptz, ${reading == null ? null : JSON.stringify({ reading })}::jsonb)`;
  await put("KMDW|hrrr", 2, 48, 51, 20);
  await put("KMDW|hrrr", 10, 47, 50, 200);
  await put("KMDW|hrrr", 25, 47, 99, 600); // outside the window
  await put("KMDW|hrrr", 3, 47, null, 100); // missing report
  await put("KMDW|hrrr", 4, 47, 50, null); // not settled
  await put("KMDW|nws", 2, 48, 51, 20); // a voice that is not shifted
  await put("KMDW|crowd", 2, 48, 51, 20);
  await put("KMIA|nbm", 5, 70, 71, 50);
  const m = await voiceMisses(sql, D, now);
  assert.deepEqual([...m.keys()].sort(), ["KMDW|hrrr", "KMIA|nbm"]);
  assert.deepEqual(m.get("KMDW|hrrr")!.map((r) => r.reading - r.center).sort(), [3, 3]);
  assert.ok(m.get("KMDW|hrrr")!.every((r) => Number.isFinite(Date.parse(r.gradedAt)) && Date.parse(r.gradedAt) < now), "settle times parse and are before the write");
});

test("NFL favourite rows: a game that ends level is void, not a miss (amendment 2026-12-24-models2-nfl-favourite-tie-void)", () => {
  // Before: lineResult(13, 13) is null, so `won === detail.side` graded Baltimore at Pittsburgh a miss.
  const tie = gradeLineRow(13, 13, "home");
  assert.equal(tie.hit, null);
  assert.equal(tie.outcome.tie, true);
  assert.equal(gradeLineRow(20, 13, "home").hit, true);
  assert.equal(gradeLineRow(13, 20, "home").hit, false);
  const src = read("../ledger.server.ts");
  const at = src.indexOf("export async function gradeNfl(");
  const fn = src.slice(at, src.indexOf("\n}\n", at));
  assert.match(fn, /gradeLineRow\(res\.homeScore, res\.awayScore, detail\.side\)/);
  assert.doesNotMatch(fn, /won === detail\.side/);
});

test("the Weather challenger's silent rows say why, and every row names its version", () => {
  const src = read("../ledger.server.ts");
  assert.match(src, /\.\.\.\(nws\.rows\.has\(row\.ticker\) \? \{\} : \{ oursNwsWhy: nws\.why \?\? "no range for this contract" \}\), nwsV: models1Params\.weather\.version/);
});

test("the challengers' counts name models1's Weather challenger and why it was silent", () => {
  const from = Date.parse(WEAK3_FORWARD_FROM);
  const iso = (ms: number) => new Date(ms).toISOString();
  const row = (o: Partial<CountRow>): CountRow => ({ made_at: iso(from + 3600_000), due_at: iso(from + 30 * 3600_000), graded: false, group: "Weather", ours: 0.3, ...o });
  const c = challengerCounts([row({ oursNws: 0.2, nwsV: "wx-nws-v1" }), row({ oursNws: null, nwsV: "wx-nws-v1", oursNwsWhy: "no NWS figure" }), row({ oursNws: null, nwsV: "wx-nws-v1", oursNwsWhy: "no NWS figure" }), row({ oursNws: null })], now);
  assert.equal(c.models1Weather.rows, 1);
  assert.deepEqual(c.models1WeatherSilent, { rows: 2, why: { "no NWS figure": 2 } });
  const srv = read("../weak4/forward-counts.server.ts").replace(/\/\/.*$/gm, "");
  assert.match(srv, /detail->>'oursNws'/);
  assert.match(srv, /detail->>'oursNwsWhy' as ours_nws_why/);
  assert.doesNotMatch(srv, /\bhit\b|\boutcome\b/);
});

test("Props: the board and each row say how many finished games the season record lacks", () => {
  const t = Date.parse("2026-12-24T12:00:00Z");
  const k = (h: number) => t - h * 3600_000;
  const facts = { schedule: true, missing: [{ id: "a", kickoff: k(24 * 9) }, { id: "b", kickoff: k(24 * 3) }, { id: "c", kickoff: k(20) }] };
  const b = seasonBehind(facts, t)!;
  assert.equal(b.missing, 2, "a game finished under two days ago is not yet late");
  assert.equal(b.days, 9);
  assert.match(String(seasonBehindText(b, 12)), /run through week 12 and lack 2 finished games, the oldest from 9 days ago/);
  assert.equal(seasonBehindText(seasonBehind({ schedule: true, missing: [] }, t), 15), null);
  assert.equal(seasonBehind({ schedule: false, missing: [] }, t), null);
  assert.match(read("../props.functions.ts"), /seasonBehind: await seasonBehindNow\(nflSeason\)/);
  assert.match(read("../ledger.server.ts"), /seasonMissing: props\?\.seasonBehind \? props\.seasonBehind\.missing : null/);
});
