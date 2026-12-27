// algo2 (the learning engine, round 2 of 175, 2026-12-27): the nightly trigger, the explained silences, the part-value
// grade, the whole-day drift read and the registered learning rule's shadow (register
// 2026-12-27-algo2-learning-rule-forward). An in-memory Postgres; no network; clock injected relative to the real one.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { crowdSettlement, partValue } from "../bets-guard.ts";
import { driftWatch, type DriftRow } from "../algo1/scan.ts";
import { readDrift, setAlgoEngine } from "../algo1/engine.server.ts";
import { OPS_TABLES } from "../data-status/registry.ts";
import { FEED_MAX_AGE_HOURS } from "../source-watch.ts";
import { STEP_PLAN } from "../jobs/lanes.ts";
import { algo2Params, learningRule as R, SUCCESSORS } from "./params.ts";
import { explainSilence } from "./silence.ts";
import { baseRate, blendFor, floored, members, nightUpdate, recalFit, updateWeights, type RuleRow, type RuleState } from "./rule.ts";
import { readFirstRows, ruleNight, ruleRun } from "./rule.server.ts";
import { nightDue, runAlgoNightly } from "./nightly.server.ts";
import { algo2Check } from "./check.server.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const H = 3600_000;
const DAY = 86400_000;
const TODAY = Math.floor(Date.now() / DAY) * DAY;
const iso = (ms: number) => new Date(ms).toISOString();

