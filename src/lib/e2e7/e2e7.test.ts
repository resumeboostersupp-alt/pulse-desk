// e2e7 (data and formulas end to end, round 7 of 40, 2026-12-25). Pure rules on hand-made rows, then the reads against
// an in-memory Postgres (PGLite) with every migration applied and a fake exchange. No network.
//   node --experimental-strip-types --test src/lib/e2e7/e2e7.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { booksOfNote, cadence, checksBetween, classify, joinSpells, spellTable, SPELL_MINUTES, thinChecks, type GapCheck, type KeyedSpell } from "./spells.ts";

const src = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const MIN = 60_000;
// A day after the audit22 at-100 rule's start plus its 3-hour transition, so every spell below is that rule's.
const T0 = Date.parse("2026-12-26T00:09:00Z");
const at = (k: number) => T0 + k * 30 * MIN;

test("the spell span e2e7 reads is the old rule's; from e2e8 the record closes a spell by checks, not minutes", () => {
  // e2e8 (register 2026-12-25-e2e8-gap-spell-two-missed) replaced bets.server.ts's 50-minute span; spells logged before
  // its deploy were logged under it, which is what SPELL_MINUTES here describes.
  assert.equal(SPELL_MINUTES, 50);
  assert.doesNotMatch(src("src/lib/bets.server.ts"), /SPELL_MINUTES/);
  assert.match(src("src/lib/bets.server.ts"), /closedSql\("gap_log", "\$2"\)/);
});

/** The 2026-12-25 shape: checks every 30 minutes, the third one thin (4 found where the others found about 30). */
function day(): { checks: GapCheck[]; spells: KeyedSpell[] } {
  const found = [33, 31, 4, 29, 31, 32];
  const checks: GapCheck[] = found.map((f, i) => ({ at: at(i) + 2000, found: f, books: { read: i === 2 ? 10 : 50, wanted: i === 2 ? 10 : 50 } }));
  const spells: KeyedSpell[] = [];
  const sp = (key: string, from: number, to: number, profit = 2): KeyedSpell => ({ key, source: "gaps", kind: "cross", firstSeen: at(from), lastSeen: at(to), checks: to - from + 1, bestProfit: profit });
  // 20 pairs seen at checks 0 and 1, missed by the thin check 2, seen again from check 3 to the last (5).
  for (let i = 0; i < 20; i++) spells.push(sp(`cross|K${i}|P${i}`, 0, 1), sp(`cross|K${i}|P${i}`, 3, 5));
  // 3 pairs seen once at check 1 and never again, near zero at 100 pairs; 2 more first seen at the last check.
  for (let i = 0; i < 3; i++) spells.push(sp(`cross|Z${i}|Q${i}`, 1, 1, 0.12));
  for (let i = 0; i < 2; i++) spells.push(sp(`cross|N${i}|M${i}`, 5, 5));
  return { checks, spells };
}

test("one thin check at a 30-minute cadence ends every open spell; the joined reading puts the pieces back", () => {
  const { checks, spells } = day();
  assert.deepEqual([...thinChecks(checks)], [2]);
  const c = cadence(checks);
  assert.deepEqual([c.checks, c.medianMinutes, c.over, c.thin, c.shortBooks], [6, 30, 0, 1, 0]);
  const cl = classify(spells, checks);
  const ends = (e: string) => cl.filter((s) => s.end === e).length;
  // 20 first pieces restarted after one missed check; 20 second pieces and the 2 new ones open; 3 ended.
  assert.deepEqual([ends("restarted-missed"), ends("open"), ends("ended"), ends("restarted-skipped")], [20, 22, 3, 0]);
  const joined = joinSpells(cl);
  assert.equal(joined.length, 25);
  const k0 = joined.find((s) => s.key === "cross|K0|P0")!;
  assert.deepEqual([(k0.lastSeen - k0.firstSeen) / MIN, k0.checks], [150, 5]);
});

test("the table splits seen-once spells into open, restarted and ended, and reads both words", () => {
  const { checks, spells } = day();
  const t = spellTable(spells, checks);
  const r = t.rows.find((x) => x.kind === "cross")!;
  assert.equal(r.rule, "2026-12-25-audit22-gap-record-at-100");
  assert.deepEqual([r.spells, r.seenOnce, r.seenOnceOpen, r.seenOnceRestarted, r.seenOnceEnded, r.seenOnceEndedNearZero], [45, 5, 2, 0, 3, 3]);
  assert.deepEqual([r.ends["restarted-missed"], r.restartedThin, r.restartedShortBooks], [20, 20, 0]);
  // Raw: 20 pieces of 30 min, 20 of 60, 5 of 0: median 30. Joined: 20 spells of 150 min and 5 of 0.
  assert.deepEqual([r.raw.medianMinutes, r.joined.spells, r.joined.seenOnce, r.joined.medianMinutes], [30, 25, 5, 150]);
  assert.equal(r.raw.tooFew, false);
  assert.equal(r.joined.tooFew, true);
});

