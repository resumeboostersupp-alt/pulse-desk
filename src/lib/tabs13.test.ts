// tabs13: figure-format fixes pinned by the source text (component files a node test cannot import).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("money of a trillion or more is written in T (Economy › Fed and money read $19999.98B)", () => {
  assert.match(src("components/feed-panel.tsx"), /if \(a >= 1e12\) return `\$\{sgn\}\$\$\{\(a \/ 1e12\)\.toFixed\(2\)\}T`;/);
});

test("a currency rate under 20 is written to four decimals in the market lists (EUR read 1.07)", () => {
  assert.match(src("components/desk.tsx"), /fmt\(quote\.price, quote\.kind === "fx" && quote\.price < 20 \? 4 : 2\)/);
});