// ------------------------------------------------------------------------------------- the part-value grade (G2)
test("a crowd row Kalshi settled at a part value ('scalar') closes as void with its own reason; yes/no/void/open unchanged", () => {
  const now = Date.now();
  const due = iso(now - 10 * DAY);
  // Before: { settle: false } until the 120-day ceiling, so the 164 Props + 2 NFL rows due 12-08..12-22 never closed.
  assert.deepEqual(crowdSettlement({ failed: false, market: { status: "finalized", result: "scalar" }, dueAt: due, now }), { settle: true, hit: null, reason: "exchange-part-value" });
  assert.deepEqual(crowdSettlement({ failed: false, market: { status: "settled", result: "SCALAR" }, dueAt: due, now }), { settle: true, hit: null, reason: "exchange-part-value" });
  assert.deepEqual(crowdSettlement({ failed: false, market: { status: "finalized", result: "yes" }, dueAt: due, now }), { settle: true, hit: true });
  assert.deepEqual(crowdSettlement({ failed: false, market: { status: "finalized", result: "no" }, dueAt: due, now }), { settle: true, hit: false });
  assert.deepEqual(crowdSettlement({ failed: false, market: { status: "closed", result: "" }, dueAt: due, now }), { settle: false }, "closed, not settled: waits");
  assert.deepEqual(crowdSettlement({ failed: false, market: { status: "active", result: "" }, dueAt: due, now }), { settle: false });
  assert.deepEqual(crowdSettlement({ failed: true, market: { status: "finalized", result: "scalar" }, dueAt: due, now }), { settle: false }, "a failed read is never an answer");
  assert.equal(partValue({ result: "scalar" }), true);
  assert.equal(partValue({ result: "yes" }), false);
  // The grader keeps Kalshi's own settlement figure beside the result word for these rows.
  const led = code("../ledger.server.ts");
  assert.match(led, /verdict\.reason === "exchange-part-value" \? \{ value: market\?\.settlement_value_dollars/);
});

// ------------------------------------------------------------------------------------- explained silences
const silent = (n: number, f: (i: number) => Partial<{ speaks: Record<string, boolean>; whys: Record<string, string | null> }>) =>
  Array.from({ length: n }, (_, i) => ({ speaks: {}, whys: {}, ...f(i) }));

test("a challenger's silence is info only when its registered successor speaks or its own reason says it is switched off", () => {
  // oursInj (inj-props-v1) silent, oursInj2 speaking on 300 of 311 (the 12-27 00Z write).
  const inj = explainSilence("oursInj", silent(311, (i) => ({ speaks: { oursInj2: i < 300 } })));
  assert.equal(inj.level, "info");
  assert.match(inj.reason ?? "", /oursInj2 \(2026-12-25-models5-props-injury-team-week-forward\) speaks on 300 of the 311/);
  // oursNbm: every row says it is off until the integrator's switch.
  const nbm = explainSilence("oursNbm", silent(42, () => ({ whys: { oursNbmWhy: "off until the dry read and mode=bp5-nbm-on" } })));
  assert.equal(nbm.level, "info");
  // oursEns at 16Z: a stated reason that is a missing input, not a switch, stays a flag but says where to look.
  const ens = explainSilence("oursEns", silent(42, () => ({ whys: { oursEnsWhy: "no nbm figure stored" } })));
  assert.equal(ens.level, "flag");
  assert.match(ens.reason ?? "", /no nbm figure stored \(42 of 42\)/);
  // oursRain: its successor speaks on 4 of 9 only (LAX, not PVD): still a flag.
  assert.equal(explainSilence("oursRain", silent(9, (i) => ({ speaks: { oursRain2: i < 4 } }))).level, "flag");
  // No reason, no successor: a flag.
  assert.deepEqual(explainSilence("oursObs", silent(10, () => ({}))), { level: "flag", reason: null, share: 0 });
  for (const s of SUCCESSORS) assert.ok(src("../../../research/register.json").includes(`"id": "${s.registerId}"`), s.registerId);
});

test("the drift watch uses it: a successor-covered silence is info and drops out of the weakness flags", () => {
  const rows: DriftRow[] = [];
  const now = TODAY + 1 * H;
  for (let d = 8; d >= 1; d--) {
    const day = iso(TODAY - d * DAY).slice(0, 10);
    for (let i = 0; i < 40; i++) {
      const lastDay = d === 1;
      rows.push({ day, made: `${day}T00:08:00.000Z`, group: "Props", ours: 0.4, quoted: 0.45, keys: ["group", "ours"], speaks: { oursInj: !lastDay, oursInj2: lastDay }, stamps: {}, whys: {} });
    }
  }
  const { flags } = driftWatch(rows, now, { Props: iso(now - H) }, ["oursInj", "oursInj2"]);
  const f = flags.find((x) => x.kind === "challenger silent" && x.field === "oursInj");
  assert.ok(f, "still listed");
  assert.equal(f!.level, "info");
  // Before algo2 the same rows gave level "flag" (algo1's rule); without the successor it still does.
  const bare = rows.map((r) => ({ ...r, speaks: { oursInj: r.speaks.oursInj, oursInj2: false } }));
  assert.equal(driftWatch(bare, now, { Props: iso(now - H) }, ["oursInj", "oursInj2"]).flags.find((x) => x.field === "oursInj")!.level, "flag");
});

// ------------------------------------------------------------------------------------- the database
async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table climate_reports (station text, day date, source text, precip_month numeric, final boolean, read_at timestamptz default now());
    create table climate_fills (station text primary key, cli_at timestamptz, ncei_at timestamptz);
    create table climate_products (product_id text primary key, station text, issued_at timestamptz, parsed boolean);
    ${src("../../../migrations/0355_algo1_engine.sql")}
    ${src("../../../migrations/0356_algo2_rule.sql")}`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

async function put(sql: Sql, r: { subject: string; group: string; made: number; due: number; ours: number | null; hit?: boolean | null; graded?: number | null; quoted?: number; extra?: Record<string, unknown> }) {
  const detail = { group: r.group, ours: r.ours, hoursLeft: (r.due - r.made) / H, ...(r.extra ?? {}) };
  await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values ('crowd', ${r.subject}, ${iso(r.made)}, ${iso(r.made)}::timestamptz, ${iso(r.due)}::timestamptz, ${r.quoted ?? 0.5}, ${JSON.stringify(detail)}::jsonb, ${r.graded == null ? null : iso(r.graded)}::timestamptz, ${r.hit ?? null})`;
}

