// sent8: one short reading a market. Made-up readings only; every day is counted from NOW, never from the clock.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setSwitch } from "../history/switches.ts";
import { lineOf, MARKETS, type Line, type Market } from "../sent4/lines.ts";
import type { DayValue } from "../sent4/rule.ts";
import { MORE_MARKETS } from "../sent5/words.ts";
import { managersLine, type ManagersLine } from "../sent7/lines.ts";
import { migratedDb } from "../test-pglite.ts";
import { forTab, INTRO, noneSaid, NOT_IN, oneAt, oneLine, oneLines, ONE_MARKETS, restOf, TITLE, usualSaid, type OneLine } from "./one.ts";
import { dryOne, pageOne } from "./one.server.ts";

const NOW = Date.parse("2026-12-31T17:00:00Z"), DAY = 86_400_000;
const day = (back: number) => new Date(NOW - back * DAY).toISOString().slice(0, 10);
const ALL: readonly Market[] = [...MARKETS, ...MORE_MARKETS];
const HI = 0.95, LO = 0.05, MID = 0.5;
/** A line as the site makes it: its place, its day, and a price 10% up over the four weeks before, tenfold the day after. */
function line(id: string, place: number | null, back: number): Line {
  const m = ALL.find((x) => x.id === id);
  assert.ok(m, id);
  const closes: DayValue[] = [[day(back + 28), 100], [day(back), 110], [day(back - 1), 1100]];
  return lineOf(m, { date: m.kind === "survey" ? "2026-11-30" : day(back), place, net: 1, ...(["survey", "flows", "swing"].includes(m.kind) ? { value: 40 } : {}) }, closes, NOW);
}
const managers = (industry: number, services: number): ManagersLine[] => [managersLine("industry", { date: "2026-11-30", place: industry, net: null }, [], NOW), managersLine("services", { date: "2026-11-30", place: services, net: null }, [], NOW)];
const one = (id: string, lines: Line[], m: ManagersLine[] = []): OneLine => { const k = ONE_MARKETS.find((x) => x.id === id); assert.ok(k); return oneLine(k, lines, m, NOW); };
const stocks = (fear: number | null, funds: number | null, homes: number | null) => one("stocks", [line("stocks", fear, 1), line("stocks-funds", funds, 2), line("survey-stocks", homes, 31)]);

test("sent8: one group: who, what, how old and the move before, and that nobody else is measured", () => {
  const l = one("silver", [line("silver", LO, 2)]);
  assert.equal(l.said, "Big funds are less hopeful than usual about silver.");
  assert.equal(restOf(l), "We measure only big funds for this market. This was counted on December 29, 2 days ago. Silver rose 10.0% in the four weeks to December 29.", "the price after the reading is not used");
  assert.equal(l.oldest, 2);
});

test("sent8: groups disagree only when both are unusual and on opposite sides; fear counts as down", () => {
  const no = stocks(HI, MID, HI);
  assert.equal(no.said, "Traders are more nervous than usual about US stocks. US households are more hopeful than usual about US stocks.");
  assert.equal(no.agree, "These groups disagree. Nothing unusual from big funds.");
  assert.equal(no.age, "This is from December 30, 1 day ago. The oldest reading behind this is 31 days old.");
  assert.match(stocks(LO, MID, HI).agree, /^Both groups lean the same way\./);
  assert.match(stocks(HI, MID, LO).agree, /^Both groups lean the same way\./);
  assert.equal(stocks(HI, MID, MID).agree, "Nothing unusual from big funds and US households.", "a usual group neither agrees nor disagrees");
  assert.match(stocks(MID, HI, HI).agree, /^We cannot say if these two groups agree\. Nothing unusual from traders\./, "what funds hold in these futures shows no side");
  assert.match(stocks(HI, HI, HI).agree, /^These groups disagree\.$/);
  assert.match(stocks(LO, HI, HI).agree, /^2 of these groups lean the same way\.$/);
});

test("sent8: traders are one voice, however many readings they give, and none is dropped", () => {
  const coin = (pay: number, swing: number, flows: number) => one("bitcoin", [line("bitcoin", pay, 1), line("bitcoin-swing", swing, 1), line("bitcoin-funds", MID, 2), line("bitcoin-flows", flows, 1)]);
  const both = coin(HI, HI, MID);
  assert.match(both.said, /pay more than usual to bet that Bitcoin will rise\. Traders expect bigger moves than usual in the price of Bitcoin, up or down\.$/);
  assert.equal(both.agree, "Nothing unusual from big funds and buyers of bitcoin funds.", "two readings of one group are no agreement");
  assert.match(coin(MID, HI, HI).agree, /^We cannot say if these two groups agree\./, "how far is not which way");
  assert.match(coin(LO, HI, HI).agree, /^These groups disagree\./);
  assert.match(one("euro", [line("euro", LO, 2)], managers(HI, HI)).agree, /^We cannot say if these two groups agree\.$/, "managers speak of their business, not of the euro");
});

