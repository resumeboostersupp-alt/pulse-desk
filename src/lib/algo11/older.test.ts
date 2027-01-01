// algo11: the older test versions judged once on a fixed day. Every one is walked on made-up rows with a known answer (a
// pass, a fail, too few), and its date, last due day and bars are held to the register's own words. In-memory Postgres,
// injected clocks, no network.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { finishOnce, type OnceCell } from "./cells.ts";
import { at, DAY, freshStore, H, iso, joinsSettlement, spied, store, stream, type Row } from "./made-up.ts";

aliasImports();
const { algo11Looks, allLooks, answerLooks, isLookRoute } = await import("./looks.server.ts");
const { gateWait, OLD, oldRows, oldUnits } = await import("./older.server.ts");
globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

type Spec = (typeof OLD)[number];
type Entry = { id: string; passRule?: unknown; test?: unknown; data?: unknown };
const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Entry[] }).entries;
const name = (s: Spec) => `${s.id}${s.part ? ` ${s.part}` : ""}`;
const gateVerdict = async () => "passed";
type Kept = { cell: OnceCell; also: Record<string, unknown> };
const pick = async (sql: Sql, s: Spec, now: number, more: { dry?: boolean; gateVerdict?: () => Promise<string> } = {}) =>
  (await algo11Looks(sql, now, { only: s.id, gateVerdict, ...more })).entries.find((e) => (e as { part?: string }).part === s.part)!;

test("dates, last due days and bars are the register's own words", () => {
  for (const s of OLD) {
    const e = entries.find((x) => x.id === s.id)!, rule = String(e.passRule), v1 = /^As (2026-[\w-]+-forward) with/.exec(String(e.test))?.[1], all = `${rule} ${String(e.test)} ${String(entries.find((x) => x.id === v1)?.test ?? "")}`;
    assert.match(rule, new RegExp(`Judged once on (or after )?${s.date}`), s.id);
    assert.ok(all.includes(s.dueBefore.replace(":00Z", "Z")), `${s.id}: rows end ${s.dueBefore}`);
    const bar = /at least ([\d,]+) (?:rows|units) on at least (\d+) due days/.exec(rule)!;
    assert.deepEqual([Number(bar[1].replace(",", "")), Number(bar[2])], [s.rows, s.days], s.id);
    assert.match(rule, />= 2\.0/);
    assert.equal(/after the props gate/.test(rule), s.gate === true, s.id);
    if (s.minDiff) assert.match(all, /(0\.005)/);
    if (s.field && s.kind === "crowd") assert.ok(all.includes(s.field), s.id);
    if (s.madeFrom) assert.ok(JSON.stringify(e).includes(s.madeFrom.replace(":00Z", "Z").replace(":00.000Z", "Z")), s.id);
  }
});

