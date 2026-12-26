// bp2 (beat the price, round 2 of 30, 2026-12-26): props-role-v1 (register 2026-12-26-bp2-props-role-forward) and the
// read-only scoreboard (2026-12-26-bp2-scoreboard-read). An in-memory Postgres; no network.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import type { Line } from "../nfl-model.ts";
import { roleChallenger, roleFields, shareOver, teamGames, type RoleSeason } from "./props-role.ts";
import { bp2Params } from "./params.ts";
import { scoreboard, type BoardRow } from "./scoreboard.ts";
import { bp2Check, bpScoreboard } from "./scoreboard.server.ts";
import { PROP_INFO, propChance, recalibrate } from "../props.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const P = bp2Params.role;
const CAL = { a: -0.193, b: 0.836 };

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

// ---- props-role-v1 ----

const ln = (pid: string, name: string, team: string, ra: number, ry: number, tgt = 0, rec = 0, recy = 0): Line => ({ pid, name, team, ra, ry, rtd: 0, tgt, rec, recy, rectd: 0 });
/** Team AAA, weeks 1-6. RB r1 carries 15 a game weeks 1-3 and 20 weeks 4-6; RB r2 carries 10 a game; WR w1 short of games. */
function seasonOf(opts: { r1Recent?: number; r2Weeks?: number[]; reserve?: RoleSeason["reserve"] } = {}): RoleSeason {
  const games = [1, 2, 3, 4, 5, 6].map((week) => ({
    week,
    lines: [
      ln("r1", "Run One", "AAA", week >= 4 ? (opts.r1Recent ?? 20) : 15, week >= 4 ? 90 : 60),
      ...((opts.r2Weeks ?? [1, 2, 3, 4, 5, 6]).includes(week) ? [ln("r2", "Run Two", "AAA", 10, 40)] : []),
      ...(week >= 5 ? [ln("w1", "Wide One", "AAA", 0, 0, 6, 4, 50)] : []),
      ln("b1", "Other Back", "BBB", 12, 50),
    ],
  }));
  return { pos: { r1: "RB", r2: "RB", w1: "WR", b1: "RB" }, reserve: opts.reserve ?? {}, games };
}
const history = [60, 60, 60, 90, 90, 90];
const ours = recalibrate(propChance(history, 75, PROP_INFO.rush.cv)!, CAL);
const board = (rows: Array<Partial<{ player: string; team: string; threshold: number; ours: number | null; ticker: string; stat: "rush" | "recyds" | "rec" }>>) => [
  { key: "2027-01-03|AAABBB", rows: rows.map((r, i) => ({ player: "Run One", team: "AAA", stat: "rush" as const, threshold: 75, ours, ticker: `T${i}`, ...r })) },
];
const AT = Date.parse("2027-01-01T12:00:00Z");

test("props-role-v1: the recent share above the season share moves the stored chance up, by half the move (w 0.5)", () => {
  const out = roleChallenger(board([{}]), seasonOf(), [], AT, CAL).get("T0")!;
  assert.ok(out.oursRole != null);
  const tg = teamGames(seasonOf(), "AAA", "rush");
  const S = shareOver(tg, "r1")!.share; // (45 + 60) / (75 + 90) = 105/165
  const R = shareOver(tg, "r1", 3)!.share; // 60 / 90
  assert.ok(Math.abs(S - 105 / 165) < 1e-12 && Math.abs(R - 60 / 90) < 1e-12);
  const ratio = (0.5 * R + 0.5 * S) / S;
  assert.ok(Math.abs((out as { roleRatio: number }).roleRatio - Math.round(ratio * 1e6) / 1e6) < 1e-9);
  const base = propChance(history, 75, PROP_INFO.rush.cv)!;
  const moved = propChance(history.map((x) => x * ratio), 75, PROP_INFO.rush.cv)!;
  const lg = (p: number) => Math.log(p / (1 - p));
  const want = 1 / (1 + Math.exp(-(lg(ours) + lg(recalibrate(moved, CAL)) - lg(recalibrate(base, CAL)))));
  assert.ok(Math.abs(out.oursRole! - want) < 1e-6, `${out.oursRole} vs ${want}`);
  assert.ok(out.oursRole! > ours);
  assert.match(out.roleWhy, /recent at or above season share/);
});

