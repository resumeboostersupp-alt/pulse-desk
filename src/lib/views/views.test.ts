// sent3: one view counted once, the judge's bar (register
// 2026-12-31-sent3-who-says-what-and-why). Made-up headlines only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { judgeViews, wilson90, type Label } from "./judge.ts";
import { countOnce, sameWords, type Said } from "./once.ts";
import { readView } from "./read.ts";
import { readerResults } from "./reader-results.ts";
import type { ViewRead } from "./types.ts";

const NOW = Date.UTC(2026, 11, 30, 12), H = 3_600_000, D = 24 * H;
let n = 0;
const say = (title: string, hoursAgo: number, read: Partial<ViewRead> = {}, outlet = "Daily Paper"): Said => ({ title, url: `https://example.org/${++n}`, at: new Date(NOW - hoursAgo * H).toISOString(), outlet, read: { holds: "view", speaker: "analyst", name: null, direction: "up", reason: "none", span: "none", sure: "none", action: false, ...read } });

test("the same view in ten outlets is one; copies are the same words, whoever ran them", () => {
  const ten = Array.from({ length: 10 }, (_, i) => say("Bigbank lifts Acme target to $50", 10 - i, { name: "Bigbank", action: true }, `Outlet ${i}`));
  const c = countOnce(ten, NOW);
  assert.deepEqual([c.voices.length, c.headlines, c.voices[0].copies, c.voices[0].outlet, c.voices[0].who], [1, 10, 9, "Outlet 0", "Bigbank"]);
});
test("a named house counts once, by its newest view; both ways on one day is mixed", () => {
  const a = say("Bigbank likes Acme", 50, { name: "Bigbank" }), b = say("Bigbank turns on Acme", 3, { name: "bigbank", direction: "down", action: true });
  assert.deepEqual(countOnce([a, b], NOW).voices.map((v) => v.read.direction), ["down"]);
  const c = say("Bigbank says Acme can rise", 2, { name: "Bigbank" });
  assert.deepEqual(countOnce([b, c], NOW).voices.map((v) => v.read.direction), ["mixed"]);
});
test("an outlet speaking for itself is one voice; speakers without a name are joined only when their words are alike", () => {
  const own = { speaker: "journalist" as const };
  assert.equal(countOnce([say("3 reasons to buy Acme", 5, own), say("Acme could double", 30, own), say("Acme is a bargain", 9, own, "Other Paper")], NOW).voices.length, 2);
  const x = say("Analysts see Acme profit rising next year", 5), y = say("Analysts see Acme profit rising sharply next year", 9), z = say("Wall Street warms to the chip maker Acme", 8);
  assert.ok(sameWords(x.title, y.title) >= 0.5 && sameWords(x.title, z.title) < 0.5);
  assert.equal(countOnce([x, y, z], NOW).voices.length, 2);
});
test("told again: the same speaker and direction in the 30 days before is no new view, unless a rating or target is new", () => {
  const old = say("Bigbank likes Acme", 10 * 24, { name: "Bigbank" }), again = say("Why Bigbank still likes Acme", 5, { name: "Bigbank" });
  const c = countOnce([old, again], NOW);
  assert.deepEqual([c.voices.length, c.toldAgain], [0, 1]);
  assert.equal(countOnce([old, { ...again, read: { ...again.read, action: true } }], NOW).voices.length, 1);
  assert.equal(countOnce([old, { ...again, read: { ...again.read, direction: "down" } }], NOW).voices.length, 1);
});
test("a company about itself, a fact, a later headline and one over seven days old are not counted", () => {
  const c = countOnce([say("We will grow, says Acme", 4, { speaker: "company" }), say("Acme falls 3%", 4, { holds: "fact" }), say("Bigbank likes Acme", -4, { name: "Bigbank" }), say("Smallbank likes Acme", 8 * 24, { name: "Smallbank" })], NOW);
  assert.deepEqual([c.voices.length, c.headlines, c.toldAgain], [0, 0, 0]);
});

