// kpm5 item 5 (register 2026-12-30-kpm5-cheap-yes-below): cheap Yes bets go last within their reason, and the page and the
// daily record can never be in two different orders.
//   node --experimental-strip-types --test src/lib/best-bets-order.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BEST_ORDER, buildBestBets, cheapOrderLine, cheapYesRow, groupByEvent, heldSets, orderCheapYes, type BestBet, type BestBetsInput, type BestBetsPart, type Fact } from "./best-bets.ts";
import { BEST_TOP_N, bestPickRows, reasonRecords, type BestRecordRow } from "./best-bets-record.ts";
import { tsxImports } from "./test-tsx.ts";

tsxImports();
const { BestBets } = await import("../components/best-bets.tsx");
const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();

type Shape = { type?: string; lean?: boolean; side?: "yes" | "no"; price?: number; second?: object | null; setLegs?: string[]; eventKey?: string };
const row = (key: string, o: Shape = {}) => ({ key, eventKey: o.eventKey ?? key, eventTitle: key, reason: { type: o.type ?? "outside-view" }, lean: o.lean, leg: { venue: "kalshi", side: o.side ?? "yes", price: o.price ?? 0.5 }, second: o.second ?? null, setLegs: o.setLegs ?? [] }) as unknown as BestBet;

test("the edges: Yes from 2 to 20 cents, both in, by the asking price before the fee; No bets, pairs and kept sets never", () => {
  const cheap = (o: Shape) => cheapYesRow(row("a", o));
  assert.deepEqual([0.019, 0.02, 0.1, 0.2, 0.201].map((price) => cheap({ price })), [false, true, true, true, false]);
  assert.equal(cheap({ price: 0.1, side: "no" }), false);
  assert.equal(cheap({ price: 0.1, second: {} }), false, "half of a pair");
  assert.equal(cheap({ price: 0.1, setLegs: ["x"] }), false);
});

test("the order: nothing added or removed, reasons and leans in place, each part in the order it had", () => {
  const rows = [row("lock", { type: "lock-in", price: 0.1, second: {} }), row("o1", { price: 0.05 }), row("o2"), row("o3", { price: 0.2 }), row("o4", { side: "no", price: 0.1 }), row("m1", { type: "model-flag", price: 0.03 }), row("m2", { type: "model-flag" }), row("l1", { type: "model-flag", lean: true, price: 0.04 }), row("l2", { type: "model-flag", lean: true })];
  const got = orderCheapYes(rows);
  assert.deepEqual(got.map((r) => r.key), ["lock", "o2", "o4", "o1", "o3", "m2", "m1", "l2", "l1"]);
  assert.deepEqual(orderCheapYes(got), got, "a second pass changes nothing");
});

/** A real build: thirty model rows, half of them cheap Yes bets, several to a question, flags and leans. */
function built(): BestBetsPart {
  const facts = new Map<string, Fact>();
  const flags = Array.from({ length: 30 }, (_, i) => {
    const ask = i % 2 ? 0.05 + (i % 7) / 100 : 0.4 + i / 100;
    const [id, event, outcome, cost] = [`K${i}`, `Question ${i % 7}`, `Outcome ${i}`, ask + 0.01];
    const closesAt = iso(NOW + 40 * 86400_000);
    const quoteAt = iso(NOW - 60_000);
    facts.set(`kalshi|${id}`, { venue: "kalshi", id, eventId: `EV${i % 7}`, event, outcome, exclusive: true, price: ask, bid: ask - 0.01, ask, bidSize: 500, askSize: 500, feeRate: null, settles: "AP", rule: "", closesAt, volumeDay: 5000, seenAt: quoteAt, url: "", category: "Politics" } as unknown as Fact);
    const near = 0.05 + (i % 9) / 100;
    return { key: `kalshi|${id}`, venue: "kalshi", id, eventId: `EV${i % 7}`, title: `${event}: ${outcome}`, url: "", closesAt, family: "econ", familyState: "collecting", side: "yes", price: ask, fee: 0.01, cost, chance: cost + 0.2, near: cost + near, far: cost + 0.3, nearEdge: near, centreEdge: 0.2, ev: 0.2, score: 1, band: i % 5 ? "A" : "B", unranked: "", size: 500, reasons: [], sources: { agree: 0, of: 0, names: [], against: [] }, asOf: null, quoteAt, bid: ask - 0.01, ask, rank: i };
  });
  return buildBestBets({ facts, pairs: [], flags, outside: [], moved: [], media: new Map(), locks: [], paths: new Map() } as unknown as BestBetsInput, NOW);
}
const pure = (rows: readonly BestBet[]) => rows.map((r) => `${r.leg.venue}:${r.leg.id}:${r.leg.side}`);

