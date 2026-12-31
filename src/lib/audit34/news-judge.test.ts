// audit34: the judge of the two news tests on made-up records: a pass, a fail, too few; a second program that parts on a
// planted mistake; nothing written after 31 May 2027 counts; read once on 30 June 2027 and kept.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { aliasImports, migratedDb } from "../test-pglite.ts";
import type { S3Row } from "../sentiment3-day.ts";
import type { EventRow } from "../sentiment4/events.ts";

aliasImports();
const { eventMain, eventsAgain, EVENT_ID, IC_ID, icAgain, icMain, NEWS_JUDGE, newsJudges } = await import("./news-judge.server.ts");
type NewsDay = import("./news-judge.server.ts").NewsDay;
type StudyDay = import("./news-judge.server.ts").StudyDay;
const { readOnce } = await import("../algo11/once.server.ts");
const dice = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const day = (i: number) => new Date(Date.parse("2026-12-15") + i * 86_400_000).toISOString().slice(0, 10);

/** `pull`: how far the score moves the return. */
function news(n: number, pull: number, seed = 3): NewsDay[] {
  const d = dice(seed);
  return Array.from({ length: n }, (_, i) => {
    const rows: S3Row[] = [], r5: Record<string, number> = {}, r20: Record<string, number> = {};
    for (let k = 0; k < 30; k++) {
      const s = `S${String(k).padStart(2, "0")}`, score = Math.round(100 * (d() - 0.5));
      rows.push([s, k === 29 ? "c" : "e", k === 28 ? null : score, 3, 4 + (k % 5), null, 0, [], 0, k % 3, 2 + (k % 3), k === 27 ? 2 : 1]);
      if (k !== 26) { r5[s] = (pull * score) / 1000 + 0.1 * (d() - 0.5); r20[s] = 0.1 * (d() - 0.5); }
    }
    return { rec: { day: day(i), writtenAt: `${day(i)}T22:00:00Z`, version: 1, rows }, out: i === 4 ? null : { gradedAt: "", r5, r20, pre5: {}, dropped: [] } };
  });
}
function study(n: number, pull: number, seed = 5): StudyDay[] {
  const d = dice(seed), kinds = ["rating", "guidance", "legal", "fda", "contract"] as const;
  return Array.from({ length: n }, (_, i) => {
    const events = Array.from({ length: 1 + (i % 4) }, (_, k): EventRow => [`T${k}`, kinds[(i + k) % 5]!, `${day(i)}T15:00:00Z`, ([1, -1, 1, 0] as const)[(i + k) % 4]!, "mid", `n${i}-${k}`]);
    const car = events.map((e, k) => (i % 9 === 0 && k === 0 ? null : e[3] * pull + 0.04 * (d() - 0.5)));
    return { rec: { day: day(i), writtenAt: "", version: 1, events }, out: { gradedAt: "", car: { 1: car, 5: car, 20: car } } };
  });
}
const word = (c: { own?: Record<string, string> }) => c.own?.verdict;

test("the words are the register's: the day, the last written day and every bar", () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; passRule: string }> }).entries;
  const ic = entries.find((e) => e.id === IC_ID)!.passRule, ev = entries.find((e) => e.id === EVENT_ID)!.passRule;
  for (const r of [ic, ev]) assert.ok(r.includes(`Judged once on ${NEWS_JUDGE.on}`) && r.includes(NEWS_JUDGE.writtenBy) && r.includes("t >= 2.4"));
  assert.ok(ic.includes("at least 60 counted sessions") && ic.includes("S1 at 5 sessions is the PRIMARY") && ev.includes("at least 50 events on at least 30 sessions"));
});

test("a pass, a fail and too few, and both programs agree", () => {
  assert.deepEqual([word(icMain(news(80, 1))), word(icMain(news(80, 0))), word(icMain(news(80, -1))), word(icMain(news(60, 1)))], ["PASSES", "DID NOT PASS", "DID NOT PASS", "TOO FEW TO TELL"], "60 records with one not graded are 59 sessions");
  assert.deepEqual([word(eventMain(study(60, 0.03))), word(eventMain(study(60, 0))), word(eventMain(study(28, 0.03)))], ["PASSES", "DID NOT PASS", "TOO FEW TO TELL"]);
  assert.equal(word(icMain([])), "TOO FEW TO TELL");
  assert.equal(word(eventMain([])), "TOO FEW TO TELL");
});

test("a planted mistake parts the two programs, and then there is no answer", () => {
  const n = news(80, 0.3), s = study(60, 0.01), parted = /two programs do not agree/;
  assert.throws(() => icMain(n, (d) => icAgain(d.map((x) => ({ ...x, rec: { ...x.rec, rows: x.rec.rows.map((r) => [...r.slice(0, 11), 1] as unknown as S3Row) } })))), parted, "names without the graded mark let in");
  assert.throws(() => icMain(n, (d) => { const m = icAgain(d); return { ...m, net: m.net + 0.004 }; }), parted, "the cost left out");
  assert.throws(() => eventMain(s, (d) => eventsAgain(d.map((x) => ({ ...x, rec: { ...x.rec, events: x.rec.events.map((e) => [e[0], e[1], e[2], 1, e[4], e[5]] as EventRow) } })))), parted, "the headline's direction not used");
  assert.throws(() => eventMain(s, (d) => { const m = eventsAgain(d); return { ...m, mean: m.mean + 0.002 }; }), parted);
});

test("read once on the day, from records written by 31 May; before it counts only", async () => {
  const sql = (await migratedDb()) as unknown as Sql, put = (kind: string, slot: string, detail: object, outcome: object | null) => sql.query(`insert into estimates (kind, subject, slot, due_at, detail, outcome, graded_at) values ($1, 'all', $2, now(), $3::jsonb, $4::jsonb, $5::timestamptz)`, [kind, slot, JSON.stringify(detail), outcome && JSON.stringify(outcome), outcome ? "2027-06-29T00:00:00Z" : null]);
  for (const d of news(70, 1)) await put("sentiment3-day", d.rec.day, d.rec, d.out);
  for (const d of study(50, 0.03)) await put("sentiment4-events", d.rec.day, d.rec, d.out);
  for (const d of news(1, -9)) await put("sentiment3-day", "2027-06-01", { ...d.rec, day: "2027-06-01" }, d.out);
  await put("sentiment3-day", "2027-05-30", { day: "2027-05-30", rows: [], skipped: "no close" }, { skipped: "no close" });
  const read = (at: string) => readOnce(sql, newsJudges(sql), Date.parse(at));
  const early = await read("2027-06-29T12:00:00Z");
  assert.deepEqual(early.map((r) => [r.registerId, r.counts.units, r.look]), [[IC_ID, 70, null], [EVENT_ID, 50, null]]);
  const day1 = await read("2027-06-30T12:00:00Z");
  assert.equal(day1[0]!.look!.cell.dueDays, 69);
  assert.deepEqual(day1.map((r) => word(r.look!.cell)), ["PASSES", "PASSES"]);
  assert.equal((day1[0]!.look!.also as { cells: unknown[] }).cells.length, 6);
  assert.equal((day1[1]!.look!.also as { cells: unknown[] }).cells.length, 19);
  await sql.query(`delete from estimates`);
  assert.deepEqual((await read("2027-07-09T12:00:00Z")).map((r) => r.look?.readAt), day1.map((r) => r.look?.readAt), "the first reading stands");
});
