// audit38: the judge of the swing list's companion bar, on made-up sessions only. In-memory Postgres, no network.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { freshStore, spied, stream } from "../algo11/made-up.ts";
import { same } from "../audit36/sums.ts";
import type { Sql } from "../db.ts";
import { nextSession } from "../nyse-calendar.ts";
import type { Day2, Graded2, Outcome2, Rec2Row } from "../swing2-live.ts";
import { tally2v2, COMPANION_ID, companionLine } from "../swing2-v2.ts";
import { COMPANION, companionAgain, companionRead, type Session } from "./companion.ts";

aliasImports();
const { companionJudge } = await import("./companion-judge.server.ts"), { readOnce } = await import("../algo11/once.server.ts"), { keepVerdict } = await import("../algo12/kept.server.ts"), { readSwing2 } = await import("../swing2.server.ts");
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

/** `own`: what the list adds of itself; `swing`: what a stock's size of swing adds. The list leans to the stocks that swing most. */
function made(n: number, o: { own: number; swing: number; seed: number; stocks?: number; narrow?: number; ungraded?: number }): Session[] {
  const r = stream(o.seed), out: Session[] = [];
  let day = "2026-12-14";
  for (let d = 0; d < n; d++, day = nextSession(day)) {
    const m = o.stocks ?? 60, rows: Rec2Row[] = [], trades: Graded2[] = [];
    for (let i = 0; i < m; i++) {
      const pinned = i < (o.narrow ?? 0), size = pinned ? 0.002 : 0.012 + 0.05 * (0.6 * (1 - i / m) + 0.4 * r());
      rows.push([`S${String((i * 37) % m).padStart(3, "0")}`, i < 20 ? 1 : 0, 0.4 - i * 0.001, 100, size * 100, "Technology", 50, 0.25]);
    }
    const wide = rows.filter((x) => x[4] >= 1), list = new Set(wide.slice(0, 20).map((x) => x[0]));
    for (const x of rows) if (r() >= (o.ungraded ?? 0)) trades.push([x[0], x[1], "e", "x", "W", 0.02 * (r() - 0.5) + o.swing * (x[4] / 100) + (list.has(x[0]) ? o.own : 0), 0]);
    out.push({ rec: { day, version: 1, writtenAt: `${day}T23:00:00.000Z`, model: "m", rows, notRead: 0 } as Day2, out: { gradedAt: `${nextSession(day)}T22:00:00.000Z`, trades, missing: 0, ungraded: [] } as Outcome2 });
  }
  return out;
}

test("by hand: fifths by size of swing, ties by name, a row with no peer dropped", () => {
  // Ten stocks, two to a fifth; the list is the first twenty, so all ten would be on it: twenty-two stocks make two others.
  const rows = Array.from({ length: 22 }, (_, i): Rec2Row => [`S${String(i).padStart(2, "0")}`, i < 20 ? 1 : 0, 1, 100, 2 + i, "", 0, 0]);
  const one: Session = { rec: { day: "2026-12-14", rows } as unknown as Day2, out: { gradedAt: "", trades: rows.map((r, i): Graded2 => [r[0], r[1], "", "", "W", i === 21 ? 0.04 : i === 20 ? 0.02 : 0.1, 0]), missing: 0 } as unknown as Outcome2 };
  // floor(5 x 18 / 22) = 4: places 18 to 21 are the last fifth, two of the list beside the two others.
  const a = companionRead([one]);
  assert.deepEqual([a.sessions, a.used, a.kept, a.dropped, a.t], [1, 1, 2, 18, null]);
  assert.ok(Math.abs(a.mean! - 0.07) < 1e-12);
  assert.deepEqual(a.shares.map((x) => Math.round(x! * 20)), [5, 4, 5, 4, 2]);
  same(a, companionAgain([one]));
  const tied = { ...one, rec: { ...one.rec, rows: rows.map((r): Rec2Row => [r[0], r[1], 1, 100, 3, "", 0, 0]) } };
  same(companionRead([tied]), a, "all the same size: the order is the name's");
});

test("the two programs agree on sixty made-up records, with pinned, ungraded and few stocks", () => {
  const r = stream(3);
  for (let i = 0; i < 60; i++) {
    const s = made(1 + Math.floor(r() * 30), { own: 0.01 * (r() - 0.5), swing: r(), seed: 50 + i, stocks: 15 + Math.floor(r() * 45), narrow: Math.floor(r() * 9), ungraded: r() * 0.5 });
    same(companionRead(s), companionAgain([...s].reverse()), `record ${i}`);
  }
});

