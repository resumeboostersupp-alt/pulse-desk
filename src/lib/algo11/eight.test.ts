// algo11: the judges of the eight entries that had none, each walked from stored rows to its look on made-up rows with a
// known answer: one that must pass, one that must fail, one with too few. In-memory Postgres, injected clocks, no network.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { units, type ClvContract } from "../algo3/clv.ts";
import { learningRule as R } from "../algo2/params.ts";
import { coverageRule as C } from "../algo4/params.ts";
import { finishLook, type Cell } from "../algo7/looks.ts";
import { designOf } from "../bp7/sequential.ts";
import { clvCell, dayRead, finishOnce, onceCell, seqCell } from "./cells.ts";
import { at, DAY, freshStore, H, iso, joinsSettlement, seg, spied, store, stream, type Row } from "./made-up.ts";
import { algo11Params, bars, seqEntries as S } from "./params.ts";

aliasImports();
const { algo11Looks } = await import("./looks.server.ts");
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

type Entry = { id: string; registered: string; sequential?: { hash: string }; passRule?: string; test?: string };
const register = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Entry[] }).entries;
const entry = (id: string) => register.find((e) => e.id === id)!;
const read = (sql: Sql, id: string, now: number, dry = false) => algo11Looks(sql, now, { only: id, dry });
type Kept = { cell: Cell & { p?: number | null; enough?: boolean }; also: Record<string, unknown> };
const lookOf = (r: Awaited<ReturnType<typeof read>>, i = 0) => r.entries[i].look as unknown as Kept | null;
const verdict = (id: string, checkpoint: number, date: string, cell: Cell, others: number[] = [], prior: Parameters<typeof finishLook>[1] = []) => finishLook(entry(id), prior, { checkpoint, date, cell }, others, date).outcome.verdict;
/** Before the day: counts, no look, and no statement that reads a settlement; on the day with dry, the same. */
async function shut(sql: Sql, id: string, day: string, want: { graded: number; dueDays?: number }) {
  const { spy, asked } = spied(sql);
  const early = await read(spy, id, at(day) - 60_000);
  for (const e of early.entries) assert.deepEqual([e.look, e.gate.open], [null, false], id);
  assert.equal(early.entries[0].gate.why, `counts only until ${day}`);
  assert.equal(early.entries[0].counts.graded, want.graded);
  if (want.dueDays != null) assert.equal(early.entries[0].counts.dueDays, want.dueDays);
  assert.equal((await read(spy, id, at(day) + 60_000, true)).entries[0].look, null, "dry keeps nothing");
  assert.ok(asked.length > 1 && !asked.some(joinsSettlement), `${id}: a statement reads a settlement`);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from kv where key like ${`${algo11Params.keyPrefix}%`}`)[0].n, 0);
}

test("the figures in code are the register's own", () => {
  for (const e of Object.values(S)) {
    assert.deepEqual(JSON.parse(JSON.stringify(e.sequential)), entry(e.id).sequential, e.id);
    assert.equal(e.registered, entry(e.id).registered);
    assert.equal(designOf(e).checkpoints.length, e.sequential.checkpoints.length);
  }
  const rule = entry(R.registerId);
  assert.match(rule.passRule!, new RegExp(`Judged once on ${R.judgeOn}\\. .*at least 400 rows on at least 5 due days \\(Props\\) or 600 rows on at least 20 due days \\(Weather\\)`));
  assert.ok(rule.test!.includes("due before 2027-02-16T12:00Z"));
  assert.deepEqual([bars.rule.Props, bars.rule.Weather], [{ rows: 400, days: 5 }, { rows: 600, days: 20 }]);
  assert.ok(entry(C.registerId).passRule!.startsWith(`Judged once on ${C.judgeOn}.`));
});

test("cells by hand: the mean, both halves, the counts, and nothing without a spread between days", () => {
  const xs = [0.1, 0.3, 0.2, 0.2].map((d, i) => ({ day: `2027-01-0${i + 1}`, d }));
  const c = dayRead(xs);
  assert.deepEqual([c.rows, c.days, c.halves.map((h) => Math.round(h! * 100))], [4, 4, [20, 20]]);
  assert.deepEqual([seqCell(xs, 4).barsOk, seqCell(xs, 5).barsOk, seqCell(xs, 4, 5).barsOk, seqCell(xs, 4, 3, false).barsOk], [true, false, false, false]);
  assert.equal(seqCell(xs.map((x) => ({ ...x, d: 0.5 })), 1).z, null, "every day the same: no error can be measured");
  assert.deepEqual([onceCell(xs, { rows: 4, days: 4, t: 2 }).barsOk, onceCell(xs, { rows: 4, days: 5, t: 2 }).enough], [true, false]);
  const good = onceCell(xs, { rows: 4, days: 4, t: 2 });
  assert.equal(finishOnce(good, []).verdict, "PASSES");
  assert.equal(finishOnce(good, new Array<number>(700).fill(1)).verdict, "DID NOT PASS", "the correction counts the other tries");
  assert.equal(finishOnce(onceCell(xs, { rows: 5, days: 4, t: 2 }), []).verdict, "TOO FEW TO TELL");
  assert.equal(finishOnce({ ...good, own: { a: "passed", b: "did not pass" } }, []).verdict, "a: passed; b: did not pass");
});

test("a sum of price moves that cancels is a tie, not a direction", () => {
  const c = (clvOurs: number, i: number) => ({ subject: `K${i}`, group: "Weather", sub: "S", day: "2027-01-02", ours: 0.4, open: 0.5, clvOurs }) as unknown as ClvContract;
  const cs = [0.1, 0.2, -0.3].map(c);
  const graded = new Map<string, 0 | 1>(cs.map((x) => [x.subject, 1] as const));
  assert.notEqual(0.1 + 0.2 - 0.3, 0);
  assert.deepEqual(units(cs, graded, "Weather", 3).map((u) => [u.tie, u.agree]), [[true, null]]);
  assert.deepEqual(clvCell(units(cs, graded, "Weather", 3), 1, 0.55).rows, 0);
});

// ---------------------------------------------------------------- 01-18
const STATIONS = [["KXHIGHNY", "KNYC", "high"], ["KXLOWTCHI", "KMDW", "low"], ["KXHIGHDEN", "KDEN", "high"], ["KXLOWTPHIL", "KPHL", "low"]] as const;
/** Four stations, six ranges a day; the blend is nearer to what happens by `better`. */
function moreRows(days: number, better: number): Row[] {
  const out: Row[] = [], rnd = stream(5);
  for (let d = 0; d < days; d++) for (const [s, [series, station, kind]] of STATIONS.entries()) for (let k = 0; k < 6; k++) {
    const hit = k === (d + s) % 6, ours = 0.2 + 0.1 * rnd(), due = at("2026-12-30", 8) + d * DAY;
    const detail = { ours, oursNbm: ours + (hit ? 1 : -0.3) * better * (0.6 + rnd()), series, station, kind };
    const row = { kind: "wx-more", subject: `${series}-D${d}-K${k}`, due_at: iso(due), quoted: 0.2, hit };
    out.push({ ...row, slot: "a", made_at: iso(due - 40 * H), detail }, { ...row, slot: "b", made_at: iso(due - 20 * H), detail: { ...detail, oursNbm: hit ? 0.001 : 0.999 } });
  }
  return out;
}
test("01-18, nine more stations: the first row only, shut before the day, a pass, a fail and too few", async () => {
  const id = S.src7.id, sql = await freshStore();
  await store(sql, moreRows(17, 0.1));
  // Its first row is silent, its second speaks: a unit under the other reading only.
  const silent = { kind: "wx-more", subject: "KXHIGHDEN-LATE-K1", due_at: iso(at("2027-01-05")), quoted: 0.2, hit: true };
  await store(sql, [{ ...silent, slot: "a", made_at: iso(at("2027-01-03")), detail: { ours: 0.2, oursNbm: null, oursNbmWhy: "no bulletin block for the station", station: "KDEN", series: "KXHIGHDEN", kind: "high" } }, { ...silent, slot: "b", made_at: iso(at("2027-01-04")), detail: { ours: 0.2, oursNbm: 0.9, station: "KDEN", series: "KXHIGHDEN", kind: "high" } }]);
  await shut(sql, id, "2027-01-18", { graded: 408, dueDays: 17 });
  const r = await read(sql, id, at("2027-01-18", 1)), look = lookOf(r)!;
  const c = r.entries[0].counts as unknown as { otherReading: number; silent: Record<string, number> };
  assert.deepEqual([c.otherReading, c.silent], [409, { "no bulletin block for the station": 1 }]);
  assert.deepEqual([look.cell.rows, look.cell.barsOk, verdict(id, 0, "2027-01-18", look.cell)], [408, true, "PASSES"]);
  const also = look.also as { withoutDenverAndPhiladelphia: { rows: number }; alone: Record<string, { rows: number; silent: Record<string, number> }>; everyRowOursAgainstPrice: { all: { n: number }; byStation: Record<string, unknown> }; blendAgainstPrice: { gap: number } };
  assert.deepEqual([also.withoutDenverAndPhiladelphia.rows, also.alone.KDEN.rows, also.alone.KDEN.silent, also.everyRowOursAgainstPrice.all.n, Object.keys(also.everyRowOursAgainstPrice.byStation).length], [204, 102, { "no bulletin block for the station": 1 }, 409, 4]);
  assert.ok(also.blendAgainstPrice.gap < 0);
  // Kept once: better rows later change nothing.
  await sql`update estimates set hit = false where kind = 'wx-more'`;
  assert.deepEqual(lookOf(await read(sql, id, at("2027-01-19", 1))), JSON.parse(JSON.stringify(look)));

  const worse = await freshStore();
  await store(worse, moreRows(17, -0.1));
  const bad = lookOf(await read(worse, id, at("2027-01-18", 1)))!;
  assert.deepEqual([bad.cell.barsOk, verdict(id, 0, "2027-01-18", bad.cell)], [false, "CONTINUE"]);

  const few = await freshStore();
  await store(few, moreRows(12, 0.1));
  const short = (await read(few, id, at("2027-01-18", 1))).entries[0];
  assert.deepEqual([short.counts.graded, short.look, short.gate.open], [288, null, false]);
  assert.match(short.gate.why, /288 graded units are short of 300/);
});

// ---------------------------------------------------------------- 01-20, 01-27, 01-30
/** `cells` stations or stats a day, five contracts each. The price moves toward our chance where `toward`; we are the nearer one where `near`. */
function priceRows(group: "Weather" | "Props", names: readonly string[], from: string, days: number, toward: (d: number, s: number) => boolean | null, near: (d: number, s: number) => boolean, close: "crowd" | "props-offline" = "crowd"): Row[] {
  const out: Row[] = [];
  for (let d = 0; d < days; d++) for (const [s, name] of names.entries()) for (let k = 0; k < 5; k++) {
    const day = at(from) + d * DAY, due = day + (group === "Weather" ? 30 : 26) * H, kick = iso(day + 18 * H);
    const hit = (d + s + k) % 2 === 0, says = near(d, s) === hit, ours = says ? 0.7 : 0.3, move = toward(d, s);
    const last = move == null ? 0.5 : 0.5 + (move === (ours > 0.5) ? 0.05 : -0.05);
    const row = { subject: `${name}-${seg(day)}KCLAR-K${k}`, due_at: iso(due), hit };
    const detail = { group, ours, ...(group === "Props" ? { kickoffAt: kick } : {}) };
    out.push({ ...row, kind: "crowd", slot: "a", made_at: iso(day - 20 * H), quoted: 0.5, detail: { ...detail, priceAt: iso(day - 21 * H) } });
    out.push({ ...row, kind: close, slot: "b", made_at: iso(day - 2 * H), quoted: last, detail: { ...detail, priceAt: iso(day - 3 * H) }, hit: close === "crowd" ? hit : null });
    // After the start: no close, whatever it says.
    if (group === "Props") out.push({ ...row, kind: "crowd", slot: "c", made_at: iso(day + 19 * H), quoted: 0.99, detail });
  }
  return out;
}
const WX = ["KXHIGHCHI", "KXHIGHMIA", "KXHIGHAUS", "KXHIGHTBOS", "KXHIGHTDC", "KXHIGHLAX", "KXLOWTNYC"], STATS = ["KXNFLREC", "KXNFLRECYDS", "KXNFLRSHYDS"];
const mostly = (d: number, s: number) => (d * 3 + s) % 10 !== 0;
test("01-20, closing price, Weather: agreement by station-day, flat prices left out, a pass, a fail and too few", async () => {
  const id = S.clvWeather.id, sql = await freshStore();
  const near = (d: number, s: number) => (d + s) % 2 === 0;
  // The first station's price never moves on odd days: known before the outcome, so it leaves the count.
  await store(sql, priceRows("Weather", WX, "2026-12-30", 24, (d, s) => (s === 0 && d % 2 ? null : near(d, s) === mostly(d, s)), near));
  // By 01-20 the cell ends at 01-17 (due before 01-18): days due 12-31 to 01-17, of 24 stored.
  await shut(sql, id, "2027-01-20", { graded: 7 * 17 - 8, dueDays: 17 });
  const day = (await read(sql, id, at("2027-01-20", 1))).entries[0];
  assert.deepEqual([day.look, day.counts.graded], [null, 117], "18 days on the day itself, short of 120: it waits");
  const r = await read(sql, id, at("2027-01-21", 1)), look = lookOf(r)!;
  assert.deepEqual([look.cell.rows, look.cell.dueDays, look.cell.barsOk], [124, 19, true]);
  assert.equal(verdict(id, 0, "2027-01-21", look.cell), "PASSES");
  const also = look.also as { agreement: number; ties: number; units: number; byCell: Record<string, { contracts: number; moved: number }> };
  assert.ok(also.agreement > 0.85 && also.ties === 9 && also.units === 133);
  assert.ok(also.byCell.KXHIGHCHI.moved < 0.6 && also.byCell.KXHIGHMIA.moved === 1);

  const coin = await freshStore();
  await store(coin, priceRows("Weather", WX, "2026-12-30", 24, (d, s) => near(d, s) === ((d * 5 + s * 3) % 4 < 2), near));
  const flat = lookOf(await read(coin, id, at("2027-01-20", 1)))!;
  assert.deepEqual([flat.cell.rows, flat.cell.barsOk, verdict(id, 0, "2027-01-20", flat.cell)], [126, false, "CONTINUE"]);
});

test("a tie only the outcome shows brings a cell under its target: nothing is kept or said, and it waits", async () => {
  const id = S.clvWeather.id, sql = await freshStore();
  const rows = priceRows("Weather", WX, "2026-12-30", 24, () => true, (d, s) => (d + s) % 2 === 0);
  // One station's price moved toward us, and what we gained on two contracts we lost on a third: a tie no price shows.
  const ours = [0.6, 0.6, 1 - Math.sqrt(0.23), 0.5, 0.5], hit = [true, false, true, true, true];
  for (const r of rows) if (r.subject.startsWith("KXHIGHMIA")) { const k = Number(r.subject.at(-1)); r.detail.ours = ours[k]; r.hit = hit[k]; r.quoted = r.slot === "b" ? 0.55 : 0.5; }
  await store(sql, rows);
  const e = (await read(sql, id, at("2027-01-20", 1))).entries[0];
  assert.deepEqual([e.counts.graded, e.look, e.gate.open], [126, null, false]);
  assert.match(e.gate.why, /holds under 120 units: not a look yet, counts only/);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from kv where key like ${`${algo11Params.keyPrefix}%`}`)[0].n, 0);
  // Three days on there are enough without them.
  assert.equal(lookOf(await read(sql, id, at("2027-01-23", 1)))!.cell.rows, 126);
});

