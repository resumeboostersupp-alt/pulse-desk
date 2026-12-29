// tests2 (register 2026-12-29-tests2-strict-buy-from-next-close): the shown BUY read from the next session's close.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gradeStrict, strictLook, type StrictDetail } from "../buys1/strict.ts";
import * as N from "./strict-next.ts";
import { migratedDb } from "../test-pglite.ts";

const list: StrictDetail = { registerId: "x", version: "strict-v1", day: "2027-01-05", marketUp: true, names: [["A", 50], ["B", 50]], base: [["C", 50]], strong: 2, easy: 3, unread: 0 };

test("the second reading starts one session later, costs the same, and leaves out a name with no close that day", () => {
  // A goes 50, 55, 66: 32% from the list's close, 20% from the next. B has no close on the next session.
  const next = N.gradeFromNext(list, "2027-01-06", "2027-02-03", new Map([["A", [55, 66]], ["B", [null, 60]], ["C", [50, 50]]]), [500, 505])!;
  assert.ok(Math.abs(next.rule.mean! - (0.2 - 0.01 - 0.005)) < 1e-12);
  assert.deepEqual([next.rule.n, next.unlabelled, next.from], [1, 1, "2027-01-06"]);
  assert.ok(Math.abs(next.base.mean! - (0 - 0.01 - 0.005)) < 1e-12);
  assert.equal(N.gradeFromNext(list, "2027-01-05", "2027-02-03", new Map(), [500, 505]), null, "the list's own day is not the next session");
  assert.equal(N.gradeFromNext(list, "2027-01-06", "2027-02-03", new Map(), [null, 505]), null, "no reading without SPY");
});

test("the registered reading is the same with and without the second one, and the second can differ", () => {
  const at = (d: string) => Number(d.slice(-3));
  const day = (i: number) => `d${String(i).padStart(3, "0")}`;
  const outs = Array.from({ length: 120 }, (_, i) => {
    const o = gradeStrict({ ...list, day: day(i) }, "h", new Map([["A", [50, 52 + (i % 7) / 10]], ["B", [50, 51]], ["C", [50, 50 + (i % 3) / 10]]]), [500, 501])!;
    return { ...o, fromNextClose: { registerId: N.NEXT_CLOSE_ID, from: day(i + 1), spy: 0, rule: { ...o.rule, mean: o.rule.mean! - 0.05 }, base: o.base, unlabelled: 0 } };
  });
  const plain = outs.map(({ fromNextClose: _f, ...o }) => o);
  const b = N.looksBoth(outs, at);
  assert.deepEqual(b.registered, strictLook(plain, at));
  assert.equal(b.registered.rows, 6);
  assert.ok(Math.abs(b.registered.vsSpy! - b.fromNextClose.vsSpy! - 0.05) < 1e-12);
  assert.equal(N.looksBoth(plain, at).sessions, 0);
  const line = N.nextCloseLine(b);
  assert.match(line, /registered measure\): \+2\.\d\d% against SPY.*reader could have got: −2\.\d\d% and .*described only and decides nothing\./);
  assert.doesNotMatch(N.nextCloseLine(N.looksBoth([], at)), /NaN|null|undefined/);
});

test("the grader keeps both readings in one row, and the registered grade stands when the second cannot be read", async () => {
  const { gradeStrictRecords } = await import("../buys1/strict.server.ts");
  const { STRICT_KIND, STRICT_KIND_20 } = await import("../buys1/strict.ts");
  const put = (sql: Awaited<ReturnType<typeof migratedDb>>) => sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${STRICT_KIND}, 'stocks', '2027-01-05', now(), 2, ${JSON.stringify(list)}::jsonb)`;
  const at: Record<string, Record<string, number>> = { "2027-01-05": { A: 50, B: 50, C: 50, SPY: 500 }, "2027-01-06": { A: 55, B: 50, C: 50, SPY: 500 }, "2027-02-03": { A: 66, B: 50, C: 50, SPY: 500 } };
  const asked: string[] = [];
  const deps = (broken: boolean) => ({
    stored: "2027-02-03", until: Date.now() + 30_000,
    closesFor: async (s: readonly string[], a: string, b: string) => {
      asked.push(`${a} ${b}`);
      if (broken && a !== "2027-01-05") throw new Error("not read");
      return new Map(s.map((x): [string, [number | null, number | null]] => [x, [at[a]?.[x] ?? null, at[b]?.[x] ?? null]]));
    },
    spyFor: async (days: readonly string[]) => new Map(days.flatMap((d): Array<[string, number]> => (at[d] ? [[d, at[d].SPY]] : []))),
  });
  const grade = async (broken: boolean) => {
    const sql = await migratedDb();
    await put(sql);
    assert.deepEqual(await gradeStrictRecords(sql, deps(broken)), { graded: 1, waiting: 0 });
    return (await sql<{ outcome: N.StrictOutcomeBoth }>`select outcome from estimates where kind = ${STRICT_KIND_20}`)[0].outcome;
  };
  const both = await grade(false);
  assert.deepEqual(asked, ["2027-01-05 2027-02-03", "2027-01-06 2027-02-03"], "the last day is the registered one in both");
  assert.ok(Math.abs(both.rule.mean! - (0.32 / 2 - 0.005)) < 1e-12 && Math.abs(both.fromNextClose!.rule.mean! - (0.2 / 2 - 0.005)) < 1e-12);
  const one = await grade(true);
  assert.equal(one.fromNextClose, undefined);
  assert.deepEqual({ ...both, fromNextClose: undefined }, { ...one, fromNextClose: undefined });
});

test("the entry stands before its code and the Tests list says what each look prints", async () => {
  const register = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries;
  const e = (register as Array<Record<string, any>>).find((x) => x.id === N.NEXT_CLOSE_ID)!;
  assert.deepEqual(e.clarifies, ["2026-12-27-buys1-strict-buy-forward"]);
  const { verdictFor } = await import("../test-ledger.ts");
  assert.ok((await verdictFor("2026-12-27-buys1-strict-buy-forward", register)).said!.includes(N.NEXT_CLOSE_NOTE));
});
