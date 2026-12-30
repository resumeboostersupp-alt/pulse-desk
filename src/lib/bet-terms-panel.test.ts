// kpm4: the panel "Before you trust this bet" as a visitor sees it.
//   node --experimental-strip-types --test src/lib/bet-terms-panel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { kalshiTerms } from "./bet-terms.ts";
import { tsxImports } from "./test-tsx.ts";

tsxImports();
const { BetTerms, PairRules } = await import("../components/bet-terms.tsx");
const html = (c: unknown, props: Record<string, unknown>) => renderToStaticMarkup(h(c as ComponentType<Record<string, unknown>>, props)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const rule = "If Alice wins the race, then the market resolves to Yes.";

test("what is not said is named, never filled in; a clash comes first", () => {
  const out = html(BetTerms, { venue: "kalshi", terms: kalshiTerms({ rules_primary: rule }), closesAt: "2028-11-07T15:00:00Z", clash: ["The name and the rule differ."], url: "https://x" });
  assert.match(out, /Before you trust this bet The name and the rule differ\. What must happen “If Alice wins/);
  assert.match(out, /Trading stops by Nov 7, 2028, 10:00 AM ET/);
  assert.match(out, /The rules we hold do not say: who decides, or from which source; a tie; an event called off or moved;/);
});

test("with no listing the stored sentence stands and is called only the start; with nothing, that is said", () => {
  assert.match(html(BetTerms, { venue: "kalshi", terms: undefined, rule, closesAt: null }), /If Alice wins.*Only the start of the rules is stored, and it does not say/);
  assert.match(html(BetTerms, { venue: "kalshi", terms: null, closesAt: null }), /No rule of this bet is stored here/);
  assert.match(html(BetTerms, { venue: "kalshi", terms: undefined, rule, closesAt: null, reading: true }), /^ ?What must happen: If Alice wins the race/);
});

test("two rules side by side: differences by name, and none seen is not called proof", () => {
  assert.match(html(PairRules, { diff: ["Kalshi's stated close is 372 days later."] }), /stored rules differ: Kalshi/);
  assert.match(html(PairRules, { diff: [] }), /not proof/);
  assert.match(html(PairRules, { diff: undefined }), /may differ/);
});
