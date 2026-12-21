// tabs23 (every tab, next round): what tabs22 left (the fund page's slow range read, three pages' layout shift), empty
// cells given their reason, long phone pages folded, and one decision aid per tab. Made-up rows; no outside host.
//
//   node --experimental-strip-types --test src/lib/tabs23.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ---------------------------------------------------------------- A1: the fund page's range read
// Live check 50717983861 (after tabs21): fund 7.2 s wide / 8.0 s phone, its last read loadConformalAssets (3.5-7.4 s):
// fourteen Yahoo daily charts read one after another, to draw one market's line.

test("in batches: at most `width` reads run at once, and the answers keep the list's order", async () => {
  const { inBatches } = await import("./in-batches.ts");
  let running = 0;
  let most = 0;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const got = await inBatches([5, 1, 4, 2, 3, 0, 6], 3, async (x) => {
    running++;
    most = Math.max(most, running);
    await wait(x);
    running--;
    return x * 10;
  });
  assert.deepEqual(got, [50, 10, 40, 20, 30, 0, 60]);
  assert.equal(most, 3);
  assert.deepEqual(await inBatches([], 3, async (x: number) => x), []);
  assert.deepEqual(await inBatches([1, 2], 0, async (x) => x + 1), [2, 3]);
});

test("the fund, coin and currency pages ask for their own market's range only", () => {
  const fn = src("lib/conformal-assets.functions.ts");
  assert.match(fn, /export const loadConformalAssetFor = createServerFn/);
  assert.match(fn, /inBatches\(RANGE_MARKETS, CHART_READS_AT_ONCE,/);
  assert.match(fn, /export const CHART_READS_AT_ONCE = 3;/);
  // The whole set's cache serves a single market first; a market read on its own is cached an hour.
  assert.match(fn, /if \(cache && Date\.now\(\) - cache\.at < cache\.ttl\) return \{ \.\.\.cache\.data, markets: cache\.data\.markets\.filter/);
  // Two callers at once share one build of the whole set.
  assert.match(fn, /if \(pending\) return pending;/);
  const line = src("components/models5-lines.tsx");
  assert.match(line, /useServerFn\(loadConformalAssetFor\)/);
  assert.match(line, /fetchAssets\(\{ data: \{ yahoo \} \}\)/);
  assert.doesNotMatch(line, /useServerFn\(loadConformalAssets\)/);
});

// ---------------------------------------------------------------- A2: layout shift tabs22 named
// equity/directory 0.52 (0.36 of it: the likely-laggard card's one loading line became ~180 px of symbols above the
// directory), portfolio/all 0.40 (the holdings table 244 -> 1,996 px), futures/context 0.39 (Futures in context's
// loading line became a 60-row table above "Sessions, curves and positioning").

test("the laggard list, the model portfolio and Futures in context hold their place while they load", () => {
  assert.match(src("components/laggard-warning.tsx"), /if \(!got\) return <p className="min-h-\[11\.5rem\] text-xs text-muted" data-laggard-loading="">Loading the likely-laggard list…<\/p>;/);
  assert.match(src("components/model-portfolio.tsx"), /\{load === undefined && <p className="mt-3 min-h-\[100dvh\] text-sm text-muted" data-portfolio-loading="">Loading…<\/p>\}/);
  const fx = src("components/futures-extra.tsx");
  assert.equal((fx.match(/min-h-\[100dvh\] text-sm text-muted" data-futures-extra-loading=""/g) ?? []).length, 2);
});
