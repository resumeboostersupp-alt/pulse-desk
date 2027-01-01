import assert from "node:assert/strict";
import { test } from "node:test";
import { setSwitch } from "../history/switches.ts";
import { writePacks } from "../screener-every.server.ts";
import { migratedDb } from "../test-pglite.ts";
import { sent4Count } from "./count-results.ts";
import { CREDIT, fearReading, fundingReading, lineOf, MARKETS, MOVE_SAID, NO_SIGNAL, NOT_HELD, positionReading, RULE_SAID, shareSaid, TITLE, type Market } from "./lines.ts";
import { buildLines, pageLines } from "./lines.server.ts";
import type { DayValue } from "./rule.ts";

const NOW = Date.parse("2026-12-31T17:00:00Z"); // noon in New York, a Thursday
const day = (back: number) => new Date(NOW - back * 86_400_000).toISOString().slice(0, 10);
const market = (id: string): Market => { const m = MARKETS.find((x) => x.id === id); assert.ok(m); return m; };
const daily = (n: number, f: (back: number) => number, from = 0): DayValue[] => Array.from({ length: n }, (_, i): DayValue => [day(from + n - 1 - i), f(from + n - 1 - i)]);

test("sent4: fear leaves the running day out, and needs a year of days", () => {
  const xs = daily(400, (b) => (b === 0 ? 99 : b === 1 ? 50 : 10 + (b % 7)));
  const r = fearReading(xs, NOW);
  assert.deepEqual([r?.date, r?.place], [day(1), 1]);
  assert.equal(fearReading(xs, Date.parse("2026-12-31T21:31:00Z"))?.date, day(0), "after 16:30 New York the day counts");
  assert.equal(fearReading(xs.slice(-200), NOW)?.place, null);
});

test("sent4: a line says how unusual, how old and the move before; old or short readings give none", () => {
  const closes: DayValue[] = [[day(30), 100], [day(2), 110], [day(1), 900]];
  const l = lineOf(market("oil"), positionReading({ date: day(2), net: 5, place: 0.94, weeks: 157 }), closes, NOW);
  assert.equal(l.said, "Big funds are more hopeful than usual about oil.");
  assert.match(l.how, /higher than in 94 of 100 weeks.*more bets on a rise than on a fall/);
  assert.match(l.before, /^Oil rose 10\.0% in the four weeks before\./, "the price after the reading is not used");
  assert.equal(l.age, "Counted December 29, 2 days ago");
  const old = lineOf(market("oil"), positionReading({ date: day(15), net: 5, place: 0.94, weeks: 157 }), closes, NOW);
  assert.equal(old.step, null);
  assert.match(old.said, /too old/);
  assert.match(lineOf(market("oil"), positionReading({ date: day(2), net: 5, place: 0.94, weeks: 104 }), closes, NOW).said, /enough past/);
  assert.match(lineOf(market("oil"), null, closes, NOW).said, /nothing is stored/);
  const yen = lineOf(market("yen"), positionReading({ date: day(2), net: -5, place: 0.05, weeks: 157 }), [[day(30), 150], [day(2), 165]], NOW);
  assert.match(yen.said, /less hopeful/);
  assert.match(yen.before, /^The yen fell 9\.1%/, "more yen to the dollar is a weaker yen");
});

test("sent4: every market is one line, its share comes from the count, and no word asks for a trade", () => {
  assert.equal(new Set(MARKETS.map((m) => m.id)).size, MARKETS.length);
  for (const m of MARKETS) {
    assert.ok(Boolean(m.fund) !== Boolean(m.series), m.id);
    assert.equal(Boolean(m.count), sent4Count.rows.some((r) => r.market === m.count), m.id);
    for (const place of [0.03, 0.5, 0.97]) {
      const l = lineOf(m, { date: day(1), place, net: 1 }, [], NOW);
      assert.doesNotMatch(`${l.said} ${l.how} ${l.before}`, /\bbuy|\bsell|should|signal|—/i);
    }
  }
  assert.match(shareSaid(market("corn")), /mostly/);
  assert.match(shareSaid(market("oil")), /partly/);
  assert.match(shareSaid(market("bonds")), /only a little/);
  assert.match(shareSaid(market("bitcoin-funds")), /not yet counted/); // under 150 weeks to the end of 2022
  assert.equal(Object.values(sent4Count.forward).some((f) => f.open), false);
});

