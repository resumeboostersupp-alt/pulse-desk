// Politicians' trades, round 4: the "what recent trades point to" score, its words, lists, badge and the per-member reading.
//   node --experimental-strip-types --test src/lib/congress-lean.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { congressLeanResults } from "./congress-lean-results.ts";
import { LEAN_FORWARD_ID, LEAN_HISTORY_ID, bandMid, leanBadge, leanLabel, leanLists, leanScores, memberLeans, recencyWeight, sizeWeight, speedWeight, whoWeight, type LeanTrade } from "./congress-lean.ts";

const AS_OF = "2026-12-12";
const t = (member: string, ticker: string, tx: string, disclosed: string, o: Partial<LeanTrade> = {}): LeanTrade => ({ member, name: `${member} (D)`, party: "D", ticker, tx, disclosed, lagDays: 20, amountLo: 1001, amountHi: 15000, who: "own", overlap: false, asset: `${ticker} Inc.`, sector: "Technology", ...o });
const one = (rows: LeanTrade[], ticker: string, asOf = AS_OF) => leanScores(rows, asOf).find((s) => s.ticker === ticker)!;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.011, `${a} is not about ${b}`);

test("the parts of a weight are the design's", () => {
  assert.equal(bandMid(1001, 15000), 8000.5);
  assert.equal(bandMid(50_000_001, null), 50_000_001);
  assert.equal(bandMid(null, null), 8000);
  near(sizeWeight(8000), 0.5);
  near(sizeWeight(80_000), 1);
  near(sizeWeight(800_000), 1.5);
  assert.equal(sizeWeight(1e9), 2);
  assert.equal(sizeWeight(10), 0.5);
  assert.deepEqual([recencyWeight(0), recencyWeight(30), recencyWeight(31)], [1, 1, 0.5]);
  assert.deepEqual([speedWeight(3), speedWeight(10), speedWeight(11), speedWeight(45), speedWeight(46), speedWeight(null), speedWeight(-2)], [1.15, 1.15, 1, 1, 0.85, 1, 1]);
  assert.deepEqual([whoWeight("own"), whoWeight("spouse"), whoWeight("joint"), whoWeight("child"), whoWeight("managed")], [1, 1, 1, 0.75, 0.4]);
});

test("one small first-time buy made public this month is light buying: 0.5 x 1.1", () => {
  const s = one([t("A", "AAA", "buy", "2026-12-01")], "AAA");
  near(s.score, 0.55);
  assert.equal(s.lean, "light buying");
  assert.equal(s.short, "light buying (1 buyer, 0 sellers, 90 days)");
  assert.equal(s.words, "A little buying: 1 buyer, 0 sellers in 90 days (1 buyer in the last 30), about $1K–$15K bought, newest disclosure Dec 1");
});

test("each member counts once, on the side of their net dollars; equal bands cancel", () => {
  const rows = [
    t("A", "AAA", "buy", "2026-12-01"),
    t("A", "AAA", "buy", "2026-12-02"),
    t("A", "AAA", "sell", "2026-12-03"),
    t("B", "AAA", "buy", "2026-12-01"),
    t("B", "AAA", "sell", "2026-12-02"),
  ];
  const s = one(rows, "AAA");
  assert.equal(s.buyers, 1);
  assert.equal(s.sellers, 0);
  assert.equal(s.buyers30, 1);
});

test("three buyers in 30 days add the group bonus and read as net buying; the chips say what was counted", () => {
  const rows = [
    t("A", "AAA", "buy", "2026-12-07", { amountLo: 50001, amountHi: 100000, lagDays: 5 }),
    t("B", "AAA", "buy", "2026-12-05", { who: "managed" }),
    t("C", "AAA", "buy", "2026-11-20", { overlap: true }),
    t("D", "AAA", "partial sale", "2026-10-01"),
  ];
  const s = one(rows, "AAA");
  // A: size(75,000.5)=0.986 x 1.15 x 1.1; B: 0.5 x 0.4 x 1.1; C: 0.5 x 1.2 x 1.1; D (seller, 31-90 days, partial): 0.5 x 0.5; +1 group.
  near(s.score, 0.986 * 1.15 * 1.1 + 0.5 * 0.4 * 1.1 + 0.5 * 1.2 * 1.1 - 0.25 + 1);
  assert.equal(s.lean, "net buying");
  assert.equal(s.group, true);
  assert.equal(s.buyers, 3);
  assert.equal(s.sellers, 1);
  assert.deepEqual([s.buyers30, s.sellers30], [3, 0], "the seller's row is older than 30 days");
  assert.equal(s.first, "2026-10-01");
  assert.equal(s.newest, "2026-12-07");
  const labels = s.chips.map((c) => c.label);
  assert.ok(labels.includes("3 buying, 1 selling"));
  assert.ok(labels.includes("1 of 3 buyers disclosed within 10 days"));
  assert.ok(labels.includes("2 of 3 chose it themselves, 1 managed"));
  assert.ok(labels.includes("1 with committee overlap"));
  assert.ok(labels.includes("3 first-time buys"));
  assert.ok(labels.includes("3+ members in 30 days"));
  assert.equal(s.words, "Members are buying: 3 buyers, 1 seller in 90 days (3 buyers in the last 30), about $52K–$130K bought, $1K–$15K sold, newest disclosure Dec 7");
});

