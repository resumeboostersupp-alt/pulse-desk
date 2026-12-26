// e2e8 (data end to end, round 8 of 40, 2026-12-25; register 2026-12-25-e2e8-gap-spell-two-missed): a gap spell ends
// only after two missed checks. Pure rules on hand-made rows, then the store writes against an in-memory Postgres
// (PGLite) with every migration applied. No network.
//   node --experimental-strip-types --test src/lib/e2e8/e2e8.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bridgesOutage, closeCut, closeRuleWords, continuesByCut, continuesSpell, missedSince, RULE_ID, RULE_START_KEY, withTwoMissedRule } from "./spell-rule.ts";
import { freshGaps, KEEP_MS, parseSeen } from "./alert-seen.ts";
import { GAP_RULES, ruleOf } from "../audit23/gap-eras.ts";
import { spellTable, type GapCheck, type KeyedSpell } from "../e2e7/spells.ts";

const src = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");
const MIN = 60_000;

test("the rule in checks: one missed check continues a spell, two end it; a check that wrote no row is not a miss", () => {
  const t = Date.parse("2026-12-26T12:00:00Z");
  // Checks every 30 minutes; the gap last seen at the 11:00 check.
  const checks = [t - 90 * MIN, t - 60 * MIN, t - 30 * MIN];
  assert.equal(missedSince(t - 60 * MIN, checks), 1);
  assert.equal(continuesSpell(t - 60 * MIN, checks), true);
  assert.equal(continuesSpell(t - 90 * MIN, checks), false);
  // The check the sighting was written in is not a miss (the check row lands a moment after the sightings).
  assert.equal(missedSince(t - 30 * MIN, [t - 30 * MIN + 500]), 0);
  // An outage: no check for five hours. Under the old 50-minute rule this restarted; now nothing was missed.
  assert.equal(continuesSpell(t - 300 * MIN, [t - 300 * MIN]), true);
  // The SQL's cut gives the same answer as counting, over a grid of last sightings and check sets.
  for (let n = 0; n <= 5; n++) {
    const cs = Array.from({ length: n }, (_, i) => t - (i + 1) * 30 * MIN);
    for (let back = 0; back <= 200; back += 5) {
      const last = t - back * MIN;
      assert.equal(continuesByCut(last, closeCut(cs)), continuesSpell(last, cs), `n=${n} back=${back}`);
    }
  }
});

test("the per-rule reading gets the two-missed rule from its first deployed check, with no transition window", () => {
  const start = "2026-12-26T00:09:12Z";
  assert.deepEqual(withTwoMissedRule(GAP_RULES, {}), [...GAP_RULES]);
  const rules = withTwoMissedRule(GAP_RULES, { gaps: start, related: null });
  assert.equal(rules.length, GAP_RULES.length + 1);
  const s = { source: "gaps", kind: "cross", firstSeen: Date.parse(start) + MIN, lastSeen: Date.parse(start) + 31 * MIN, checks: 2, bestProfit: 1 };
  assert.equal(ruleOf(s, rules).rule, RULE_ID);
  assert.equal(ruleOf({ ...s, kind: "ladder" }, rules).rule, RULE_ID);
  // Before the start, the older rule; a spell open across the start spans it.
  const before = { ...s, firstSeen: Date.parse(start) - 30 * MIN };
  assert.equal(ruleOf(before, rules).rule, "2026-12-25-audit22-gap-record-at-100");
  assert.equal(ruleOf(before, rules).spans, true);
  // The related source is untouched until its own first check.
  assert.equal(ruleOf({ ...s, source: "related", kind: "deadline" }, rules).rule, "2026-12-24-audit20-gap-sightings-at-size");
  // Older rules keep their 3-hour transition.
  assert.equal(ruleOf({ ...s, firstSeen: Date.parse("2026-12-25T11:00:00Z"), lastSeen: Date.parse("2026-12-25T11:30:00Z") }, rules).rule, "in transition");
});

