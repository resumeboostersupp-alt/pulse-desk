// tabs15: the long lists' first rows, the Undervalued page's sparse columns, the first-visit guide's head script and
// the market page's benchmark feeds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIRST_ROWS, SHOW_ALL_SLACK, firstRows } from "./show-first.ts";
import { SPARSE_SHARE, sparseHidden, type ValueListRow } from "./value/view.ts";
import { NEW_HERE_CLOSED_ATTR, NEW_HERE_HEAD_SCRIPT, NEW_HERE_KEY } from "./plain/new-here.ts";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("a long list draws its first 25 rows until Show all; a list only a little longer draws whole", () => {
  assert.equal(firstRows(176, false), FIRST_ROWS);
  assert.equal(firstRows(176, true), 176);
  assert.equal(firstRows(FIRST_ROWS + SHOW_ALL_SLACK, false), FIRST_ROWS + SHOW_ALL_SLACK);
  assert.equal(firstRows(FIRST_ROWS + SHOW_ALL_SLACK + 1, false), FIRST_ROWS);
  assert.equal(firstRows(3, false), 3);
  assert.equal(firstRows(0, false), 0);
  // The Deals lists and the Under $10 flags use it.
  assert.match(src("components/small-deals.tsx"), /useShowFirst\(shown, FIRST_ROWS, "deals"\)/);
  assert.match(src("components/cheap-context.tsx"), /useShowFirst\(flags, FIRST_ROWS, "flags"\)/);
  // What to buy: the unranked bets are built on open, 25 at a time.
  assert.match(src("components/top-picks.tsx"), /<Fold lazy summary=\{`Not ranked/);
});

const row = (fwd: number | null, target: boolean) => ({ ratios: { forwardPe: { value: fwd, why: null } }, ctx: { target: target ? { mean: 1, gap: 0, analysts: null, day: "x" } : null } }) as unknown as ValueListRow;

test("Undervalued: Fwd P/E and Target are left out when under a tenth of the page's rows have them, unless sorted by", () => {
  const rows = [...Array.from({ length: 95 }, () => row(null, false)), ...Array.from({ length: 5 }, () => row(12, true))];
  assert.deepEqual(sparseHidden(rows, "verdict"), [{ key: "forwardPe", have: 5 }, { key: "targetGap", have: 5 }]);
  assert.deepEqual(sparseHidden(rows, "forwardPe").map((h) => h.key), ["targetGap"]);
  const filled = Array.from({ length: 10 }, (_, i) => row(i < Math.ceil(SPARSE_SHARE * 10) ? 9 : null, true));
  assert.deepEqual(sparseHidden(filled, "verdict"), []);
  assert.deepEqual(sparseHidden([], "verdict"), []);
});

test("Today's first-visit guide is drawn by the server and hidden before the first paint when it was closed", () => {
  assert.ok(NEW_HERE_HEAD_SCRIPT.includes(JSON.stringify(NEW_HERE_KEY)) && NEW_HERE_HEAD_SCRIPT.includes(NEW_HERE_CLOSED_ATTR));
  // Runs: a stored "closed" sets the attribute; anything else does not; a refused storage throws nothing.
  const run = (stored: string | null, refuse = false) => {
    const attrs: Record<string, string> = {};
    const localStorage = { getItem: (k: string) => { if (refuse) throw new Error("no"); return k === NEW_HERE_KEY ? stored : null; } };
    const document = { documentElement: { setAttribute: (k: string, v: string) => { attrs[k] = v; } } };
    new Function("localStorage", "document", NEW_HERE_HEAD_SCRIPT)(localStorage, document);
    return attrs;
  };
  assert.deepEqual(run("closed"), { [NEW_HERE_CLOSED_ATTR]: "" });
  assert.deepEqual(run(null), {});
  assert.deepEqual(run("closed", true), {});
  assert.match(src("routes/__root.tsx"), /__html: NEW_HERE_HEAD_SCRIPT/);
  assert.match(src("styles.css"), /html\[data-new-here-closed\] \[data-new-here\] \{\s*display: none;/);
  assert.match(src("components/plain/new-here.tsx"), /useState\(true\)/);
});

test("a market page reads SPY's and Bitcoin's bars with its own feeds (the chart's and the Signal card's benchmark)", () => {
  assert.match(src("components/desk.tsx"), /markets: \["catalysts", "events", "portfolio", "record", "pulse", "spy", "btc"\]/);
});