const TEAMS = ["KXHIGHCHI", "KXHIGHMIA", "KXHIGHAUS"], LAST = ["rush", "recyds", "rec"];
/** Rows for one entry: `n` contracts a day over `days` days ending three days before its rows end. Each contract also has a row the entry must not read. */
function rowsFor(s: Spec, days: number, n: number): Row[] {
  const out: Row[] = [], rnd = stream(17), end = Date.parse(s.dueBefore) - 3 * DAY;
  for (let d = 0; d < days; d++) for (let k = 0; k < n; k++) {
    const due = end - (days - 1 - d) * DAY + 6 * H, ours = 0.25 + 0.4 * rnd(), wx = s.kind !== "crowd" ? false : s.group !== "Props";
    const station = TEAMS[Math.floor(k / 6) % 3], day = iso(due).slice(0, 10), label = wx ? `${k}` : `Some One ${k + 10}+ ${LAST[k % 3]}`;
    const base = { group: s.group ?? "Weather", ours, title: wx ? `${station} high, ${day}` : `game ${day}`, label, pAbove: ours, side: k % 2 ? "above" : "below", ...(s.only ? { [s.only[0]]: s.only[1] } : {}) };
    const field = s.field ? { [s.field]: ours + (rnd() < 0.5 ? -1 : 1) * (0.03 + 0.05 * rnd()) } : {};
    const row = { kind: s.kind, subject: `${wx ? station : `KXNFL${LAST[k % 3].toUpperCase()}`}-${s.kind}${d}-K${k}`, due_at: iso(due), quoted: 0.5, hit: true };
    const good = { ...row, detail: { ...base, ...field } }, wild = { ...row, detail: { ...base, ...(s.field ? { [s.field]: 0.999 } : { ours: 0.999 }) } };
    if (s.pick === "all") out.push({ ...good, slot: "a", made_at: iso(due - 30 * H) });
    else if (s.pick === "first") out.push({ ...good, slot: "a", made_at: iso(due - 30 * H) }, { ...wild, slot: "b", made_at: iso(due - 10 * H) });
    // algo21: the earliest row is silent, as the 15Z write is; the second carries the chance; a later one must not be read.
    else if (s.pick === "firstSuch") out.push({ ...row, detail: { ...base, ours: 0.999, [s.field!]: null, [s.why!]: "2 of 3 voices missing" }, slot: "a", made_at: iso(due - 40 * H) }, { ...good, slot: "b", made_at: iso(due - 30 * H) }, { ...wild, slot: "c", made_at: iso(due - 10 * H) });
    else out.push({ ...wild, slot: "a", made_at: iso(due - 30 * H) }, { ...good, slot: "b", made_at: iso(due - 10 * H) }, { ...wild, slot: "c", made_at: iso(due + H) });
    // The price of a record whose own stored quote is no price.
    if (s.crowdPrice) out.push({ kind: "crowd", subject: row.subject, slot: "p", made_at: iso(due - 40 * H), due_at: iso(due), quoted: 0.45, detail: { group: "Props", ours, oursInj: ours + 0.05, oursInj2: ours + 0.05, label }, hit: true });
  }
  return out;
}
/** Settles every contract in favour of the version (or, `against`, of the stored chance). */
async function settle(sql: Sql, s: Spec, against: boolean) {
  const units = oldUnits(s, await oldRows(sql, s, true));
  const yes = units.map((u) => { const up = (u.said > u.ours) !== against; return s.kind === "btc15" ? (u.d.side === "above") === up : up; });
  await sql.query(`update estimates e set hit = x.h from (select unnest($1::text[]) as t, unnest($2::bool[]) as h) x where e.subject = x.t`, [units.map((u) => u.t), yes]);
  return units.length;
}

for (const s of OLD) test(`${name(s)}: shut before its day, then a pass, a fail and too few`, async () => {
  const days = s.days + 1, n = Math.ceil((s.rows / days + 1) / 18) * 18;
  const sql = await freshStore();
  await store(sql, rowsFor(s, days, n));
  assert.equal(await settle(sql, s, false), days * n, "every contract is one unit");
  const { spy, asked } = spied(sql);
  const early = await pick(spy, s, at(s.date) - 60_000);
  assert.deepEqual([early.counts.graded, early.counts.dueDays, early.look, early.gate.why], [days * n, days, null, `counts only until ${s.date}`]);
  assert.equal((await pick(spy, s, at(s.date, 1), { dry: true })).look, null);
  assert.ok(asked.length > 1 && !asked.some(joinsSettlement), "no statement reads how a contract settled");
  const good = (await pick(sql, s, at(s.date, 1))).look as unknown as Kept;
  assert.deepEqual([good.cell.rows, good.cell.dueDays, good.cell.enough, good.cell.barsOk, finishOnce(good.cell, []).verdict], [days * n, days, true, true, "PASSES"], JSON.stringify(good.cell));
  const also = good.also as { againstOurs: { gap: number; n: number }; againstPrice: unknown; everyRow: { n: number } | null; next: Record<string, { n: number }>; byCell: unknown[] };
  assert.ok(also.againstOurs.gap < 0 && also.againstOurs.n === days * n && also.byCell.length === 3);
  if (s.sealPrice) assert.match(String(also.againstPrice), /not printed/);
  if (s.minDiff) assert.equal(also.everyRow!.n, days * n);
  if (s.next) assert.ok(Object.values(also.next)[0].n > 0, "the same contracts under the other version");
  assert.doesNotMatch(JSON.stringify(good), /NaN|Infinity/);

  await sql`delete from kv where key like 'algo7-look:%'`;
  await settle(sql, s, true);
  const bad = (await pick(sql, s, at(s.date, 1))).look as unknown as Kept;
  assert.deepEqual([bad.cell.enough, bad.cell.meanD! < 0, finishOnce(bad.cell, []).verdict], [true, true, "DID NOT PASS"]);

  const few = await freshStore();
  await store(few, rowsFor(s, s.days - 1, Math.ceil((s.rows / (s.days - 1) + 1) / 18) * 18));
  await settle(few, s, false);
  const c = ((await pick(few, s, at(s.date, 1))).look as unknown as Kept).cell;
  assert.ok(c.rows >= s.rows);
  assert.equal(finishOnce(c, []).verdict, "TOO FEW TO TELL", "enough rows, too few days");
});

