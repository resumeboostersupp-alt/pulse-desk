// card3 (register 2026-12-31-card3-long-waits-last): what $100 becomes and when, in plain words; long waits last on what a visitor
// sees; every row and every BUY still there; and the stored list with its daily record as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsxImports } from "../test-tsx.ts";
import { hardWords } from "../kpm157/words.ts";
import { callWaitWords, gapsLongLast, isLong, laterClose, longLast, waitGroup, waitWords, withWaits, type Wait } from "./wait.ts";

tsxImports();
const { shownBest, rowWaitWords } = await import("../best-bets-shown.ts"), { bestPickRows } = await import("../best-bets-record.ts"), { groupByEvent } = await import("../best-bets.ts");
const { VerdictLines } = await import("../../components/bet-verdict.tsx");
const DAY = 86400_000, NOW = Date.parse("2026-12-31T03:00:00Z"), on = (d: string | null): Wait => ({ until: d }), iso = (t: number) => new Date(t).toISOString();

test("the words: what $100 becomes after fees, when it is paid, and the gain a year only when the wait is long", () => {
  // 1 cent on 99: $1.01 on $100; to 2028-08-20 is 1.638 years: 62 cents a year.
  assert.equal(waitWords(0.01 / 0.99, on("2028-08-20T00:00:00Z"), NOW), "$100 becomes about $101.01 after fees, paid in 2028: about 62 cents a year. Your money is stuck until then, unless you sell.");
  assert.equal(waitWords(0.009, on("2028-10-28T00:00:00Z"), NOW).slice(0, 80), "$100 becomes about $100.90 after fees, paid in 2028: about 49 cents a year. Your");
  assert.equal(waitWords(0.02, on("2027-06-30T00:00:00Z"), NOW), "$100 becomes about $102.00 after fees, paid in June 2027: about $4.04 a year. Your money is stuck until then, unless you sell.");
  assert.equal(waitWords(0.012, on(iso(NOW + 21 * DAY)), NOW), "$100 becomes about $101.20 after fees, paid in about 21 days.");
  assert.equal(waitWords(0.012, on(null), NOW, 30.4), "$100 becomes about $101.20 after fees. We do not know when it is paid. Only about $30 fits at these prices.");
  assert.match(waitWords(0.0001, on("2029-01-20T00:00:00Z"), NOW), /less than a cent a year/);
  for (const g of [0.0001, 0.004, 0.03, 0.4]) for (const u of [null, iso(NOW + 5 * DAY), iso(NOW + 200 * DAY), iso(NOW + 900 * DAY)]) for (const f of [null, 0.4, 50, 5000]) assert.deepEqual(hardWords(waitWords(g, on(u), NOW, f)), []);
});

test("the order: soon, day not known, long; each part as it stood, nothing left out; exactly 90 days is not long", () => {
  const rows: Array<[string, Wait | undefined]> = [["a", on("2028-07-01T00:00:00Z")], ["b", undefined], ["c", on(null)], ["d", on(iso(NOW + 90 * DAY))], ["e", on(iso(NOW + 90 * DAY + 1))], ["f", undefined]];
  assert.deepEqual(longLast(rows, (r) => r[1], NOW).map((r) => r[0]), ["b", "d", "f", "c", "a", "e"]);
  assert.deepEqual([waitGroup(on("nonsense"), NOW), isLong(undefined, NOW)], [1, false]);
  assert.deepEqual(laterClose("2027-01-05T00:00:00Z", "2028-01-05T00:00:00Z"), { until: "2028-01-05T00:00:00.000Z" });
  assert.deepEqual(laterClose("2027-01-05T00:00:00Z", undefined), { until: null });
  // By the gap: a long gain stands under the soon ones and above every question with nothing left after fees.
  const gap: Record<string, number | null> = { a: 0.03, b: 0.02, c: 0.01, d: -0.01, e: null, f: 0.005 };
  assert.deepEqual(gapsLongLast(rows, (r) => gap[r[0]], (r) => r[1] ?? on(iso(NOW + DAY)), NOW).map((r) => r[0]), ["b", "f", "c", "a", "d", "e"]);
});

