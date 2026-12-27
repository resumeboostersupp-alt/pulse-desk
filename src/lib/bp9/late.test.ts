// bp9 items 3 and 4: the late-news cell (its unit, its statistic, no settlement before a checkpoint) and the practice
// status kept as read. In-memory Postgres with every migration, an injected clock, no network.
import { aliasImports, migratedDb } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Injury } from "../nfl-data.ts";
import { designOf } from "../bp7/sequential.ts";
import { BP9_LATE_NEWS_ENTRY, LEDGER } from "../test-ledger.ts";
import { lateCell, lateCounts, lateD, unitWhy, type LatePair } from "./late-news.ts";
import { bp9Params } from "./params.ts";
import { practiceRows, writePractice } from "./practice.server.ts";

aliasImports();
const { bp9Check, checkpointDue, latePairs } = await import("./check.server.ts");
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const P = bp9Params.lateNews;
const H = 3600_000;
const DAY = 24 * H;
const FROM = Date.parse(P.from);
const iso = (t: number) => new Date(t).toISOString();
const pair = (o: Partial<LatePair> = {}, day = 0): LatePair => ({
  ticker: "T", due: iso(FROM + (day + 2) * DAY), firstAt: iso(FROM + day * DAY - 48 * H), lateAt: iso(FROM + day * DAY + H),
  oursF: 0.4, priceF: 0.5, oursL: 0.4, priceL: 0.6, y: 1, ...o,
});

test("late news: the design and every frozen figure equal the register's entry", () => {
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown> & { id: string }> };
  const e = reg.entries.find((x) => x.id === P.registerId)!;
  assert.deepEqual(BP9_LATE_NEWS_ENTRY.sequential, e.sequential);
  const d = designOf(e as { id: string });
  assert.equal(d.minRows, P.minUnits);
  assert.ok(LEDGER[P.registerId]);
  const said = JSON.stringify(e);
  for (const w of ["2026-12-27T19:30Z", "at least 6 hours", "2027-02-16T00:00Z", "at least 300 units on at least 5 due days", "at least 0.0021", "no props gate exam unit"]) assert.ok(said.includes(w), w);
  assert.equal(iso(Date.parse(P.from)), "2026-12-27T19:30:00.000Z");
  assert.equal(P.minGapMs, 6 * H);
});