test("the entries that wait for the props gate stay shut until it has its verdict, and after it failed", async () => {
  const s = OLD.find((x) => x.id === "2026-12-26-bp3-props-book-forward")!, sql = await freshStore();
  await store(sql, rowsFor(s, 9, 54));
  const { spy, asked } = spied(sql);
  for (const [verdict, why] of [["running", /waits for the props gate/], ["did not pass", /the props gate failed/]] as const) {
    const e = await pick(spy, s, at("2027-02-20"), { gateVerdict: async () => verdict });
    assert.deepEqual([e.gate.open, e.look], [false, null]);
    assert.match(e.gate.why, why);
  }
  assert.ok(!asked.some(joinsSettlement));
  assert.deepEqual([gateWait("passed"), gateWait("void")], [null, null]);
});

test("weak3's Weather version uses only station-days whose every range can be used, and makes them add to one", async () => {
  const s = OLD.find((x) => x.id === "2026-12-24-weak3-weather-sharpened-forward")!, sql = await freshStore();
  const rows = rowsFor(s, 2, 18);
  // One range of one station-day has no price: that whole day of the station goes.
  for (const r of rows) if (r.subject === "KXHIGHCHI-crowd0-K2" && r.slot === "a") r.quoted = null;
  await store(sql, rows);
  const units = oldUnits(s, await oldRows(sql, s, false));
  assert.equal(units.length, 30);
  const day = units.filter((u) => u.title === units[0].title);
  assert.ok(Math.abs(day.reduce((a, u) => a + u.said, 0) - 1) < 1e-9 && day.length === 6);
});

