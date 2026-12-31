// kpm170: the closed row of Best bets, the lines above the list, what differs by name, and our own coin chance beside a row
// whose outside figure is old (register 2026-12-31-kpm170-own-coin-chance-for-an-old-figure).
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { comparable, type BestBet } from "../best-bets.ts";
import { limitB } from "../kpm157/card-b.ts";
import { hardWords } from "../kpm157/words.ts";
import { ago, leg, madeRow, noneAdded, partOf, quote, T0, tenRows } from "../kpm164/made-up.ts";
import { easyApart, oneList, whatDiffers } from "../kpm164/one-row.ts";
import { faceOf } from "../kpm164/words.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { COIN, coinRow, own, tenWithCoin } from "./made-up.ts";
import { standsBeside } from "./newer.ts";
import { CHEAP_SHORT, countLine, HALF, JUMP_LINE, looksSame, LOSE_ALL, ORDER_LINE, PART, SHARE_LINE, shortOf } from "./short.ts";

tsxImports();
const { BestBets, BestBetsToday } = await import("../../components/best-bets.tsx");
const open = () => false, NAMES = ["Ida Marsh", "Tom Reyes"];
const rowsOf = (t: ReturnType<typeof tenRows>) => oneList(t.part, t.added, t.quotes, open, T0).part.rows;
const find = (rows: readonly BestBet[], id: string) => rows.find((r) => r.key.includes(id))!;
const closed = (r: BestBet) => { const s = shortOf(r, T0)!; return [s.pick, s.where, s.limit, s.sure, ...s.notes]; };

test("a closed row says the bet, where, the price and its age, the most to pay and how sure, in easy words", () => {
  const rows = [...rowsOf(tenRows()), ...rowsOf(tenWithCoin()).filter((r) => r.leg.id === "btc50"), { ...tenRows().part.rows[1], one: { limit: { is: "set" as const, pays: 188 }, yesOn: "kalshi" as const } }];
  for (const r of rows) {
    const s = shortOf(r, T0)!;
    for (const t of closed(r)) assert.deepEqual(hardWords(t, NAMES), [], t);
    assert.match(s.where, /[¢$].*read .* ago$/);
    assert.match(`${s.pick} ${s.where}`, /Kalshi|Polymarket/);
    assert.match(s.limit, /Pay at most|Pay less than|too much|cannot say what to pay|No tip\./);
    assert.equal(s.sure, "Not proven");
  }
  assert.deepEqual(closed(find(rows, ":ida:")), ["Yes on Ida Marsh", "Polymarket, 43¢ a share plus fee, read 7 minutes ago", "Pay at most 49¢ plus fee. The price is low enough now.", "Not proven", looksSame()]);
  assert.deepEqual(closed(find(rows, "ferry")).slice(0, 5), ["Yes on Kalshi, No on Polymarket", "98¢ for the two, with fees, read 8 minutes ago", "Pay at most 99¢ for the two, with fees.", "Not proven", HALF]);
  assert.deepEqual(closed(find(rows, "field-no")).slice(4), [PART]);
  const ranks = new Map(rows.map((r) => [r.key, r.rank]));
  assert.deepEqual(shortOf(find(rows, ":ida:"), T0, ranks)!.notes, [looksSame(find(rows, ":IDA:").rank)]);
  assert.deepEqual(closed(find(rows, ":EGG:")).slice(2), ["Old price: look on Kalshi first. Pay at most 56¢ plus fee.", "Not proven"], "an old price is never called low enough");
  assert.equal(shortOf(tenRows().part.rows[0], T0), null);
});