const pair = (id: string, edge: number, closesAt: string) => ({ row: { venue: "kalshi", id, closesAt }, there: { venue: "polymarket", id: `P${id}`, closesAt }, v: { call: "BUY YES" as const, kind: "cross" as const, edge, reason: "locked gap", record: "", flags: [], edges: [{ kind: "cross" as const, side: "yes" as const, edge, contracts: 400, price: 0.4, fee: 0.01, cost: 0.41, other: { venue: "polymarket", id: `P${id}`, side: "no" as const, price: 0.57, cost: 0.59 - edge }, reason: "" }] } });
test("a BUY keeps its call, its edge and its place among the BUYs; only the wait is added", () => {
  const a = pair("A", 0.009, "2028-08-20T00:00:00Z"), b = pair("B", 0.006, iso(NOW + 9 * DAY)), none = { call: "NO BET" as const, kind: null, edge: null, reason: "", record: "", flags: [], edges: [] };
  const verdicts = new Map<string, any>([["kalshi|A", a.v], ["kalshi|B", b.v], ["kalshi|C", none]]), before = JSON.stringify([...verdicts]);
  const out = withWaits([a.row, a.there, b.row, b.there], verdicts);
  assert.equal(JSON.stringify([...verdicts]), before, "the verdicts given are not edited");
  assert.deepEqual([...out].map(([k, { wait: _w, ...v }]) => [k, v]), [...verdicts], "every call, edge and word as it was");
  assert.deepEqual([out.get("kalshi|A")!.wait!.until!.slice(0, 4), out.get("kalshi|C")!.wait], ["2028", undefined]);
  // 0.9 cents on 99.1: 90.8 cents on $100.
  assert.match(callWaitWords(out.get("kalshi|A"), NOW)!, /^\$100 becomes about \$100\.91 after fees, paid in 2028: about 55 cents a year\./);
  assert.equal(callWaitWords(a.v, NOW), null, "from an older server: no words");
  const html = renderToStaticMarkup(createElement(VerdictLines, { verdict: { ...out.get("kalshi|A")!, quoteAt: iso(NOW) } as never, venue: "kalshi" }));
  assert.ok(html.includes("data-wait") && html.includes("locked gap"));
});

const leg = (more: object = {}) => ({ venue: "kalshi", side: "yes", id: "X", url: "", price: 0.4, fee: 0.01, cost: 0.41, size: 500, quoteAt: iso(NOW - 5 * 60_000), ageMin: 5, ...more });
const best = (key: string, more: object = {}) => ({ key, rank: 0, score: 1, scoreLine: "", eventKey: "E", eventTitle: "Who wins?", outcome: key, name: key, leg: leg(), second: null, other: null, cost: 0.41, stale: false, staleLine: null, lead: "", also: [], reason: { type: "outside-view", label: "Outside view", sentence: "" }, tested: { badge: "Untested", record: "", testId: null }, wrongIf: "", closesAt: "2028-08-20T00:00:00Z", payoff: { days: 598, perShare: 0.59, pct: 1.4, annual: null, line: "" }, rules: [], comparable: null, setLegs: [], drawer: { venue: "kalshi", id: "X" }, ...more });
const lock = (key: string, closesAt: string, more: object = {}) => best(key, { reason: { type: "lock-in", label: "Lock-in", sentence: "" }, second: leg({ venue: "polymarket", id: "Y", side: "no", price: 0.57, cost: 0.58 }), cost: 0.99, closesAt, payoff: { days: 1, perShare: 0.01, pct: 0.01 / 0.99, annual: null, line: "If right. Over a year away: no yearly rate is shown. The money is tied up." }, ...more });

test("Best bets: long lock-ins stand last with their gain a year; the stored list and the day's record do not move", () => {
  const set = (key: string, tiedUntil: string | null) => lock(key, "", { closesAt: null, second: null, setLegs: ["one", "two"], cost: 55071.8, tiedUntil, payoff: { days: null, perShare: 500, pct: 500 / 55071.8, annual: null, line: "" } });
  const rows = [lock("2028 pair", "2028-08-20T00:00:00Z"), set("2028 set", "2028-11-07T00:00:00Z"), set("no day", null), lock("soon", iso(NOW + 20 * DAY)), best("view")].map((r, i) => ({ ...r, rank: i + 1 }));
  const part = { rows, total: rows.length, setAside: [], at: iso(NOW), header: { lockIns: 4, outsideGaps: 1, modelFlags: 0, modelLeans: 0, savings: 0, divergences: 0, line: "", pairs: 0, rawUnderDollar: 0, belowNoise: 0 } } as never;
  const kept = JSON.stringify(part), record = JSON.stringify(bestPickRows(part, "2026-12-31", NOW)), shown = shownBest(part, NOW);
  assert.deepEqual(shown.part.rows.map((r) => `${r.rank} ${r.key}`), ["1 soon", "2 view", "3 no day", "4 2028 pair", "5 2028 set"]);
  assert.deepEqual([shown.long, shown.part.header.lockIns, shown.part.total], [2, 4, 5], "counted and listed as before");
  assert.equal(JSON.stringify(part), kept);
  assert.equal(JSON.stringify(bestPickRows(part, "2026-12-31", NOW)), record);
  assert.equal(JSON.parse(record)[0].detail.rank, 1);
  assert.ok(!record.includes("tiedUntil"));
  // The view of the same question does not pull the long pair up beside it.
  assert.deepEqual(groupByEvent(shown.part.rows).at(-1)!.rows.map((r) => r.key), ["2028 pair", "2028 set"]);
  assert.match(rowWaitWords(shown.part.rows[3], NOW)!, /paid in 2028: about 62 cents a year/);
  assert.doesNotMatch(shown.part.rows[3].payoff.line, /no yearly rate/);
  assert.equal(rowWaitWords(shown.part.rows[1], NOW), null);
});
