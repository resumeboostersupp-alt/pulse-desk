// sig17 (signals, round 17 of 50, 2026-12-27): the weekly progress scorecard (register
// 2026-12-27-sig17-weekly-scorecard-read). Pure parts and the store read on an in-memory Postgres; no network.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { score } from "../bp2/scoreboard.ts";
import { bpScoreboard } from "../bp2/scoreboard.server.ts";
import { LEDGER, verdictFor, verdictState, type RegisterEntry } from "../test-ledger.ts";
import {
  BTC_GATE_ID, GROUPS, JUDGED_STATES, cellOf, fileDateOf, fmtScore, fmtT, groupLine, isoWeek, judgeDateOf, pageSlice, registerView, seenJudged, weeklyBtc, weeklyGroups,
  type DayAgg, type RegisterLite, type VerdictLite,
} from "./scorecard.ts";
import { BTC_DAYS_SQL, CROWD_DAYS_SQL, weeklyScorecard } from "./scorecard.server.ts";
import { JUDGED_DATES } from "./judged-dates.ts";

globalThis.fetch = (async (input: unknown) => {
  throw new Error(`no network in this test (asked ${String(input)})`);
}) as typeof fetch;

const root = new URL("../../../", import.meta.url);
const register = (JSON.parse(readFileSync(new URL("research/register.json", root), "utf8")) as { entries: RegisterEntry[] }).entries.filter((e) => typeof e?.id === "string");
const NOW = Date.parse("2026-12-27T01:40:00Z");
const BAD = /NaN|Infinity|undefined/;

// A seeded generator, so every run makes the same rows.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
type R = { t: string; p: number; o: number; y: number; day: string; hl: null };
function rows(n: number, days: string[], seed: number, oursBias = 0): R[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const truth = r();
    const y = r() < truth ? 1 : 0;
    const p = Math.min(0.98, Math.max(0.02, truth + (r() - 0.5) * 0.2));
    const o = Math.min(1, Math.max(0, truth + (r() - 0.5) * 0.2 + oursBias * (r() - 0.5)));
    return { t: `T${seed}-${i}`, p, o, y, day: days[i % days.length], hl: null };
  });
}
const agg = (group: string, rs: R[], extra: Record<string, { voided?: number; waiting?: number }> = {}): DayAgg[] => {
  const by = new Map<string, DayAgg>();
  for (const r of rs) {
    const d = by.get(r.day) ?? { group, day: r.day, n: 0, sqOurs: 0, sqPrice: 0, voided: 0, waiting: 0 };
    d.n++;
    d.sqOurs += (r.o - r.y) ** 2;
    d.sqPrice += (r.p - r.y) ** 2;
    by.set(r.day, d);
  }
  for (const [day, e] of Object.entries(extra)) {
    const d = by.get(day) ?? { group, day, n: 0, sqOurs: 0, sqPrice: 0, voided: 0, waiting: 0 };
    d.voided += e.voided ?? 0;
    d.waiting += e.waiting ?? 0;
    by.set(day, d);
  }
  return [...by.values()];
};

test("ISO weeks start Monday and roll the year by Thursday's year", () => {
  assert.deepEqual(isoWeek("2026-12-27"), { week: "2026-W52", from: "2026-12-21", to: "2026-12-27" });
  assert.deepEqual(isoWeek("2026-12-21"), { week: "2026-W52", from: "2026-12-21", to: "2026-12-27" });
  assert.equal(isoWeek("2027-01-01")?.week, "2026-W53"); // 2026 starts on a Thursday, so it has 53 weeks
  assert.equal(isoWeek("2027-01-04")?.week, "2027-W01");
  assert.equal(isoWeek("2021-01-03")?.week, "2020-W53");
  assert.equal(isoWeek("2025-12-29")?.week, "2026-W01");
  assert.equal(isoWeek("not a day"), null);
  assert.equal(isoWeek("2026-13-40"), null);
});

