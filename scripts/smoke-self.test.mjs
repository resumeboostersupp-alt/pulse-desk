// The live check must not judge its own report line (12-14: every run after a red one stayed red on its own quotes).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("the page text the live check judges leaves out the Last live check line", () => {
  const src = readFileSync(new URL("./smoke.mjs", import.meta.url), "utf8");
  assert.match(src, /querySelector\("#live-check"\)/);
  assert.match(readFileSync(new URL("../src/components/live-check-line.tsx", import.meta.url), "utf8"), /id="live-check"/);
});