test("01-27 and 01-30, closing price, Props: the close is before kickoff; the second version takes the later store", async () => {
  const near = (d: number, s: number) => (d + s) % 2 === 0;
  const v1 = await freshStore();
  await store(v1, priceRows("Props", STATS, "2027-01-02", 20, (d, s) => near(d, s) === ((d * 3 + s) % 13 !== 0), near));
  await shut(v1, S.clvProps.id, "2027-01-27", { graded: 60 });
  const look = lookOf(await read(v1, S.clvProps.id, at("2027-01-27", 1)))!;
  assert.deepEqual([look.cell.rows, look.cell.barsOk, verdict(S.clvProps.id, 0, "2027-01-27", look.cell)], [60, true, "PASSES"]);
  assert.equal((look.also as { all: { moved: number } }).all.moved, 1);

  // Only the later store holds a second price: v1 has no close, v2 has one for every contract.
  const v2 = await freshStore();
  await store(v2, priceRows("Props", STATS, "2027-01-02", 20, (d, s) => near(d, s) === ((d * 3 + s) % 13 !== 0), near, "props-offline").filter((r) => r.slot !== "c"));
  assert.equal((await read(v2, S.clvProps.id, at("2027-01-27", 1))).entries[0].counts.graded, 0);
  await shut(v2, S.clv2.id, "2027-01-30", { graded: 60 });
  const second = lookOf(await read(v2, S.clv2.id, at("2027-01-30", 1)))!;
  assert.deepEqual([second.cell.rows, verdict(S.clv2.id, 0, "2027-01-30", second.cell)], [60, "PASSES"]);
  const also = second.also as { oneCrowdWriteOnly: { units: number }; closeShare: number; closeByStore: Record<string, number>; meanAbsMove: number };
  assert.deepEqual([also.oneCrowdWriteOnly.units, also.closeShare, also.closeByStore, also.meanAbsMove], [60, 1, { "props-offline": 300 }, 0.05]);

  const few = await freshStore();
  await store(few, priceRows("Props", STATS, "2027-01-02", 6, () => true, near, "props-offline"));
  assert.match((await read(few, S.clv2.id, at("2027-01-30", 1))).entries[0].gate.why, /18 graded units are short of 22/);
  // At the last look the target no longer holds it back: too few is said, never a pass.
  const short: Cell = { rows: 18, dueDays: 6, meanD: 0.4, t: 9, z: 5, halves: [0.4, 0.4], barsOk: false };
  assert.equal(verdict(S.clv2.id, 1, "2027-02-24", short, [], [{ checkpoint: 0, date: "2027-01-30", rows: 22, z: 0, otherBarsOk: false }]), "TOO FEW TO TELL");
});

