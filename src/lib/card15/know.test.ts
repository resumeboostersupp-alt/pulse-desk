// card15: the days are the register's, the shares are the stored sums', the words are easy, and nothing is drawn while the switch is off.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { KNOW, KNOW_FOOT, knowOf, KNOW_TITLE, knowWords } from "./know.ts";
import { hardWords } from "../kpm157/words.ts";
import { standingOf } from "../algo30/standing.ts";

tsxImports();
const { knowOn, knowStatus } = await import("./know.server.ts");
const { StandingCard } = await import("../../components/standing.tsx");
const read = (p: string) => JSON.parse(readFileSync(new URL(`../../../research/${p}`, import.meta.url), "utf8"));
const formula = read("card15/formula.json"), sim = read("card15/sim.json"), assume = read("card15/assume.json");
const ENTRY = { hockey: "2026-12-31-kpm159-practice-cards-forward", coins: "2026-12-31-card1-coin-cards-forward", weather: "2026-12-31-card13-weather-cards-forward", nba: "2026-12-31-card7-nba-cards-forward", lines: "2026-12-31-card2-line-cards-forward" } as const;

test("each day is the register's own, and each share is the lower of the two sums, rounded down", () => {
  const entries = read("register.json").entries as Array<{ id: string; judgeOn?: string }>;
  for (const k of KNOW) {
    const e = entries.find((x) => x.id === ENTRY[k.id])!;
    assert.ok(e.judgeOn!.startsWith(k.on), k.id);
    assert.equal(assume.parts.find((p: { id: string }) => p.id === k.id).judge, k.on);
    assert.equal(k.in100, Math.floor(Math.min(100 * formula[k.id].mid.onTheDay["4"], sim.kinds[k.id]["4"].onTheDay) + 1e-9), k.id);
  }
});

test("the two ways agree: within 6 in 100 on the registered day, and a test of nothing passes in under 2 of 100", () => {
  for (const p of assume.parts as Array<{ id: string; lastDay: string | null }>) for (const g of ["0", "2", "4", "6"]) {
    if (!p.lastDay) continue;
    const a = 100 * formula[p.id].mid.onTheDay[g], b = sim.kinds[p.id][g].onTheDay;
    assert.ok(Math.abs(a - b) <= 6, `${p.id} ${g}: ${a} ${b}`);
    if (g === "0") assert.ok(a < 2 && b < 2, p.id);
  }
});

test("easy words, one day each, no promise", () => {
  for (const k of KNOW) {
    const t = knowWords(k);
    assert.deepEqual(hardWords(t), [], t);
    assert.equal(t.match(/\b20\d\d\b/g)?.length, 1);
    assert.doesNotMatch(t, /we will know|will win/i);
  }
  assert.deepEqual([...hardWords(KNOW_FOOT), ...hardWords(KNOW_TITLE)], []);
  assert.deepEqual(["nhl-winner-live", "coin-day", "nba-total", "line-winner", "wx-high"].map((k) => knowOf(k).id), ["hockey", "coins", "nba", "lines", "weather"]);
});

test("off until switched on: the store says no, and the Tests page says nothing of it", async () => {
  const sql = (value: unknown) => ({ query: async () => (value === undefined ? [] : [{ value }]) }) as unknown as Parameters<typeof knowOn>[0];
  assert.equal(await knowOn(sql(undefined)), false);
  assert.equal(await knowOn(sql({ on: true, since: "2026-12-31T00:00:00Z" })), true);
  assert.equal((await knowStatus(sql(undefined))).says.length, 5);
  const view = standingOf([], [], "2026-12-31"), draw = (v: unknown) => wordsOf(renderToStaticMarkup(h(StandingCard as unknown as ComponentType<Record<string, unknown>>, { view: v, year: "2026" })));
  assert.ok(!draw(view).includes(KNOW_TITLE));
  assert.ok(draw({ ...view, know: true }).includes(KNOW_TITLE));
});