test("a week's cell from per-day sums equals bp2's score() on the same rows (Brier, gap, t, interval)", () => {
  const days = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-26"];
  for (const seed of [1, 2, 3, 7]) {
    const rs = rows(400, days, seed, 0.3);
    const want = score(rs)!;
    const got = cellOf(agg("Props", rs));
    assert.equal(got.rows, want.n);
    assert.equal(got.days, want.days);
    assert.equal(got.brierOurs, want.brierOurs);
    assert.equal(got.brierPrice, want.brierPrice);
    assert.equal(got.gap, want.gap);
    assert.equal(got.t, want.t);
    assert.deepEqual(got.ci95, want.ci95);
  }
});

test("the gap's sign: ours worse reads 'the price closer' with a positive gap; ours better reads 'ours closer' with a negative one", () => {
  const days = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"];
  const truthRows = (seed: number, oursNoise: number, priceNoise: number): R[] => {
    const r = rng(seed);
    return Array.from({ length: 600 }, (_, i) => {
      const truth = r();
      const y = r() < truth ? 1 : 0;
      return { t: `x${i}`, p: Math.min(0.98, Math.max(0.02, truth + (r() - 0.5) * priceNoise)), o: Math.min(1, Math.max(0, truth + (r() - 0.5) * oursNoise)), y, day: days[i % days.length], hl: null };
    });
  };
  const worse = cellOf(agg("Weather", truthRows(5, 0.9, 0.05)));
  assert.ok(worse.gap! > 0, `gap ${worse.gap}`);
  assert.equal(worse.reads, "the price closer");
  const better = cellOf(agg("Weather", truthRows(6, 0.05, 0.9)));
  assert.ok(better.gap! < 0, `gap ${better.gap}`);
  assert.equal(better.reads, "ours closer");
  // One due day: no t, so it never reads, whatever the gap.
  const one = cellOf(agg("Weather", truthRows(5, 0.9, 0.05).map((r) => ({ ...r, day: "2026-12-22" }))));
  assert.equal(one.t, null);
  assert.equal(one.reads, "too few to read");
  // Under 30 rows: too few, even over several days.
  assert.equal(cellOf(agg("Weather", truthRows(5, 0.9, 0.05).slice(0, 20))).reads, "too few to read");
});

test("empty weeks are listed and print no NaN, Infinity or undefined; a named group with no row still says so", () => {
  const days = [
    ...agg("Props", rows(120, ["2026-12-01", "2026-12-02"], 11)),
    // a gap of two empty weeks, then a week with only void and waiting rows
    ...agg("Props", [], { "2026-12-23": { voided: 5, waiting: 9 } }),
    ...agg("Economy", [], { "2026-12-24": { waiting: 17 } }),
    ...agg("Games", rows(3, ["2026-12-20"], 12)),
  ];
  const cards = weeklyGroups(days, NOW);
  assert.deepEqual(cards.map((c) => c.group), [...GROUPS, "Games"]);
  const props = cards.find((c) => c.group === "Props")!;
  assert.deepEqual(props.weeks.map((w) => w.week), ["2026-W52", "2026-W51", "2026-W50", "2026-W49"]);
  const empty = props.weeks.find((w) => w.week === "2026-W51")!;
  assert.equal(empty.rows, 0);
  assert.equal(empty.brierOurs, null);
  assert.equal(empty.gap, null);
  assert.equal(empty.t, null);
  assert.equal(empty.reads, "too few to read");
  const voidWeek = props.weeks[0];
  assert.equal(voidWeek.voided, 5);
  assert.equal(voidWeek.waiting, 9);
  assert.equal(voidWeek.rows, 0, "rows closed with no yes or no are never scored");
  assert.equal(props.total.rows, 120);
  assert.equal(props.total.voided, 5);
  // Climate has no row at all; Weather neither.
  for (const g of ["Weather", "Climate"]) assert.match(groupLine(cards.find((c) => c.group === g)!), /no graded row yet\.$/);
  assert.match(groupLine(cards.find((c) => c.group === "Economy")!), /no graded row yet \(17 waiting\)\./);
  for (const c of cards) {
    assert.doesNotMatch(groupLine(c), BAD);
    for (const w of [c.total, ...c.weeks]) {
      for (const s of [fmtScore(w.brierOurs), fmtScore(w.brierPrice), fmtScore(w.gap, true), fmtT(w.t), w.reads]) assert.doesNotMatch(s, BAD);
      for (const v of [w.rows, w.days, w.voided, w.waiting]) assert.ok(Number.isFinite(v));
      for (const v of [w.brierOurs, w.brierPrice, w.gap, w.t]) assert.ok(v === null || Number.isFinite(v));
    }
  }
  // No day at all: the named groups are listed, empty.
  const none = weeklyGroups([], NOW);
  assert.deepEqual(none.map((c) => c.group), [...GROUPS]);
  for (const c of none) assert.doesNotMatch(groupLine(c), BAD);
  for (const x of [NaN, Infinity, -Infinity, undefined, null]) {
    assert.equal(fmtScore(x as number), "–");
    assert.equal(fmtT(x as number), "–");
  }
  assert.equal(fmtScore(0.0123, true), "+0.012");
  assert.equal(fmtScore(-0.0001, true), "0.000");
});