test("sent4: the page has nothing while the switch is off, and reads only the store when on", async () => {
  const sql = await migratedDb();
  const put = (key: string, data: unknown) => sql`insert into kv (key, value, at) values (${key}, ${JSON.stringify({ at: NOW, data })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  await put("feed:commod-cftc", [{ code: "067651", date: day(2), mmNet: 5, mmPercentile: 0.94, weeks: 157 }]);
  await put("feed:macro-cftc-tff", [{ code: "13874A", date: day(2), levNet: -5, levPercentile: 0.5, weeks: 157 }]);
  await put("feed:sentiment-vix", { "^VIX": daily(400, (b) => (b === 1 ? 50 : 10 + (b % 7))) });
  const pack = (jump: boolean) => ({ d: daily(60, () => 0).map((x) => x[0]), c: daily(60, (b) => (jump && b < 10 ? 400 : 100 - b)).map((x) => x[1]), v: Array.from({ length: 60 }, () => null) });
  await writePacks(sql, [{ symbol: "USO", pack: pack(false), longRead: null, reseed: false }, { symbol: "SPY", pack: pack(true), longRead: null, reseed: false }]);
  assert.equal(await pageLines(sql, NOW), null);
  const got = await buildLines(sql, NOW), of = (id: string) => got.lines.find((l) => l.id === id);
  assert.equal(got.lines.length, MARKETS.length);
  assert.equal(of("oil")?.step, "more");
  assert.ok(Math.abs((of("oil")?.move ?? 0) - (98 / 70 - 1)) < 1e-9);
  assert.equal(of("stocks")?.step, "more");
  assert.equal(of("stocks")?.move, null, "a jump like a share split gives no move");
  assert.equal(of("gold")?.step, null);
  assert.equal(of("bitcoin")?.step, null);
  assert.deepEqual(got.noPrice, ["stocks", "stocks-funds"]);
  await setSwitch(sql, "fear-lines", true);
  assert.equal((await pageLines(sql, NOW))?.length, MARKETS.length);
  await setSwitch(sql, "fear-lines", false);
  assert.equal(await pageLines(sql, NOW), null, "off again is off at once");
});

test("sent4: seven days of coin payments against the year before", () => {
  const r = fundingReading(daily(400, (b) => (b < 7 ? 3 : 1 + (b % 5) / 10), 1));
  assert.deepEqual([r?.date, r?.place], [day(1), 1]);
  assert.equal(fundingReading(daily(150, () => 1, 1))?.place, null);
});

if (process.env.SENT4_PRINT) {
  // Made-up readings, for the two readers of the wording.
  const p = [0.97, 0.5, 0.06, 0.55, 0.62, 0.04, 0.3, 0.92, 0.7, 0.4, 0.95, 0.2, 0.45, 0.5, null, 0.08, 0.6, 0.35, 0.5];
  const ls = MARKETS.map((m, i) => lineOf(m, { date: day(m.kind === "positions" ? 2 : 1), place: p[i] ?? null, net: i % 2 ? 1 : -1 }, daily(60, (b) => 100 + b * ((i % 3) - 1) * 0.2), NOW));
  const say = (l: (typeof ls)[number]) => `* ${l.said} [${l.age}]\n    ${l.how}\n    ${l.before}`;
  const odd = ls.filter((l) => l.step === "more" || l.step === "less"), same = ls.filter((l) => l.step === "usual");
  console.log([TITLE, NO_SIGNAL, RULE_SAID, "", `Not as usual (${odd.length} of ${odd.length + same.length})`, ...odd.map(say), "", `About as usual (${same.length})`, ...same.map(say), "", "What we cannot say, and where this comes from", ...ls.filter((l) => !l.step).map((l) => l.said), NOT_HELD, MOVE_SAID, CREDIT].join("\n"));
}
