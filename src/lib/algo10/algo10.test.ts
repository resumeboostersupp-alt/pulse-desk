// algo10 (the learning engine, round 10 of 175, the retrospective): the shared night stores what each block stores alone,
// with fewer reads; the calendar of looks says what the register says. In-memory Postgres; no network; clocks injected.
import { closeAfter } from "../test-pglite.ts";
import { withoutCounts } from "../algo11/made-up.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { Sql } from "../db.ts";
import { algo1Run, setAlgoEngine } from "../algo1/engine.server.ts";
import { JUDGE_FENCE } from "../algo1/params.ts";
import { NIGHT_BLOCKS, runAlgoNightly } from "../algo2/nightly.server.ts";
import { algo3Dry } from "../algo3/engine.server.ts";
import { algo4Dry } from "../algo4/engine.server.ts";
import { propsInputs, shuffleTest, type Season } from "../algo5/missing.ts";
import { nflSeason } from "../nfl-season.ts";
import { chanceReady, lookOf, looksIn, looksOf, needsOf, type Entry } from "./calendar.ts";
import { algo10Calendar } from "./calendar.server.ts";
import { openNight } from "./night.server.ts";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const H = 3600_000, DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const TODAY = Math.floor(Date.now() / DAY) * DAY;
const AT = TODAY + 40 * 60_000;
const REGISTER = (JSON.parse(src("../../../research/register.json")) as { entries: Entry[] }).entries;

function lcg(seed: number) {
  let s = seed;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

async function memoryDb(): Promise<{ sql: Sql; asked: string[] }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  // algo12: every migration, not a hand-made few tables: the looks route now counts rows in more of them.
  const dir = new URL("../../../migrations/", import.meta.url);
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await pg.exec(readFileSync(new URL(name, dir), "utf8"));
  const asked: string[] = [];
  const run = async <T,>(text: string, params: unknown[]) => {
    asked.push(text.replace(/\s+/g, " ").trim());
    return (await pg.query<T>(text, params)).rows;
  };
  const sql = (async <T,>(strings: TemplateStringsArray, ...values: unknown[]) => run<T>(strings.reduce((t, s, i) => `${t}$${i}${s}`), values)) as Sql;
  sql.query = <T,>(text: string, params: unknown[] = []) => run<T>(text, params);
  return { sql, asked };
}

const ticker = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getUTCFullYear()).slice(2)}${["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][d.getUTCMonth()]}${String(d.getUTCDate()).padStart(2, "0")}`;
};
/** Twelve days of made-up Weather contracts, two writes each, and two earlier proposals. */
async function fill(sql: Sql) {
  const rnd = lcg(7);
  for (let k = 12; k >= 0; k--) for (const c of ["KXHIGHCHI", "KXHIGHMIA", "KXHIGHAUS"]) for (let i = 0; i < 6; i++) {
    const d0 = TODAY - k * DAY, due = d0 + 32 * H, done = due < TODAY - H;
    const ours = Math.round((0.05 + 0.9 * rnd()) * 1000) / 1000;
    const hit = done ? rnd() < 0.3 : null;
    for (const [j, made] of [d0 - 24 * H, d0 - 8 * H].entries())
      await sql`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit) values ('crowd', ${`${c}-${ticker(d0)}-T${40 + 2 * i}`}, ${iso(made)}, ${iso(made)}::timestamptz, ${iso(due)}::timestamptz,
        ${Math.round((0.1 + 0.8 * rnd()) * 100) / 100}, ${JSON.stringify({ group: "Weather", ours, oursJoint: ours, oursNbm: ours, feesSide: "yes", feesCost: 0.4, hoursLeft: (due - made) / H, label: `${39 + 2 * i}° to ${40 + 2 * i}°`, ...(j ? { oursNws: ours } : {}) })}::jsonb, ${done ? iso(due + H) : null}::timestamptz, ${hit})`;
  }
  for (const c of ["all", "KXHIGHCHI"])
    await sql`insert into algo_proposals (key, family, grp, dim, cell, rule, params, evidence, expected, first_night, last_night) values (${`shrink|Weather|${c}`}, 'shrink', 'Weather', ${c === "all" ? "all" : "sub"}, ${c}, 'r', '{"w":0.8,"base":0.3}'::jsonb, ${JSON.stringify({ splitDay: iso(TODAY - 5 * DAY).slice(0, 10), testT: 2.2 })}::jsonb, 'e', ${iso(TODAY - 4 * DAY).slice(0, 10)}::date, ${iso(TODAY - 4 * DAY).slice(0, 10)}::date)`;
  await setAlgoEngine(sql, true, TODAY);
}
const noTimes = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, x) => (k === "ms" ? undefined : x)));
const stored = async (sql: Sql) => noTimes({
  night: await sql`select night::text, version, tries, tries_p, summary from algo_nightly`,
  track: await sql`select key, night::text, first_night::text, rows, days, gain, t, ci_lo, ci_hi, status, registered_as from algo_track order by key`,
  proposals: await sql`select key, evidence, status, nights, last_night::text, skeptic, skeptic_night::text from algo_proposals order by key`,
});