test("props-role-v1: a same-position teammate listed Out hands rho of his recent share out; Questionable hands nothing", () => {
  const report = [{ name: "Run Two", team: "AAA", pos: "RB", week: 7, status: "Out" }];
  const out = roleChallenger(board([{}]), seasonOf(), report, AT, CAL).get("T0") as { oursRole: number; roleOut: number; roleWhy: string; roleRatio: number };
  const tg = teamGames(seasonOf(), "AAA", "rush");
  const R = shareOver(tg, "r1", 3)!.share;
  const R2 = shareOver(tg, "r2", 3)!.share;
  const bonus = (P.rho * R2 * R) / R; // the only active RB is r1
  assert.ok(Math.abs(out.roleOut - Math.round(bonus * 1e6) / 1e6) < 1e-9);
  assert.match(out.roleWhy, /1 teammate out/);
  const plain = roleChallenger(board([{}]), seasonOf(), [], AT, CAL).get("T0") as { oursRole: number };
  assert.ok(out.oursRole > plain.oursRole);
  const q = roleChallenger(board([{}]), seasonOf(), [{ ...report[0], status: "Questionable" }], AT, CAL).get("T0") as { roleOut: number };
  assert.equal(q.roleOut, 0);
  // On the reserve list counts as out; a teammate of another position or another team never counts.
  const res = roleChallenger(board([{}]), seasonOf({ reserve: { r2: { team: "AAA", name: "Run Two" } } }), [], AT, CAL).get("T0") as { roleOut: number };
  assert.ok(res.roleOut > 0);
  const other = roleChallenger(board([{}]), seasonOf(), [{ name: "Other Back", team: "BBB", pos: "RB", week: 7, status: "Out" }, { name: "Wide One", team: "AAA", pos: "WR", week: 7, status: "Out" }], AT, CAL).get("T0") as { roleOut: number };
  assert.equal(other.roleOut, 0);
});

test("props-role-v1: the report is narrowed per team (a week the team has played does not count); no report stored means no share-out", () => {
  const played = roleChallenger(board([{}]), seasonOf(), [{ name: "Run Two", team: "AAA", pos: "RB", week: 6, status: "Out" }], AT, CAL).get("T0") as { roleOut: number };
  assert.equal(played.roleOut, 0);
  const none = roleChallenger(board([{}]), seasonOf(), [{ name: "Run Two", team: "AAA", pos: "RB", week: 7, status: "Out" }], null, CAL).get("T0") as { roleOut: number; roleWhy: string; roleAt: string | null };
  assert.equal(none.roleOut, 0);
  assert.equal(none.roleAt, null);
  assert.match(none.roleWhy, /no report stored/);
});

test("props-role-v1: silent rows say why; a flat role gives exactly the stored chance; the ratio is held to its range", () => {
  const rows = board([{}, { player: "Wide One", stat: "rec", threshold: 4 }, { ours: null }, { player: "Nobody Here" }]);
  const m = roleChallenger(rows, seasonOf(), [{ name: "Run One", team: "AAA", pos: "RB", week: 7, status: "Doubtful" }], AT, CAL);
  assert.deepEqual(m.get("T0"), { oursRole: null, roleWhy: "own listing: left to the injury versions" });
  assert.deepEqual(m.get("T1"), { oursRole: null, roleWhy: "fewer than 3 games for the team" });
  assert.deepEqual(m.get("T2"), { oursRole: null, roleWhy: "no own chance" });
  assert.deepEqual(m.get("T3"), { oursRole: null, roleWhy: "player not matched in the season record" });
  const flat = roleChallenger(board([{}]), seasonOf({ r1Recent: 15 }), [], AT, CAL).get("T0") as { oursRole: number; roleRatio: number };
  // r1 15 carries of 25 every week: recent share = season share.
  const flatOurs = recalibrate(propChance([60, 60, 60, 90, 90, 90], 75, PROP_INFO.rush.cv)!, CAL);
  const f2 = roleChallenger(board([{ ours: flatOurs }]), { ...seasonOf({ r1Recent: 15 }) }, [], AT, CAL).get("T0") as { oursRole: number; roleRatio: number };
  assert.equal(flat.roleRatio, 1);
  assert.equal(f2.oursRole, flatOurs);
  // r2 gone from weeks 4-6 and r1 at 40 carries: recent share 1.0 against a season share well below; held at 1.6.
  const held = roleChallenger(board([{}]), seasonOf({ r1Recent: 40, r2Weeks: [1, 2, 3] }), [], AT, CAL).get("T0") as { roleRatio: number; roleWhy: string };
  assert.ok(held.roleRatio <= P.maxRatio);
  assert.equal(roleFields(new Map(), "X").roleV, "props-role-v1");
  assert.deepEqual(roleFields(new Map(), "X"), { oursRole: null, roleWhy: "not on the role read", roleV: "props-role-v1" });
  void held;
});