test("a list that only swings more does not pass; one that is better at the same size does", () => {
  const swings = made(70, { own: 0, swing: 1, seed: 8 }), parent = (s: Session[]) => tally2v2(s, "2027-06-01");
  assert.equal(parent(swings).verdict, "passed", "the first bar cannot tell");
  assert.ok(parent(swings).vsOthers.mean! > 0.005);
  const a = companionRead(swings), b = companionRead(made(70, { own: 0.02, swing: 1, seed: 8 }));
  assert.ok(a.shares[4]! > 0.3 && Math.abs(a.mean!) < parent(swings).vsOthers.mean! / 2);
  assert.equal(b.verdict, "passes");
  assert.equal(companionRead(made(70, { own: -0.01, swing: 1, seed: 8 })).verdict, "does not pass");
});

async function put(sql: Sql, sessions: readonly Session[]) {
  for (const s of sessions) await sql`insert into estimates (kind, subject, slot, made_at, due_at, graded_at, detail, outcome) values ('swing2-top20-day', 'day', ${s.rec.day}, ${s.rec.writtenAt}::timestamptz, ${s.out.gradedAt}::timestamptz, ${s.out.gradedAt}::timestamptz, ${JSON.stringify(s.rec)}::jsonb, ${JSON.stringify(s.out)}::jsonb)`;
}
const look = async (sql: Sql, day: string, second?: typeof companionAgain) => (await readOnce(sql, companionJudge(sql, second), Date.parse(`${day}T12:00:00Z`)))[0]!;
const decide = async (sql: Sql, s: readonly Session[], day: string) => { await keepVerdict(sql, COMPANION.parent, tally2v2(s, day), (x) => x.verdict !== "running"); await sql`update kv set at = ${`${day}T12:00:00Z`}::timestamptz where key like ${`%${COMPANION.parent}`}`; };

test("nothing is read while the record it stands beside is running; a pass opens it on those sessions and no later one", async () => {
  const sql = await freshStore(), s = made(60, { own: 0.02, swing: 1, seed: 8 });
  await put(sql, s);
  const { spy, asked } = spied(sql), before = await look(spy, "2027-03-20");
  assert.deepEqual([before.look, before.counts.units, before.counts.graded], [null, 60, 60]);
  assert.match(before.counts.note!, /still running/);
  for (const q of asked) assert.doesNotMatch(q, /outcome|\bhit\b/, q);
  assert.match((await look(sql, "2027-12-31")).gate.why, /waits for the verdict/);
  await decide(sql, s, "2027-03-20");
  const late = made(61, { own: -5, swing: 1, seed: 8 }).slice(60).map((x) => ({ ...x, out: { ...x.out, gradedAt: "2099-01-01T00:00:00.000Z" } }));
  await put(sql, late);
  const wrong = await look(sql, "2027-03-21", (x) => companionAgain(x.slice(1)));
  assert.deepEqual([wrong.look, /the two programs do not agree/.test(wrong.gate.why)], [null, true]);
  const e = (await look(sql, "2027-03-21")).look!, want = companionRead(s);
  assert.deepEqual([e.cell.dueDays, e.cell.rows, e.cell.own], [60, want.kept, { verdict: "passes" }]);
  assert.ok(Math.abs(e.cell.meanD! - want.mean!) < 1e-6);
  const page = await readSwing2(sql);
  assert.equal(page.companion, "passes", "the swing tab reads it");
});

test("any other verdict there ends it with no figure; sessions that are not the ones judged are refused", async () => {
  const sql = await freshStore(), s = made(60, { own: -0.05, swing: 0, seed: 8 });
  await put(sql, s);
  await decide(sql, s, "2027-03-20");
  const e = (await look(sql, "2027-03-21")).look!;
  assert.deepEqual([e.cell.own, e.cell.meanD, e.also], [{ verdict: "not asked: the record it stands beside did not pass" }, null, { note: "no figure was worked out" }]);
  const other = await freshStore(), t = made(60, { own: 0.02, swing: 1, seed: 8 });
  await put(other, t.slice(1));
  await decide(other, t, "2027-03-20");
  assert.match((await look(other, "2027-03-21")).gate.why, /judged on 60 sessions and 59 are found/);
});

test("the words and numbers are the register's", () => {
  const e = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, string>> }).entries.find((x) => x.id === COMPANION.id)!;
  assert.equal(COMPANION_ID, COMPANION.id);
  for (const w of ["floor(5 x rank / n)", "Newey-West t lag 20"]) assert.ok(e.test!.includes(w), w);
  const t = { verdict: "passed" } as Parameters<typeof companionLine>[0];
  const fail = companionLine(t, "does not pass")!;
  assert.match(fail, /but not stocks of the same swing size: mostly a bigger-swings result/);
  assert.ok(e.passRule!.includes("but not stocks of the same swing size: mostly a bigger-swings result"));
  assert.equal(companionLine({ verdict: "running" } as Parameters<typeof companionLine>[0], null), null);
});