// ---------------------------------------------------------------- 02-17, 03-31
/** `each` flagged contracts a day at 40 cents; `wins` of ten are won. A first row without a flag comes before some. */
function feeRows(group: "Props" | "Weather", from: string, days: number, each: number, wins: number): Row[] {
  const out: Row[] = [], names = group === "Props" ? STATS : WX;
  for (let d = 0; d < days; d++) for (let k = 0; k < each; k++) {
    const due = at(from, 6) + d * DAY, side = k % 2 ? "yes" : "no", won = (k * 7 + d) % 10 < wins, more = group === "Weather" && k % 5 === 0;
    const row = { kind: more ? "wx-more" : "crowd", subject: `${more ? "KXHIGHDEN" : names[k % names.length]}-F${d}-K${k}`, due_at: iso(due), quoted: 0.4, hit: (side === "yes") === won };
    const detail = { group: more ? "Weather more" : group, ours: side === "yes" ? 0.55 : 0.25, bid: side === "yes" ? 0.38 : 0.6 - 0.24, ask: side === "yes" ? 0.4 : 0.38 };
    if (k % 3 === 0) out.push({ ...row, slot: "a", made_at: iso(due - 40 * H), detail: { ...detail, ours: 0.4 } });
    out.push({ ...row, slot: "b", made_at: iso(due - 30 * H), detail: { ...detail, feesSide: side, feesCost: 0.42 } });
    out.push({ ...row, slot: "c", made_at: iso(due - 10 * H), detail: { ...detail, feesSide: side === "yes" ? "no" : "yes", feesCost: 0.01 } });
  }
  return out;
}
test("02-17, Props after fees: the first flagged row, its own cost, a pass, a fail, too few rows and too few days", async () => {
  const id = S.feesProps.id, sql = await freshStore();
  await store(sql, feeRows("Props", "2027-01-10", 25, 24, 6));
  await shut(sql, id, "2027-02-17", { graded: 600, dueDays: 25 });
  const r = await read(sql, id, at("2027-02-17", 1)), look = lookOf(r)!;
  assert.deepEqual([look.cell.rows, look.cell.barsOk, verdict(id, 0, "2027-02-17", look.cell)], [600, true, "PASSES"]);
  assert.ok(Math.abs(look.cell.meanD! - 0.18) < 0.03, `${look.cell.meanD}: about six wins in ten at 42 cents`);
  const also = look.also as { rowsWithAQuote: number; rowsFlagged: number; meanGap: number; bySide: Record<string, { flags: number }>; byCell: Record<string, unknown>; atTheMiddleNoFee: { mean: number } };
  assert.deepEqual([also.rowsWithAQuote, also.rowsFlagged, also.bySide.yes.flags, Object.keys(also.byCell).length], [1400, 1200, 300, 3]);
  assert.ok(also.atTheMiddleNoFee.mean !== look.cell.meanD);

  const lose = await freshStore();
  await store(lose, feeRows("Props", "2027-01-10", 25, 24, 3));
  const bad = lookOf(await read(lose, id, at("2027-02-17", 1)))!;
  assert.deepEqual([bad.cell.meanD! < 0, bad.cell.barsOk, verdict(id, 0, "2027-02-17", bad.cell)], [true, false, "CONTINUE"]);
  const few = await freshStore();
  await store(few, feeRows("Props", "2027-01-10", 20, 24, 6));
  assert.match((await read(few, id, at("2027-02-17", 1))).entries[0].gate.why, /480 graded units are short of 500/);
  const days = await freshStore();
  await store(days, feeRows("Props", "2027-01-10", 15, 40, 6));
  assert.deepEqual([lookOf(await read(days, id, at("2027-02-17", 1)))!.cell.dueDays, lookOf(await read(days, id, at("2027-02-17", 1)))!.cell.barsOk], [15, false], "under 20 due days cannot pass");
});
test("03-31, Weather after fees: both kinds of row, sixty days", async () => {
  const id = S.feesWeather.id, sql = await freshStore();
  await store(sql, feeRows("Weather", "2027-01-10", 70, 24, 6));
  await shut(sql, id, "2027-03-31", { graded: 1680, dueDays: 70 });
  const look = lookOf(await read(sql, id, at("2027-03-31", 1)))!;
  assert.deepEqual([look.cell.rows, look.cell.barsOk, verdict(id, 0, "2027-03-31", look.cell)], [1680, true, "PASSES"]);
  assert.deepEqual(Object.entries((look.also as { byKind: Record<string, { flags: number }> }).byKind).map(([k, v]) => [k, v.flags]), [["crowd", 1330], ["wx-more", 350]]);
});