test("e2e7's spells table shows the new rule as its own row, with no restarts and the outages it bridged", () => {
  const start = Date.parse("2026-12-26T00:09:00Z");
  const at = (k: number) => start + k * 30 * MIN;
  // Twelve checks 30 minutes apart, then none for three hours (an outage), then two more.
  const checks: GapCheck[] = [...Array.from({ length: 12 }, (_, k) => ({ at: at(k), found: 30 })), { at: at(18), found: 30 }, { at: at(19), found: 30 }];
  const spells: KeyedSpell[] = [
    // Seen at checks 0 to 11 (one check, 5, missed it: one spell under the rule).
    { key: "cross|a|b", source: "gaps", kind: "cross", firstSeen: at(0), lastSeen: at(11), checks: 11, bestProfit: 2 },
    // Seen at 10 and 11, then across the outage at 18: bridged.
    { key: "cross|c|d", source: "gaps", kind: "cross", firstSeen: at(10), lastSeen: at(18), checks: 3, bestProfit: 1 },
    // Seen at 2, missed at 3 and 4, seen again at 5: two spells.
    { key: "cross|e|f", source: "gaps", kind: "cross", firstSeen: at(2), lastSeen: at(2), checks: 1, bestProfit: 0.2 },
    { key: "cross|e|f", source: "gaps", kind: "cross", firstSeen: at(5), lastSeen: at(6), checks: 2, bestProfit: 0.3 },
  ];
  const t = spellTable(spells, checks, withTwoMissedRule(GAP_RULES, { gaps: new Date(start).toISOString() }));
  const row = t.rows.find((r) => r.rule === RULE_ID && r.kind === "cross");
  assert.ok(row, JSON.stringify(t.rows.map((r) => r.rule)));
  assert.equal(row.spells, 4);
  assert.equal(row.ends["restarted-missed"], 0);
  assert.equal(row.ends["restarted-skipped"], 0);
  assert.equal(row.joined.spells, row.spells);
  assert.equal(row.bridgedOutage, 1);
  assert.equal(bridgesOutage(at(0), at(11), checks.map((c) => c.at)), false);
  // Without the start in kv, the same spells sit with the older rule as before.
  assert.ok(!spellTable(spells, checks).rows.some((r) => r.rule === RULE_ID));
});

test("browser alerts: a gap one look misses is remembered, so it does not alert again; a new spell does", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const row = (key: string, first: string) => ({ key, first, profit: 3, kind: "cross", beats: true });
  // The old stored shape (key -> first) still reads.
  let seen = parseSeen(JSON.stringify({ "cross|a|b": "2026-12-26T10:00:00Z" }), now);
  assert.deepEqual(seen, { "cross|a|b": { first: "2026-12-26T10:00:00Z", at: now } });
  // Look 1: the gap is open, already seen: no alert.
  let r = freshGaps(seen, [row("cross|a|b", "2026-12-26T10:00:00Z")], 1, now);
  assert.equal(r.fresh.length, 0);
  // Look 2: one check missed it; it is not open. Main's page dropped it from the list here.
  r = freshGaps(r.next, [], 1, now + 30 * MIN);
  assert.ok(r.next["cross|a|b"]);
  // Look 3: seen again in the same spell: no second alert.
  r = freshGaps(r.next, [row("cross|a|b", "2026-12-26T10:00:00Z")], 1, now + 60 * MIN);
  assert.equal(r.fresh.length, 0);
  // A new spell (a new first sighting) alerts once; a gap under the chosen dollars does not.
  r = freshGaps(r.next, [row("cross|a|b", "2026-12-26T14:00:00Z"), { ...row("cross|c|d", "2026-12-26T14:00:00Z"), profit: 0.5 }], 1, now + 90 * MIN);
  assert.deepEqual(r.fresh.map((x) => x.key), ["cross|a|b"]);
  // Remembered for a day after it was last open, then let go.
  r = freshGaps(r.next, [], 1, now + 90 * MIN + KEEP_MS + 1);
  assert.deepEqual(r.next, {});
  assert.deepEqual(parseSeen("not json", now), {});
  // The page uses the helper.
  assert.match(src("src/components/bet-gaps.tsx"), /const \{ fresh, next \} = freshGaps\(parseSeen\(raw, now\), log\.rows, alert\.min, now\);/);
});