test("a skipped check (no check for over 50 minutes) restarts a spell with no check between; two missed checks end it", () => {
  const checks: GapCheck[] = [0, 1, 3, 4, 5, 6].map((k) => ({ at: at(k), found: 30 }));
  const s = (key: string, a: number, b: number): KeyedSpell => ({ key, source: "gaps", kind: "cross", firstSeen: at(a), lastSeen: at(b), checks: 1, bestProfit: 1 });
  const cl = classify([s("A", 0, 1), s("A", 3, 3), s("B", 0, 0), s("B", 4, 4), s("C", 6, 6)], checks);
  assert.deepEqual(cl.map((x) => [x.key, x.end]), [["A", "restarted-skipped"], ["B", "ended"], ["A", "ended"], ["B", "ended"], ["C", "open"]]);
  assert.equal(cadence(checks).over, 1);
  assert.deepEqual(checksBetween(checks.map((c) => c.at), at(0), at(4)), [1, 2]);
});

test("the collector note's book count", () => {
  assert.deepEqual(booksOfNote("graded by the grading job · gaps: 31 open, Kalshi books 51 of 51 · outside: asked"), { read: 51, wanted: 51 });
  assert.deepEqual(booksOfNote("gaps: 3 open, Kalshi books 12 of 40 (the rest on the best price: the check's time)"), { read: 12, wanted: 40 });
  assert.equal(booksOfNote("gaps checked recently"), null);
});

// ---------------------------------------------------------------- the store reads

async function db() {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  const sql = await migratedDb();
  const guard = await import("../bets-guard.ts");
  guard.forgetTurns();
  guard.forgetRefusals();
  return sql;
}

test("the spells route reads the regular check's spells, its checks and the run notes, and prints the split", async () => {
  const sql = await db();
  const { readSpells } = await import("./spells.server.ts");
  const ins = (key: string, minsAgoFirst: number, minsAgoLast: number, checks: number) =>
    sql.query(`insert into arb_sightings (key, kind, source, label, url, first_seen, last_seen, checks, best_profit, outlay) values ($1, 'cross', 'gaps', 'x', '', now() - make_interval(mins => $2), now() - make_interval(mins => $3), $4, 1, 50)`, [key, minsAgoFirst, minsAgoLast, checks]);
  for (const m of [150, 120, 90, 60, 30, 0]) await sql.query(`insert into gap_checks (at, found, beat_cash) values (now() - make_interval(mins => $1), $2, 0)`, [m, m === 90 ? 2 : 30]);
  await sql.query(`insert into collector_runs (at, ok, ms, note) values (now() - interval '89 minutes', true, 1000, 'gaps: 2 open, Kalshi books 3 of 9 (the rest on the best price: the check''s time)')`);
  await ins("cross|A|1", 150, 120, 2);
  await ins("cross|A|1", 60, 0, 3);
  await ins("cross|B|2", 0, 0, 1);
  const out = await readSpells(sql);
  assert.deepEqual([out.cadence.checks, out.cadence.thin, out.cadence.shortBooks], [6, 1, 1]);
  const row = out.rows.find((r) => r.kind === "cross")!;
  assert.deepEqual([row.spells, row.ends["restarted-missed"], row.restartedThin, row.restartedShortBooks, row.seenOnceOpen, row.joined.spells], [3, 1, 1, 1, 1, 2]);
  assert.match(out.note, /6 gap checks, median 30 min apart, 0 gaps over 50 min/);
  const route = src("src/routes/api/bets14.ts");
  assert.match(route, /mode === "e2e7-spells"/);
  assert.match(route, /readSpells\(await getSql\(\), \{ since: url\.searchParams\.get\("since"\) \}\)/);
});

function fakeExchange(asked: string[]) {
  return (async (input: string | URL) => {
    const url = decodeURIComponent(String(input));
    asked.push(url);
    const u = new URL(url);
    if (u.hostname === "api.elections.kalshi.com") {
      if (u.pathname.endsWith("/historical/cutoff")) return Response.json({ market_settled_ts: "2026-11-11T00:00:00Z" });
      return Response.json({ cursor: "", markets: [] });
    }
    if (u.hostname === "gamma-api.polymarket.com") return Response.json([]);
    throw new Error(`no network in this test (${url})`);
  }) as typeof fetch;
}