test("props-role-v1: never reads a price (the row's crowd field changes nothing; the code names no price, line or implied points)", () => {
  const a = roleChallenger(board([{}]), seasonOf(), [], AT, CAL);
  const withPrice = board([{}]).map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r, crowd: 0.93, quoted: 0.93 })) }));
  const b = roleChallenger(withPrice, seasonOf(), [], AT, CAL);
  assert.deepEqual([...a], [...b]);
  const c = code("./props-role.ts");
  for (const word of ["crowd", "quoted", "price", "implied", "spread", "total", "odds.functions", "sportsbook"]) assert.ok(!new RegExp(`\\b${word}\\b`).test(c), `props-role.ts names ${word}`);
});

test("props-role-v1: params are the registered figures", () => {
  assert.deepEqual({ ...P }, { registerId: "2026-12-26-bp2-props-role-forward", version: "props-role-v1", recentGames: 3, shareOutGames: 2, minGames: 3, w: 0.5, rho: 0.4, minRatio: 0.6, maxRatio: 1.6 });
  const model = JSON.parse(readFileSync(new URL("../../../data/props-gate-model.json", import.meta.url), "utf8")) as { params: { rho: number } };
  assert.equal(Math.round(model.params.rho * 10) / 10, P.rho);
  const reg = (JSON.parse(src("../../../research/register.json")) as { entries: Array<Record<string, string>> }).entries;
  const e = reg.find((x) => x.id === P.registerId)!;
  assert.ok(e && /EXPECTED ANSWER, written first/.test(e.why) && /2027-02-16/.test(e.passRule) && /2,000 units on at least 10 due days/.test(e.passRule));
  assert.ok(reg.findIndex((x) => x.id === P.registerId) < reg.findIndex((x) => x.id === "2026-12-26-bp2-scoreboard-read"));
});

test("the daily crowd write stores props-role-v1 beside ours on every Props row, computed before (and apart from) the injury versions", () => {
  const c = code("../ledger.server.ts");
  assert.match(c, /\.\.\.inj2Fields\(inj2, row\.ticker\), \.\.\.roleFields\(role, row\.ticker\) \}\)\]\);/);
  assert.ok(c.indexOf("roleChallenger(props.games, season, report, injAt") < c.indexOf("const inj = injuryChallenger("));
  assert.match(c, /return \{ \.\.\.none, role \};/);
});

// ---- the scoreboard ----

// The fixture generator; the frozen figures below are research/bp1/inventory.py's on the same rows (bp2 audit).
function fixtureRows(): BoardRow[] {
  let x = 20261226;
  const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
  const rows: BoardRow[] = [];
  const subs = ["KXNFLRSHYDS", "KXNFLRECYDS", "KXNFLREC"];
  for (let i = 0; i < 420; i++) {
    const day = `2026-12-${String(1 + (i % 14)).padStart(2, "0")}`;
    const truth = 0.05 + 0.9 * rnd();
    const price = Math.min(0.97, Math.max(0.03, truth + (rnd() - 0.5) * 0.2));
    const o = Math.min(0.99, Math.max(0.01, truth + (rnd() - 0.5) * 0.45));
    const y = rnd() < truth;
    const g = i % 3 === 0 ? "Weather" : "Props";
    const subject = g === "Props" ? `${subs[i % 3 === 1 ? 1 : (i >> 1) % 3]}-26DEC${day.slice(8)}AB-P${i}` : `KXHIGH${["NY", "CHI", "MIA"][i % 3 === 0 ? (i >> 2) % 3 : 0]}-26DEC${day.slice(8)}-B${i}`;
    rows.push({ subject, made: `${day}T00:08:00.000Z`, due: `${day}T21:00:00Z`, quoted: Math.round(price * 1000) / 1000, hit: i % 37 === 5 ? null : y, group: g, ours: Math.round(o * 1e4) / 1e4, hoursLeft: Math.floor(rnd() * 160) });
    if (i % 5 === 0) rows.push({ subject, made: `${day}T06:08:00.000Z`, due: `${day}T21:00:00Z`, quoted: 0.5, hit: y, group: g, ours: 0.99, hoursLeft: 2 });
  }
  rows.push({ subject: "KXECON-1", made: "2026-12-02T00:08:00.000Z", due: "2026-12-03T00:00:00Z", quoted: 1, hit: true, group: "Economy", ours: 0.5, hoursLeft: 10 });
  return rows;
}
const WANT = {
  Props: { n: 272, days: 14, yes: 0.5, brierOurs: 0.2112, brierPrice: 0.1989, gap: 0.0122, se: 0.0052, t: 2.33, ci95: [0.002, 0.0225], llOurs: 0.6279, llPrice: 0.5851, relOurs: 0.0101, resOurs: 0.0472, relPrice: 0.0044, resPrice: 0.057, unc: 0.25, saidOurs: 0.5053, saidPrice: 0.5134, oursCloser: 136 },
  Weather: { n: 136, days: 14, yes: 0.4485, brierOurs: 0.1983, brierPrice: 0.204, gap: -0.0057, se: 0.0085, t: -0.67, ci95: [-0.0224, 0.011], llOurs: 0.604, llPrice: 0.5953, relOurs: 0.0191, resOurs: 0.064, relPrice: 0.0102, resPrice: 0.0511, unc: 0.2474, saidOurs: 0.4733, saidPrice: 0.4755, oursCloser: 82 },
};