test("the gaps page's close words: two checks in a row, and the week's mix until a week after the start", () => {
  const start = "2026-12-26T00:09:12Z";
  const t = Date.parse(start);
  assert.equal(closeRuleWords(null, t), "a gap one check misses is counted as closed and starts again");
  assert.equal(closeRuleWords(start, t + 3600_000), "a gap is counted as closed once two checks in a row miss it (before 2026-12-26 00:09 UTC, one missed check closed it)");
  assert.equal(closeRuleWords(start, t + 8 * 24 * 3600_000), "a gap is counted as closed once two checks in a row miss it");
  for (const w of [closeRuleWords(null, t), closeRuleWords(start, t), closeRuleWords("nonsense", t)]) assert.doesNotMatch(w, /undefined|NaN|Infinity/);
});

/** A cross gap as recordGaps reads it (the audit22 record figures). */
const cross = (k: string, p: string, profit = 1) => ({ differs: false, ids: { kalshi: k, polymarket: p }, outcome: "Yes", question: `Q ${k}`, kalshi: { url: `https://kalshi.com/markets/${k}` }, live: { record: { pairs: 10, outlay: 50, profit, cash: 0 } } });
const gapsOf = (list: unknown[]) => ({ cross: list, ladders: [], fields: [] }) as never;

async function db() {
  const { aliasImports, migratedDb } = await import("../test-pglite.ts");
  aliasImports();
  return migratedDb();
}

test("recordGaps: a gap missed by one check keeps its spell, by two starts a new one, and an outage with no check rows keeps it", async () => {
  const sql = await db();
  const { recordGaps, gapLog } = await import("../bets.server.ts");
  // Checks 91, 61 and 31 minutes ago. A seen at the last (31), B at 61 (one missed), C at 91 (two missed).
  for (const m of [91, 61, 31]) await sql.query(`insert into gap_checks (at, found, beat_cash) values (now() - make_interval(mins => $1), 1, 1)`, [m]);
  const put = (key: string, first: number, last: number, checks: number) =>
    sql.query(`insert into gap_log (key, kind, label, url, profit, outlay, best_profit, beats_cash, first_seen, last_seen, checks, spells) values ($1, 'cross', 'x', '', 1, 50, 5, true, now() - make_interval(mins => $2), now() - make_interval(mins => $3), $4, 1)`, [key, first, last, checks]);
  await put("cross|A|a", 91, 31, 3);
  await put("cross|B|b", 121, 61, 3);
  await put("cross|C|c", 151, 91, 3);
  // The record already holds each present spell (as keepGapSpells wrote it at the earlier checks).
  await sql.query(`insert into arb_sightings (key, kind, source, label, url, first_seen, last_seen, checks, best_profit, outlay) select key, kind, 'gaps', label, url, first_seen, last_seen, checks, best_profit, outlay from gap_log`);
  await recordGaps(sql, gapsOf([cross("A", "a"), cross("B", "b"), cross("C", "c")]));
  const rows = (await sql.query(`select key, checks, spells, best_profit, extract(epoch from (now() - first_seen)) / 60 as age from gap_log order by key`)) as Array<{ key: string; checks: number; spells: number; best_profit: number; age: number }>;
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by["cross|A|a"].checks, 4);
  assert.equal(Math.round(Number(by["cross|A|a"].age)), 91);
  // One missed check (the 31-minute one): the spell runs on. Main's 50-minute rule restarted it (61 > 50).
  assert.equal(by["cross|B|b"].checks, 4, "one missed check keeps the spell");
  assert.equal(by["cross|B|b"].spells, 1);
  assert.equal(Math.round(Number(by["cross|B|b"].age)), 121);
  // Two missed checks (61 and 31): a new spell.
  assert.equal(by["cross|C|c"].checks, 1);
  assert.equal(by["cross|C|c"].spells, 2);
  assert.equal(Number(by["cross|C|c"].best_profit), 1);
  // The record keeps one spell row for B (extended), two for C.
  const kept = (await sql.query(`select key, count(*)::int as n from arb_sightings where source = 'gaps' group by key order by key`)) as Array<{ key: string; n: number }>;
  assert.deepEqual(kept.map((r) => [r.key, r.n]), [["cross|A|a", 1], ["cross|B|b", 1], ["cross|C|c", 2]]);
  // The rule's start is kept once, and the per-rule reading picks it up.
  const [k] = (await sql.query(`select value from kv where key = $1`, [RULE_START_KEY("gaps")])) as Array<{ value: { at: string } }>;
  assert.match(String(k?.value?.at), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  const log = await gapLog(sql);
  assert.equal(log.ruleSince, k.value.at);
  const { readGapRules } = await import("../audit23/gap-eras.server.ts");
  const eras = await readGapRules(sql);
  assert.ok(eras.rules.some((r) => r.id === RULE_ID && r.source === "gaps"));
  assert.ok(eras.table.byRule.some((r) => r.rule === RULE_ID && r.kind === "cross" && r.spells === 1), JSON.stringify(eras.table.byRule));
});