// ---------------------------------------------------------------- 02-20
async function ruleRows(sql: Sql, group: "Props" | "Weather", days: number, each: number, better: number) {
  const rnd = stream(9), rows: Row[] = [], blend: Array<{ s: string; m: string; o: number; b: number }> = [];
  for (let d = 0; d < days; d++) for (let k = 0; k < each; k++) {
    const due = at("2027-01-05", 6) + d * DAY, hit = rnd() < 0.4, ours = 0.3 + 0.2 * rnd(), subject = `${group === "Props" ? STATS[k % 3] : WX[k % 7]}-R${d}-K${k}`;
    const made = iso(due - 30 * H);
    rows.push({ kind: "crowd", subject, slot: "a", made_at: made, due_at: iso(due), quoted: 0.4, detail: { group, ours }, hit });
    blend.push({ s: subject, m: made, o: ours, b: ours + (hit ? 1 : -1) * better * (0.7 + rnd()) });
  }
  await store(sql, rows);
  for (const [night, w] of [["2026-12-29", 0.6], ["2027-01-20", 0.5]] as const) await sql`insert into algo_rule_weights (grp, night, at, version, weights, base) values (${group}, ${night}::date, ${`${night}T00:31:00Z`}::timestamptz, ${R.version}, ${JSON.stringify([w, 0.1, 0.1, 0.1, 0.1])}::jsonb, 0.4)`;
  await sql.query(`insert into algo_rule_blend (subject, grp, made_at, version, night, ours, blend) select s, $2, m, $3, '2026-12-29', o, b from jsonb_to_recordset($1::jsonb) as x(s text, m timestamptz, o float8, b float8)`, [JSON.stringify(blend), group, R.version]);
}
test("02-20, the learning rule: each group by its own counts, a pass, a fail and too few", async () => {
  const sql = await freshStore();
  await ruleRows(sql, "Props", 8, 60, 0.05);
  await ruleRows(sql, "Weather", 30, 24, -0.05);
  await shut(sql, R.registerId, R.judgeOn, { graded: 480, dueDays: 8 });
  const r = await read(sql, R.registerId, at(R.judgeOn, 1));
  assert.deepEqual(r.entries.map((e) => [(e as { part?: string }).part, e.counts.graded]), [["Props", 480], ["Weather", 720]]);
  const [props, weather] = [lookOf(r, 0)!, lookOf(r, 1)!];
  assert.deepEqual([props.cell.enough, props.cell.barsOk, weather.cell.enough, weather.cell.barsOk], [true, true, true, false]);
  const also = props.also as { differs: number; weights: Array<[string, number[]]>; againstOurs: { gap: number } };
  assert.deepEqual([also.differs, also.weights.map(([n, w]) => [n, w[0]]), also.againstOurs.gap < 0], [1, [["2026-12-29", 0.6], ["2027-01-20", 0.5]], true]);
  const { onceVerdicts } = (await import("../../../scripts/algo7-look.mjs" as string)) as { onceVerdicts: (e: unknown[], o: () => number[], f: typeof finishOnce) => Array<{ part: string; verdict: string }> };
  assert.deepEqual(onceVerdicts(r.entries, () => [], finishOnce).map((v) => [v.part, v.verdict]), [["Props", "PASSES"], ["Weather", "DID NOT PASS"]]);
  assert.equal(onceVerdicts([{ ...r.entries[0] }, { ...r.entries[1], look: null }], () => [], finishOnce)[0].verdict, null, "both groups first");

  const few = await freshStore();
  await ruleRows(few, "Props", 4, 120, 0.05);
  const c = lookOf(await read(few, R.registerId, at(R.judgeOn, 1)))!.cell as Parameters<typeof finishOnce>[0];
  assert.deepEqual([c.rows, c.dueDays, finishOnce(c, []).verdict], [480, 4, "TOO FEW TO TELL"]);
});

