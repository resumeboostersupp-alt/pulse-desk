// algo6 (the learning engine, round 6 of 175, 2026-12-28): buys7's record in the watch and impossible company figures
// (register 2026-12-28-algo6-stock-watch-two-read), and the idea kinds (2026-12-28-algo6-idea-kinds-read). An in-memory
// Postgres; no network; clocks injected.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { setAlgoEngine } from "../algo1/engine.server.ts";
import { runAlgoNightly } from "../algo2/nightly.server.ts";
import { A1, LIST_KIND, registerIdOf } from "../buys7/accel.ts";
import { LEDGER } from "../test-ledger.ts";
import { algo6Check, algo6Dry, algo6Store } from "./engine.server.ts";
import { betaPoint, kindTable } from "./kinds.ts";
import { algo6Params, IDEA_KINDS, judgedIdeas, watchTwo } from "./params.ts";
import { selfNotes6 } from "./self.ts";
import { checkInputs, impossibleInputs, watchList, type Quarter } from "./watch.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const [H, DAY] = [3600_000, 86_400_000];
const iso = (ms: number) => new Date(ms).toISOString();
const register = () => new Map((JSON.parse(src("../../../research/register.json")) as { entries: Array<Record<string, unknown> & { id: string }> }).entries.map((e) => [e.id, e]));
const list = (slot: string, names = 10) => ({ kind: LIST_KIND, slot, names, graded: false });
const at = (rows: string[], now: string) => watchList(rows.map((s) => list(s)), Date.parse(now));

test("buys7's list is due every five sessions, and silent only 30 hours after the close it was due on", () => {
  assert.deepEqual(at([], "2026-12-29T02:00:00Z").flags, [], "the first list's session closed five hours ago");
  assert.deepEqual(at([], "2026-12-30T03:30:00Z").flags, ["writer silent"]);
  const one = at(["2026-12-28"], "2027-01-06T00:00:00Z");
  assert.deepEqual([one.nextDue, one.flags], ["2027-01-05", []], "New Year's Day is no session");
  assert.deepEqual(at(["2026-12-28"], "2027-01-07T03:30:00Z").flags, ["writer silent"]);
  assert.deepEqual(at(["2026-12-28", "2027-01-05"], "2027-01-07T03:30:00Z").flags, []);
  assert.deepEqual(at(["2026-12-28", "2027-01-06"], "2027-01-07T12:00:00Z").flags, ["gap"], "written a session late");
  assert.deepEqual(at(["2026-12-29"], "2026-12-30T12:00:00Z").flags, ["gap"], "the first list came late");
  const five = ["2026-12-28", "2027-01-05", "2027-01-12", "2027-01-20", "2027-01-27"].map((s) => list(s));
  assert.deepEqual(watchList([...five, list("2027-02-03", 3)], Date.parse("2027-02-04T12:00:00Z")).flags, ["names jump"]);
  assert.deepEqual(watchList([...five, list("2027-02-03", 4)], Date.parse("2027-02-04T12:00:00Z")).flags, []);
});