test("the page and the record hold one order: a list drawn another way than it is written fails here", () => {
  const part = built();
  assert.equal(part.order, BEST_ORDER);
  assert.ok(part.rows.some(cheapYesRow) && part.rows.some((r) => !cheapYesRow(r)), "both kinds are in the sample");
  const page = heldSets(part, NOW).rows;
  assert.deepEqual(orderCheapYes(page).map((r) => r.key), page.map((r) => r.key), "the page's list is in the order");
  const written = bestPickRows(part, "2027-01-12", NOW);
  assert.deepEqual(written.map((w) => w.subject.split(":").slice(-3).join(":")), pure(page.slice(0, BEST_TOP_N)), "the record writes the page's rows in the page's order");
  assert.deepEqual(written.map((w) => w.detail.rank), page.slice(0, BEST_TOP_N).map((r) => r.rank));
  assert.ok(written.every((w) => w.detail.order === BEST_ORDER), "each row says which order it was made under");
  // As drawn, under event headings: within a reason no cheap Yes stands above another bet.
  const drawn = groupByEvent(page).flatMap((g) => g.rows);
  assert.equal(drawn.length, page.length);
  const seen = new Set<string>();
  for (const r of drawn) {
    const p = `${r.reason.type}|${!!r.lean}`;
    if (cheapYesRow(r)) seen.add(p);
    else assert.ok(!seen.has(p), `${r.name} is drawn below a cheap Yes of the same reason`);
  }
  const html = renderToStaticMarkup(h(BestBets as unknown as ComponentType<Record<string, unknown>>, { part }));
  const ranks = [...html.matchAll(/<span class="num text-muted">#(\d+)<\/span>/g)].map((m) => Number(m[1]));
  assert.deepEqual(ranks, groupByEvent(page.slice(0, ranks.length)).flatMap((g) => g.rows).map((r) => r.rank), "the ranks on the page are the list's");
  assert.match(html, /data-cheap-order=""[^>]*>Yes bets priced 2¢ to 20¢ come after the others/);
});

test("the reason on the page uses the finished test's figures, and a list made before the change does not claim the new order", () => {
  assert.equal(cheapOrderLine({ order: BEST_ORDER }), "Yes bets priced 2¢ to 20¢ come after the others listed for the same reason, because they lost money in our test. Of 300 on each exchange, asked about 12¢, 6% came true on Kalshi and 7% on Polymarket.");
  assert.equal(cheapOrderLine({}), null);
  const old = { ...built() };
  delete old.order;
  assert.ok(bestPickRows(old, "2027-01-12", NOW).every((w) => !("order" in w.detail)));
});

test("the record keeps the two orders apart and says when a figure pools them", () => {
  const rec = (n: number, order: number | undefined, won: boolean): BestRecordRow => ({ subject: `s${n}`, slot: "2026-12-31", first: true, graded: true, void: false, gradedOn: "2027-01-05", outcome: { hit: won, won, result: won ? 0.5 : -0.5, paid: won ? 1 : 0 }, detail: { v: 1, testId: "t", reason: "outside-view", lean: false, rank: n, name: "n", legs: [], cost: 0.5, implied: null, other: null, gradable: true, stale: false, closesAt: `2027-01-0${n}T00:00:00Z`, sentence: "", ...(order ? { order } : {}) } });
  const of = (rows: BestRecordRow[]) => reasonRecords(rows, "2027-01-10").find((r) => r.type === "outside-view")!;
  const both = of([rec(1, undefined, false), rec(2, undefined, false), rec(3, 2, true)]);
  assert.deepEqual(both.reordered, { first: 1, graded: 1, mean: 0.5, meanBefore: -0.5, gradedBefore: 2 });
  assert.match(both.line, /These figures pool two orders of the list\. Since cheap Yes bets go last: 1 written down, 1 settled, \+50\.0¢ a share\. Before: 2 written down, 2 settled, −50\.0¢ a share\./);
  const before = of([rec(1, undefined, false)]);
  assert.equal(before.reordered, null);
  assert.doesNotMatch(before.line, /two orders/);
});
