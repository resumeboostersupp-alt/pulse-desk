// kpm164 (register 2026-12-31-kpm164-one-row-best-price): one row a bet only where the rule check says so, the cheaper
// exchange after its fee, the newest price, the most to pay, nothing lost from the stored list, and easy words.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { shownBest } from "../best-bets-shown.ts";
import { setAsideOf, type BestBet, type Fact } from "../best-bets.ts";
import { limitB } from "../kpm157/card-b.ts";
import { hardWords } from "../kpm157/words.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { ago, leg, madeRow, noneAdded, partOf, quote, T0, tenRows } from "./made-up.ts";
import { cheaper, easyApart, nearOf, oneList, SAME_PLACE } from "./one-row.ts";
import { faceOf, RECORD_LINE } from "./words.ts";

tsxImports();
const { BestBets } = await import("../../components/best-bets.tsx");
const open = () => false;
const ten = (shut: (l: { venue: string; id: string }) => boolean = open) => { const t = tenRows(); return oneList(t.part, t.added, t.quotes, shut, T0); };
const row = (rows: readonly BestBet[], id: string) => rows.find((r) => r.leg.id === id || r.key.includes(id))!;
const say = (r: BestBet, label: string) => faceOf(r, T0)!.lines.find((l) => l.label === label)!.text;

test("the input is not changed, and every listing and side of the stored list is still there", () => {
  const t = tenRows(), was = JSON.stringify(t);
  const got = oneList(t.part, t.added, t.quotes, open, T0);
  assert.equal(JSON.stringify(t), was);
  const have = new Set(got.part.rows.flatMap((r) => [r, ...(r.one?.sets ?? [])]).flatMap((r) => [r.key, ...[r.leg, r.second, r.other].flatMap((l) => (l ? [l.id] : []))]));
  for (const r of t.part.rows) assert.ok(have.has(r.key), r.key);
  for (const x of t.part.rows.flatMap((r) => r.twins ?? [])) assert.ok(have.has(x.id), x.id);
  assert.deepEqual([got.joined, got.split, got.part.rows.length, got.part.total, got.part.header.lockIns, got.part.header.outsideGaps], [1, 1, 10, 10, 2, 4]);
});

test("with nothing to join or part, the order, the prices and the counts are the stored ones", () => {
  const t = tenRows(), got = oneList(partOf(t.part.rows.map(({ twins: _t, ...r }) => r)), noneAdded(t.part), {}, open, T0);
  assert.deepEqual(got.part.rows.map((r) => [r.key, r.cost, r.rank]), t.part.rows.map((r) => [r.key, r.cost, r.rank]));
  assert.deepEqual(got.part.header, t.part.header);
});

test("a kept pair joins only the same two bets bought the same way round, at the higher place; both figures stay", () => {
  const t = tenRows(), got = ten().part.rows;
  assert.deepEqual([got[0].key, got[0].one?.sets?.length], ["lock-in:ferry", 1]);
  const key = t.part.rows[1].key, high = t.part.rows.map((r) => (r.key === key ? { ...r, score: 0.5 } : r));
  assert.equal(oneList({ ...t.part, rows: high }, t.added, t.quotes, open, T0).part.rows[0].key, "lock-in:ferry");
  for (const yesOn of ["polymarket", null] as const) {
    const apart = oneList(t.part, { ...t.added, sets: { [key]: { kalshi: "FER", polymarket: "fer", yesOn } } }, t.quotes, open, T0);
    assert.deepEqual([apart.joined, apart.part.rows.length], [0, 11]);
    assert.equal(row(apart.part.rows, "lock-in:ferry").one?.apart?.length, 1);
  }
  // When a price of the pair is over 45 minutes old, the set stands in its place instead of nothing.
  const old = oneList(t.part, t.added, {}, open, T0).part, shown = shownBest(old, T0);
  assert.equal(shown.part.rows.find((r) => r.key === key)?.one?.limit.is, "set");
  assert.equal(shown.part.rows.some((r) => r.key === "lock-in:ferry"), false);
});

