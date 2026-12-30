// The PDUFA run-up forward record (register 2026-12-20-media7-pdufa-runup-forward): the fixed rules, and one round trip
// through an in-memory Postgres (PGlite) with every migration. SYNTHETIC closes; every date is relative to the clock.
//   node --experimental-strip-types --test src/lib/media7/pdufa-forward.test.ts
import { closeAfter } from "../test-pglite.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { addDays, nextSession, previousSession, sessionsBetween } from "../nyse-calendar.ts";
import { cellOf, costOf, gradeHold, judge, loggable, JUDGE_AT, JUDGE_END, PDUFA_FORWARD_ID, PDUFA_FORWARD_KIND } from "./pdufa-forward.ts";
import type { NewsDate } from "./news-dates.ts";
import { holdClockBefore } from "../test-clock.ts";

// These tests read open records before their judge date.
holdClockBefore("2027-04-15");

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  const root = new URL("../../../migrations/", import.meta.url);
  for (const f of readdirSync(root).filter((n) => n.endsWith(".sql")).sort()) {
    try {
      await pg.exec(readFileSync(new URL(f, root), "utf8"));
    } catch {
      // a migration PGlite cannot run (extensions); the tables used here do not depend on it
    }
  }
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("the register entry and the ledger line exist, and the rules are as registered", async () => {
  const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; passRule: string }> };
  const e = reg.entries.find((x) => x.id === PDUFA_FORWARD_ID);
  assert.ok(e, "registered");
  assert.match(e.passRule, new RegExp(`${JUDGE_AT} graded`));
  assert.match(e.passRule, new RegExp(JUDGE_END));
  const ledger = readFileSync(new URL("../test-ledger.ts", import.meta.url), "utf8");
  assert.ok(ledger.includes(`"${PDUFA_FORWARD_ID}"`));
  assert.equal(costOf(5), 0.01);
  assert.equal(costOf(4.99), 0.02);
  assert.ok(loggable("2027-01-04", "2027-01-11") && !loggable("2027-01-04", "2027-01-10") && !loggable("2027-01-04", addDays("2027-01-04", 181)));
});

test("a hold: net of SPY and cost; too short, under $1 and missing closes are not graded", () => {
  const g = gradeHold({ entry: 10, exit: 12, spyEntry: 500, spyExit: 505 }, 20);
  assert.ok("net" in g);
  assert.ok(Math.abs(g.net - (Math.log(1.2) - Math.log(1.01) - 0.01)) < 1e-12);
  assert.ok("ungraded" in gradeHold({ entry: 10, exit: 12, spyEntry: 500, spyExit: 505 }, 2));
  assert.ok("ungraded" in gradeHold({ entry: 0.8, exit: 1, spyEntry: 500, spyExit: 505 }, 20));
  assert.ok("ungraded" in gradeHold({ entry: 10, exit: null, spyEntry: 500, spyExit: 505 }, 20));
});

test("the judgement: running before 60 or the end day, too few under 30, Holm across the two cells", () => {
  const ev = (net: number, entryClose = 20) => ({ net, entryClose });
  assert.equal(judge([ev(0.1), ev(0.2)], "2027-01-04").state, "running");
  assert.equal(judge([ev(0.1), ev(0.2)], JUDGE_END).state, "too few");
  const up = Array.from({ length: 60 }, (_, i) => ev(0.05 + (i % 5) * 0.01, i % 2 ? 4 : 20));
  const j = judge(up, "2027-01-04");
  assert.equal(j.state, "passed");
  assert.ok(j.holmA != null && j.holmA < 0.05 && j.b.n === 30);
  const flat = Array.from({ length: 60 }, (_, i) => ev(i % 2 ? 0.1 : -0.1));
  assert.equal(judge(flat, "2027-01-04").state, "failed");
  assert.equal(cellOf([]).mean, null);
});

test("a stored PDUFA date is logged once, then graded once from closes_daily after its exit session", async () => {
  const sql = await memoryDb();
  const { recordPdufaForward, gradePdufaForward, pdufaTally } = await import("./pdufa-forward.server.ts");
  // A log day a few sessions back from a clock 60 days ahead, so the whole hold has closed by "now".
  const now = Date.now() + 60 * 86_400_000;
  const logDay = previousSession(addDays(new Date(now).toISOString().slice(0, 10), -30));
  const decision = addDays(logDay, 20);
  const d: NewsDate = { kind: "fda-decision", date: decision, title: "Acme Bio announces FDA acceptance; PDUFA date set", asOf: `${logDay}T12:00:00.000Z`, url: "https://www.globenewswire.com/x", symbols: ["ACME"], detail: "" };
  assert.equal(await recordPdufaForward(sql, logDay, [d, { ...d, kind: "index-change" }]), 1);
  assert.equal(await recordPdufaForward(sql, logDay, [d]), 0, "never written twice");
  assert.equal(await recordPdufaForward(sql, logDay, [{ ...d, symbols: ["SOON"], date: addDays(logDay, 3) }]), 0, "too close to log");
  const entry = nextSession(logDay), exit = previousSession(decision);
  assert.ok(sessionsBetween(entry, exit) >= 3);
  const add = (symbol: string, day: string, close: number) => sql`insert into closes_daily (symbol, day, close, source) values (${symbol}, ${day}::date, ${close}, 'test')`;
  await add("ACME", entry, 8);
  await add("ACME", exit, 10);
  await add("SPY", entry, 500);
  await add("SPY", exit, 500);
  assert.equal(await gradePdufaForward(sql, now), 1);
  assert.equal(await gradePdufaForward(sql, now), 0, "graded once");
  const [row] = await sql<{ outcome: { net: number }; detail: { registerId: string } }>`select outcome, detail from estimates where kind = ${PDUFA_FORWARD_KIND}`;
  assert.equal(row.detail.registerId, PDUFA_FORWARD_ID);
  assert.ok(Math.abs(row.outcome.net - (Math.log(10 / 8) - 0.01)) < 1e-9);
  const t = await pdufaTally(sql, new Date(now).toISOString().slice(0, 10));
  assert.equal(t.graded, 1);
  assert.equal(t.firstDay, logDay);
  assert.equal(t.judgement.state, "running");
});