test("the shared night stores what the scan and each block store when run alone, in half the reads, and reads the board once", async () => {
  const [one, alone] = [await memoryDb(), await memoryDb()];
  await fill(one.sql);
  await fill(alone.sql);
  const before = await one.sql`select md5(string_agg(subject || slot || detail::text || coalesce(hit::text, ''), '|' order by id)) as sum from estimates`;
  one.asked.length = alone.asked.length = 0;
  const note = await runAlgoNightly(one.sql, AT);
  assert.doesNotMatch(note, /failed/, note);
  // Alone: every block opens the night and makes its reads for itself, as before this round.
  await algo1Run(alone.sql, AT);
  const { ruleRun } = await import("../algo2/rule.server.ts");
  await ruleRun(alone.sql, AT);
  for (const [, store] of NIGHT_BLOCKS) assert.equal((await store(alone.sql, AT, await openNight(alone.sql, AT))).wrote, true);
  const boards = (xs: string[]) => xs.filter((q) => /distinct on \(subject\)/.test(q) && /quoted/.test(q) && /hit/.test(q) && !/widthV|shapeV|graded_at at time/.test(q)).length;
  assert.ok(one.asked.length < alone.asked.length, `${one.asked.length} against ${alone.asked.length}`);
  assert.ok(boards(alone.asked) - boards(one.asked) >= 3, `the board: ${boards(one.asked)} against ${boards(alone.asked)}`);
  assert.equal(one.asked.filter((q) => q.startsWith("select distinct on (subject) subject, to_char(made_at") && q.includes("correctionAt")).length, 1, "the first rows' stamps and labels");
  const [a, b] = [await stored(one.sql), await stored(alone.sql)] as Array<{ night: unknown[]; track: unknown[]; proposals: Array<{ skeptic: unknown }> }>;
  assert.deepEqual(a, b);
  assert.ok(a.track.length >= 2 && a.proposals.every((p) => p.skeptic != null), "track rows and verdicts are written");
  assert.deepEqual(await one.sql`select md5(string_agg(subject || slot || detail::text || coalesce(hit::text, ''), '|' order by id)) as sum from estimates`, before, "no record row is touched");
  one.asked.length = 0;
  assert.match(await runAlgoNightly(one.sql, AT + H), /done today/);
  assert.equal(one.asked.length, 3, one.asked.join("\n"));
});

test("a block is written once: a second write of a stored night changes nothing, even from a stale reading of the row", async () => {
  const { sql } = await memoryDb();
  await fill(sql);
  await algo1Run(sql, AT);
  const stale = await openNight(sql, AT);
  const [, store] = NIGHT_BLOCKS[0];
  assert.equal((await store(sql, AT, stale)).wrote, true);
  const first = await stored(sql);
  assert.match((await store(sql, AT + H, stale)).note, /already stored/);
  assert.deepEqual((await stored(sql) as { night: unknown }).night, (first as { night: unknown }).night);
});

test("the three answered reads on closed rows left the night and stay in the dry routes", async () => {
  const { sql } = await memoryDb();
  await fill(sql);
  await runAlgoNightly(sql, AT);
  const [r] = await sql<{ h: number; c: string; p: number; q: number }>`select jsonb_array_length(summary->'algo3'->'clv'->'history') as h, jsonb_typeof(summary->'algo4'->'censor') as c, jsonb_array_length(summary->'algo4'->'conformal'->'replay') as p, jsonb_array_length(summary->'algo4'->'conformal'->'tonight') as q from algo_nightly`;
  assert.deepEqual([r.h, r.c, r.p], [0, "null", 0]);
  assert.ok(r.q > 0, "the night's interval widths, which the coverage entry reads, are still stored");
  assert.equal((await algo3Dry(sql, AT)).clv.history.length, 2);
  const d = await algo4Dry(sql, AT);
  assert.ok(d.censor && d.conformal.replay.length > 0);
});

