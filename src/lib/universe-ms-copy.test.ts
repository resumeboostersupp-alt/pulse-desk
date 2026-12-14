// Owner 2026-12-14 ("all of those tickers aren't showing"): Marketstack's stored close must reach every listing that has
// no price or an older one, not only listings Yahoo has given up on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("syncRotation copies Marketstack closes onto unpriced or older rows whatever Yahoo's state", () => {
  const src = readFileSync(new URL("./universe-wide.server.ts", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("export async function syncRotation"), src.indexOf("export type UniverseRun"));
  const copy = fn.slice(0, fn.indexOf("returning u.symbol"));
  assert.match(copy, /price_source = 'marketstack'/);
  assert.match(copy, /u\.price_day is null or e\.day > u\.price_day/);
  assert.doesNotMatch(copy, /yahoo_tries/, "the copy must not wait for Yahoo to give up");
});