test("two listings of one outside figure: one row if the rule check says one bet, else two rows that say why", () => {
  const t = tenRows(), got = ten().part.rows;
  assert.ok(got.every((r) => !r.twins));
  for (const id of ["ida", "IDA"]) assert.match(faceOf(row(got, `:${id}:`), T0)!.apart[0], /the rules differ on what pays/);
  const same = oneList(t.part, { ...t.added, apart: [], split: t.added.split.map((s) => ({ ...s, same: true })), mates: { ...t.added.mates, "polymarket|ida": "kalshi|IDA", "kalshi|IDA": "polymarket|ida" } }, t.quotes, open, T0);
  assert.deepEqual([same.joined, same.split, row(same.part.rows, ":ida:").other?.id], [2, 0, "IDA"]);
});

test("the cheaper exchange: its own fee, the same number of shares, and never an old price before a new one", () => {
  const q = (bid: number, ask: number, min: number, o = {}) => quote(bid, ask, min, o);
  const K = (ask: number, min = 5, o = {}) => leg("kalshi", "K", "yes", q(ask - 0.02, ask, min, o)), P = (ask: number, min = 5, o = {}) => leg("polymarket", "P", "yes", q(ask - 0.02, ask, min, { feeRate: 0, ...o }));
  assert.equal(cheaper(K(0.5), P(0.51), T0).use.id, "P", "51 with no fee is under 50 and a fee of 1.75");
  assert.equal(cheaper(K(0.4), P(0.51), T0).use.id, "K");
  assert.equal(cheaper(K(0.4, 46), P(0.51), T0).use.id, "P", "a price of 46 minutes ago is not used");
  assert.equal(cheaper(K(0.4, 90), P(0.51, 90), T0).use.id, "K", "both old: the lower one");
  // One share on offer: Kalshi's fee rounds up to a whole cent on it, for both exchanges' sum.
  const few = cheaper(K(0.5, 5, { askSize: 1 }), P(0.515), T0);
  assert.deepEqual([few.use.id, few.costs.map((c) => Math.round(c * 1000))], ["P", [515, 520]]);
  const got = ten().part.rows;
  assert.deepEqual([row(got, "price-saving:oat").leg.venue, row(got, "price-saving:oat").lead], ["kalshi", "Cheapest Yes: Kalshi"]);
  assert.equal(row(got, ":TOM:").one?.otherOld, true);
  // The exchange that stopped trading is left out; the row stays with the other.
  const shut = ten((l) => l.id === "SAB").part.rows, bridge = row(shut, ":SAB:");
  assert.deepEqual([bridge.leg.id, bridge.other], ["sab", null]);
  // No price of the other exchange is held: the one the list was made with is still shown.
  const t = tenRows(), kept = { venue: "polymarket" as const, id: "sab", cost: 0.7, quoteAt: ago(30) }, part = { ...t.part, rows: t.part.rows.map((r) => (r.leg.id === "SAB" ? { ...r, other: kept } : r)) };
  assert.deepEqual(row(oneList(part, t.added, {}, open, T0).part.rows, ":SAB:").other, kept);
});