const injury = (i: number, week: number, d: number | null, late: boolean): Row => ({ kind: "nfl-injury-benefit", subject: `S${i}`, slot: `w${week}`, made_at: iso(at("2026-12-20")), due_at: iso(at("2026-12-22")), quoted: null, hit: d == null ? null : d > 0, outcome: { kind: "case", d, e: -0.02 + (i % 5) / 1000, actual: {}, dSnap: null, eSnap: null }, detail: { week, basis: null, starter: { status: "Out", pos: "WR" }, ...(late ? { reportRead: { kind: "pre-kickoff", at: iso(at("2026-12-22")) } } : { reportRead: { kind: "core", at: iso(at("2026-12-22")) } }) } });
test("the injury record: opens at sixty cases or after 02-15, and the late report's rows are their own cell", async () => {
  const id1 = "2026-12-08-nfl-injury-benefit-forward", id2 = "2026-12-25-models2-injury-report-pre-kickoff-read";
  const get = async (sql: Sql, id: string, now: number) => (await algo11Looks(sql, now, { only: id })).entries[0];
  const sql = await freshStore();
  const core = (n: number, sign = 1) => Array.from({ length: n }, (_, i) => injury(i, 14 + (i % 5), sign * (0.05 + (i % 7) / 100), false));
  await store(sql, core(59));
  await store(sql, Array.from({ length: 24 }, (_, i) => injury(100 + i, 14 + (i % 5), -0.05 - (i % 7) / 100, true)));
  const { spy, asked } = spied(sql);
  const waiting = await get(spy, id1, at("2027-01-10"));
  assert.deepEqual([waiting.counts.graded, waiting.counts.dueDays, waiting.look], [59, 5, null]);
  assert.equal((await get(spy, id2, at("2027-01-10"))).look, null);
  assert.ok(!asked.some((q) => /outcome/.test(q)));
  await store(sql, [injury(70, 16, 0.06, false)]);
  const [one, two] = [(await get(sql, id1, at("2027-01-11"))).look as unknown as Kept, (await get(sql, id2, at("2027-01-11"))).look as unknown as Kept];
  assert.deepEqual([one.cell.rows, finishOnce(one.cell, []).verdict], [60, "a, the player ranked first: passed; b, the estimated share: passed"]);
  assert.deepEqual([two.cell.rows, two.cell.own!["a, the player ranked first"]], [24, "did not pass"]);
  // The page's own tally leaves the late rows out too.
  const { injuryTally } = await import("../nfl-injury.server.ts");
  assert.equal((await injuryTally(sql, at("2027-01-11"))).written, 60);

  const few = await freshStore();
  await store(few, core(12));
  assert.equal((await get(few, id1, at("2027-02-15", 12))).look, null);
  assert.equal(((await get(few, id1, at("2027-02-16", 1))).look as unknown as Kept).cell.own!["a, the player ranked first"], "too few to tell");
});

test("Sleeper's drop list: forty priced rows from four days, or after 02-16", async () => {
  const id = "2026-12-25-src4-sleeper-props-pre-kickoff-forward";
  const rows = (n: number, yes: number, days: number): Row[] => Array.from({ length: n }, (_, i): Row[] => {
    const slot = iso(at("2027-01-03") + (i % days) * DAY).slice(0, 10), subject = `KXNFLREC-D${i}`, made = Date.parse(`${slot}T18:00:00Z`), hit = i % 10 < yes;
    return [{ kind: "props-sleeper", subject, slot, made_at: iso(made), due_at: iso(made + 8 * H), quoted: 0.5, detail: { list: "drop", game: `G${i % 12}` }, hit }, { kind: "crowd", subject, slot, made_at: iso(made - 5 * H), due_at: iso(made + 8 * H), quoted: 0.5, detail: { group: "Props", ours: 0.5 }, hit }];
  }).flat();
  const look = async (r: Row[], now: number) => { const sql = await freshStore(); await store(sql, r); return (await algo11Looks(sql, now, { only: id })).entries[0]; };
  assert.equal((await look(rows(39, 1, 5), at("2027-01-20"))).look, null);
  assert.equal((await look(rows(44, 1, 3), at("2027-01-20"))).look, null, "three days are not four");
  assert.equal(((await look(rows(44, 1, 5), at("2027-01-20"))).look as unknown as Kept).cell.own!["players on the drop list"], "passes");
  assert.equal(((await look(rows(44, 9, 5), at("2027-01-20"))).look as unknown as Kept).cell.own!["players on the drop list"], "does not pass");
  assert.equal(((await look(rows(12, 1, 5), at("2027-02-17", 1))).look as unknown as Kept).cell.own!["players on the drop list"], "too few to tell");
});

