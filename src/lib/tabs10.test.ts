// tabs10: pages hold still while their data lands (source checks; the live check measures the shift itself).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");

test("a market page's header: on a phone the name block and the price each take the full width from the first paint", () => {
  const desk = src("desk.tsx");
  const at = desk.indexOf("data-market-header>");
  assert.ok(at > 0);
  const head = desk.slice(at, at + 6000);
  // tabs21: and from the small width up the name block takes the room left and the price keeps its own (no wrap).
  assert.match(head, /<div className="w-full min-w-0 sm:w-auto sm:flex-1">/, "the name block does not shrink when the price lands");
  assert.match(head, /<div className="w-full sm:w-auto sm:shrink-0"><TickerPrice /, "the price has its own line on a phone, before and after it loads");
  // tabs14: a fixed height (it was a minimum, and the line under it still moved 3 px on a future's page).
  assert.match(head, /<div className="mt-1\.5 flex h-7 items-center overflow-hidden">\s*<HeaderVerdict/, "the verdict line holds its height while it is read");
});

test("Today's Signals today holds its height while the stored view is read", () => {
  const s = src("signals-today.tsx");
  assert.match(s, /function SignalsTodayHolder/);
  assert.match(s, /<SignalsTodayHolder starred=\{Math\.min\(12, watch\.length\)\} \/>/);
  assert.match(s, /length: 12 \}/, "the 12 strongest BUYs' rows are held");
  assert.match(s, /role="status"[^>]*>Reading the stored readings…/, "the live check still sees it loading");
});
