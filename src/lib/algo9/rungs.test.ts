// algo9: the Props rungs the price did not pick: which are kept, what each holds, the fair pick, and that the board, its
// shown contract and the browser's copy stay as they were. No network.
import { aliasImports } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rungParams as R } from "./params.ts";
import { fairRung, rungFields, rungsOf, withoutRungs, type Listed } from "./rungs.ts";

aliasImports();
const code = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
const T = "KXNFLRSHYDS-27JAN10AAABBB-AAAPLAYER1-";
const list = (xs: number[], quote: Partial<Listed> = {}): Listed[] => xs.map((threshold) => ({ threshold, bid: 0.4, ask: 0.44, ticker: `${T}${threshold}`, ...quote }));
const own = { ticker: `${T}50`, games: 9, average: 42 };
const chance = (t: number) => 1 / (1 + t / 50);

test("at most eight, the nearest his average, in order, each with our chance and its quote", () => {
  const r = rungsOf(list([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]), own, chance)!;
  assert.deepEqual(r.map((x) => x[0]), [10, 20, 30, 40, 50, 60, 70, 80]);
  assert.deepEqual(r[4], [50, 0.5, 0.4, 0.44]);
  assert.equal(r.length, R.max);
});

test("the quote never decides what is kept: wide, one-sided and missing ones stay", () => {
  const quotes = [[0.01, 0.99], [null, 0.3], [0, 1], [null, null]] as const;
  const r = rungsOf(quotes.map(([bid, ask], i) => ({ threshold: 40 + i, bid, ask, ticker: `${T}${40 + i}` })), own, chance)!;
  assert.deepEqual(r.map((x) => [x[2], x[3]]), quotes.map((q) => [...q]));
  const pick = (bid: number, ask: number) => rungsOf(list([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], { bid, ask }), own, chance)!.map((x) => x[0]);
  assert.deepEqual(pick(0.02, 0.98), pick(0.5, 0.51));
});

test("under three games none; a name of another shape is stored beside its rung", () => {
  assert.equal(rungsOf(list([40]), { ...own, games: 2 }, chance), null);
  assert.equal(rungsOf(list([40]), { ...own, average: null }, chance), null);
  assert.equal(rungsOf(list([40]), own, () => null), null);
  assert.deepEqual(rungsOf([{ threshold: 40, bid: 0.4, ask: 0.5, ticker: "ODD-40" }], own, () => 0.5), [[40, 0.5, 0.4, 0.5, "ODD-40"]]);
});

test("the fair rung is the nearest his average, ties to the lower, whatever the prices", () => {
  assert.equal(fairRung([[40, 0.5, 0.1, 0.2], [50, 0.4, 0.49, 0.51]], 42)![0], 40);
  assert.equal(fairRung([[50, 0.4, 0.49, 0.51], [40, 0.5, null, null]], 45)![0], 40);
  assert.equal(fairRung([], 45), null);
});

test("the browser's board is the old one; a ledger row says the version even when it has none", () => {
  const row = { player: "A", crowd: 0.5 };
  assert.deepEqual(withoutRungs({ games: [{ rows: [{ ...row, rungs: [[40, 0.5, null, null]] as never }] }], readAt: "x" }), { games: [{ rows: [row] }], readAt: "x" });
  assert.deepEqual(rungFields({}), { rungs: null, rungsV: "props-rungs-v1" });
});

test("the board read on made-up contracts: the same contract is shown, and the rungs come with it", async () => {
  const src = code("../props.functions.ts");
  assert.match(src, /loadProps = createServerFn\(\{ method: "GET" \}\)\.handler\(async \(\): Promise<PropBoard> => withoutRungs\(await loadPropsWithRungs\(\)\)\)/);
  assert.equal((src.match(/await kalshi\(/g) ?? []).length, 1, "no new exchange request");
  // The rung is listed before the quote is looked at; the shown contract is still chosen after it.
  assert.ok(src.indexOf("ladders.set(id") < src.indexOf("ask - bid > 0.1") && src.indexOf("ask - bid > 0.1") < src.indexOf("contracts += 1"));
  assert.match(code("../ledger.server.ts"), /rows\.push\(\["crowd", row\.ticker[^\n]+group: "Props"[^\n]+\.\.\.rungFields\(row\)/);
  assert.doesNotMatch(code("../ledger.server.ts").split("\n").find((l) => l.includes("bp7News.kind"))!, /rungFields/);
});
