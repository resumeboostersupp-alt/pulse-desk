// kpm180: 31 March 2027 gone through beforehand on MADE-UP rows, end to end: the look is read and kept, turned into the row of the
// list of looks, the temperature bets open by the rule of buys14 or stay shut, and the pages say something true each time. No real
// row, no network, no clock: every day is written down here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seqEntries as S } from "../algo11/params.ts";
import { at, DAY, freshStore, H, iso, joinsSettlement, seg, spied, store, stream, type Row } from "../algo11/made-up.ts";
import { answerLooks, algo11Looks } from "../algo11/looks.server.ts";
import { finishLook, type Cell } from "../algo7/looks.ts";
import { noBuySentence, noBuySentenceNow } from "../bp13/map.ts";
import { sequentialLedgerRead } from "../bp7/sequential-looks.ts";
import type { Look } from "../bp7/sequential.ts";
import { ownBuys, ownStates } from "../buys14/own-buy.server.ts";
import type { Sql } from "../db.ts";
import { soFar } from "../kpm151/so-far.ts";
import { oursVersion } from "../weak46/ours-version.ts";
import { FEE_TESTS, feeLine } from "./after-fees.ts";
import { registerP } from "./look-power.ts";
import { ownAnswer, type Looks } from "./own-answer.ts";

const ID = S.feesWeather.id, DAY1 = "2027-03-31", ON = at(DAY1, 1), AFTER = "2027-04-01";
/** The other results of the register, made up in the shape of 31 December 2026: 794 in all, one of them far out. */
const OTHERS = [1e-9, ...Array.from({ length: 792 }, (_, i) => (i + 1) / 793)];
const COST = 0.4168;
/** `each` bets a day on `days` days, of which `wins` in a hundred come true on every day; graded unless asked otherwise. */
function rows(days: number, each: number, wins: number, more: Record<string, unknown> = {}): Row[] {
  const rnd = stream(180), out: Row[] = [];
  for (let d = 0; d < days; d++) for (let k = 0; k < each; k++) {
    const due = at("2026-12-30", 6) + d * DAY, made = iso(due - 20 * H);
    out.push({ kind: k % 5 ? "crowd" : "wx-more", subject: `KXHIGHNY-${seg(due)}-B${k}.5`, slot: "a", made_at: made, due_at: iso(due), quoted: 0.39, hit: rnd() * 100 < wins, detail: { group: "Weather", ours: 0.6, bid: 0.38, ask: 0.4, feesV: "own-fees-v1", oursV: oursVersion("Weather"), feesSide: "yes", feesCost: COST, ...more } });
  }
  return out;
}
const read = async (sql: Sql, now = ON, looks: Looks = {}) => (await answerLooks(sql, "looks", now, { only: ID, looks })).entries[0];
type Kept = { checkpoint: number; date: string; cell: Cell };
const finish = (kept: Kept, prior: readonly Look[] = [], today = kept.date) => finishLook(S.feesWeather, prior, kept, OTHERS, today);
const weather = async (sql: Sql, looks: Looks, now = at(AFTER, 12)) => (await ownStates(sql, now, looks)).find((s) => s.group === "Weather")!;
const opened = async (sql: Sql, looks: Looks) => Object.keys((await ownBuys(sql, at(AFTER, 12), looks))?.groups ?? {});
const fee = (looks: Looks, today = AFTER) => feeLine(FEE_TESTS[0], { "fees-weather": { cases: 3700, days: 90 } }, today, looks).text;
const page = (passed: string[]) => soFar({ venue: "kalshi", name: "Kalshi", now: {}, written: null, hits: {}, states: {}, ladderWords: null, own: null, passed, today: AFTER }).line;

test("before the day: counts only, whoever asks, and nothing is kept", async () => {
  const sql = await freshStore(), { spy, asked } = spied(sql);
  await store(sql, rows(89, 41, 50));
  const r = await read(spy, at("2027-03-30", 23));
  assert.deepEqual([r.counts.graded, r.gate.open, r.look], [3649, false, null]);
  assert.ok(asked.every((q) => !joinsSettlement(q)));
  assert.equal(noBuySentenceNow("Weather", DAY1, {}), noBuySentence("Weather", DAY1), "until the day is over the page's sentence is the old one");
});

test("a pass: read once and kept, written down, opened by the rule, and the pages say so", async () => {
  const sql = await freshStore();
  await store(sql, rows(89, 41, 46.5));
  // The night's step or the route: whoever comes first keeps it, and the other finds the same.
  const night = (await algo11Looks(sql, ON, { withinDays: 3, looks: {} })).entries.find((e) => e.registerId === ID)!.look as Kept;
  assert.deepEqual((await read(sql)).look, night);
  await sql`update estimates set hit = false`;
  assert.deepEqual((await read(sql, ON + 5 * H)).look, night, "a later reading changes nothing");
  await sql.query("delete from estimates");
  await store(sql, rows(89, 41, 46.5));

  const f = finish(night), looks = { [ID]: [f.look] };
  assert.deepEqual([f.look.rows, f.look.otherBarsOk, f.outcome.verdict], [3649, true, "PASSES"], JSON.stringify(f));
  // Kept but not committed: nothing opens, and the page says that the answer is still missing.
  assert.deepEqual([(await weather(sql, {})).why, await opened(sql, {})], ["no look recorded", []]);
  assert.match(noBuySentenceNow("Weather", AFTER, {}), /was due on Mar 31, 2027 but its answer is not here yet\.$/);
  assert.match(fee({}), /The day has come, but there is no answer yet\./);
  // Committed: open by itself.
  const w = await weather(sql, looks);
  assert.deepEqual([w.open, await opened(sql, looks)], [true, ["Weather"]], w.why);
  assert.equal(sequentialLedgerRead(S.feesWeather, AFTER, looks).verdict, "passed");
  assert.match(noBuySentenceNow("Weather", AFTER, looks), /though our own chance passed its test of such bets on Mar 31, 2027\.$/);
  assert.match(page(["weather"]), /Only BUYs by our own chance \(weather\) come from a kind that passed its test\. No kind in the list below/);
  assert.match(fee(looks), /The answer is on the Tests page\./);
  assert.match((await read(sql, at("2027-06-30", 1), looks)).gate.why, /has its verdict: no further look/);
});

