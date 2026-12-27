// bp8 (beat the price, round 8 of 40, 2026-12-27): props-role-q-v1 (register
// 2026-12-27-bp8-props-role-questionable-forward), its wiring into the daily crowd write and the read-only check.
// An in-memory Postgres; no network.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import type { Line } from "../nfl-model.ts";
import { roleChallenger, shareOver, teamGames, type RoleSeason } from "../bp2/props-role.ts";
import { bp2Params } from "../bp2/params.ts";
import { roleQChallenger, roleQFields } from "./props-role-q.ts";
import { bp8Params } from "./params.ts";
import { bp8Check } from "./check.server.ts";
import { designOf } from "../bp7/sequential.ts";
import { sequentialLedgerRead } from "../bp7/sequential-looks.ts";
import { BP8_ROLE_Q_ENTRY, LEDGER } from "../test-ledger.ts";
import { PROP_INFO, propChance, recalibrate } from "../props.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const P1 = bp2Params.role;
const PQ = bp8Params.roleQ;
const CAL = { a: -0.193, b: 0.836 };

const ln = (pid: string, name: string, team: string, ra: number, ry: number, tgt = 0, rec = 0, recy = 0): Line => ({ pid, name, team, ra, ry, rtd: 0, tgt, rec, recy, rectd: 0 });
/** Team AAA, weeks 1-6: RB r1 15 then 20 carries; RB r2 10 a game; RB r3 5 a game (weeks 5-6); WR w1 from week 5. */
function seasonOf(): RoleSeason {
  const games = [1, 2, 3, 4, 5, 6].map((week) => ({
    week,
    lines: [
      ln("r1", "Run One", "AAA", week >= 4 ? 20 : 15, week >= 4 ? 90 : 60),
      ln("r2", "Run Two", "AAA", 10, 40),
      ...(week >= 5 ? [ln("r3", "Run Three", "AAA", 5, 20), ln("w1", "Wide One", "AAA", 0, 0, 6, 4, 50)] : []),
      ln("b1", "Other Back", "BBB", 12, 50),
    ],
  }));
  return { pos: { r1: "RB", r2: "RB", r3: "RB", w1: "WR", b1: "RB" }, reserve: {}, games };
}
const history = [60, 60, 60, 90, 90, 90];
const ours = recalibrate(propChance(history, 75, PROP_INFO.rush.cv)!, CAL);
const board = (rows: Array<Partial<{ player: string; team: string; threshold: number; ours: number | null; ticker: string; stat: "rush" | "recyds" | "rec" }>> = [{}]) => [
  { key: "2027-01-03|AAABBB", rows: rows.map((r, i) => ({ player: "Run One", team: "AAA", stat: "rush" as const, threshold: 75, ours, ticker: `T${i}`, ...r })) },
];
const AT = Date.parse("2027-01-01T12:00:00Z");
const listed = (name: string, status: string) => ({ name, team: "AAA", pos: "RB", week: 7, status });
type Spoke = { oursRoleQ: number; roleQWhy: string; roleQMates: number; roleQOut: number; roleQRatio: number };

test("props-role-q-v1: with no Questionable teammate it is exactly props-role-v1 (none, Out, Doubtful, reserve, no report)", () => {
  const cases: Array<[Parameters<typeof roleChallenger>[2], number | null, RoleSeason]> = [
    [[], AT, seasonOf()],
    [[listed("Run Two", "Out")], AT, seasonOf()],
    [[listed("Run Two", "Doubtful"), listed("Run Three", "Out")], AT, seasonOf()],
    [[listed("Run Two", "Questionable")], null, seasonOf()],
    [[], AT, { ...seasonOf(), reserve: { r2: { team: "AAA", name: "Run Two" } } }],
  ];
  for (const [report, at, season] of cases) {
    const v1 = roleChallenger(board(), season, report, at, CAL).get("T0") as { oursRole: number; roleOut: number; roleRatio: number };
    const q = roleQChallenger(board(), season, report, at, CAL).get("T0") as Spoke;
    assert.equal(q.oursRoleQ, v1.oursRole);
    assert.equal(q.roleQOut, v1.roleOut);
    assert.equal(q.roleQRatio, v1.roleRatio);
    assert.equal(q.roleQMates, 0);
  }
});