test("the closed row and the open one never say different things about the price", () => {
  for (const r of rowsOf(tenWithCoin())) {
    const s = shortOf(r, T0)!, full = faceOf(r, T0)!.lines.find((l) => l.label === "Pay at most")!.text, is = r.one!.limit.is;
    assert.equal(s.dear, is === "doubt" || is === "bothGone", r.key);
    assert.equal(/too much|No price is low enough|Not at today's prices/.test(full), s.dear, full);
    const most = /(?:at most|falls to|up to) ([\d.]+¢)/.exec(s.limit)?.[1];
    if (most) assert.ok(full.includes(most), `${most}: ${full}`);
  }
});

test("a cheap Yes keeps its warning on the closed row; a No or a set at that price has none", () => {
  const one = (side: "yes" | "no") => { const part = partOf([madeRow({ event: "Q", leg: leg("polymarket", "c", side, side === "yes" ? quote(0.08, 0.1, 5) : quote(0.9, 0.92, 5)), implied: 0.2 })]); return shortOf(oneList(part, noneAdded(part), {}, open, T0).part.rows[0], T0)!.notes; };
  assert.deepEqual([one("yes"), one("no")], [[CHEAP_SHORT], []]);
});

test("the line above the list counts every row once, and says so when no single bet is low enough", () => {
  const rows = rowsOf(tenRows()), said = countLine(rows, T0)!;
  assert.equal(said, "Right now 2 of the 8 single bets in this list have a price we call low enough. 2 cost too much. For 2 we cannot say what to pay. For 1 the price we hold is old. 1 is no tip, only a lower cost on one site. The other 2 rows are sets of bets you buy together.");
  const none = rows.filter((r) => r.one!.limit.is !== "upTo");
  assert.match(countLine(none, T0)!, /^Right now no single bet in this list has a price we call low enough\. 2 cost too much\./);
  assert.match(countLine(rows.filter((r) => r.second), T0)!, /^There is no single bet in this list right now\. The row is a set/);
  assert.equal(countLine(tenRows().part.rows, T0), null);
  for (const t of [said, countLine(none, T0)!, ORDER_LINE, SHARE_LINE, JUMP_LINE, LOSE_ALL]) assert.deepEqual(hardWords(t), [], t);
});

test("why two rows are apart is said by name, from the rule check's own sentences", () => {
  const f = (settles: string, day: number) => ({ settles, closesAt: new Date(T0 + day * 86400_000).toISOString() });
  const say = (pays: string[], a = f("AP", 1), b = f("AP", 1)) => easyApart(comparable(a, b, pays).words);
  const cases: Array<[string, RegExp]> = [
    [say(["The last day that counts is Dec 31, 2026 on Kalshi and Jan 2, 2027 on Polymarket."]), /The last day that counts is Dec 31, 2026 on Kalshi and Jan 2, 2027 on Polymarket\./],
    [say(["Kalshi looks at Jan 1, 2027 alone, Polymarket at any time up to it."]), /On Kalshi only Jan 1, 2027 counts\. On Polymarket any time up to that day counts\./],
    [say(["Kalshi reads it at 5:00 PM New York time, Polymarket at 12:00 PM."]), /Kalshi looks at 5:00 PM New York time, Polymarket at 12:00 PM\./],
    [say(["Exactly 50,000 is Yes on Kalshi and No on Polymarket."]), /Exactly 50,000 is Yes on Kalshi/],
    [say(["Kalshi pays on taking office, Polymarket on winning the election."]), /Kalshi pays for taking office, Polymarket for winning the election\./],
    [say(["On Kalshi an announcement is enough; Polymarket's rule we hold does not say so."]), /On Kalshi it is enough that it is announced\./],
    [say(["One pays on a draw."]), /do not treat a draw the same way/],
    [say([], f("AP", 1), f("Reuters", 1)), /Kalshi goes by AP, Polymarket by Reuters\./],
    [say([], f("AP", 1), f("", 1)), /The rule we hold from Polymarket does not say who decides\./],
    [say([], f("AP", 1), f("AP", 9)), /One closes 8 days after the other\./],
  ];
  for (const [got, want] of cases) { assert.match(got, want); assert.match(got, /has a row of its own/); assert.deepEqual(hardWords(got), [], got); }
  assert.deepEqual(whatDiffers("Something this file has never seen."), []);
  assert.ok(whatDiffers(["The last day that counts is Dec 31, 2026 on Kalshi and Jan 2, 2027 on Polymarket.", "Exactly 5 is Yes on Kalshi and No on Polymarket.", "the two close 3 days apart"].join(" ")).length === 2);
});

test("our own chance stands in for an old figure only within the hour, for the same listing, before the end", () => {
  const p = ago(6);
  assert.equal(standsBeside(own(0.78), p, T0), true);
  assert.equal(standsBeside(own(0.78, { at: ago(61) }), ago(30), T0), false, "the chance itself is over an hour old");
  assert.equal(standsBeside(own(0.78, { at: ago(2) }), ago(63), T0), false, "the two were read over an hour apart");
  assert.equal(standsBeside(own(0.78, { settles: ago(1) }), p, T0), false, "it is settled");
  assert.equal(standsBeside(own(0.78), null, T0), false);
  assert.equal(standsBeside(undefined, p, T0), false);
});

test("with it, an old-figure row names the most to pay by the same rule, and does not move; without it, nothing changes", () => {
  const t = tenWithCoin(), on = rowsOf(t), { newer: _n, ...rest } = t.added, off = rowsOf({ ...t, added: rest });
  assert.deepEqual(on.map((r) => [r.key, r.rank, r.leg.side, r.cost]), off.map((r) => [r.key, r.rank, r.leg.side, r.cost]));
  assert.deepEqual(on.filter((r) => r.key !== coinRow().key), off.filter((r) => r.key !== coinRow().key), "no other row is touched");
  const was = find(off, ":btc50:"), is = find(on, ":btc50:");
  assert.deepEqual(was.one!.limit, { is: "none", why: "old figure" });
  // No is right about 22 times in 100 by our chance; the near end is 5 points under it, and No costs 18 cents.
  assert.deepEqual(is.one!.limit, { is: "doubt", most: limitB(0.17, "polymarket", null) });
  const why = faceOf(is, T0)!.lines.find((l) => l.label === "Why")!.text;
  assert.match(why, /Our own number says No is right about 22 times in 100\..*past coin prices.*not proven/);
  assert.doesNotMatch(why, /51 times/);
  for (const l of faceOf(is, T0)!.lines) assert.deepEqual(hardWords(l.text), [], l.text);
  // A wider range of our own counts in full.
  const wide = rowsOf({ ...t, added: { ...t.added, newer: { [COIN]: own(0.78, { high: 0.9 }) } } });
  assert.deepEqual(find(wide, ":btc50:").one!.limit, { is: "doubt", most: limitB(0.1, "polymarket", null) });
});

test("a row with a fresh figure never takes our own chance", () => {
  const t = tenRows(), rows = rowsOf({ ...t, added: { ...t.added, newer: { "polymarket|ida": own(0.1) } } });
  assert.deepEqual(rows, rowsOf(t));
});

test("the page: ten short rows that open, the loss said above the list, Today's three rows with the most to pay", () => {
  const now = Date.now(), t = JSON.parse(JSON.stringify(tenRows()).replace(/"(2031-01-1\dT[^"]+)"/g, (_, at) => `"${new Date(Date.parse(at) - T0 + now).toISOString()}"`)) as ReturnType<typeof tenRows>;
  const draw = (c: unknown, part: unknown) => renderToStaticMarkup(h(c as ComponentType<Record<string, unknown>>, { part }));
  const part = oneList(t.part, t.added, t.quotes, open, now).part, html = draw(BestBets, part);
  assert.equal(html.match(/<details data-row=""/g)?.length, 10);
  assert.doesNotMatch(html, /<details[^>]* open/);
  const seen = wordsOf(html.replace(/<details data-notes="">[\s\S]*?<\/details>/, ""));
  assert.ok(seen.indexOf(LOSE_ALL) >= 0 && seen.indexOf(LOSE_ALL) < seen.indexOf("#1"));
  assert.ok(seen.includes(ORDER_LINE));
  const today = wordsOf(draw(BestBetsToday, part));
  assert.ok(today.includes(LOSE_ALL));
  assert.equal(today.match(/Pay at most|too much now\./g)?.length, 3);
  // A list of the older kind is drawn as it was.
  for (const c of [BestBets, BestBetsToday]) assert.doesNotMatch(draw(c, t.part), /data-row|data-notes|data-today-short/);
});
