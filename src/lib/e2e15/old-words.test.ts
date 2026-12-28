// e2e15 item 3: text about a rule that has since gone live says so. Source text only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { HANDLING } from "../buys4/surface-map.server.ts";
import { COMING } from "../top-picks.ts";

const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
test("the stricter BUY every page shows is called a shadow rule nowhere", () => {
  assert.equal(HANDLING.find((h) => h.id === "strict")!.surface, "The stricter BUY's forward record");
  for (const f of ["buys4/surface-map.server.ts", "buys1/strict.server.ts", "buys8/strict-stopped.server.ts"]) assert.doesNotMatch(src(f), /\(shadow\)/, f);
  for (const id of ["2026-12-27-buys1-strict-buy-forward", "2026-12-28-buys8-strict-buy-stopped-forward"]) {
    const line = src("test-ledger.ts").split("\n").find((l) => l.trimStart().startsWith(`"${id}": {`))!;
    assert.match(line, /The stricter stock BUY every page shows, forward/), assert.doesNotMatch(line, /in shadow/);
  }
});
test("stock lists do not promise a strong and a weak BUY, and the Screener is not announced as coming", () => {
  for (const f of ["under10-wide", "explosive-board"]) assert.doesNotMatch(src(`../components/${f}.tsx`), /strong before weak/, f);
  assert.equal(COMING.find((c) => c.id === "screener")!.liveOn, "screener");
  assert.doesNotMatch(src("sources.ts"), /Not yet tried live/);
});