test("recordGaps: five hours with no check row is not a miss (the spell runs on), and gapLog closes only after two missed checks", async () => {
  const sql = await db();
  const { recordGaps, gapLog } = await import("../bets.server.ts");
  await sql.query(`insert into gap_checks (at, found, beat_cash) values (now() - interval '300 minutes', 2, 2)`);
  await sql.query(`insert into gap_log (key, kind, label, url, profit, outlay, best_profit, beats_cash, first_seen, last_seen, checks, spells) values ('cross|D|d', 'cross', 'x', '', 1, 50, 1, true, now() - interval '330 minutes', now() - interval '300 minutes', 2, 1), ('cross|E|e', 'cross', 'x', '', 1, 50, 1, true, now() - interval '330 minutes', now() - interval '300 minutes', 2, 1)`);
  await recordGaps(sql, gapsOf([cross("D", "d")]));
  const [d] = (await sql.query(`select checks, spells from gap_log where key = 'cross|D|d'`)) as Array<{ checks: number; spells: number }>;
  assert.deepEqual([d.checks, d.spells], [3, 1]);
  // E was missed by this one check only: not closed yet.
  let log = await gapLog(sql);
  assert.equal(log.closed, 0);
  assert.ok(!log.open["cross|E|e"]);
  // One more check without E (written by hand 6 minutes on): now E has missed two and is closed.
  await sql.query(`insert into gap_checks (at, found, beat_cash) values (now() + interval '6 minutes', 0, 0)`);
  log = await gapLog(sql);
  assert.equal(log.closed, 1);
  assert.equal(Math.round(log.closedMedianMinutes ?? -1), 30);
});

test("the related check: one missed related check keeps the spell, two start a new one", async () => {
  const sql = await db();
  const { logRelated } = await import("../bets-strategy.server.ts");
  for (const m of [61, 31]) await sql.query(`insert into arb_checks (at, source, found) values (now() - make_interval(mins => $1), 'related', 1)`, [m]);
  await sql.query(`insert into arb_sightings (key, kind, source, label, url, first_seen, last_seen, checks, best_profit, outlay) values ('related|field-yes|polymarket|9', 'field-yes', 'related', 'F', '', now() - interval '61 minutes', now() - interval '61 minutes', 1, 0.2, 10),
    ('related|field-yes|polymarket|8', 'field-yes', 'related', 'G', '', now() - interval '200 minutes', now() - interval '200 minutes', 1, 0.2, 10)`);
  await sql.query(`insert into arb_checks (at, source, found) values (now() - interval '200 minutes', 'related', 1)`);
  const row = (key: string) => ({ key, kind: "field-yes", title: "F", url: "", outlay: 10, profit: 0.3 }) as never;
  await logRelated(sql, [row("field-yes|polymarket|9"), row("field-yes|polymarket|8")]);
  const rows = (await sql.query(`select key, checks from arb_sightings where source = 'related' order by key, first_seen`)) as Array<{ key: string; checks: number }>;
  // 9: last seen at the 61-minute check, missed the 31-minute one: extended (main started a new spell after 50 minutes).
  // 8: last seen 200 minutes ago, missed two checks: a new spell beside the old one.
  assert.deepEqual(rows.map((r) => [r.key, r.checks]), [["related|field-yes|polymarket|8", 1], ["related|field-yes|polymarket|8", 1], ["related|field-yes|polymarket|9", 2]]);
  const [k] = (await sql.query(`select value from kv where key = $1`, [RULE_START_KEY("related")])) as Array<{ value: { at: string } }>;
  assert.ok(k?.value?.at);
});