test("the drift read ends at the start of the UTC day (a whole last day); &partial keeps today's rows; reasons are read as text", async () => {
  const sql = await memoryDb();
  await put(sql, { subject: "A", group: "Weather", made: TODAY - DAY + 16 * H, due: TODAY + DAY, ours: 0.3, extra: { oursEnsWhy: "no nbm figure stored" } });
  await put(sql, { subject: "B", group: "Weather", made: TODAY + 8 * 60_000, due: TODAY + DAY, ours: 0.3 });
  const now = TODAY + 37 * 60_000;
  const whole = await readDrift(sql, now);
  assert.deepEqual(whole.map((r) => r.made.slice(0, 16)), [iso(TODAY - DAY + 16 * H).slice(0, 16)], "today's 00:08Z row waits for tomorrow's scan");
  assert.equal(whole[0].whys?.oursEnsWhy, "no nbm figure stored");
  assert.equal((await readDrift(sql, now, { partial: true })).length, 2);
  // The drift read still never names a grade.
  const eng = code("../algo1/engine.server.ts");
  const drift = eng.slice(eng.indexOf("export async function readDrift"), eng.indexOf("export async function readNewestOurs"));
  for (const w of ["hit", "outcome", "graded_at", "quoted"]) if (w !== "quoted") assert.doesNotMatch(drift, new RegExp(`\\b${w}\\b`), w);
});

// ------------------------------------------------------------------------------------- the learning rule (pure)
test("the rule's members never take the price; floor and normalisation hold; the update moves weight to the better member", () => {
  // No exported rule function has a price parameter, and the rule's files never name the price column.
  for (const f of ["./rule.ts", "./rule.server.ts"]) assert.doesNotMatch(code(f), /\b(quoted|price|oursBook|oursRole|oursInj|oursNws|oursEns|oursNbm)\b/, f);
  const m = members(0.3, 0.4, [0.1, 0.8]);
  assert.equal(m.length, R.members.length);
  assert.equal(m[0], 0.3);
  assert.equal(m[1], 0.4);
  assert.ok(m[2] > 0.3 && m[2] < 0.5, "temper pulls toward one half");
  assert.ok(m[3] < 0.3, "sharpen pushes away");
  assert.deepEqual(members(0.3, 0.4, null)[4], 0.3, "recal is ours while too few rows");
  assert.deepEqual(members(0, 1, null).slice(0, 2), [0.01, 0.99], "clipped");
  const w = floored([1, 0, 0, 0, 0]);
  assert.ok(Math.abs(w.reduce((a, x) => a + x, 0) - 1) < 1e-12);
  assert.ok(w.slice(1).every((x) => x >= R.floor * 0.9), "floored then renormalised");
  // ours always says 0.9, the outcome is always 0: weight leaves ours.
  const next = updateWeights({ weights: [...R.start], base: 0.2, recal: null }, Array.from({ length: 200 }, () => ({ ours: 0.9, y: 0 as const })));
  assert.ok(next[0] < R.start[0] && next[1] > R.start[1], `${next}`);
  assert.equal(baseRate(Array.from({ length: 49 }, () => ({ y: 1 as const }))), 0.5, "under 50 rows: one half");
  assert.equal(recalFit(Array.from({ length: 149 }, () => ({ ours: 0.5, y: 1 as const }))), null);
  // ours says 0.8 and 0.2; they happen 60% and 40% of the time.
  const fit = recalFit(Array.from({ length: 400 }, (_, i) => ({ ours: i % 2 ? 0.8 : 0.2, y: ((i % 2 ? i % 10 < 7 : i % 10 < 4) ? 1 : 0) as 0 | 1 })));
  assert.ok(fit && fit[1] < 1, "a too-confident ours gets a slope under one");
});

