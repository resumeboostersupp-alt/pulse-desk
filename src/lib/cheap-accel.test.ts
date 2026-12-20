// The revenue-acceleration record (2026-12-07-cheap-accel-forward): the frozen arm checks, outcomes, and the writer,
// grader and loader against an in-memory Postgres (PGLite) with a fake price reader. No network.
//
//   node --experimental-strip-types --test src/lib/cheap-accel.test.ts
import { closeAfter } from "./test-pglite.ts";
import test from "node:test";
import assert from "node:assert/strict";
import type { Sql } from "./db.ts";
import { ACCEL_BASE_KIND, ACCEL_KINDS, ACCEL_RULE, accelCheck, accelDecisionEnd, accelVerdictLabel, gradeBaseN, horizonTally, outcomeN } from "./cheap-accel.ts";
import { gradeCheapAccelWith, loadAccelBoard, sharesFor, writeAccelSessionWith } from "./cheap-accel.server.ts";
import { GROWTH_BASE_KIND, type Figures } from "./cheap-growth.ts";
import { nextSession } from "./nyse-calendar.ts";
import { readFileSync } from "node:fs";

const D = "2026-12-07";
const M = 1e6;

function figures(revs: Array<[string, number]>, ocf: number, cash = 50 * M): Figures {
  return {
    quarters: revs.map(([end, v]) => ({ end, revenue: { lo: v, hi: v }, exact: true })),
    balance: { end: revs[revs.length - 1][0], cash, shortTerm: null, ocf },
    unitsChecked: true,
    problem: null,
  };
}
const ENDS = ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30", "2026-09-30"];
const speeding = ENDS.map((e, i) => [e, [10, 10, 10, 10, 10.8, 11.3, 12.1][i] * M] as [string, number]);
const flat = ENDS.map((e) => [e, 10 * M] as [string, number]);
const slowing = ENDS.map((e, i) => [e, [10, 10, 10, 10, 13, 12, 11][i] * M] as [string, number]);

test("ACC: growth rose two quarters in a row and the latest quarter grew; ACC+ adds no burn and dilution under 10%", () => {
  const ok = accelCheck(figures(speeding, 2 * M), D, 0.02);
  assert.equal(ok.inAcc, true);
  assert.equal(ok.inAccp, true);
  assert.equal(ok.accel.text, "speeding up: 8% → 13% → 21%");
  assert.equal(accelCheck(figures(speeding, -2 * M), D, 0.02).inAccp, false, "burning cash");
  assert.equal(accelCheck(figures(speeding, 2 * M), D, 0.1).inAccp, false, "10% is not under 10%");
  const unknown = accelCheck(figures(speeding, 2 * M), D, null);
  assert.equal(unknown.inAcc, true);
  assert.equal(unknown.inAccp, false, "an unknown share count is not in ACC+");
  assert.equal(accelCheck(figures(flat, 2 * M), D, 0).inAcc, false);
  assert.equal(accelCheck(figures(slowing, 2 * M), D, 0).inAcc, false);
  // Figures more than 200 days old are not used, as in the growth record.
  assert.equal(accelCheck(figures(speeding, 2 * M), "2027-06-30", 0).inAcc, false);
  // As of a day before the newest quarter, only the quarters to that day count.
  assert.equal(accelCheck(figures(speeding, 2 * M), "2026-07-15", 0).inAcc, false, "to 2026-06-30 growth is 8% then 13%: one step");
  assert.equal(accelCheck(null, D, 0).inAcc, false);
});

test("outcomes at 20 and 60 closes; the base keeps each member's outcome", () => {
  const after = Array.from({ length: 60 }, (_, k) => (k === 10 ? 13 : 10));
  assert.deepEqual(outcomeN(10, after, 20), { jump: true, drop: false, ret: 0 });
  assert.equal(outcomeN(10, after.slice(0, 19), 20), null);
  assert.equal(outcomeN(10, after, 60)!.jump, true);
  const days = [D];
  for (let k = 0; k < 25; k++) days.push(nextSession(days[days.length - 1]));
  const series = new Map([
    ["A", { days, closes: days.map((_, k) => (k === 5 ? 14 : 10)) }],
    ["B", { days, closes: days.map(() => 10) }],
  ]);
  const agg = gradeBaseN(D, [["A", 10], ["B", 10], ["C", 10]], series, 20)!;
  assert.equal(agg.n, 2);
  assert.equal(agg.jumps, 1);
  assert.equal(agg.missing, 1);
  assert.equal(agg.o.length, 2);
  assert.equal(gradeBaseN(D, [["A", 10]], series, 60), null, "not 60 closes yet");
});