test("the scoreboard reproduces bp1's inventory.py on a fixture: headline, encompassing, halves, stat and station, disagreement", () => {
  const b = scoreboard(fixtureRows()) as { waiting: Record<string, number>; groups: Record<string, any> };
  assert.deepEqual(b.groups.Props.all, WANT.Props);
  assert.deepEqual(b.groups.Weather.all, WANT.Weather);
  assert.deepEqual(b.waiting, { Props: 8, Weather: 4 });
  assert.equal(b.groups.Economy, undefined); // a price of 1 is not a price
  assert.deepEqual(b.groups.Props.encompass, { bPrice: 0.777, bOursMinusPrice: 0.188, se: 0.099, t: 1.9 });
  assert.deepEqual(b.groups.Weather.encompass, { bPrice: 0.71, bOursMinusPrice: 0.376, se: 0.147, t: 2.56 });
  assert.deepEqual(b.groups.Props.halves.map((h: any) => [h.n, h.days, h.gap, h.t]), [[135, 7, 0.0182, 2.44], [137, 7, 0.0064, 0.89]]);
  assert.deepEqual(Object.fromEntries(Object.entries(b.groups.Props.bySub).map(([k, v]: [string, any]) => [k, [v.n, v.gap, v.t]])), { "receiving yards": [204, 0.0185, 2.79], receptions: [68, -0.0064, -0.41] });
  assert.deepEqual(Object.fromEntries(Object.entries(b.groups.Weather.bySub).map(([k, v]: [string, any]) => [k, [v.n, v.gap, v.t]])), { KXHIGHCHI: [34, -0.0006, -0.02], KXHIGHMIA: [34, -0.0305, -1.31], KXHIGHNY: [68, 0.0042, 0.38] });
  assert.deepEqual(Object.fromEntries(Object.entries(b.groups.Props.disagreement.bySize).map(([k, v]: [string, any]) => [k, [v.n, v.gap, v.t]])), { "0-0.03": [40, 0.0028, 0.74], "0.03-0.07": [51, -0.0036, -0.55], "0.07-0.12": [59, 0.0043, 0.52], "0.12-0.2": [73, 0.0097, 0.89], "0.2-1.01": [49, 0.0499, 2.18] });
  const d = b.groups.Props.disagreement;
  const sum = d.oursBelowBy012.shareOfGap + d.oursAboveBy012.shareOfGap + d.within012.shareOfGap;
  assert.ok(Math.abs(sum - 1) < 0.002);
  assert.equal(d.oursBelowBy012.n + d.oursAboveBy012.n + d.within012.n, 272);
  const only = scoreboard(fixtureRows(), { group: "Weather" }) as { groups: Record<string, unknown> };
  assert.deepEqual(Object.keys(only.groups), ["Weather"]);
});