test("late news: which pairs are units, and why the others are not", () => {
  assert.equal(unitWhy(pair()), null);
  assert.match(unitWhy(pair({ lateAt: iso(FROM - 1) }))!, /before the entry's start/);
  assert.match(unitWhy(pair({ due: P.dueBefore }))!, /after the entry's end/);
  assert.match(unitWhy(pair({ firstAt: iso(FROM + H - 6 * H + 1) }))!, /under 6 hours/);
  assert.equal(unitWhy(pair({ firstAt: iso(FROM + H - 6 * H) })), null);
  assert.match(unitWhy(pair({ oursL: null }))!, /no own chance/);
  assert.match(unitWhy(pair({ priceL: 1 }))!, /no price/);
  const c = lateCounts([pair(), pair({ priceL: 0.52 }), pair({ priceF: 0 })]);
  assert.deepEqual([c.units, c.dueDays, c.priceMoved5c, c.oursMoved1c], [2, 1, 1, 0]);
  assert.equal(c.worthIfPriceFair, Math.round(((0.01 + 0.0004) / 2) * 1e5) / 1e5);
});

test("late news: d is the growth of our gap; under a fair price its mean is the squared move", () => {
  // Ours does not move: d = (priceF - y)^2 - (priceL - y)^2.
  const u = { oursF: 0.4, oursL: 0.4, priceF: 0.5, priceL: 0.6 };
  assert.ok(Math.abs(lateD({ ...u, y: 1 }) - (0.25 - 0.16)) < 1e-12);
  assert.ok(Math.abs(0.6 * lateD({ ...u, y: 1 }) + 0.4 * lateD({ ...u, y: 0 }) - 0.01) < 1e-12);
  // Ours learns exactly what the price learned: no growth.
  assert.ok(Math.abs(lateD({ oursF: 0.5, oursL: 0.6, priceF: 0.5, priceL: 0.6, y: 0 })) < 1e-12);
});

test("late news: the cell needs 300 units on 5 due days and both halves above zero", () => {
  const many = (days: number, per: number, y: (d: number, i: number) => 0 | 1) => Array.from({ length: days * per }, (_, k) => pair({ ticker: `T${k}`, y: y(Math.floor(k / per), k % per) }, Math.floor(k / per)));
  const good = lateCell(many(6, 50, (d, i) => (i % 10 < 6 + (d % 3) ? 1 : 0)));
  assert.deepEqual([good.rows, good.dueDays, good.barsOk], [300, 6, true]);
  assert.ok(good.z != null && good.z > 0);
  const few = lateCell(many(4, 100, () => 1));
  assert.deepEqual([few.z, few.barsOk], [null, false]);
  const turned = lateCell(many(6, 50, (d, i) => (d < 3 ? 1 : i < 5 ? 1 : 0)));
  assert.equal(turned.barsOk, false);
  assert.equal(lateCell([pair({ y: null })]).rows, 0);
});

test("late news: no settlement is selected before a checkpoint's date, and the first row is the oldest crowd row", async () => {
  const sql = await migratedDb();
  const row = (kind: string, slot: string, made: number, quoted: number, hit: boolean | null) =>
    sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, hit) values (${kind}, 'T1', ${slot}, ${iso(made)}, ${iso(FROM + 2 * DAY)}, ${quoted}, ${JSON.stringify({ group: "Props", ours: 0.4, oursBook: quoted })}::jsonb, ${hit})`;
  await row("crowd", "d2", FROM - 4 * H, 0.55, true);
  await row("crowd", "d1", FROM - 30 * H, 0.5, true);
  await row(P.kind, P.slot, FROM + H, 0.6, null);
  const [before] = await latePairs(sql, false);
  assert.deepEqual([before.priceF, before.priceL, before.y], [0.5, 0.6, null]);
  assert.equal((await latePairs(sql, true))[0].y, 1);
  assert.equal(checkpointDue(Date.parse("2027-01-07T23:59:00Z"), 0), null);
  assert.equal(checkpointDue(Date.parse("2027-01-08T00:00:00Z"), 0)?.date, "2027-01-08");
  assert.equal(checkpointDue(Date.parse("2027-01-10T00:00:00Z"), 1), null);
  const asked: string[] = [];
  const spy = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (asked.push(s.join("?")), sql(s, ...v)), { query: (t: string, v?: unknown[]) => (asked.push(t), sql.query(t, v)) }) as unknown as typeof sql;
  const early = await bp9Check(spy, Date.parse("2027-01-07T23:59:00Z"));
  assert.ok(asked.length >= 4 && !asked.some((q) => /\bhit\b|outcome/.test(q)), "no query names a settlement before the checkpoint");
  assert.deepEqual([early.lateNews.units, early.lateNews.cell, early.lateNews.worthIfPriceFair], [1, null, 0.01]);
  assert.deepEqual(early.across.ours, { rows: 1, moved: 0, max: 0 });
  assert.deepEqual(early.across.oursBook, { rows: 1, moved: 1, max: 0.05 });
  assert.ok(!/"hit"|"y"/.test(JSON.stringify(early)));
});

const inj = (o: Partial<Injury>): Injury => ({ id: "a", name: "Al Alpha", team: "KC", pos: "WR", week: 14, status: "", practice: "", injury: "Knee", ...o });
const FULL = "Full Participation in Practice";
const LTD = "Limited Participation in Practice";
const DNP = "Did Not Participate In Practice";

test("practice status: the three words, blank rows left out", () => {
  const rows = practiceRows([inj({ practice: FULL }), inj({ id: "b", practice: LTD }), inj({ id: "c", practice: DNP, status: "Questionable" }), inj({ id: "d" })]);
  assert.deepEqual(rows.map((r) => [r.practice, r.status]), [["Full", ""], ["Limited", ""], ["DNP", "Questionable"]]);
});

test("practice status: one row per change; the state known at any earlier time stays readable", async () => {
  const sql = await migratedDb();
  const t0 = Date.parse("2026-12-10T07:00:00Z");
  assert.deepEqual(await writePractice(sql, 2026, [inj({ practice: DNP })], t0), { added: 1, same: 0 });
  assert.deepEqual(await writePractice(sql, 2026, [inj({ practice: DNP })], t0 + 6 * H), { added: 0, same: 1 });
  assert.deepEqual(await writePractice(sql, 2026, [inj({ practice: LTD, status: "Questionable" })], t0 + DAY), { added: 1, same: 0 });
  // The same read again, and an older copy read late, change nothing.
  assert.deepEqual(await writePractice(sql, 2026, [inj({ practice: LTD, status: "Questionable" })], t0 + DAY), { added: 0, same: 0 });
  assert.deepEqual(await writePractice(sql, 2026, [inj({ practice: DNP })], t0 + 12 * H), { added: 0, same: 0 });
  // A change of the game status alone is a change too.
  assert.deepEqual(await writePractice(sql, 2026, [inj({ practice: LTD, status: "Out" })], t0 + DAY + 2 * H), { added: 1, same: 0 });
  // Back to an earlier word is a new row, never an overwrite.
  assert.deepEqual(await writePractice(sql, 2026, [inj({ practice: DNP })], t0 + 2 * DAY), { added: 1, same: 0 });
  const known = async (t: number) => (await sql<{ practice: string }>`select practice from nfl_practice_status where player_key = 'a' and first_read_at <= ${iso(t)} order by first_read_at desc limit 1`)[0]?.practice;
  assert.deepEqual([await known(t0 - 1), await known(t0 + 7 * H), await known(t0 + DAY + H), await known(t0 + 3 * DAY)], [undefined, "DNP", "Limited", "DNP"]);
  const check = await bp9Check(sql, Date.parse("2026-12-28T00:00:00Z"));
  assert.equal(Array.isArray(check.practice) && check.practice.reduce((s, r) => s + r.rows, 0), 4);
});