// ---------------------------------------------------------------- 03-03
async function rangeRows(sql: Sql, days: number, q: number) {
  const rnd = stream(3), rows: Row[] = [];
  for (let d = 0; d < days; d++) for (const s of WX) for (let k = 0; k < 6; k++) {
    const due = at("2026-12-28", 30) + d * DAY, price = 0.1 + 0.3 * rnd();
    rows.push({ kind: "crowd", subject: `${s}-Q${d}-K${k}`, slot: "a", made_at: iso(due - 40 * H), due_at: iso(due), quoted: price, detail: { group: "Weather", ours: Math.min(0.95, price + 0.2 * rnd()) }, hit: rnd() < price });
  }
  await store(sql, rows);
  for (let d = 0; d < days + 2; d++) {
    const night = iso(at("2026-12-29") + d * DAY).slice(0, 10);
    await sql`insert into algo_nightly (night, version, summary) values (${night}::date, 'v', ${JSON.stringify({ algo4: { conformal: { tonight: [{ group: "Weather", calDays: 20, calUnits: 90, newestCalDay: null, q: { "80": q, "90": q * 1.5 } }] } } })}::jsonb)`;
  }
}
test("03-03, the 80% range: covers enough without covering all, too wide, and too few days", async () => {
  // The width that covers about eight in ten of these made-up station-days is worked out from them first.
  const { unitsOf } = await import("../algo4/conformal.ts"), { scoredRows } = await import("../algo1/scan.ts"), { readBoard } = await import("../algo1/engine.server.ts");
  const probe = await freshStore();
  await rangeRows(probe, 58, 1);
  const rs = unitsOf(scoredRows(await readBoard(probe)).rows, "Weather").map((u) => u.r).sort((a, b) => a - b), q = rs[Math.floor(rs.length * 0.82)];
  const sql = await freshStore();
  await rangeRows(sql, 58, q);
  await shut(sql, C.registerId, C.judgeOn, { graded: 7 * 57, dueDays: 57 });
  const good = lookOf(await read(sql, C.registerId, at(C.judgeOn, 1)))!;
  assert.deepEqual([good.cell.rows, good.cell.enough, good.cell.barsOk], [399, true, true], JSON.stringify(good.cell));
  const also = good.also as { covered: number; at80: { covered: number; meanWidth: number }; at90: { covered: number }; byStation: Record<string, unknown> };
  assert.ok(Math.abs(also.at80.covered - also.covered) < 0.001 && also.at90.covered >= also.at80.covered && Object.keys(also.byStation).length === 7);

  const wide = await freshStore();
  await rangeRows(wide, 58, q * 50);
  const all = lookOf(await read(wide, C.registerId, at(C.judgeOn, 1)))!.cell as Parameters<typeof finishOnce>[0];
  assert.deepEqual([all.enough, finishOnce(all, []).verdict], [true, "DID NOT PASS"], "covering everything is no pass");
  const few = await freshStore();
  await rangeRows(few, 25, q);
  assert.equal(finishOnce(lookOf(await read(few, C.registerId, at(C.judgeOn, 1)))!.cell as Parameters<typeof finishOnce>[0], []).verdict, "TOO FEW TO TELL");
});