test("the shuffles count as they did, and a player's inputs are the same from the kept lookups as from a fresh season", () => {
  // The reading as algo5 registered it, with its arrays grown one value at a time.
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const corr = (a: number[], b: number[]) => {
    if (a.length < 3) return 0;
    const [ma, mb] = [mean(a), mean(b)];
    let [ab, aa, bb] = [0, 0, 0];
    for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
    return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
  };
  const ranks = (xs: number[]) => xs.map((x) => (xs.filter((y) => y < x).length + xs.filter((y) => y <= x).length - 1) / 2);
  const old = (us: Array<{ block: string; slot: string; miss: number; v: number }>, seed: string, shuffles: number) => {
    const [rm, rv] = [ranks(us.map((u) => u.miss)), ranks(us.map((u) => u.v))];
    const real = Math.abs(corr(rv, rm));
    const [blocks, slots] = [[...new Set(us.map((u) => u.block))].sort(), [...new Set(us.map((u) => u.slot))].sort()];
    const at = new Map(us.map((u, i) => [`${blocks.indexOf(u.block)}|${u.slot}`, rv[i]]));
    let a = [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
    const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    let n = 0;
    assert.ok(slots.length);
    for (let s = 0; s < shuffles; s++) {
      const to = blocks.map((_, i) => i);
      for (let i = to.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [to[i], to[j]] = [to[j], to[i]]; }
      const x: number[] = [], y: number[] = [];
      us.forEach((u, i) => { const v = at.get(`${to[blocks.indexOf(u.block)]}|${u.slot}`); if (v != null) { x.push(v); y.push(rm[i]); } });
      if (Math.abs(corr(x, y)) >= real - 1e-12) n++;
    }
    return n;
  };
  const rnd = lcg(11);
  for (let k = 0; k < 12; k++) {
    const us = Array.from({ length: 60 }, (_, i) => ({ block: `b${Math.floor(i / 3)}`, slot: `s${i % 3}`, miss: rnd() - 0.5, v: Math.round(rnd() * (k % 3 ? 100 : 3)) })).filter(() => rnd() > 0.15);
    assert.equal(shuffleTest(us, `seed ${k}`, 150).asStrong, old(us, `seed ${k}`, 150), `set ${k}`);
  }
  const season = nflSeason as unknown as Season;
  const played = season.games.filter((g) => g.week >= 5 && g.lines.length).slice(-24);
  let found = 0;
  for (const g of played) {
    const at = Date.parse(g.kickoff ?? `${g.date}T18:00:00Z`);
    for (const l of g.lines.slice(0, 4)) {
      const row = { t: `KXNFLRECYDS-${ticker(at - 5 * H)}${g.away}${g.home}-${l.team}${l.name.replace(/[^A-Za-z]/g, "").toUpperCase()}-30`, made: iso(at - 60 * H), label: `${l.name} 30+ recyds` };
      const kept = propsInputs(season, row);
      assert.deepEqual(kept, propsInputs({ pos: season.pos, games: season.games }, row), row.t);
      if (kept?.x["opponent allowed by position"] != null) found++;
    }
  }
  assert.ok(found > 40, `${found} rows with a value to compare`);
});

// ------------------------------------------------------------------------------------------------- the calendar
test("the calendar holds every sequential checkpoint of the register, with its own date and rows, and types none", () => {
  for (const year of ["2027", "2028"]) {
    const { looks } = looksIn(REGISTER, year);
    const want = REGISTER.flatMap((e) => ((e.sequential as { checkpoints?: Array<{ date: string; rows?: number }>; minRows?: number } | undefined)?.checkpoints ?? []).flatMap((c, i, all) => (c.date.startsWith(year) ? [`${e.id} ${i + 1}/${all.length} ${c.date} ${c.rows ?? (e.sequential as { minRows: number }).minRows}`] : [])));
    assert.ok(want.length > 0);
    assert.deepEqual(looks.filter((l) => l.from === "sequential design").map((l) => `${l.id} ${l.look}/${l.of} ${l.date} ${l.needs}`).sort(), want.sort());
    assert.deepEqual(looks.map((l) => l.date), looks.map((l) => l.date).sort(), "by date");
  }
  for (const f of ["./calendar.ts", "./calendar.server.ts"]) assert.doesNotMatch(code(f), /20\d\d-\d\d-\d\d/, `${f} types no date`);
});

test("the dates read from judging words are the ones the engine's fence was given by hand", () => {
  const by = new Map(REGISTER.map((e) => [e.id, e]));
  let same = 0;
  for (const f of new Map(JUDGE_FENCE.map((x) => [x.registerId, x])).values()) {
    const looks = looksOf(by.get(f.registerId)!);
    assert.ok(looks.length > 0, f.registerId);
    if (looks.some((l) => l.date === f.judgeOn)) same++;
    // The fence may keep an entry closed longer than its first possible look, never open it before one.
    else assert.ok(looks.every((l) => l.date <= f.judgeOn), `${f.registerId}: ${looks.map((l) => l.date)} against ${f.judgeOn}`);
  }
  assert.ok(same >= 18, `${same} the same`);
});

test("no entry whose judging words name the year is lost: it has a look, or it is listed as unread", () => {
  const { looks, unread } = looksIn(REGISTER, "2027");
  const placed = new Set([...REGISTER.filter((e) => looksOf(e).length).map((e) => e.id), ...unread]);
  const named = REGISTER.filter((e) => /2027-\d\d-\d\d/.test(`${JSON.stringify(e.passRule ?? "")}${JSON.stringify(e.judge ?? "")}${JSON.stringify(e.readDate ?? "")}`));
  assert.ok(named.length > 150);
  assert.deepEqual(named.filter((e) => !placed.has(e.id)).map((e) => e.id), []);
  assert.ok(unread.length <= 6, `too many the words of which cannot be read: ${unread.join(", ")}`);
  for (const l of looks) assert.ok(JSON.stringify(REGISTER.find((e) => e.id === l.id)).includes(l.date), l.id);
});

test("judging words: the look's date, not the date that ends the rows; and the count they ask for", () => {
  const e = (passRule: string, more: Record<string, unknown> = {}): Entry => ({ id: "x", registered: "2026-12-01", passRule, ...more });
  const at = (p: string) => { const l = lookOf(e(p)); return l && [l.date, l.needs, l.unit, l.when]; };
  assert.deepEqual(at("Judged once on 2027-02-15 on rows due before 2027-02-14T00:00Z. PASSES when the cell has at least 300 rows on at least 10 due days."), ["2027-02-15", 300, "rows", "on"]);
  assert.deepEqual(at("Judged once at 60 graded sessions or on 2027-12-31, whichever comes first."), ["2027-12-31", 60, "graded sessions", "by"]);
  assert.deepEqual(at("Judged ONCE, on the first database window on or after 2027-03-22 (90 days of marks)."), ["2027-03-22", null, null, "on"]);
  assert.equal(at("Rows due before 2027-02-14 count."), null, "no judging is named");
  assert.equal(at("Judged once on 2026-11-30."), null, "a date before the entry itself is no look");
  assert.deepEqual(needsOf("PASSES when at least 1,500 rows are graded"), { needs: 1500, unit: "rows" });
  assert.equal(needsOf("PASSES when t is at least 2.0"), null);
  assert.deepEqual(at("Per rule, judged once at the first of: 2028-01-31, or the day the rule has 200 graded rows."), ["2028-01-31", null, null, "by"]);
});

test("audit35: an entry that names a day for each of its questions has a look on each day", () => {
  const e = (judgeOn: unknown): Entry => ({ id: "x", registered: "2026-12-31", judgeOn });
  const days = (x: unknown) => looksOf(e(x)).map((l) => [l.date, l.look, l.of]);
  assert.deepEqual(days({ winner: "2029-02-20, once, on games started through 2029-02-14", spread: "2029-02-20, once", total: "2031-02-20, once" }), [["2029-02-20", 1, 2], ["2031-02-20", 2, 2]]);
  assert.deepEqual(days({ winner: "at 450 games", total: "2026-12-30, once" }), [], "no day, and a day before the entry itself");
  assert.deepEqual(days("2027-06-30, once"), [["2027-06-30", 1, 1]]);
  assert.deepEqual(looksOf(REGISTER.find((x) => x.id === "2026-12-31-card8-nfl-before-start-forward")!).map((l) => l.date), ["2029-02-20", "2031-02-20"]);
});

test("the chance of being ready: sure when the rows are there, silent when the record is short or the season ends first", () => {
  const today = "2027-01-10";
  const days = (n: number, each: (i: number) => number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [iso(Date.parse(today) - (n - i) * DAY).slice(0, 10), each(i)]));
  const of = (n: number, each: (i: number) => number, group = "Weather") => { const byDay = days(n, each); return { rows: Object.values(byDay).reduce((a, b) => a + b, 0), byDay, group }; };
  assert.equal(chanceReady({ date: "2027-01-20", needs: 100 }, of(10, () => 20), today).chance, 1);
  assert.equal(chanceReady({ date: today, needs: 900 }, of(10, () => 20), today).chance, 0);
  const near = [300, 400, 420, 500].map((needs) => chanceReady({ date: "2027-01-20", needs }, of(10, (i) => 15 + (i % 3) * 5), today).chance as number);
  assert.ok(near[0] > 0.95 && near[3] < 0.05, near.join());
  for (let i = 1; i < near.length; i++) assert.ok(near[i] <= near[i - 1], "more asked, less likely");
  assert.equal(chanceReady({ date: "2027-01-20", needs: 900 }, of(3, () => 20), today).chance, null);
  assert.match(chanceReady({ date: "2027-11-17", needs: 9000 }, of(20, () => 50, "Props"), today).why!, /football stops/);
  assert.equal(chanceReady({ date: "2027-01-20", needs: 9 }, null, today).chance, null);
  assert.equal(chanceReady({ date: "2027-01-20", needs: null }, of(9, () => 1), today).chance, null);
});

