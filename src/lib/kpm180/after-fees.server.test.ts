// kpm180: the after-fee tests in the fold of card42, against an in-memory Postgres. The counts are those of the judges, no statement
// names an ending, turning every ending round changes nothing, and with the switch off nothing is asked. All rows are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asRuled, BUY_WORDS, nextAnswers } from "../algo30/next-answers.ts";
import { at, DAY, freshStore, H, iso, joinsSettlement, spied, store, withoutCounts, type Row } from "../algo11/made-up.ts";
import { algo11Looks } from "../algo11/looks.server.ts";
import type { Sql } from "../db.ts";
import { refreshWhen, setWhen, whenForPage, whenStatus } from "../card42/count.server.ts";
import { hardWords } from "../kpm157/words.ts";
import { FEE_TESTS, FEES_ABOUT, feeLine, type FeeId } from "./after-fees.ts";
import { feeCounts } from "./after-fees.server.ts";

const NOW = at("2027-02-10", 15);
async function seeded(): Promise<Sql> {
  const sql = await freshStore(), out: Row[] = [];
  const add = (kind: string, group: string, n: number, days: number, more: Record<string, unknown> = {}) => {
    for (let i = 0; i < n; i++) {
      const due = at("2027-01-10", 6) + (i % days) * DAY, subject = `KX${group}${kind}-${i}${more.feesSide === null ? "X" : ""}`;
      // Two rows a question: it is one bet.
      for (const h of [20, 10]) out.push({ kind, subject, slot: `s${h}`, made_at: iso(due - h * H), due_at: iso(due), quoted: 0.4, hit: i % 2 === 0, detail: { group, ours: 0.6, bid: 0.38, ask: 0.4, feesV: "own-fees-v1", oursV: "x", feesSide: "yes", feesCost: 0.42, ...more } });
    }
  };
  add("crowd", "Weather", 12, 4); add("wx-more", "Weather", 3, 4); add("crowd", "Props", 7, 2); add("crowd", "Weather", 5, 5, { feesSide: null });
  await store(sql, out);
  const day = (i: number) => iso(at("2027-01-12", 18) + i * DAY);
  for (let i = 0; i < 9; i++) await sql.query(`insert into coin_chances (venue, id, at, version, coin, source, settles_at, closes_at, early, price, price_at, p, low, high, bid, ask, quote_at, side, cost) values ('kalshi', $1, $2, $3, 'BTC', 'cf', $2, $2, $4, 1, $2, 0.6, 0.5, 0.7, 0.4, 0.42, $2, $5, 0.43)`, [`C${i}`, day(i % 3), i === 7 ? "older" : "coins-own-v1", i === 6, i === 5 ? null : "yes"]);
  for (let i = 0; i < 6; i++) await sql.query(`insert into game_line_marks (venue, id, at, version, source, sport, books, said, starts_at, early, p, low, high, bid, ask, quote_at, side, cost) values ('kalshi', $1, $2, 'game-lines-v1', 'x', 'nba', 3, $2, $2, false, 0.6, 0.5, 0.7, 0.4, 0.42, $2, $3, 0.43)`, [`L${i}`, day(i), i < 4 ? "no" : null]);
  for (let i = 0; i < 8; i++) for (const m of [0, 1]) await sql.query(`insert into score_chances (venue, id, at, version, league, game, starts_at, early, phase, kind, side, line, played, home, away, p, buy_side, cost, fee) values ('kalshi', $1, $2::timestamptz + $3::int * interval '1 minute', 'v', $4, $5, $2, false, $6, 'winner', 'home', 0, 0.5, 1, 0, 0.6, $7, 0.4, 0.02)`, [`H${i}`, day(i % 4), m, i === 7 ? "NFL" : "NHL", `NHL|${i === 6 ? "2027-04-21" : day(i % 4).slice(0, 10)}|G${i}`, i < 3 ? "before" : "during", i === 5 ? null : "yes"]);
  return sql;
}
const nums = (c: Partial<Record<FeeId, { cases: number; days: number }>>) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, [v.cases, v.days]]));