test("props-role-q-v1: a Questionable same-position teammate hands out q of his recent share; v1 hands out nothing", () => {
  const report = [listed("Run Two", "Questionable")];
  const tg = teamGames(seasonOf(), "AAA", "rush");
  const R = shareOver(tg, "r1", 3)!.share;
  const R2 = shareOver(tg, "r2", 3)!.share;
  const R3 = shareOver(tg, "r3", 3)!.share;
  const q = roleQChallenger(board(), seasonOf(), report, AT, CAL).get("T0") as Spoke;
  const want = (P1.rho * PQ.q * R2 * R) / (R + (1 - PQ.q) * R2 + R3);
  assert.ok(Math.abs(q.roleQOut - Math.round(want * 1e6) / 1e6) < 1e-9, `${q.roleQOut} vs ${want}`);
  assert.equal(q.roleQMates, 1);
  assert.match(q.roleQWhy, /1 teammate questionable/);
  const v1 = roleChallenger(board(), seasonOf(), report, AT, CAL).get("T0") as { oursRole: number; roleOut: number };
  assert.equal(v1.roleOut, 0);
  assert.ok(q.oursRoleQ > v1.oursRole, "the term only adds share");
  // q = 0 is v1; q = 1 is the teammate read as Out.
  assert.equal((roleQChallenger(board(), seasonOf(), report, AT, CAL, 0).get("T0") as Spoke).oursRoleQ, v1.oursRole);
  const asOut = roleChallenger(board(), seasonOf(), [listed("Run Two", "Out")], AT, CAL).get("T0") as { oursRole: number };
  assert.equal((roleQChallenger(board(), seasonOf(), report, AT, CAL, 1).get("T0") as Spoke).oursRoleQ, asOut.oursRole);
  // Questionable plus Out together: the Out mate in full, the Questionable one at q.
  const both = roleQChallenger(board(), seasonOf(), [listed("Run Two", "Questionable"), listed("Run Three", "Out")], AT, CAL).get("T0") as Spoke;
  const want2 = (P1.rho * (R3 + PQ.q * R2) * R) / (R + (1 - PQ.q) * R2);
  assert.ok(Math.abs(both.roleQOut - Math.round(want2 * 1e6) / 1e6) < 1e-9);
  assert.match(both.roleQWhy, /1 teammate out; 1 teammate questionable/);
});

test("props-role-q-v1: another position, another team, or the player himself Questionable change nothing; silent rows say why", () => {
  const other = [{ name: "Wide One", team: "AAA", pos: "WR", week: 7, status: "Questionable" }, { name: "Other Back", team: "BBB", pos: "RB", week: 7, status: "Questionable" }];
  const v1 = roleChallenger(board(), seasonOf(), [], AT, CAL).get("T0") as { oursRole: number };
  const q = roleQChallenger(board(), seasonOf(), other, AT, CAL).get("T0") as Spoke;
  assert.equal(q.oursRoleQ, v1.oursRole);
  assert.equal(q.roleQMates, 0);
  const self = roleQChallenger(board(), seasonOf(), [listed("Run One", "Questionable")], AT, CAL).get("T0") as Spoke;
  assert.equal(self.oursRoleQ, v1.oursRole, "the player himself Questionable is read as playing, as in v1");
  const m = roleQChallenger(board([{ ours: null }, { player: "Nobody Here" }]), seasonOf(), [listed("Run One", "Doubtful")], AT, CAL);
  assert.deepEqual(m.get("T0"), { oursRoleQ: null, roleQWhy: "no own chance" });
  assert.deepEqual(m.get("T1"), { oursRoleQ: null, roleQWhy: "player not matched in the season record" });
  assert.deepEqual(roleQFields(new Map(), "X"), { oursRoleQ: null, roleQWhy: "not on the role read", roleQV: "props-role-q-v1" });
});

test("props-role-v1 is unchanged by the option: no Questionable field on its rows, the same chance as before", () => {
  const v1 = roleChallenger(board(), seasonOf(), [listed("Run Two", "Questionable")], AT, CAL).get("T0") as Record<string, unknown>;
  assert.ok(!("roleQMates" in v1));
  assert.doesNotMatch(String(v1.roleWhy), /questionable/);
});