test("an update uses only rows graded after the last one and by its own time; the first stores the start weights; a blend uses the newest update strictly before the write", () => {
  const at0 = iso(TODAY - 2 * DAY + 30 * 60_000);
  const rows: RuleRow[] = [
    { subject: "a", made: iso(TODAY - 5 * DAY), due: iso(TODAY - 4 * DAY), graded: iso(TODAY - 4 * DAY + H), ours: 0.9, y: 0 },
    { subject: "b", made: iso(TODAY - 3 * DAY), due: iso(TODAY - 2 * DAY + 10 * 60_000), graded: iso(TODAY - 2 * DAY + 40 * 60_000), ours: 0.9, y: 0 },
    { subject: "c", made: iso(TODAY - 2 * DAY), due: iso(TODAY), graded: null, ours: 0.9, y: null },
  ];
  const s0 = nightUpdate("Props", at0.slice(0, 10), at0, rows, null);
  assert.deepEqual(s0.weights, floored([...R.start]));
  assert.equal(s0.rowsUsed, 0);
  const at1 = iso(TODAY - DAY + 30 * 60_000);
  const s1 = nightUpdate("Props", at1.slice(0, 10), at1, rows, s0);
  assert.equal(s1.rowsUsed, 1, "row a was graded before the first update and is never used; b after it; c not graded");
  assert.equal(s1.gradedThrough, rows[1].graded);
  const s2 = nightUpdate("Props", iso(TODAY).slice(0, 10), iso(TODAY + 30 * 60_000), rows, s1);
  assert.equal(s2.rowsUsed, 0, "each row is used once");
  const later = { made: iso(Math.max(TODAY - DAY + H, Date.parse(R.blendFrom) + H)), ours: 0.5 };
  const b = blendFor(later, [s0, s1, s2]);
  assert.ok(b);
  const expectNight = [s0, s1, s2].filter((s) => s.at < later.made).pop()!.night;
  assert.equal(b!.night, expectNight, "the newest update strictly before the write");
  assert.equal(blendFor({ made: iso(Date.parse(R.blendFrom) - 1), ours: 0.5 }, [s0, s1, s2]), null, "rows before the rule's start get no blend");
  const lateAt = iso(Math.max(TODAY, Date.parse(R.blendFrom) + DAY));
  const late = { ...s0, at: lateAt };
  assert.equal(blendFor({ made: lateAt, ours: 0.5 }, [late]), null, "an update at the write's own time is not before it");
  assert.ok(blendFor({ made: iso(Date.parse(lateAt) + 1), ours: 0.5 }, [late]), "one millisecond later it is");
});

test("the rule's shadow writes once a night per group, blends only new first rows, and the check counts without scoring", async () => {
  const sql = await memoryDb();
  // Write times after the rule's start, relative to the clock (CI also runs this 120 days ahead).
  const T = Math.max(TODAY, Date.parse(R.blendFrom) + 3 * DAY);
  for (let i = 0; i < 30; i++) {
    await put(sql, { subject: `P${i}`, group: "Props", made: T - 3 * DAY + i * 60_000, due: T - 2 * DAY, ours: 0.4, hit: i % 2 === 0, graded: T - 2 * DAY + H });
    // A later repeat of the same contract is never the first row.
    await put(sql, { subject: `P${i}`, group: "Props", made: T - 3 * DAY + i * 60_000 + H, due: T - 2 * DAY, ours: 0.9, hit: i % 2 === 0, graded: T - 2 * DAY + H });
  }
  await put(sql, { subject: "W1", group: "Weather", made: T - DAY, due: T + DAY, ours: 0.2 });
  await put(sql, { subject: "C1", group: "Climate", made: T - DAY, due: T + DAY, ours: null });
  const first = await readFirstRows(sql);
  assert.equal(first.get("Props")!.length, 30);
  assert.ok(first.get("Props")!.every((r) => r.ours === 0.4), "first rows only");
  assert.equal(first.has("Climate"), false);
  const n1 = T - 2 * DAY - 6 * H; // before any grade: the first update, start weights
  const r1 = await ruleRun(sql, n1);
  assert.deepEqual(Object.keys(r1.wrote).sort(), ["Props", "Weather"]);
  assert.equal(r1.wrote.Props.update, true);
  assert.equal(r1.wrote.Props.blends, 0, "rows made before the first update get no blend");
  const n2 = T + 30 * 60_000;
  const dry = await ruleNight(sql, n2);
  assert.equal(dry.groups.find((g) => g.state.group === "Props")!.state.rowsUsed, 30);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_rule_weights`)[0].n, 2, "the dry night wrote nothing");
  const r2 = await ruleRun(sql, n2);
  assert.equal(r2.wrote.Props.update, true);
  assert.equal(r2.wrote.Weather.blends, 1);
  const again = await ruleRun(sql, n2 + H);
  assert.equal(again.wrote.Props.update, false, "once a night");
  assert.equal(again.wrote.Weather.blends, 0, "each row blended once");
  const chk = await algo2Check(sql);
  assert.equal(chk.ok, true);
  const rule = chk.rule as { latest: unknown[]; blends: Array<{ grp: string; rows: number }> };
  assert.equal(rule.latest.length, 2);
  assert.equal(rule.blends.find((b) => b.grp === "Weather")!.rows, 1);
  const checkCode = code("./check.server.ts");
  assert.doesNotMatch(checkCode, /\bhit\b|\bquoted\b|\(ours - |blend - y/, "the check never scores");
});

// ------------------------------------------------------------------------------------- the nightly trigger
test("the nightly step: nothing before 00:30Z, waits while off, runs once a night when on, then answers from one read and writes the health copy", async () => {
  assert.equal(nightDue(TODAY + 29 * 60_000), false);
  assert.equal(nightDue(TODAY + 30 * 60_000), true);
  assert.equal(nightDue(TODAY + 23 * H), true);
  const sql = await memoryDb();
  await put(sql, { subject: "W1", group: "Weather", made: TODAY - DAY, due: TODAY + DAY, ours: 0.2 });
  assert.match(await runAlgoNightly(sql, TODAY + 7 * 60_000), /nothing due until 00:30Z/);
  const off = await runAlgoNightly(sql, TODAY + 37 * 60_000);
  assert.match(off, /waits: the switch is off/);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_nightly`)[0].n, 0);
  await setAlgoEngine(sql, true, TODAY);
  const on = await runAlgoNightly(sql, TODAY + 37 * 60_000);
  assert.match(on, /^algo engine night \d{4}-\d{2}-\d{2}: \d+ tries/, on);
  assert.doesNotMatch(on, /failed/);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_nightly`)[0].n, 1);
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from algo_rule_weights`)[0].n, 2);
  const [hb] = await sql<{ value: { at: string; night: string } }>`select value from kv where key = ${algo2Params.heartbeatKey}`;
  assert.equal(hb.value.night, iso(TODAY).slice(0, 10));
  assert.match(await runAlgoNightly(sql, TODAY + 67 * 60_000), /done today/);
});