test("src3's old-result sample, empty because no stored result is 30 days old yet, says so and when it opens", async () => {
  const sql = await db();
  const server = await import("../src3/archive.server.ts");
  await sql.query(`insert into bet_results (venue, id, yes, checked_at) values ('kalshi', 'K1', true, now() - interval '24 days'), ('kalshi', 'K2', false, now() - interval '2 days'), ('polymarket', 'P1', true, now() - interval '20 days')`);
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = fakeExchange(asked);
  let out;
  try {
    out = await server.runArchiveCheck(sql, { dry: true });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(out.ran, true, out.note);
  assert.deepEqual([out.run!.cross.kalshi.asked, out.run!.cross.polymarket.asked], [0, 0]);
  // Only the cutoff was asked: an empty sample asks nothing.
  assert.equal(asked.length, 1);
  assert.match(out.note, /old sample empty: Kalshi: none 30 days old yet \(the oldest was written \d{4}-\d{2}-\d{2} \d{2}:\d{2}Z; the sample opens \d{4}-\d{2}-\d{2} \d{2}:\d{2}Z\); Polymarket: none 30 days old yet/);
  const k = out.run!.cross.pool!.kalshi;
  assert.equal(k.inWindow, 0);
  assert.ok(Math.abs(Date.parse(k.opensAt!) - (Date.parse(k.oldest!) + 30 * 86_400_000)) < 1000);
  assert.ok(Math.abs(Date.parse(k.opensAt!) - (Date.now() + 6 * 86_400_000)) < 120_000);
});

test("src3's pool, pure: in the window says nothing; nothing stored says so; past the opening says none in the window", async () => {
  const { emptyPoolWhy, oldPool } = await import("../src3/archive.ts");
  const now = Date.parse("2026-12-25T16:31:15Z");
  assert.deepEqual(oldPool({ oldest: "2026-12-01T13:36:56Z", n: 0 }), { oldest: "2026-12-01T13:36:56.000Z", inWindow: 0, opensAt: "2026-12-31T13:36:56.000Z" });
  assert.equal(emptyPoolWhy("Kalshi", oldPool({ oldest: "2026-12-01T13:36:56Z", n: 0 }), now), "Kalshi: none 30 days old yet (the oldest was written 2026-12-01 13:36Z; the sample opens 2026-12-31 13:36Z)");
  assert.equal(emptyPoolWhy("Kalshi", oldPool({ oldest: "2026-10-01T00:00:00Z", n: 12 }), now), null);
  assert.equal(emptyPoolWhy("Polymarket", oldPool(undefined), now), "Polymarket: no settled result stored");
  assert.equal(emptyPoolWhy("Kalshi", oldPool({ oldest: "2026-01-01T00:00:00Z", n: 0 }), now), "Kalshi: none written 30 to 200 days ago");
  assert.equal(emptyPoolWhy("Kalshi", undefined, now), null);
});

test("the gaps page says how often the check runs from the week's own checks, and that one miss ends a spell at that cadence", async () => {
  const { checkEveryMinutes, checkEveryWords, oneMissEnds } = await import("./check-cadence.ts");
  // 305 checks in the 7 days to 2026-12-25 17:02Z (db-audit): one every 33 minutes, said to the nearest 5.
  assert.equal(checkEveryMinutes(305), 35);
  assert.equal(checkEveryWords(305), "about one every 35 minutes");
  assert.equal(oneMissEnds(305), true);
  // A quarter-hour cadence (672 a week): one miss leaves a spell open, as the 50-minute span was set for.
  assert.equal(checkEveryWords(672), "about one every 15 minutes");
  assert.equal(oneMissEnds(672), false);
  assert.equal(checkEveryWords(168), "about one an hour");
  assert.equal(checkEveryWords(3), "about every half hour");
  assert.equal(oneMissEnds(null), false);
  for (const f of ["src/components/bet-gaps.tsx", "src/components/bet-wrong.tsx"]) {
    assert.doesNotMatch(src(f), /quarter of an hour|quarter-hourly/, f);
    assert.match(src(f), /checkEveryWords\((log|part\.log)\.checks\)/, f);
  }
  // e2e8: after its deploy the page says a gap closes once two checks in a row miss it (closeRuleWords).
  assert.match(src("src/components/bet-gaps.tsx"), /log\.ruleSince \|\| oneMissEnds\(log\.checks\) \? `; \$\{closeRuleWords\(log\.ruleSince, Date\.now\(\)\)\}` : ""/);
});

test("the collector's gap note also says how many listed pairs the live check read, and still reads as a plain step", async () => {
  const { noteState } = await import("../collector-budget.ts");
  const server = src("src/lib/bets.server.ts");
  assert.match(server, /const pairs = `, \$\{gaps\.liveChecked\} of \$\{gaps\.cross\.length\} listed pairs read live \(\$\{gaps\.gapped\} gapped in the store\)`;/);
  assert.match(server, /`gaps: \$\{gaps\.log\?\.rows\.length \?\? 0\} open\$\{books\}\$\{pairs\}`/);
  const note = "gaps: 4 open, Kalshi books 10 of 10, 12 of 60 listed pairs read live (56 gapped in the store)";
  assert.equal(noteState(note), "ok");
  assert.deepEqual(booksOfNote(note), { read: 10, wanted: 10 });
});