test("a buy by a member who bought the stock before the window is an addition, not a first-time buy", () => {
  const first = one([t("A", "AAA", "buy", "2026-12-01")], "AAA");
  const add = one([t("A", "AAA", "buy", "2025-01-10"), t("A", "AAA", "buy", "2026-12-01")], "AAA");
  near(first.score, 0.55);
  near(add.score, 0.5);
  assert.equal(add.fresh, 0);
});

test("nothing made public after the as-of day is read, and rows past 90 days count for nothing", () => {
  const rows = [t("A", "AAA", "buy", "2026-06-01"), t("B", "AAA", "buy", "2026-06-20"), t("C", "AAA", "buy", "2026-12-10")];
  const june = one(rows, "AAA", "2026-06-30");
  assert.equal(june.buyers, 2);
  assert.equal(june.newest, "2026-06-20");
  const dec = one(rows, "AAA", "2026-12-12");
  assert.equal(dec.buyers, 1, "the June buys are older than 90 days");
  assert.equal(leanScores(rows, "2026-05-01").length, 0);
  // 90 days exactly: D-89 is in, D-90 is out.
  assert.equal(leanScores([t("A", "AAA", "buy", "2026-09-14")], AS_OF).length, 1);
  assert.equal(leanScores([t("A", "AAA", "buy", "2026-09-13")], AS_OF).length, 0);
});

test("sellers pull the score down; a full sale counts more than a partial one; a score of exactly zero reads mixed", () => {
  const full = one([t("A", "AAA", "sell", "2026-12-01")], "AAA");
  const part = one([t("A", "AAA", "partial sale", "2026-12-01")], "AAA");
  near(full.score, -0.55);
  near(part.score, -0.5);
  assert.equal(full.lean, "light selling");
  const mixed = one([t("A", "AAA", "buy", "2026-12-01"), t("B", "AAA", "sell", "2026-12-02")], "AAA");
  assert.equal(mixed.lean, "mixed");
  assert.equal(mixed.score, 0);
  const sold = one([t("A", "AAA", "sell", "2026-12-01"), t("B", "AAA", "sell", "2026-12-02"), t("C", "AAA", "sell", "2026-12-03")], "AAA");
  assert.equal(sold.lean, "net selling");
  near(sold.score, -(0.55 * 3 + 1));
  assert.match(sold.words, /^Members are selling: 0 buyers, 3 sellers in 90 days \(3 sellers in the last 30\), about \$3K–\$45K sold/);
  // Both sides but a score above zero: it sits in the bought list, so it reads as light buying, not as a split.
  const tilt = one([t("A", "AAA", "buy", "2026-12-01", { amountLo: 50001, amountHi: 100000 }), t("B", "AAA", "partial sale", "2026-12-02")], "AAA");
  assert.equal(tilt.lean, "light buying");
  const old = one([t("A", "AAA", "buy", "2026-10-01")], "AAA");
  assert.match(old.words, /in 90 days \(none in the last 30\)/);
});

test("exchanges and rows without a ticker are ignored; options never reach the score (the caller passes stock rows)", () => {
  assert.equal(leanScores([t("A", "AAA", "exchange", "2026-12-01"), t("A", "", "buy", "2026-12-01")], AS_OF).length, 0);
});

test("the lists: highest scores above zero and lowest below, ties by members then dollars then newest then ticker", () => {
  const rows = [
    t("A", "BBB", "buy", "2026-12-01"),
    t("A", "AAA", "buy", "2026-12-01"),
    t("B", "CCC", "buy", "2026-12-01", { amountLo: 100001, amountHi: 250000 }),
    t("C", "DDD", "sell", "2026-12-01"),
    t("D", "EEE", "buy", "2026-12-01"),
    t("E", "EEE", "sell", "2026-12-01"),
  ];
  const l = leanLists(leanScores(rows, AS_OF), 2);
  assert.deepEqual(l.bought.map((s) => s.ticker), ["CCC", "AAA"]);
  assert.deepEqual(l.sold.map((s) => s.ticker), ["DDD"]);
});