test("props-role-q-v1: q is the registered figure, the pooled 2024-25 sit rate rounded; the entry is sequential and uses no exam unit", () => {
  assert.deepEqual({ ...PQ }, { registerId: "2026-12-27-bp8-props-role-questionable-forward", version: "props-role-q-v1", q: 0.39 });
  const sit = JSON.parse(src("../../../research/bp8/sit-rate.json")) as { pooled_H1H2: { Questionable: { rate: number } }; stable_Q: boolean };
  assert.equal(Math.round(sit.pooled_H1H2.Questionable.rate * 100) / 100, PQ.q);
  assert.equal(sit.stable_Q, true);
  const reg = (JSON.parse(src("../../../research/register.json")) as { entries: Array<Record<string, unknown>> }).entries;
  const e = reg.find((x) => x.id === PQ.registerId)!;
  assert.ok(e, "registered");
  assert.ok(/EXPECTED ANSWER, written first/.test(String(e.why)) && /q = 0\.39/.test(String(e.rule)));
  assert.match(String(e.test), /no props gate exam unit/);
  const d = designOf(e as { id: string; registered?: unknown; sequential?: unknown });
  assert.deepEqual(d.checkpoints.map((c) => c.date), ["2027-01-13", "2027-01-28", "2027-02-17"]);
  assert.equal(sequentialLedgerRead(e as { id: string }, "2027-01-01").verdict, "running");
  // The ledger row reads the sequential judge, not a fixed word, from a copy of the design equal to the register's.
  assert.deepEqual(JSON.parse(JSON.stringify(BP8_ROLE_Q_ENTRY.sequential)), e.sequential);
  assert.equal(BP8_ROLE_Q_ENTRY.registered, e.registered);
  assert.match(code("../test-ledger.ts"), /"2026-12-27-bp8-props-role-questionable-forward": \{[^\n]*sequentialLedgerRead\(BP8_ROLE_Q_ENTRY/);
});

test("the test ledger reads props-role-q-v1 as running before its first checkpoint", async () => {
  const r = (await LEDGER["2026-12-27-bp8-props-role-questionable-forward"].read([])) as { verdict: string; said: string };
  assert.equal(r.verdict, "running");
});

test("the daily crowd write stores props-role-q-v1 beside props-role-v1, in its own try, without breaking the earlier tail matches", () => {
  const c = code("../ledger.server.ts");
  const push = c.match(/rows\.push\(\["crowd", row\.ticker, day, dueOf\(row\.closes!\), row\.crowd, JSON\.stringify\(\{ group: "Props",[^\n]*\n/)?.[0] ?? "";
  assert.match(push, /\.\.\.countFields\(count, row\.ticker, row\.stat\), \.\.\.roleQFields\(roleQ, row\.ticker\), \.\.\.inj2Fields\(inj2, row\.ticker\), \.\.\.roleFields\(role, row\.ticker\) \}\)\]\);/);
  assert.match(c, /\.\.\.roleFields\(role, row\.ticker\), \.\.\.roleQFields\(roleQ, row\.ticker\), \.\.\.bookFields\(book, row\.ticker\) \}\)\]\);/);
  const iRole = c.indexOf("roleChallenger(props.games, season, report, injAt");
  const iQ = c.indexOf("roleQChallenger(props.games, season, report, injAt");
  assert.ok(iRole > 0 && iQ > iRole && iQ < c.indexOf("const inj = injuryChallenger("));
  assert.match(c, /return \{ \.\.\.none, role \};/);
  assert.doesNotMatch(code("./props-role-q.ts"), /quoted|\.crowd\b|priceAt/, "props-role-q-v1 never reads a price");
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("mode=bp8-check counts the rows, the touched rows and their move from v1, and selects no outcome", async () => {
  const sql = await memoryDb();
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const due = new Date(now.getTime() + 3 * 86400_000).toISOString();
  const put = (subject: string, detail: Record<string, unknown>, kind = "crowd") => sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, hit) values (${kind}, ${subject}, ${day}, ${now.toISOString()}, ${due}, 0.5, ${JSON.stringify(detail)}::jsonb, ${true})`;
  await put("A", { group: "Props", oursRole: 0.3, oursRoleQ: 0.32, roleQMates: 1, roleQV: "props-role-q-v1" });
  await put("B", { group: "Props", oursRole: 0.4, oursRoleQ: 0.4, roleQMates: 0, roleQV: "props-role-q-v1" });
  await put("C", { group: "Props", oursRole: null, oursRoleQ: null, roleQWhy: "no own chance", roleQV: "props-role-q-v1" });
  await put("D", { group: "Props", oursRole: 0.4 });
  await put("E", { group: "Props", oursRoleQ: 0.33 }, "props-news");
  const r = await bp8Check(sql);
  assert.equal(r.days.length, 1);
  assert.deepEqual(r.days[0], { day, rows: 4, stamped: 3, spoke: 2, touched: 1, meanMoveFromV1: 0.02, maxMoveFromV1: 0.02, touchedBelowV1: 0 });
  assert.deepEqual(r.silent, [{ why: "no own chance", rows: 1 }]);
  assert.equal(r.untouchedDifferFromV1, 0);
  assert.deepEqual(r.newsRows, { rows: 1, spoke: 1 });
  assert.doesNotMatch(code("./check.server.ts"), /\bhit\b|outcome|graded_at/);
});