test("decision point and the 'too few to tell' label", () => {
  assert.equal(accelDecisionEnd([], ["2027-01-04"], "2027-02-01", 60), null);
  const t = horizonTally(60, [{ outcome: { h60: { jump: true, drop: false, ret: 0.4 } } }, { outcome: null }], [{ agg: null }], null);
  assert.equal(t.graded, 1);
  const label = accelVerdictLabel([t, horizonTally(20, [], [], null)]);
  assert.equal(label, `too few to tell (1 of ${ACCEL_RULE.target} graded at 60 sessions); too few to tell (0 of ${ACCEL_RULE.target} graded at 20 sessions)`);
});

test("the register holds this record's entry, with the frozen numbers", () => {
  const reg = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; test: string; passRule: string }> };
  const e = reg.entries.find((x) => x.id === ACCEL_RULE.registerId)!;
  assert.ok(e, "registered");
  assert.match(e.test, /two consecutive quarters/);
  assert.match(e.test, /under \+10% a year/);
  assert.match(e.passRule, /200 graded flags over at least 120 sessions, or on 2028-06-30/);
  assert.match(e.passRule, /VOID under 80/);
});

// ------------------------------------------------------------------ server, against PGLite

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

const put = (sql: Sql, key: string, value: unknown) => sql`insert into kv (key, value) values (${key}, ${JSON.stringify(value)}::jsonb)`;
const members: Array<[string, number]> = [["ACC1", 2], ["ACC2", 3], ["ACC3", 4], ["FLAT", 5], ["NOFIG", 6]];

async function seeded(): Promise<Sql> {
  const sql = await memoryDb();
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('cheap-base', 'group', ${D}, now(), '{}'::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values (${GROWTH_BASE_KIND}, 'group', ${D}, now(), ${JSON.stringify({ day: D, members })}::jsonb)`;
  await put(sql, "cheap-growth-figs:ACC1", { readAt: "2026-12-07T00:00:00Z", status: "ok", figures: figures(speeding, 2 * M) });
  await put(sql, "cheap-growth-figs:ACC2", { readAt: "2026-12-07T00:00:00Z", status: "ok", figures: figures(speeding, -2 * M) });
  await put(sql, "cheap-growth-figs:ACC3", { readAt: "2026-12-07T00:00:00Z", status: "ok", figures: figures(speeding, 2 * M) });
  await put(sql, "cheap-growth-figs:FLAT", { readAt: "2026-12-07T00:00:00Z", status: "ok", figures: figures(flat, 2 * M) });
  await put(sql, "cheap-context", { symbols: { ACC1: { shares: { at: 1, data: { growth: 0.02, now: 1, nowAsOf: "2026-11-01", yearAgoAsOf: "2025-11-01" } } }, ACC3: { shares: { at: 1, data: { growth: 0.3, now: 1, nowAsOf: "2026-11-01", yearAgoAsOf: "2025-11-01" } } }, FLAT: {} } });
  return sql;
}

const open = { windowOpen: () => true };
const closed = { windowOpen: () => false };

test("writer: one session, ACC and ACC+ rows and a base row, once, only inside the window", async () => {
  const sql = await seeded();
  assert.deepEqual([...(await sharesFor(sql, ["ACC1", "ACC3", "FLAT", "NONE"])).keys()].sort(), ["ACC1", "ACC3"]);
  assert.match(await writeAccelSessionWith(sql, new Date(), closed), /outside the window/);
  const note = await writeAccelSessionWith(sql, new Date(), open);
  assert.match(note, /ACC 3\/3, ACC\+ 1\/1/);
  const rows = await sql<{ kind: string; subject: string; quoted: number }>`select kind, subject, quoted from estimates where kind like 'cheap-accel%' order by kind, subject`;
  assert.deepEqual(rows.map((r) => `${r.kind}:${r.subject}`), [`${ACCEL_KINDS.ACC}:ACC1`, `${ACCEL_KINDS.ACC}:ACC2`, `${ACCEL_KINDS.ACC}:ACC3`, `${ACCEL_KINDS.ACCP}:ACC1`, `${ACCEL_BASE_KIND}:group`]);
  assert.equal(rows.find((r) => r.subject === "ACC1")!.quoted, 2);
  const [base] = await sql<{ detail: { coverage: { group: number; usable: number; dilutionKnown: number } } }>`select detail from estimates where kind = ${ACCEL_BASE_KIND}`;
  assert.deepEqual([base.detail.coverage.group, base.detail.coverage.usable, base.detail.coverage.dilutionKnown], [5, 4, 2]);
  assert.match(await writeAccelSessionWith(sql, new Date(), open), /already written/);
  // The growth record's rows are untouched.
  const [g] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind like 'cheap-growth%'`;
  assert.equal(g.n, 1);
});