test("a committed pass opens nothing when the kept reading is gone or differs, or when our formula has changed", async () => {
  const sql = await freshStore();
  await store(sql, rows(89, 41, 46.5));
  const kept = (await read(sql)).look as Kept, looks = { [ID]: [finish(kept).look] };
  assert.equal((await weather(sql, looks)).open, true);
  assert.equal((await weather(sql, { [ID]: [{ ...looks[ID][0], z: 9 }] })).open, false, "a z that was not the one kept");
  await store(sql, rows(1, 1, 50, { oursV: "wx-ours-v2" }).map((r) => ({ ...r, subject: "KXHIGHNY-26DEC30-B99.5" })));
  assert.equal((await weather(sql, looks)).open, false, "one row of another formula among those tested");
  await sql.query("delete from kv where key like 'algo7-look:%'");
  assert.match((await weather(sql, looks)).why, /missing or does not agree/);
});

test("over its own bound, short of the register's correction: no pass, and nobody says it was below its bound", async () => {
  const sql = await freshStore();
  await store(sql, rows(89, 41, 44));
  const f = finish((await read(sql)).look as Kept), looks = { [ID]: [f.look] };
  assert.ok(f.look.z! > f.boundary && f.registerP! > 0.05, JSON.stringify(f));
  assert.deepEqual([f.look.otherBarsOk, f.outcome.verdict, (await weather(sql, looks)).open], [false, "CONTINUE", false]);
  assert.match(sequentialLedgerRead(S.feesWeather, AFTER, looks).said, /is over its boundary .* but not every other bar of the entry is met; the next is not before 2027-06-30\.$/);
});

test("not yet, and a loss: both stay open, the pages name the next day, and neither is called a loss", async () => {
  for (const wins of [42.5, 35]) {
    const sql = await freshStore();
    await store(sql, rows(89, 41, wins));
    const f = finish((await read(sql)).look as Kept), looks = { [ID]: [f.look] };
    if (wins === 35) assert.ok(f.look.z! < -4);
    assert.deepEqual([f.outcome.verdict, await opened(sql, looks)], ["CONTINUE", []]);
    assert.deepEqual(ownAnswer("weatherOwn", AFTER, looks), { is: "waiting", on: "2027-06-30", read: 1 });
    assert.match(noBuySentence("Weather", AFTER), /no test that could change this is due/, "what the old sentence would say, which is false");
    assert.match(noBuySentenceNow("Weather", AFTER, looks), /is read again on Jun 30, 2027, which may well say no\.$/);
    assert.match(noBuySentenceNow(null, "2027-06-01", looks), /\(player props\) was due on Feb 17, 2027 but its answer is not here yet\.$/, "the older of the two comes first");
    assert.match(fee(looks), /We have looked before, and it was not clear\./);
    assert.doesNotMatch(fee(looks), /lost|losing|loses/);
  }
});

test("too few: no look is read on the day, and the first day with enough rows reads it", async () => {
  const sql = await freshStore();
  await store(sql, rows(89, 16, 46.5));
  const r = await read(sql);
  assert.deepEqual([r.look, r.counts.graded], [null, 1424]);
  assert.match(r.gate.why, /1424 graded units are short of 1500/);
  assert.equal(((await sql.query("select 1 from kv where key like 'algo7-look:%'")) as unknown[]).length, 0);
  await store(sql, rows(94, 16, 46.5).slice(89 * 16));
  const later = (await read(sql, at("2027-04-06", 1))).look as Kept;
  assert.deepEqual([later.date, later.cell.rows], ["2027-04-06", 1504]);
});

test("after a first look on some 3,650 rows, a later one cannot pass the register's correction, however good it is", () => {
  const cell = (n: number, z: number): Cell => ({ rows: n, dueDays: 90, meanD: 0.05, t: z, z, halves: [0.05, 0.05], barsOk: true });
  const first = finishLook(S.feesWeather, [], { checkpoint: 0, date: DAY1, cell: cell(3649, 1.2) }, OTHERS, DAY1).look;
  const june = finishLook(S.feesWeather, [first], { checkpoint: 1, date: "2027-06-30", cell: cell(7400, 8) }, OTHERS, "2027-06-30");
  assert.ok(june.look.z! > june.boundary && june.stagewiseP! > registerP(OTHERS));
  assert.deepEqual([june.look.otherBarsOk, june.outcome.verdict], [false, "CONTINUE"]);
});