test("bp-scoreboard on the store: the first crowd row per contract only, ours only, the same figures; never a forward field or another kind", async () => {
  const sql = await memoryDb();
  for (const r of fixtureRows()) {
    await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, hit) values ('crowd', ${r.subject}, ${r.made}, ${r.made}::timestamptz, ${r.due}::timestamptz, ${r.quoted}, ${JSON.stringify({ group: r.group, ours: r.ours, hoursLeft: r.hoursLeft, oursRole: 0.99, oursInj2: 0.99 })}::jsonb, ${r.hit})`;
  }
  // Another kind under a Props ticker never counts.
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, hit) values ('props-gate', 'KXNFLREC-26DEC01AB-P1', 'x', '2026-11-01T00:00:00Z', '2026-12-01T21:00:00Z', 0.5, '{"group":"Props","ours":0.01}'::jsonb, true)`;
  const out = (await bpScoreboard(sql)) as unknown as { ok: boolean; groups: Record<string, any>; firstRows: number };
  assert.equal(out.ok, true);
  assert.deepEqual(out.groups.Props.all, WANT.Props);
  assert.deepEqual(out.groups.Weather.all, WANT.Weather);
  assert.equal(out.firstRows, 421);
  const c = code("./scoreboard.server.ts");
  const board = c.slice(c.indexOf("export async function bpScoreboard"), c.indexOf("export async function bp2Check"));
  assert.ok(!/\bours[A-Z]/.test(board), "the scoreboard query names a forward field");
  assert.match(board, /where kind = 'crowd'/);
  const check = c.slice(c.indexOf("export async function bp2Check"));
  assert.ok(!/\bhit\b|outcome|graded_at/.test(check), "bp2-check selects an outcome");
  assert.ok(!/detail|ours(Role|Inj|Nws|Ens|Obs|Raw|Recal|Sharp|Late|Gas)/.test(code("./scoreboard.ts")));
});

test("bp2-check counts props-role-v1's rows by write day and silent reason, with no outcome", async () => {
  const sql = await memoryDb();
  const now = Date.parse("2027-01-02T00:30:00Z");
  const put = (subject: string, made: string, detail: Record<string, unknown>) => sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail) values ('crowd', ${subject}, ${made.slice(0, 10)}, ${made}::timestamptz, '2027-01-04T00:00:00Z', 0.4, ${JSON.stringify({ group: "Props", ...detail })}::jsonb)`;
  await put("A", "2027-01-01T00:08:00Z", { ours: 0.3, oursRole: 0.35, roleV: "props-role-v1", roleWhy: "1 teammate out; recent at or above season share", roleRatio: 1.2, roleOut: 0.05, roleAt: "2026-12-31T20:00:00Z" });
  await put("B", "2027-01-01T00:08:00Z", { ours: 0.3, oursRole: 0.302, roleV: "props-role-v1", roleWhy: "recent below season share", roleRatio: 0.98, roleOut: 0, roleAt: "2027-01-01T02:00:00Z" });
  await put("C", "2027-01-01T00:08:00Z", { ours: 0.3, oursRole: null, roleV: "props-role-v1", roleWhy: "fewer than 3 games for the team" });
  await put("D", "2026-12-26T00:08:00Z", { ours: 0.3 });
  const out = await bp2Check(sql, now);
  assert.deepEqual(out.byDay, [
    { day: "2026-12-26", rows: 1, stamped: 0, spoke: 0, changed: 0, shareOut: 0, held: 0, noReport: 0 },
    { day: "2027-01-01", rows: 3, stamped: 3, spoke: 2, changed: 1, shareOut: 1, held: 0, noReport: 0 },
  ]);
  assert.deepEqual(out.silent, [{ why: "fewer than 3 games for the team", rows: 1 }]);
  assert.equal(out.ratio?.rows, 2);
  assert.equal(out.ratio?.lookAhead, 1); // B's report stamp is after its write: the check shows it
});

test("the routes: read only, inside the database window, named in the header", () => {
  const j = src("../../routes/api/jobs.ts");
  assert.match(j, /\/\/   \/api\/jobs\?mode=bp-scoreboard\[&group=Props\]/);
  assert.match(j, /\/\/   \/api\/jobs\?mode=bp2-check/);
  const block = j.slice(j.indexOf('if (modeArg === "bp-scoreboard" || modeArg === "bp2-check")'));
  assert.match(block.slice(0, 900), /tickWindowOpen\(new Date\(\)\)\) return Response\.json\(\{ ok: false, note: "outside the database window" \}, \{ status: 409 \}\)/);
  assert.ok(!/insert |update |delete from/i.test(code("./scoreboard.server.ts")));
});
