// node --experimental-strip-types --test src/lib/tabs2-b.test.ts
// tabs2 stage B (research/tabs2-review.md items 9-12): the rules and their wiring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CRYPTO_DEV_PHONE_COLS, glossaryAnchor, phoneColClass, RECORD_PHONE_ROWS, RELATED, relatedOf } from "./tabs2-b.ts";
import { TAB_IDS } from "./nav.ts";
import { GLOSSARY_GROUPS } from "./plain/glossary.ts";

const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("9. Crypto developer activity: a phone keeps the score and its trend; More columns brings the rest", () => {
  assert.deepEqual([...CRYPTO_DEV_PHONE_COLS], ["score", "trend"]);
  assert.equal(phoneColClass("score", false), "");
  assert.equal(phoneColClass("stars", false), "hidden sm:table-cell");
  assert.equal(phoneColClass("stars", true), "");
  const ui = src("../components/crypto-dev.tsx");
  assert.match(ui, /phoneColClass\(c\.id, allCols\)/);
  assert.match(ui, /aria-expanded=\{allCols\}/);
  assert.match(ui, /sm:min-w-\[1200px\]/);
});

test("10. Glossary: one jump link per group, each to a unique anchor the group carries", () => {
  assert.equal(glossaryAnchor("Price and volume"), "glossary-price-and-volume");
  assert.equal(glossaryAnchor("Bets and odds"), "glossary-bets-and-odds");
  const anchors = GLOSSARY_GROUPS.map(glossaryAnchor);
  assert.equal(new Set(anchors).size, anchors.length);
  const ui = src("../components/plain/glossary-page.tsx");
  assert.match(ui, /id=\{glossaryAnchor\(group\)\}/);
  assert.match(ui, /href=\{`#\$\{glossaryAnchor\(g\)\}`\}/);
});

test("11. Track record: a long table shows its first rows on a phone, then all on request", () => {
  assert.equal(RECORD_PHONE_ROWS, 8);
  const desk = src("../components/desk.tsx");
  assert.match(desk, /i >= RECORD_PHONE_ROWS && !allRows \? "max-sm:hidden" : ""/);
});

test("12. Related row: every target is a page, never the page itself, two to four each", () => {
  for (const [tab, list] of Object.entries(RELATED)) {
    assert.ok((TAB_IDS as readonly string[]).includes(tab), tab);
    assert.ok(list.length >= 2 && list.length <= 4, tab);
    assert.equal(new Set(list).size, list.length, tab);
    for (const t of list) {
      assert.ok((TAB_IDS as readonly string[]).includes(t), `${tab} → ${t}`);
      assert.notEqual(t, tab);
    }
  }
  assert.deepEqual(relatedOf("markets"), [], "a market page has its own related names");
  assert.equal(Object.keys(RELATED).length, 24, "the changelog says 24 pages");
  const desk = src("../components/desk.tsx");
  assert.match(desk, /<RelatedRow tab=\{tab\} \/>/);
});

test("12. Tickers on Volume spikes and Model lists are real links (open in a new tab works)", () => {
  assert.match(src("../components/spikes.tsx"), /marketLink\(item\.symbol, item\.name\)/);
  assert.match(src("../components/picks.tsx"), /marketLink\(p\.symbol, p\.name\)/);
});