test("the bar: 80 in 100, a low end of 70 and at least 20 pairs; a direction without a view is wrong", () => {
  const L = (o: Partial<Label> = {}): Label => ({ holds: "view", speaker: "analyst", direction: "up", reason: "none", span: "none", sure: "none", ...o });
  const pair = (label: Label, read: Label, k: number) => Array.from({ length: k }, () => ({ label, read }));
  const r = judgeViews([...pair(L(), L(), 45), ...pair(L({ holds: "fact" }), L(), 5), ...pair(L({ direction: "down" }), L({ direction: "down" }), 19)]);
  assert.deepEqual([r["holds:view"].n, r["holds:view"].right, r["holds:view"].passed], [69, 64, true]);
  assert.deepEqual([r["direction:up"].n, r["direction:up"].right, r["direction:up"].passed], [50, 45, true]);
  assert.equal(r["direction:down"].passed, false, "19 pairs are too few");
  assert.equal(judgeViews(pair(L({ speaker: "company" }), L({ speaker: "company" }), 30))["holds:view"].n, 0, "a company about itself is no outside view");
  assert.equal(wilson90(45, 54)!.toFixed(2), "0.73");
});

const R = (title: string, symbol = "ACME", name = "Acme Corp.", cls = "equity", voice: string | null = "media") => { const r = readView({ title, symbol, name, cls, outlet: "Daily Paper", voice }); return [r.holds, r.holds === "view" ? r.speaker : null, r.holds === "view" ? r.direction : null]; };
test("the reader (it did not pass its bar and is shown nowhere): who speaks and which way", () => {
  assert.deepEqual(R("Jefferies Raises Acme Price Target to $50 From $40"), ["view", "analyst", "up"]);
  assert.deepEqual(R("Acme (ACME) downgraded to Sell at Barclays"), ["view", "analyst", "down"]);
  assert.deepEqual(R("Acme Stock Looks Undervalued After the Drop"), ["view", "journalist", "up"]);
  assert.deepEqual(R("Can Acme Survive a Price War?"), ["view", "journalist", "down"]);
  assert.deepEqual(R("Arthur Hayes Is Buying Bitcoin Again", "BTC-USD", "Bitcoin", "crypto"), ["view", "fund", "up"]);
});
test("the traps: facts, neutral questions, product upgrades, lists, other companies, a company about itself", () => {
  for (const t of ["Acme Shares Fall 3% After Results", "Is Acme Stock a Buy?", "Why Is Acme Stock Falling Today?", "Acme Ships a Network Upgrade"]) assert.equal(R(t)[0], "fact", t);
  assert.equal(R("5 Dividend Stocks to Buy Now, Acme Among Them")[0], "other");
  assert.equal(R("Analyst Says Buy Globex Now")[0], "other");
  assert.equal(R("Is Dollar General Stock a Buy After Its Beat?", "DX-Y.NYB", "the dollar", "fx")[0], "other");
  assert.deepEqual(R("Acme Raises Full-Year Guidance"), ["view", "company", "up"]);
  assert.equal(R("Acme Could Double, Says Acme", "ACME", "Acme Corp.", "equity", "company")[0], "fact");
});
test("the stored judging: neither version reached the bar, and the last one's classes are what the sealed rows say", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (f: string) => JSON.parse(readFileSync(new URL(`../../../research/sent/${f}`, import.meta.url), "utf8"));
  const one = read("round3.json"), two = read("round3-v2.json");
  assert.deepEqual([one.classes["holds:view"].passed, two.classes["holds:view"].passed], [false, false]);
  const asLabel = (x: string[]): Label => ({ holds: x[0], speaker: x[1], direction: x[2], reason: x[3], span: x[4], sure: x[5] }) as Label;
  for (const j of [one, two]) assert.deepEqual(JSON.parse(JSON.stringify(judgeViews(j.rows.map((r: string[]) => ({ label: asLabel(r.slice(3, 9)), read: asLabel(r.slice(9, 15)) }))))), j.classes);
  assert.deepEqual(readerResults.classes, two.classes);
});