test("the counts are the judges' own, and no ending is asked for or can change them", async () => {
  const sql = await seeded(), { spy, asked } = spied(sql), counts = await feeCounts(spy);
  assert.deepEqual(nums(counts), { "fees-weather": [15, 4], "fees-props": [7, 2], "fees-coins": [6, 3], "fees-hockey-before": [3, 3], "fees-hockey-during": [2, 2], "fees-lines": [4, 4] });
  for (const q of asked) {
    assert.equal(joinsSettlement(withoutCounts(q)), false, q);
    assert.doesNotMatch(q, /\bhit\b|graded_at|bet_results|final_home|final_away|outcome/, q);
  }
  const judged = (await algo11Looks(sql, NOW, { dry: true })).entries, units = (id: string, part?: string) => judged.find((e) => e.registerId === id && (!part || e.part === part))?.counts.units;
  for (const t of FEE_TESTS) if (!t.id.startsWith("fees-hockey")) assert.equal(units(t.entry), counts[t.id]!.cases, t.id);
  await sql`update estimates set hit = not hit`;
  await sql`update score_chances set final_home = 9, final_away = 0`;
  assert.deepEqual(await feeCounts(sql), counts);
});

test("off: nothing is asked; on: the fold names every after-fee test by day, and a page load reads one kept value", async () => {
  const sql = await seeded(), { spy, asked } = spied(sql);
  assert.deepEqual([await refreshWhen(spy, NOW), await whenForPage(spy, NOW)], [{ on: false, counted: false }, null]);
  assert.ok(asked.every((q) => !/estimates|coin_chances|game_line_marks|score_chances/.test(q)));
  await setWhen(sql, true, NOW);
  const others = (await whenForPage(sql, NOW + H))!.others, line = (id: FeeId) => others.find((l) => l.id === id)!;
  assert.deepEqual(others.filter((l) => l.id.startsWith("fees-")).map((l) => l.id), ["fees-props", "fees-weather", "fees-coins", "fees-hockey-before", "fees-hockey-during", "fees-lines"]);
  assert.equal(line("fees-weather").day, "March 31, 2027");
  assert.match(line("fees-weather").text, /15 so far\. It needs 1,500 bets that have ended, on 60 or more days\. This day can show that such bets win money\. It cannot show that they lose money\./);
  assert.match(line("fees-hockey-before").text, /We do not look again after it\./);
  const status = await whenStatus(sql, NOW);
  assert.deepEqual(status.afterFees.map((r) => r.soFar), [15, 7, 6, 3, 2, 4]);
  // A value kept before this round holds no such counts: the days are still said.
  await sql.query("update kv set value = value - 'fees' where key = 'card42-when-counts'");
  assert.match((await whenForPage(sql, NOW + H))!.others.find((l) => l.id === "fees-weather")!.text, /We have no fresh count right now\./);
});

test("easy words, at every stage of a test, and none that says how it is going", () => {
  const all: string[] = [BUY_WORDS, FEES_ABOUT];
  for (const t of FEE_TESTS) for (const day of ["2026-12-31", "2027-03-31", "2027-04-01", "2027-12-31", "2028-03-01"]) for (const n of [null, 0, 40, 5000]) all.push(feeLine(t, n == null ? null : { [t.id]: { cases: n, days: 9 } }, day, {}).text);
  for (const t of new Set(all)) {
    assert.deepEqual(hardWords(t), [], t);
    assert.doesNotMatch(t, /%|percent|going well|looks good|promising|ahead|behind|winning|losing|so far won/i, t);
  }
});

test("what a pass leads to: the words follow the owner's yes of 28 December, for the three groups that open by themselves only", () => {
  const entries = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Parameters<typeof nextAnswers>[0];
  const before = nextAnswers(entries, () => true, "2027-01-05"), after = asRuled(before), ids = ["2026-12-28-bp13-weather-after-fees-forward", "2026-12-28-bp13-props-after-fees-forward", "2026-12-30-kpm158-coins-own-chance-forward"];
  for (const [i, a] of after.entries()) assert.deepEqual(a, a.ids.some((id) => ids.includes(id)) ? { ...before[i], yes: BUY_WORDS } : before[i]);
  assert.ok(entries.some((e) => (e as { id: string }).id === "2026-12-30-kpm158-coins-own-chance-buy-shown"));
});