test("wiring: the step is in the house lane with no host, its health copy has a max age, its tables are listed, the routes are window-guarded", () => {
  assert.deepEqual(STEP_PLAN["algo engine"], { lane: "house", hosts: [] });
  assert.equal(FEED_MAX_AGE_HOURS[algo2Params.heartbeatKey], 36);
  for (const t of ["algo_rule_weights", "algo_rule_blend"]) assert.ok(OPS_TABLES[t], t);
  const led = src("../ledger.server.ts");
  assert.match(led, /"algo engine": async \(\) => \(await import\("@\/lib\/algo2\/nightly\.server"\)\)\.runAlgoNightly\(sql\)/);
  const jobs = src("../../routes/api/jobs.ts");
  const block = jobs.slice(jobs.indexOf('modeArg === "algo2-check" || modeArg === "algo2-rule-dry"'), jobs.indexOf('if (modeArg === "bp-scoreboard" || modeArg === "bp2-check")'));
  assert.match(block, /tickWindowOpen\(new Date\(\)\)/);
  assert.match(block, /status: 409/);
  // No workflow file calls the engine (owner: none this round); the Watch job's house lane is the trigger.
  assert.doesNotMatch(src("../../../.github/workflows/collect.yml"), /algo/);
  const mig = src("../../../migrations/0356_algo2_rule.sql");
  assert.doesNotMatch(mig.replace(/--.*$/gm, ""), /\b(drop|alter|delete|truncate|update)\b/i, "additive only");
});

test("the registered rule's frozen figures match its register entry", () => {
  const reg = JSON.parse(src("../../../research/register.json")) as { entries: Array<Record<string, string>> };
  const e = reg.entries.find((x) => x.id === R.registerId);
  assert.ok(e, "registered");
  assert.match(e!.rule, /ETA = 0\.05/);
  assert.match(e!.rule, /floor every weight at 0\.02/);
  assert.match(e!.rule, /start \(0\.6, 0\.1, 0\.1, 0\.1, 0\.1\)/);
  assert.match(e!.rule, /sigmoid\(0\.8 logit ours\)/);
  assert.match(e!.rule, /sigmoid\(1\.25 logit ours\)/);
  assert.match(e!.rule, /28 UTC days/);
  assert.match(e!.passRule, /Judged once on 2027-02-20/);
  assert.deepEqual([R.eta, R.floor, R.temper, R.sharpen, R.windowDays, R.baseMinRows, R.recalMinRows], [0.05, 0.02, 0.8, 1.25, 28, 50, 150]);
  assert.equal(R.judgeOn, "2027-02-20");
  assert.ok(reg.entries.length >= algo2Params.registerCount, "the engine's BH count never exceeds the register");
});