test("btc15 stays counts only: no miss score anywhere in its card, sealed until its exchange comparison is judged", () => {
  const card = weeklyBtc([{ day: "2026-12-26", graded: 80, quoted: 30, voided: 2, waiting: 4 }, { day: "2026-12-20", graded: 90, quoted: 0, voided: 0, waiting: 0 }], "open");
  assert.equal(card.sealed, true);
  assert.deepEqual(card.total, { graded: 170, quoted: 30, voided: 2, waiting: 4 });
  assert.deepEqual(card.weeks.map((w) => w.week), ["2026-W52", "2026-W51"]);
  assert.doesNotMatch(JSON.stringify(card), /brier|gap|"t"/i);
  assert.match(card.why, /500 paired windows/);
  assert.match(weeklyBtc([], "fail").why, /has been judged/);
  // The read selects whether hit is null, never its value.
  assert.doesNotMatch(BTC_DAYS_SQL.replace(/hit is (not )?null/g, ""), /\bhit\b/);
  assert.doesNotMatch(BTC_DAYS_SQL, /pAbove|outcome/);
});

test("the crowd read names no forward challenger's field and no learning-rule table; only ours, the price and the grade", () => {
  assert.doesNotMatch(CROWD_DAYS_SQL, /algo_rule|blend|outcome/i);
  const fields = [...CROWD_DAYS_SQL.matchAll(/detail->>?'(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(fields)].sort(), ["group", "ours"]);
  for (const f of Object.keys(JSON.parse(JSON.stringify({ oursRaw: 1, oursInj: 1, oursNws: 1, oursEns: 1, oursObs: 1, oursRole: 1, oursBook: 1, oursSday: 1, oursLate: 1 })))) assert.ok(!CROWD_DAYS_SQL.includes(f), f);
  const server = readFileSync(new URL("./scorecard.server.ts", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(server, /algo_rule|from algo_/);
});

async function memoryDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table estimates (
      id bigserial primary key, kind text not null, subject text not null, slot text not null,
      made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision,
      detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table algo_rule_blend (subject text, grp text, made_at timestamptz, version text, night date, ours double precision, blend double precision);`);
  const run = async <T,>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += `$${i + 1}${strings[i + 1]}`));
    return run<T>(text, values);
  }) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return sql;
}

test("the store read: first row per subject, void and waiting counted apart, totals equal bp-scoreboard's on the same rows", async () => {
  const sql = await memoryDb();
  const r = rng(42);
  const ins = (kind: string, subject: string, slot: string, made: string, due: string, quoted: number | null, detail: object, graded: boolean, hit: boolean | null) =>
    sql.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6, $7::jsonb, $8::timestamptz, $9)`, [kind, subject, slot, made, due, quoted, JSON.stringify(detail), graded ? due : null, hit]);
  const groups = ["Props", "Weather", "Climate"];
  const dues = ["2026-12-08", "2026-12-09", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-22", "2026-12-23", "2026-12-26"];
  let k = 0;
  for (const g of groups) {
    for (let i = 0; i < 90; i++) {
      const due = `${dues[i % dues.length]}T20:00:00Z`;
      const truth = r();
      const hit = r() < truth;
      const quoted = Math.min(0.97, Math.max(0.03, truth + (r() - 0.5) * 0.2));
      const ours = truth + (r() - 0.5) * 0.5; // sometimes outside [0, 1]: held to [0, 1]
      const s = `${g}-${k++}`;
      // a forward challenger that would read "perfect" if it were ever scored
      await ins("crowd", s, "a", `${due.slice(0, 10)}T08:00:00Z`, due, quoted, { group: g, ours, oursRaw: hit ? 1 : 0, oursSday: hit ? 0.99 : 0.01 }, true, hit);
      // a later row of the same subject: never the scored one
      await ins("crowd", s, "b", `${due.slice(0, 10)}T09:00:00Z`, due, hit ? 0.99 : 0.01, { group: g, ours: hit ? 1 : 0 }, true, hit);
    }
    await ins("crowd", `${g}-void`, "a", "2026-12-22T08:00:00Z", "2026-12-22T20:00:00Z", 0.4, { group: g, ours: 0.5 }, true, null);
    await ins("crowd", `${g}-wait`, "a", "2026-12-26T08:00:00Z", "2026-12-27T20:00:00Z", 0.4, { group: g, ours: 0.5 }, false, null);
    await ins("crowd", `${g}-noours`, "a", "2026-12-22T08:00:00Z", "2026-12-22T20:00:00Z", 0.4, { group: g, ours: null }, true, true);
    await ins("crowd", `${g}-edge`, "a", "2026-12-22T08:00:00Z", "2026-12-22T20:00:00Z", 1, { group: g, ours: 0.5 }, true, true);
  }
  await sql.query(`insert into algo_rule_blend values ('Props-0', 'Props', now(), 'algo-rule-v1', '2026-12-28', 0.5, 0.99)`);
  for (let i = 0; i < 6; i++) await ins("btc15", "BTC-USD", `2026-12-26T0${i}:15:00Z`, `2026-12-26T0${i}:01:00Z`, `2026-12-26T0${i}:15:00Z`, 0.6, { pAbove: 0.6, ...(i < 2 ? { kx: { bid: 0.5, ask: 0.6 } } : { kx: null }) }, i < 5, i < 4 ? i % 2 === 0 : null);
  const flips = [{ id: "2026-11-30-likelier-side", from: "running", to: "did not pass", at: "2026-12-20T03:00:00Z" }];
  await sql.query(`insert into kv (key, value) values ('verdict-flips', $1::jsonb)`, [JSON.stringify(flips)]);
  const reg = register.filter((e) => ["2026-11-30-likelier-side", BTC_GATE_ID, "2026-12-26-bp2-scoreboard-read"].includes(e.id));
  const card = await weeklyScorecard(sql, NOW, { register: async () => reg as RegisterLite[] });
  const board = await bpScoreboard(sql);
  for (const g of groups) {
    const c = card.groups.find((x) => x.group === g)!;
    const b = (board.groups as Record<string, { all: { n: number; brierOurs: number; brierPrice: number; gap: number; t: number | null } }>)[g].all;
    assert.equal(c.total.rows, 90, g);
    assert.equal(c.total.rows, b.n, g);
    assert.equal(c.total.brierOurs, b.brierOurs, g);
    assert.equal(c.total.brierPrice, b.brierPrice, g);
    assert.equal(c.total.gap, b.gap, g);
    assert.equal(c.total.t, b.t, g);
    assert.equal(c.total.voided, 1, g);
    assert.equal(c.total.waiting, 1, g);
    assert.equal(c.total.voided + c.total.waiting, (board.waiting as Record<string, number>)[g], `${g}: bp2's waiting splits into void and waiting`);
    assert.deepEqual(c.weeks.map((w) => w.week), ["2026-W52", "2026-W51", "2026-W50"], g);
    assert.equal(c.weeks.reduce((a, w) => a + w.rows, 0), 90);
  }
  assert.deepEqual(card.btc15.total, { graded: 4, quoted: 2, voided: 1, waiting: 1 });
  assert.equal(card.register.judged, 1);
  assert.equal(card.register.records, 1);
  assert.equal(card.register.waiting, 1);
  assert.equal(card.register.judgedByWeek[0].items[0].date, "2026-12-20");
  assert.equal(card.register.judgedByWeek[0].items[0].dateFrom, "verdict change seen");
  assert.match(card.register.waitingList[0].words, /^waiting until /);
  assert.deepEqual(card.notes, []);
  const page = pageSlice(card);
  assert.doesNotMatch(JSON.stringify(page), BAD);
  assert.ok(JSON.stringify(page).length < 60_000);
});

// ---- the register ----

const V = (verdict: VerdictLite["verdict"], said: string | null = null, file: string | null = null): VerdictLite => ({ verdict, state: verdictState(verdict), name: null, said, file });

test("judged entries only are listed as judged; every other entry is 'waiting until', never a gain", () => {
  const entries: RegisterLite[] = [
    { id: "a-pass", registered: "2026-12-01", claim: "A passed test. More." },
    { id: "b-run", registered: "2026-12-10", claim: "A forward test.", passRule: "Judged once on 2027-02-15." },
    { id: "c-run-said", registered: "2026-12-10", claim: "Another forward test." },
    { id: "d-notyet", registered: "2026-12-10", claim: "Not yet run; read at 500 rows." },
    { id: "e-record", registered: "2026-12-10", claim: "Descriptive only." },
    { id: "f-void", registered: "2026-12-11", claim: "Its method failed." },
    { id: "g-old-date", registered: "2026-12-10", claim: "A forward test.", passRule: "judged on 2026-12-01 (before its registration: not a judge date)." },
  ];
  const verdicts = new Map<string, VerdictLite>([
    ["a-pass", V("passed", null, "src/lib/x-results.ts")],
    ["b-run", V("running", "A forward record; passed so far would be a gain")],
    ["c-run-said", V("running", "Read on or after 2027-01-20.")],
    ["d-notyet", V("not yet run")],
    ["e-record", V("descriptive record")],
    ["f-void", V("void")],
    ["g-old-date", V("running")],
  ]);
  const view = registerView(entries, verdicts, { file: { "a-pass": "2026-12-02" } });
  assert.equal(view.judged, 2);
  assert.equal(view.records, 1);
  assert.equal(view.waiting, 4);
  const judgedIds = view.judgedByWeek.flatMap((w) => w.items.map((i) => i.id)).sort();
  assert.deepEqual(judgedIds, ["a-pass", "f-void"]);
  assert.equal(view.judgedByWeek.flatMap((w) => w.items).find((i) => i.id === "a-pass")!.dateFrom, "results file");
  assert.equal(view.judgedByWeek.flatMap((w) => w.items).find((i) => i.id === "f-void")!.dateFrom, "registered");
  assert.deepEqual(view.waitingList.map((w) => [w.id, w.words]), [
    ["c-run-said", "waiting until 2027-01-20"],
    ["b-run", "waiting until 2027-02-15"],
    ["d-notyet", "waiting until its registered read (no fixed date)"],
    ["g-old-date", "waiting until its registered read (no fixed date)"],
  ]);
  for (const w of view.waitingList) assert.ok(!(JUDGED_STATES as readonly string[]).includes(verdictState(w.verdict)));
  // Past its date with no verdict: still waiting, and the words say the read is due.
  const later = registerView(entries, verdicts, { file: {} }, Date.parse("2027-01-25T00:00:00Z"));
  assert.equal(later.waitingList[0].words, "waiting until 2027-01-20 (that date has passed; the read is due)");
  assert.equal(later.waitingList[1].words, "waiting until 2027-02-15");
  assert.equal(later.judged, 2);
  // A flip into a verdict the entry no longer holds is not its date.
  const seen = seenJudged([{ id: "a-pass", from: "running", to: "did not pass", at: "2026-12-05T00:00:00Z" }, { id: "a-pass", from: "did not pass", to: "passed", at: "2026-12-06T00:00:00Z" }, { id: "a-pass", from: "x", to: "passed", at: "2026-12-07T00:00:00Z" }], new Map([["a-pass", "passed" as const]]));
  assert.equal(seen.get("a-pass"), "2026-12-06T00:00:00Z");
});

test("judge dates and file dates are read from the phrases the register uses", () => {
  assert.equal(judgeDateOf({ id: "x", registered: "2026-12-20", judgeOn: "2027-03-01" }, null), "2027-03-01");
  assert.equal(judgeDateOf({ id: "x", registered: "2026-12-20" }, "off until the dry read; judged once on 2027-03-15. Until then"), "2027-03-15");
  assert.equal(judgeDateOf({ id: "x", registered: "2026-12-20", passRule: "Judged ONCE, on 2027-02-16, by" }, null), "2027-02-16");
  assert.equal(judgeDateOf({ id: "x", registered: "2026-12-20", passRule: "the test is read on or after 2027-02-16" }, null), "2027-02-16");
  assert.equal(judgeDateOf({ id: "x", registered: "2026-12-20", passRule: "READ at 500 rows; TOO FEW if not by 2027-06-30" }, null), null);
  assert.equal(fileDateOf({ registerId: "x", generatedAt: "2026-12-08T10:00:00Z" }), "2026-12-08");
  assert.equal(fileDateOf({ a: { ranAt: "2026-12-19" } }), "2026-12-19");
  assert.equal(fileDateOf({ a: 1 }), null);
  assert.equal(fileDateOf(null), null);
});

test("on the register as committed: judged entries hold a judged verdict, the rest wait, and every kept file date is a day", async () => {
  const verdicts = new Map<string, VerdictLite>();
  for (const e of register) {
    const v = await verdictFor(e.id, register);
    verdicts.set(e.id, { verdict: v.verdict, state: verdictState(v.verdict), name: v.name, said: v.said ?? null, file: v.file });
  }
  const view = registerView(register as RegisterLite[], verdicts, { file: JUDGED_DATES });
  assert.equal(view.judged + view.records + view.waiting, register.length);
  assert.ok(view.judged >= 150, `judged ${view.judged}`);
  for (const w of view.judgedByWeek) for (const i of w.items) assert.ok((JUDGED_STATES as readonly string[]).includes(verdictState(i.verdict)), i.id);
  for (const w of view.waitingList) {
    assert.match(w.words, /^waiting until /);
    assert.equal(verdictState(w.verdict), "open", w.id);
    if (w.until) assert.ok(w.until > String(register.find((e) => e.id === w.id)!.registered), w.id);
  }
  assert.equal(view.undated.length, 0, "every judged entry has a date");
  // This round's own entry is a record, never judged.
  assert.equal(verdicts.get("2026-12-27-sig17-weekly-scorecard-read")?.verdict, "descriptive record");
  const ids = new Set(register.map((e) => e.id));
  for (const [id, d] of Object.entries(JUDGED_DATES)) {
    assert.ok(ids.has(id), `${id} is not in the register`);
    assert.ok(LEDGER[id]?.file, `${id} names no results file`);
    assert.match(d, /^20\d\d-\d\d-\d\d$/);
    assert.ok(isoWeek(d), d);
  }
  assert.doesNotMatch(JSON.stringify(view), /NaN|Infinity|"undefined"/);
});

test("the route is read-only, inside the database window, and the page section sits on the calls view", () => {
  const jobs = readFileSync(new URL("src/routes/api/jobs.ts", root), "utf8");
  const at = jobs.indexOf('if (modeArg === "sig17-scorecard")');
  assert.ok(at > 0);
  const block = jobs.slice(at, at + 900);
  assert.match(block, /tickWindowOpen\(new Date\(\)\)/);
  assert.match(block, /weeklyScorecard\(/);
  assert.doesNotMatch(block, /insert|update|delete/i);
  const desk = readFileSync(new URL("src/components/desk.tsx", root), "utf8");
  const calls = desk.slice(desk.indexOf('<View k="calls"'), desk.indexOf("<CallScorecardPanel />"));
  assert.match(calls, /<WeeklyScorecardPanel \/>/);
  const view = readFileSync(new URL("src/components/weekly-scorecard.tsx", root), "utf8");
  assert.match(view, /Next to be judged \(not a result yet\)/);
  assert.doesNotMatch(view.replace(/\/\/.*$/gm, ""), /toFixed\(/, "every figure goes through fmtScore / fmtT");
});