test("the most to pay: two programs agree, doubt is said, and no limit rests on an old figure", () => {
  const got = ten().part.rows;
  for (const [id, near] of [["ida", 0.53], ["SAB", 0.67], ["EGG", 0.6], ["TOM", 0.32]] as const) {
    const r = row(got, `:${id}:`), l = r.one!.limit;
    assert.ok(l.is === "upTo" || l.is === "doubt");
    assert.equal(l.most, limitB(near, r.leg.venue, r.leg.feeRate ?? null), id);
  }
  assert.deepEqual([row(got, ":ida:").one!.limit.is, row(got, ":IDA:").one!.limit.is, row(got, ":orr:").one!.limit.is, row(got, ":cor:").one!.limit.is], ["upTo", "doubt", "none", "none"]);
  assert.match(say(row(got, ":IDA:"), "Pay at most"), /at today's price our doubt is bigger than the gap/);
  assert.deepEqual([nearOf({ chance: 0.6, low: 0.6, high: 0.6 }, "yes"), nearOf({ chance: 0.6, low: 0.4, high: 0.7 }, "yes"), nearOf({ chance: 0.3, low: 0.2, high: 0.45 }, "no"), nearOf({ chance: null, low: null, high: null }, "yes")], [0.55, 0.4, 0.55, null]);
  const oat = row(got, "price-saving:oat"), l = oat.one!.limit;
  assert.ok(l.is === "cheaper" && l.most >= oat.leg.price && l.most < 0.66);
  const t = tenRows(), gone = oneList(t.part, t.added, { ...t.quotes, "kalshi|FER": quote(0.5, 0.52, 2) }, open, T0).part.rows;
  assert.deepEqual([gone[0].key, gone[0].one!.limit.is], ["lock-in:ferry", "bothGone"], "it stays where it was and says so");
});

test("the rule check's own sentences each get easy words", () => {
  const f = (venue: "kalshi" | "polymarket", o: Partial<Fact> = {}): Fact => ({ venue, id: venue, eventId: "", event: "E", outcome: "", exclusive: false, price: 0.5, bid: 0.49, ask: 0.51, bidSize: 9, askSize: 9, feeRate: null, settles: "AP", rule: "", closesAt: new Date(T0 + 86400_000).toISOString(), seenAt: ago(5), url: "", changeDay: null, dollarsDay: 0, volumeDay: 5, ...o });
  const why = (k: Partial<Fact>, p: Partial<Fact> = {}, pays: string[] = []) => easyApart(setAsideOf({ key: "x", kalshi: f("kalshi", k), polymarket: f("polymarket", p), pays }, T0)!.reason);
  for (const o of [{ bid: null }, { volumeDay: 0 }, { closesAt: ago(60) }, { bid: 0.1, ask: 0.12 }]) assert.match(why(o), /no good price now/, JSON.stringify(o));
  assert.match(why({}, {}, ["One pays on a draw."]), /rules differ on what pays/);
  assert.match(why({ settles: "Reuters" }), /rules differ on what pays/);
  for (const o of [{ settles: "" }, { closesAt: new Date(T0 + 9 * 86400_000).toISOString() }]) assert.match(why(o), /We cannot see that both pay/);
});

test("every row is in easy words: which exchange, which side, how much at most, how old the price is", () => {
  const rows = [...ten().part.rows, tenRows().part.rows[1]].map((r) => (r.one ? r : { ...r, one: { limit: { is: "set" as const, pays: 188 } } }));
  for (const r of rows) {
    const f = faceOf(r, T0)!;
    assert.deepEqual(f.lines.map((l) => l.label), ["The bet", "Where", "Pay at most", "Why", "How sure"]);
    for (const t of [...f.lines.map((l) => l.text), ...f.apart]) assert.deepEqual(hardWords(t, ["Ida Marsh", "Tom Reyes"]), [], t);
    assert.match(say(r, "Where"), /Kalshi|Polymarket/);
    assert.match(say(r, "Where"), /ago/);
  }
  for (const t of [RECORD_LINE, SAME_PLACE]) assert.deepEqual(hardWords(t), []);
});

test("the page: drawn from the shown list, with no link that places a bet; a stored list is drawn as before", () => {
  const now = Date.now(), t = tenRows(), move = (at: string) => new Date(Date.parse(at) - T0 + now).toISOString();
  const live = JSON.parse(JSON.stringify(t).replace(/"(2031-01-1\dT[^"]+)"/g, (_, at) => `"${move(at)}"`)) as typeof t;
  const page = (part: unknown) => renderToStaticMarkup(h(BestBets as unknown as ComponentType<Record<string, unknown>>, { part }));
  const one = page(oneList(live.part, live.added, live.quotes, open, now).part), said = wordsOf(one);
  assert.equal(one.match(/data-one-row=/g)?.length, 10);
  assert.ok(said.includes("Each row is one bet.") && said.includes(RECORD_LINE.slice(0, 60)));
  assert.doesNotMatch(one, /href="[^"]*(kalshi|polymarket)\.com/i);
  const before = page(live.part);
  assert.equal(before.includes("data-one-row") || before.includes("data-one-list"), false);
});
