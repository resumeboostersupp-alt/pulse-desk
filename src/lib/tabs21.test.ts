// tabs21: pages hold still while they load (source checks; the live check measures the shift itself), the sub-tab in
// the address is drawn from the first paint, and the round's "what's missing" additions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { firstView } from "./first-view.ts";
import { ALL_VIEW, viewsOf } from "./page-views.ts";

const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
const comp = (f: string) => read(`../components/${f}`);

test("market header: one row from the small width up, a one-line name row, and the price's age on its own line", () => {
  const desk = comp("desk.tsx");
  const at = desk.indexOf("data-market-header>");
  assert.ok(at > 0);
  const open = desk.slice(desk.lastIndexOf("<div", at), at);
  assert.match(open, /sm:flex-nowrap/, "the price no longer wraps under the name block when the verdict lands");
  const head = desk.slice(at, at + 6000);
  assert.match(head, /className="flex flex-nowrap items-center gap-x-1" data-market-name-row/, "the name row never wraps when the name arrives");
  assert.match(head, /<h1 data-market-h1 className="min-w-0 truncate /);
  // Both header buttons keep their size, so the cut falls on the name.
  assert.equal((head.match(/inline-(?:grid|flex) (?:h-11 w-11|min-h-11) shrink-0/g) ?? []).length, 3);
  const th = comp("ticker-header.tsx");
  const price = th.slice(th.indexOf("export function TickerPrice"), th.indexOf("// ------------------------------------------------------------------ the strip"));
  assert.match(price, /<p className="whitespace-nowrap font-mono text-2xl" data-ticker-price="">\s*<LiveQuote [^>]*showAge=\{false\}/);
  assert.match(price, /<QuoteAge id=\{streamId\} kind=\{market\.kind\} fallback=\{fallback\} className="h-4" \/>/);
  const lq = comp("ui/live-quote.tsx");
  const age = lq.slice(lq.indexOf("export function QuoteAge"), lq.indexOf("export function StreamStatusLine"));
  assert.match(age, /block truncate leading-4/, "one line, cut rather than wrapped");
  assert.match(age, /<PriceAt asOf=\{shown\.asOf\}/, "the same words LiveQuote writes");
});

test("pages that loaded a short line above their method section hold a screen while they read", () => {
  assert.match(comp("dividends-tab.tsx"), /\{load === undefined && <p className="min-h-\[100dvh\] text-sm text-muted" data-dividends-loading="">Loading…<\/p>\}/);
  assert.match(comp("small-deals.tsx"), /\{data === undefined && <p className="min-h-\[100dvh\] text-sm text-muted" data-deals-loading="">Loading…<\/p>\}/);
  const sp = comp("spikes.tsx");
  assert.match(sp, /\{!result && <div aria-hidden="true" className=\{`rounded-xl border border-border bg-bg \$\{SPIKES_ANSWER_HOLD\}`\}/, "the answer line's room is held");
  assert.match(sp, /<AnswerLine\s+className=\{SPIKES_ANSWER_HOLD\}/, "and the line itself keeps that height");
  assert.match(sp, /<section className=\{`rounded-xl border border-primary\/40 bg-surface \$\{result \? "" : "min-h-\[100dvh\]"\}`\}>/);
});

test("Under $10: the business notes are drawn after the price lists", () => {
  const cs = comp("cheap-stocks.tsx");
  assert.match(cs, /<CheapGrowthLists live=\{liveMap\} load=\{growth\} kit=\{kit\} notesApart \/>/);
  const lists = cs.indexOf("<CheapGrowthLists");
  const priceView = cs.indexOf('<View k="price" className="space-y-4">');
  const notes = cs.indexOf("<CheapPriceNotes live={liveMap} load={growth} />");
  assert.ok(lists > 0 && priceView > lists && notes > priceView, "notes come after the price lists");
  const cg = comp("cheap-growth.tsx");
  assert.match(cg, /\{!props\.notesApart && board && notes\.length > 0 && <PriceFlagNotes /, "the lists' own copy stays for other callers");
});

test("the first paint draws the address's sub-tab", () => {
  assert.equal(firstView("equity", "catalysts"), "catalysts");
  assert.equal(firstView("equity", "CATALYSTS"), "catalysts");
  assert.equal(firstView("equity", "all"), ALL_VIEW);
  assert.equal(firstView("equity", "nonsense"), viewsOf("equity")!.fallback, "an unknown key falls back to the default");
  assert.equal(firstView("equity", null), viewsOf("equity")!.fallback);
  assert.equal(firstView("dividends", "method"), "method");
  const route = read("../routes/index.tsx");
  assert.match(route, /initialView=\{typeof search\?\.v === "string" \? search\.v : null\}/);
  const desk = comp("desk.tsx");
  assert.match(desk, /<PageViewsProvider tab=\{tab\} initialView=\{tab === initialTab \? initialView : null\}>/);
  assert.match(comp("ui/page-views.tsx"), /useState<\{ tab: Tab; key: string \}>\(\(\) => \(\{ tab, key: firstView\(tab, initialView\) \}\)\)/);
});