test("a stock counted in the last 60 sessions is listed but not counted again", async () => {
  const sql = await seeded();
  await writeAccelSessionWith(sql, new Date(), open);
  const next = nextSession(D);
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values ('cheap-base', 'group', ${next}, now(), '{}'::jsonb)`;
  await sql`insert into estimates (kind, subject, slot, due_at, detail) values (${GROWTH_BASE_KIND}, 'group', ${next}, now(), ${JSON.stringify({ day: next, members })}::jsonb)`;
  assert.match(await writeAccelSessionWith(sql, new Date(), open), /ACC 0\/3, ACC\+ 0\/1/);
});

test("grader: 20 sessions first, then 60; refusals stop it; the loader reads the tally from the store", async () => {
  const sql = await seeded();
  await writeAccelSessionWith(sql, new Date(), open);
  const days = [D];
  for (let k = 0; k < 70; k++) days.push(nextSession(days[days.length - 1]));
  // ACC1 jumps 50% on the 5th session after D; everyone else stays flat.
  const closes = (s: string, n: number) => ({ days: days.slice(0, n + 1), closes: days.slice(0, n + 1).map((_, k) => (s === "ACC1" && k >= 5 ? members[0][1] * 1.5 : (members.find((m) => m[0] === s)?.[1] ?? 1))) });
  let asked = 0;
  const deps = (n: number) => ({
    paused: async () => false,
    series: async (symbols: string[]) => {
      asked += 1;
      return new Map(symbols.map((s) => [s, closes(s, n)]));
    },
    refused: async () => false,
  });
  assert.match(await gradeCheapAccelWith(sql, new Date("2026-12-20T00:00:00Z"), deps(30)), /accel graded 0/, "not due before 32 days");
  assert.equal(asked, 0);
  assert.match(await gradeCheapAccelWith(sql, new Date("2027-01-10T00:00:00Z"), deps(30)), /accel graded 5/);
  const mid = await sql<{ subject: string; kind: string; outcome: { h20?: { jump: boolean }; h60?: unknown }; graded_at: string | null }>`select subject, kind, outcome, graded_at::text from estimates where kind like 'cheap-accel%' order by kind, subject`;
  assert.ok(mid.every((r) => r.outcome?.h20 && !r.outcome.h60 && r.graded_at == null), "20-session outcomes in, 60 waiting");
  assert.equal(mid.find((r) => r.subject === "ACC1")!.outcome.h20!.jump, true);
  const board1 = await loadAccelBoard(sql);
  const acc = board1.tallies.find((t) => t.id === "ACC")!;
  assert.equal(acc.written, 3);
  const h20 = acc.horizons.find((h) => h.h === 20)!;
  assert.equal(h20.graded, 3);
  assert.equal(h20.jumps, 1);
  assert.equal(h20.baseN, 5, "the base is the whole group, figures or not");
  assert.equal(h20.baseJumpRate, 1 / 5);
  assert.match(acc.verdictLabel, /^too few to tell \(0 of 200 graded at 60 sessions\); too few to tell \(3 of 200 graded at 20 sessions\)$/);
  // Before the 60-session due date nothing more is asked.
  asked = 0;
  await gradeCheapAccelWith(sql, new Date("2027-01-20T00:00:00Z"), deps(70));
  assert.equal(asked, 0);
  assert.match(await gradeCheapAccelWith(sql, new Date("2027-03-20T00:00:00Z"), deps(70)), /accel graded 5/);
  const done = await sql<{ graded_at: string | null; hit: boolean | null; subject: string }>`select graded_at::text, hit, subject from estimates where kind like 'cheap-accel%'`;
  assert.ok(done.every((r) => r.graded_at != null));
  assert.equal(done.find((r) => r.subject === "ACC1")!.hit, true);
  // A refusal from the price reader is recorded by its owner and stops the pass.
  const sql2 = await seeded();
  await writeAccelSessionWith(sql2, new Date(), open);
  let noted = 0;
  const out = await gradeCheapAccelWith(sql2, new Date("2027-01-10T00:00:00Z"), {
    paused: async () => false,
    series: async () => {
      throw new Error("query1.finance.yahoo.com refused (429)");
    },
    refused: async () => {
      noted += 1;
      return true;
    },
  });
  assert.match(out, /stopped: query1\.finance\.yahoo\.com refused \(429\)/);
  assert.equal(noted, 1);
  assert.match(await gradeCheapAccelWith(sql2, new Date("2027-01-10T00:00:00Z"), { ...deps(30), paused: async () => true }), /paused/);
});