test("the first counted disclosure's stored closes ride along for 'price since'", () => {
  const s = one([t("A", "AAA", "buy", "2026-11-20", { pxDisclosed: 10, spyDisclosed: 600, pxDisclosedDay: "2026-11-23" }), t("B", "AAA", "buy", "2026-12-01", { pxDisclosed: 12, spyDisclosed: 610, pxDisclosedDay: "2026-12-02" })], "AAA");
  assert.deepEqual([s.first, s.pxFirst, s.spyFirst, s.pxFirstDay], ["2026-11-20", 10, 600, "2026-11-23"]);
});

test("the badge is 'untested' until the score's own test is scored, and never firm without a passed part", () => {
  const none = leanBadge(null);
  assert.equal(none.word, "untested");
  assert.match(none.line, /not scored yet/);
  assert.match(none.line, /found no edge/);
  assert.equal(leanBadge({ status: "scored", verdict: "did not pass", headline: "h" }).word, "did not pass its test");
  assert.equal(leanBadge({ status: "scored", verdict: "passed in part", headline: "h", firm: { bought: false, sold: false } }).word, "did not pass its test");
  const firm = leanBadge({ status: "scored", verdict: "passed in part", headline: "h", firm: { bought: true } });
  assert.deepEqual([firm.word, firm.firmBought, firm.firmSold], ["passed its test", true, false]);
  assert.equal(leanBadge({ status: "scored", verdict: "void", headline: "h" }).word, "void");
  assert.equal(leanLabel({ lean: "net buying" }, none), "Our lean: members are buying (untested)");
  for (const lean of ["net buying", "net selling", "light buying", "light selling", "mixed"] as const) assert.doesNotMatch(leanLabel({ lean }, none), /\b(buy|sell)\b/i, "never an instruction");
});

test("per member: the stocks their own recent trades point to, largest first", () => {
  const rows = [
    t("A", "AAA", "buy", "2026-12-01"),
    t("A", "BBB", "buy", "2026-11-01", { amountLo: 15001, amountHi: 50000 }),
    t("A", "CCC", "sell", "2026-12-05"),
    t("A", "DDD", "buy", "2026-01-05"),
    t("B", "AAA", "sell", "2026-12-01"),
  ];
  const m = memberLeans(rows, AS_OF);
  const a = m.get("A")!;
  assert.deepEqual(a.buying.map((x) => x.ticker), ["BBB", "AAA"]);
  assert.deepEqual(a.selling.map((x) => x.ticker), ["CCC"]);
  assert.equal(a.words, "Buying BBB, AAA; selling CCC (90 days, newest Dec 5)");
  assert.equal(m.get("B")!.words, "Selling AAA (90 days, newest Dec 1)");
  assert.equal(m.has("C"), false);
});

test("both register entries exist and name this file's rule", () => {
  const reg = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; claim: string; passRule: string }> }).entries;
  const h = reg.find((e) => e.id === LEAN_HISTORY_ID)!;
  assert.ok(h && reg.some((e) => e.id === LEAN_FORWARD_ID));
  assert.match(h.claim, /leanScores version 1/);
  assert.match(h.passRule, /Benjamini-Hochberg at q = 0\.10 over the 9/);
});

test("the score's own test is scored, and the badge and the wording follow its file", () => {
  const r = congressLeanResults;
  assert.equal(r.registerId, LEAN_HISTORY_ID);
  assert.equal(r.status, "scored");
  assert.equal(r.version, 1);
  assert.equal(r.parts.length, 6);
  assert.equal(r.family.size, 9);
  assert.equal(r.counts.lookAheadRows, 0);
  const b = leanBadge(r);
  const p63 = (list: string) => r.parts.find((p) => p.list === list && p.horizon === 63)!.ok;
  // Firm wording only for a list whose own 63-session part passed, whatever the rest says.
  assert.equal(b.firmBought, p63("bought") && r.verdict !== "void");
  assert.equal(b.firmSold, p63("sold") && r.verdict !== "void");
  if (!b.firmBought && !b.firmSold && r.verdict !== "void") assert.equal(b.word, "did not pass its test");
  if (r.verdict === "did not pass") {
    assert.ok(r.parts.every((p) => !p.ok));
    assert.match(b.line, /did not pass/);
    assert.match(r.headline, /^No edge/);
  }
  assert.doesNotMatch(leanLabel({ lean: "net buying" }, b), /\b(buy|sell)\b/i);
});