const quarter = (end: string, revenue: number | null, cash: number | null = null, profit: number | null = null): Quarter => ({ end, revenue, cash, profit });
const ENDS = ["2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];

test("a landlord whose stored revenue is only its small contract part is flagged; one odd quarter is not", () => {
  const landlord = ENDS.map((e, i) => quarter(e, 2 + i, 200, 40));
  assert.deepEqual(impossibleInputs(landlord), ["earns more than it sells"]);
  assert.deepEqual(impossibleInputs(landlord.map((q, i) => (i === 3 ? { ...q, revenue: 390 } : q))), [], "three quarters of four");
  assert.deepEqual(impossibleInputs(landlord.map((q) => ({ ...q, cash: null }))), ["earns more than it sells"], "profit alone is enough");
  assert.deepEqual(impossibleInputs(landlord.map((q) => ({ ...q, cash: q.revenue, profit: null }))), [], "equal is not above");
  assert.deepEqual(impossibleInputs(landlord.slice(1).reverse()), ["earns more than it sells"], "any order");
  assert.equal(impossibleInputs(landlord.slice(2)), null, "three quarters: not checked");
  assert.deepEqual(impossibleInputs(ENDS.map((e) => quarter(e, null, 5, 5))), [], "no revenue stored is not a wrong revenue");
});

test("a newest quarter at zero or under a tenth of both comparisons is flagged; a loss or a slow quarter is not", () => {
  const sales = (...v: number[]) => ENDS.map((e, i) => quarter(e, v[i], -5, -50));
  assert.deepEqual(impossibleInputs(sales(100, 100, 100, 100, 0)), ["revenue not above zero"]);
  assert.deepEqual(impossibleInputs(sales(0, 0, 0, 0, 0)), [], "a company that has no sales yet");
  assert.deepEqual(impossibleInputs(sales(100, 100, 100, 100, 9.9)), ["part of revenue"]);
  assert.deepEqual(impossibleInputs(sales(100, 100, 100, 100, 10)), []);
  assert.deepEqual(impossibleInputs(sales(50, 100, 100, 100, 9)), [], "a season: near the year before");
  assert.deepEqual(impossibleInputs(sales(100, 100, 100, 20, 9)), [], "sliding, not cut off");
  const line = checkInputs({ kind: "k", name: "n" }, "2026-12-28", ["A", "B", "C"], new Map([["A", sales(100, 100, 100, 100, 1)], ["B", sales(1, 2, 3, 4, 5)]]));
  assert.deepEqual([line.companies, line.checked, line.flagged, line.by, line.symbols], [3, 2, 1, { "part of revenue": 1 }, ["A"]]);
});

test("the idea kinds count what the test ledger says, no more", async () => {
  const by = register(), seen = new Map<string, { parts: number; passed: number }>();
  for (const i of judgedIdeas) {
    assert.ok(by.has(i.registerId) && i.passed <= i.parts && IDEA_KINDS.includes(i.kind), i.registerId);
    const s = seen.get(i.registerId) ?? { parts: 0, passed: 0 };
    seen.set(i.registerId, { parts: s.parts + i.parts, passed: s.passed + i.passed });
  }
  for (const [id, s] of seen) assert.equal((await LEDGER[id].read([...by.values()])).verdict, s.passed === 0 ? "did not pass" : s.passed === s.parts ? "passed" : "passed in part", id);
  const t = kindTable();
  assert.deepEqual(t.map((k) => k.forward.judged), t.map(() => 0), "no forward test is judged yet; the round that records one adds its row and changes this line");
  const news = t.find((k) => k.kind === "new information")!;
  assert.deepEqual([news.byGroup.Weather, news.byGroup.Props], ["6 of 12", "0 of 12"]);
  // Beta(1, 1) is flat; Beta(2, 1) has x^2 below x.
  assert.ok(Math.abs(betaPoint(1, 1, 0.3) - 0.3) < 1e-9 && Math.abs(betaPoint(2, 1, 0.25) - 0.5) < 1e-9);
  assert.equal(news.passShare, 0.269, "(6 + 1) of (24 + 2)");
  assert.ok(news.ci95[0] < news.passShare && news.passShare < news.ci95[1]);
});

test("the notes name the kind that passes, the engine's unjudged proposals and an impossible record; never a result", () => {
  const quiet = watchList([list("2026-12-28")], Date.parse("2026-12-29T12:00:00Z"));
  const p = { made: 14, cleared: 0, registered: 0, judged: 0 };
  const notes = selfNotes6({ kinds: kindTable(), proposals: p, list: quiet, inputs: [{ kind: "k", name: "best buys", slot: "2026-12-24", companies: 10, checked: 9, flagged: 1, by: { "earns more than it sells": 1 }, symbols: ["AAA"] }] });
  assert.match(notes[0].look, /"reshaping our own chance" first: 6 of 13 judged passed/);
  assert.match(notes[0].why, /Props 5 of 7, .*one by one: none forward yet/);
  assert.match(notes[1].look, /never passed: more of the same history \(0 of 1\), correcting the price \(0 of 6\)/);
  assert.equal(notes[2].look, "none of its own 14 proposals has been judged");
  assert.match(notes[3].look, /"best buys": inputs look impossible for 1 of 9/);
  assert.equal(notes.length, 4);
  assert.doesNotMatch(JSON.stringify(notes), /undefined|NaN|Infinity|null/);
  const late = selfNotes6({ kinds: kindTable([]), proposals: { ...p, judged: 1 }, list: watchList([], Date.parse("2027-01-04T12:00:00Z")), inputs: [] });
  assert.deepEqual(late.map((n) => n.look), ["1 of its own 14 proposals judged", 'stock record "ten fastest accelerations": writer silent']);
});

test("the fixed figures match their register entries and buys7's own", () => {
  const by = register(), e = by.get(watchTwo.registerId)!;
  assert.deepEqual([watchTwo.list.kind, watchTwo.list.every, watchTwo.list.from, [...watchTwo.list.registerIds]], [LIST_KIND, A1.every, A1.firstSession, [registerIdOf(60), registerIdOf(120)]]);
  for (const c of watchTwo.checked) assert.ok(String(e.describes).includes(c.kind), c.kind);
  for (const w of ["newest four stored quarters", "in all four", "under a tenth of the quarter before AND of the quarter a year earlier"]) assert.ok(String(e.rule).includes(w), w);
  for (const [id, day] of [[registerIdOf(60), "2029-12-31"], [registerIdOf(120), "2031-06-30"]]) assert.ok(JSON.stringify(by.get(id)).includes(day) && watchTwo.list.look.includes(day));
  assert.ok(algo6Params.registerCount <= by.size);
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    ${["0355_algo1_engine", "0356_algo2_rule", "0357_algo3_skeptic", "0118_climate_reports", "0358_e2e12_climate_acis"].map((f) => src(`../../../migrations/${f}.sql`)).join("\n")}`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("the night stores the block once; the dry route writes nothing; the newest row's names are looked up; no grade is selected", async () => {
  const sql = await memoryDb();
  const TODAY = Math.floor(Date.now() / DAY) * DAY;
  const row = (kind: string, slot: string, detail: unknown) => sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${kind}, 'stocks', ${slot}, ${iso(TODAY + DAY)}::timestamptz, 1, ${JSON.stringify(detail)}::jsonb)`;
  await row(LIST_KIND, "2026-12-28", { names: [["OLD", 9]] });
  await row(LIST_KIND, "2027-01-05", { names: [["RENT.A", 100.5], ["SHOP", 20]] });
  await row("value1-month", "2026-12", { top: ["SHOP", "NONE"], names: [["RENT.A", 1]] });
  await row("screener3-opps-day", "2026-12-24", { rows: [["RENT.A", 1, 2]] });
  const filed = (rev: number) => JSON.stringify({ at: 1, data: { quarters: ENDS.map((end) => ({ end, revenue: rev, operatingCashFlow: 200, netIncome: null })) } });
  await sql`insert into kv (key, value) values ('sec-fundamentals:RENT-A', ${filed(2)}::jsonb), ('sec-fundamentals:SHOP', ${filed(900)}::jsonb), ('sec-fundamentals:OLD', ${filed(1)}::jsonb)`;
  await setAlgoEngine(sql, true, TODAY);
  const now = TODAY + 40 * 60_000;
  const dry = await algo6Dry(sql, now);
  assert.deepEqual(dry.inputs.map((r) => [r.kind, r.slot, r.companies, r.checked, r.symbols]), [
    [LIST_KIND, "2027-01-05", 2, 2, ["RENT.A"]], ["screener4-best-day", null, 0, 0, []], ["screener3-opps-day", "2026-12-24", 1, 1, ["RENT.A"]], ["value1-month", "2026-12", 2, 1, []]]);
  assert.deepEqual([dry.wrote, dry.list.written, dry.proposals], [false, 2, { made: 0, cleared: 0, registered: 0, judged: 0 }]);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_nightly`)[0].n, 0);
  assert.equal((await algo6Store(sql, now)).wrote, false, "no engine night yet");
  assert.match(await runAlgoNightly(sql, now), /algo6: 4 companies' figures checked, 2 look impossible/);
  assert.match(await runAlgoNightly(sql, now + H), /done today/);
  assert.match((await algo6Store(sql, now + H)).note, /already stored/);
  await sql`update algo_nightly set summary = summary - 'algo6'`;
  assert.match(await runAlgoNightly(sql, now + 2 * H), /algo5 block stored; algo6: /, "a night that has everything but this block gets only this block");
  await sql`update algo_nightly set summary = summary - 'algo6'`;
  await sql`delete from kv where key = 'algo-engine-heartbeat'`;
  await sql.query("alter table algo_track rename to gone");
  assert.match(await runAlgoNightly(sql, now + 3 * H), /algo6 block failed/, "a failure is said and tried again");
  await sql.query("alter table gone rename to algo_track");
  assert.match(await runAlgoNightly(sql, now + 4 * H), /algo6: 4 companies/);
  assert.equal((await algo6Check(sql, now)).nightsWithBlock.length, 1);
  const eng = [...code("./engine.server.ts").matchAll(/select [\s\S]*?`/g)].map((m) => m[0]).join("\n");
  assert.ok(eng.length > 500);
  assert.doesNotMatch(eng, /\bhit\b|outcome|benchmark/, "no grade is selected here");
  const crowd = (ticker: string, detail: unknown) => sql`insert into estimates (kind, subject, slot, due_at, quoted, hit, detail) values ('crowd', ${ticker}, '2026-12-28', ${iso(TODAY)}::timestamptz, 0.5, true, ${JSON.stringify(detail)}::jsonb)`;
  await crowd("W1", { jointV: "wx-joint-v1", oursJoint: 0.4 });
  await crowd("W2", { jointV: "wx-joint-v1", oursJoint: null, oursJointWhy: "reader off" });
  await crowd("P1", { shapeV: "props-shape-v1", oursShape: null, oursShapeWhy: "no own chance" });
  assert.deepEqual((await algo6Check(sql, Date.now())).shadows, [
    { version: "wx-joint-v1", rows: 2, spoke: 1, silent: { "reader off": 1 } }, { version: "props-shape-v1", rows: 1, spoke: 0, silent: { "no own chance": 1 } }]);
  const jobs = code("../../routes/api/jobs.ts");
  assert.match(jobs.slice(jobs.indexOf('modeArg === "algo6-dry"')).slice(0, 900), /tickWindowOpen\(new Date\(\)\)\) return Response\.json\(\{ ok: false, note: "outside the database window" \}, \{ status: 409 \}\)/);
  assert.doesNotMatch(jobs, /algo6Store/, "the routes never write");
});