test("sent8: a missing group is named, an old reading is in no text, and nothing unusual is a full answer", () => {
  const gap = stocks(HI, MID, null);
  assert.equal(gap.missing, "No fresh reading from US households.");
  assert.equal(gap.oldest, 2);
  const calm = one("gold", [line("gold", MID, 2)]);
  assert.deepEqual([calm.state, calm.said, restOf(calm)], ["usual", "No group we measure shows anything unusual about gold.", "The oldest reading behind this is 2 days old."]);
  const old = one("gold", [line("gold", HI, 15)]);
  assert.deepEqual([old.state, old.said, old.oldest], ["none", "No fresh reading for gold.", null]);
  assert.equal(one("gold", []).state, "none");
  const all = oneLines([line("gold", MID, 2), line("oil", HI, 2), line("stocks", MID, 1), line("survey-stocks", null, 31)], [], NOW);
  assert.equal(usualSaid(all), "Nothing unusual from any group we measure: US stocks and gold. The oldest reading behind this is 2 days old. US stocks: no fresh reading from US households.");
  assert.match(noneSaid(all), /silver.*the Swiss franc, the Canadian dollar and the Australian dollar\.$/);
});

test("sent8: every line of the page belongs to one market, and no text asks for a trade or gives a score", () => {
  assert.deepEqual(ONE_MARKETS.flatMap((m) => m.lines).sort(), ALL.map((m) => m.id).sort());
  for (const m of ONE_MARKETS) for (const p of [HI, MID, LO]) for (const q of [HI, MID, LO]) {
    const l = one(m.id, m.lines.map((id, i) => line(id, i % 2 ? q : p, 1)), m.managers ? managers(p, q) : []), text = `${l.said} ${restOf(l)}`;
    assert.doesNotMatch(text, /\bbuy\b|\bsell\b|should|signal|bullish|bearish|score|undefined|null|—| {2}/i, text);
    assert.equal(l.state === "usual", p === MID && (q === MID || (m.lines.length === 1 && !m.managers)), m.id);
  }
  for (const w of [TITLE, NOT_IN]) assert.doesNotMatch(w, /\bbuy|\bsell|signal|—/i);
  assert.match(INTRO, /does not say what the price will do next/);
});

test("sent8: the tab's own markets come first, and a page shows its own market or both sides of a pair", () => {
  const all = oneLines(ALL.map((m) => line(m.id, HI, 1)), [], NOW);
  assert.deepEqual(forTab(all, "crypto").slice(0, 3).map((l) => l.id), ["bitcoin", "ether", "stocks"]);
  for (const t of ["stocks", "under10", "crypto", "futures", "fx"]) assert.equal(forTab(all, t).length, ONE_MARKETS.length);
  assert.deepEqual(oneAt(all, "EURUSD", "fx").map((l) => l.id), ["dollar", "euro"]);
  assert.deepEqual(oneAt(all, "GC=F", "futures").map((l) => l.id), ["gold"]);
  assert.deepEqual(oneAt(all, "CADCHF", "fx"), []);
  assert.deepEqual(oneAt(all, "AAPL", "equity"), []);
});

test("sent8: nothing while its switch or the lines' own is off; a line that is off elsewhere is not in it", async () => {
  const sql = await migratedDb();
  await sql`insert into kv (key, value, at) values ('feed:commod-cftc', ${JSON.stringify({ at: NOW, data: [{ code: "067651", date: day(2), mmNet: 5, mmPercentile: 0.94, weeks: 157 }] })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
  assert.equal(await pageOne(sql, NOW), null);
  await setSwitch(sql, "one-reading", true);
  assert.equal(await pageOne(sql, NOW), null, "the lines it rests on are off");
  await setSwitch(sql, "fear-lines", true);
  const got = await pageOne(sql, NOW);
  assert.deepEqual(got?.filter((l) => l.state === "unusual").map((l) => l.id), ["oil"]);
  assert.equal(got?.find((l) => l.id === "oil")?.before, "We have no price for the four weeks before.");
  await setSwitch(sql, "one-reading", false);
  assert.equal(await pageOne(sql, NOW), null, "off again is off at once");
  const dry = await dryOne(sql, NOW);
  assert.deepEqual([dry.on.oneReading, dry.unusual.map((l) => l.id)], [false, ["oil"]]);
});