test("the calendar route: open entries only, rows counted, each look's reader named, nothing written, no result selected", async () => {
  const { sql, asked } = await memoryDb();
  await fill(sql);
  asked.length = 0;
  const judged = "2026-12-28-algo5-weather-width-forward";
  const r = await algo10Calendar(sql, AT, "2027", { register: async () => REGISTER, open: async (id) => id !== judged });
  assert.ok(r.looks.length > 100 && r.registerEntries === REGISTER.length);
  assert.ok(!r.looks.some((l) => l.id === judged), "a judged entry has no look left");
  const of = (id: string) => r.looks.filter((l) => l.id === id);
  const fees = of("2026-12-28-bp13-weather-after-fees-forward");
  assert.ok((fees[0].soFar as number) >= 150 && fees[0].readBy === "looks", JSON.stringify(fees[0]));
  assert.equal(of("2026-12-28-algo6-weather-joint-forward")[0].readBy, "algo8-looks");
  assert.equal(of("2026-12-27-bp8-props-role-questionable-forward")[0].readBy, "algo7-looks");
  assert.equal(of("2026-12-28-algo9-weather-morning-forward")[0].readBy, "algo9-looks");
  // algo11: the eight entries that had no judge.
  for (const id of ["2026-12-27-src7-weather-more-stations-nbm-forward", "2026-12-27-algo3-clv-leads-weather-forward", "2026-12-27-algo3-clv-leads-props-forward", "2026-12-27-algo4-clv-v2-props-last-price-forward", "2026-12-28-bp13-props-after-fees-forward", "2026-12-27-algo2-learning-rule-forward", "2026-12-27-algo4-conformal-weather-coverage-forward"]) assert.equal(of(id)[0].readBy, "looks", id);
  assert.doesNotMatch(JSON.stringify(r), /NaN|Infinity|undefined/);
  assert.ok(asked.length > 0);
  for (const q of asked) {
    assert.match(q, /^select|^with/i, q);
    assert.doesNotMatch(withoutCounts(q).replaceAll("hit is not null", ""), /outcome|\bhit\b|\bvalue as value/, q); // algo23: a count may look at which keys an outcome has, never at a figure
  }
  const jobs = code("../../routes/api/jobs.ts"), i = jobs.indexOf('if (modeArg === "algo10-calendar"');
  assert.ok(i > 0);
  assert.match(jobs.slice(i, i + 500), /tickWindowOpen\(new Date\(\)\)\) return Response\.json\(\{ ok: false, note: "outside the database window" \}, \{ status: 409 \}\)/);
});
