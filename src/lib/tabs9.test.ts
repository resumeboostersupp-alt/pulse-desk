// tabs9 (2026-12-20): the three longest pages (live check 50562074058: model/tests 66,313 words in the first render,
// markets:stock 32,183, windows/all 27,208; budget 15,000). Each fix keeps every figure one tap away: a fold's text is
// built when it opens (Fold lazy), a long list shows its first rows with "Show more", and a link to an entry further
// down still reaches it.
//   node --experimental-strip-types --test src/lib/tabs9.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p: string) => readFileSync(new URL(`../components/${p}`, import.meta.url), "utf8");

test("Model, Tests: each test's text is built when its fold opens, the list pages, and a #test- link shows enough to reach it", () => {
  const s = src("model-page.tsx");
  assert.match(s, /<Fold id=\{testAnchor\(id\)\} summary=\{summary\} onToggle=\{\(open\) => open && setOpened\(true\)\} lazy>/);
  assert.match(s, /const TESTS_STEP = 40;/);
  assert.match(s, /listed\.slice\(0, limit\)/);
  assert.match(s, /window\.addEventListener\(WANT_EVENT, want\)/);
  assert.match(s, /id\.startsWith\("test-"\)/);
  assert.match(s, /data-tests-more/);
});

test("market pages and Buying windows: the method and detail folds that held most of the words are built on open", () => {
  const lazy: Array<[string, RegExp]> = [
    ["signals-strip.tsx", /<Fold\s+(?:hintLine\s+)?lazy\s+summary=\{`Signals firing on this page/],
    ["saying-block.tsx", /<Fold lazy summary=\{`Everything read \(/],
    ["drivers-panel.tsx", /<Fold lazy summary="How the drivers are read"/],
    ["catalysts.tsx", /<Fold lazy summary="How catalysts are found/],
    ["chart-catalysts.tsx", /<Fold lazy summary="Catalysts in this window"/],
    ["price-chart.tsx", /<Fold lazy summary="How these lines are drawn/],
    ["insider-filings-body.tsx", /<Fold lazy summary=\{`Every transaction in these filings/],
    ["after-hours.tsx", /<Fold lazy summary="How this is read" hint="sources and tests"/],
    ["market-card.tsx", /<Fold lazy summary="What has been tested about this"/],
    ["sentiment.tsx", /<Fold lazy summary="How sentiment is read"/],
    ["news-stream.tsx", /<Fold inset lazy summary=\{`News about/],
    ["options-lean.tsx", /<Fold lazy summary="Does leaning calls or puts predict anything\?"/],
    ["buying-windows.tsx", /<Fold lazy summary="Why it's here"/],
    ["buying-windows.tsx", /<Fold lazy summary="Every input and its test"/],
    // Commodities, Potential shortages (live check: 18,794 words, 13,000 of them in closed folds).
    ["shortages.tsx", /<Fold lazy summary="Every part, with its figure, date and source"/],
    ["shortages.tsx", /<Fold lazy summary=\{`Reading normal \(/],
    ["shortages.tsx", /<Fold lazy summary="How the score is made, and how far to trust it"/],
  ];
  for (const [file, re] of lazy) assert.match(src(file), re, file);
  assert.doesNotMatch(src("drivers-panel.tsx"), /<Fold summary="How the drivers are read"/, "both copies");
});