test("one route: every look by date, the older names answer their part, one entry alone, and a part that fails is named", async () => {
  const sql = await freshStore();
  const all = await allLooks(sql, at("2027-01-05"), { dry: true });
  assert.deepEqual([all.ok, all.entries.every((e) => e.look === null)], [true, true]);
  const dates = all.entries.map((e) => e.gate.date ?? "9");
  assert.deepEqual(dates, [...dates].sort());
  const ids = new Set(all.entries.map((e) => e.registerId));
  assert.equal(ids.size, 8 + 8 + 14 + 3 + 7 + 3 + 1 + 6 + 7 + 2 + 4 + 1 + 2 + 1 + 1 + 2 + 1 + 1 + 1 + 1 + 2 + 1 + 2 + 3 + 9 + 13 + 5 + 2 + 1, `${ids.size}`); // the last ones: the Bitcoin quotes of algo21, six of algo22, seven of algo23, the two filings records of earn5, the four of algo29, the coins of kpm158, the two of kpm157, the coin cards of card1, the bookmakers' lines of kpm166, the two of card7, the cards from the lines of card2, the Bitcoin buys of card5, the football record of card8, the baseball record of card10, the two of card13, the one of wx1, the two news tests of audit34, the two tests and the count of wx2, the nine news tests about bets of audit35, the thirteen of audit36, the five explosive-move tests of audit37, and the two of audit38; and the share of kpm193
  assert.deepEqual(["looks", "algo7-looks", "algo8-looks", "algo9-looks", "algo8-check", "toString"].map(isLookRoute), [true, true, true, true, false, false]);
  assert.equal((await answerLooks(sql, "algo9-looks", at("2027-01-05"), { dry: true })).entries.length, 2);
  const one = await allLooks(sql, at("2027-01-05"), { dry: true, only: OLD[3].id });
  assert.deepEqual([one.entries.map((e) => e.registerId), one.family], [[OLD[3].id], null]);
  const { spy } = spied(sql);
  const broken = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => (s.join("").includes("algo_rule_blend") ? Promise.reject(new Error("no such table")) : spy(s, ...v)), { query: (t: string, v?: unknown[]) => (t.includes("algo_rule_blend") ? Promise.reject(new Error("no such table")) : spy.query(t, v)) }) as unknown as Sql;
  const r = await allLooks(broken, at("2027-01-05"), { dry: true });
  // algo12: the entry that cannot be read is named, and every other one of its part still answers.
  assert.deepEqual([r.ok, r.failed, r.entries.length], [false, ["2026-12-27-algo2-learning-rule-forward could not be read: no such table"], all.entries.length]);
});

test("the night's block: only looks a week away or open early are counted, a due one is read and kept that night, no figure is stored", async () => {
  const { algo11Store } = await import("./engine.server.ts");
  const s = OLD.find((x) => x.id === "2026-12-24-models1-weather-nws-blend-forward")!, sql = await freshStore();
  await store(sql, rowsFor(s, 11, 36));
  await settle(sql, s, false);
  const block = async (day: string) => {
    const now = at(day, 1);
    await sql`insert into algo_nightly (night, version, summary) values (${day}::date, 'v', '{}'::jsonb)`;
    const r = await algo11Store(sql, now);
    const [row] = await sql<{ b: { looks: Array<{ registerId: string; kept: { rows: number } | null }>; self: Array<{ kind: string; look: string }> } }>`select summary->'algo11' as b from algo_nightly where night = ${day}::date`;
    return { r, b: row.b };
  };
  const quiet = await block("2027-01-03");
  assert.deepEqual([quiet.b.looks.length, quiet.b.self], [14 + 32 + 1 + 7 + 5 + 1, []], JSON.stringify(quiet.r)) /* the 32: the parts of algo23's seven judges, which can open early; the 1: the count of wx2; the 7: audit36's, which can open at a count; the 5: audit37's, the same; the last 1: audit38's, which opens when the record it stands beside is judged */;
  const day = await block("2027-02-15");
  const mine = day.b.looks.find((l) => l.registerId === s.id)!;
  assert.deepEqual([mine.kept, day.b.self.some((n) => n.kind === "attention" && n.look.startsWith(s.id))], [{ date: "2027-02-15", rows: 396 }, true]);
  assert.doesNotMatch(JSON.stringify(day.b), /meanD|barsOk|againstOurs/);
});
