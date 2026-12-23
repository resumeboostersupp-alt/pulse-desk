// tabs27: every tab, next round. Source rules for the parts a unit test cannot render (run by scripts/tabs27-suite.test.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const comp = (p: string) => read(`src/components/${p}`);

test("the lines above a market page's Signal card are drawn from the first paint, each at a fixed height", () => {
  const live = comp("marketstack-live.tsx");
  assert.match(live, /const LINE = "mt-1 h-5 truncate /);
  assert.match(live, /if \(live === undefined\) return <p className=\{LINE\}/);
  assert.match(live, /No Marketstack price: \$\{live\.why\}/, "no bar says why");
  const facts = comp("marketstack-views.tsx");
  assert.match(facts, /if \(!f\) return <Fold summary="Marketstack facts" hint=\{f === undefined \? "reading…" : "could not be read just now"\} hintLine/);
  assert.equal(facts.match(/hintLine className=\{FACTS_FOLD\}/g)?.length, 2, "the read and unread rows are the same height");
  const check = comp("price-check.tsx");
  assert.match(check, /if \(view === undefined\) return <p className=\{`\$\{LINE\} text-muted`\} data-price-check="reading">/);
  assert.doesNotMatch(check.slice(check.indexOf("tabs27")), /return null/);
});

test("a phone sees one button under a cut list: the list's own 'more' waits until the short list is open", () => {
  const list = comp("ui/phone-list.tsx");
  assert.match(list, /\{after && <div className=\{cut \? "max-sm:hidden" : ""\}>\{after\}<\/div>\}/);
  assert.match(comp("model-page.tsx"), /open=\{linked\}/, "a link to one test opens the list it is in");
  for (const f of ["screener-best.tsx", "model-page.tsx", "buying-windows.tsx", "cheap-context.tsx"]) assert.match(comp(f), /<PhoneList [^>]*after=\{/, f);
});

test("NFL cards: games still to play come before finished ones, on both sub-tabs", () => {
  assert.match(comp("nfl-desk.tsx"), /\[\.\.\.inOrder\.toPlay, \.\.\.inOrder\.finished\]\.map/);
  assert.match(comp("desk.tsx"), /\[\.\.\.board\.games\.filter\(\(g\) => g\.state !== "post"\), \.\.\.board\.games\.filter\(\(g\) => g\.state === "post"\)\]\.map/);
});

test("the board's first-n lists equal the full sort, and shortened cities are spelled as before", async () => {
  const { firstBy } = await import("./bets-board.ts");
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 40;
  for (let k = 0; k < 40; k++) {
    const rows = Array.from({ length: k * 3 }, (_, i) => ({ v: rnd(), i }));
    const order = (a: { v: number; i: number }, b: { v: number; i: number }) => b.v - a.v;
    assert.deepEqual(firstBy(rows, order, 6), [...rows].sort(order).slice(0, 6), "ties keep the list's own order");
  }
  assert.deepEqual(firstBy([3, 1, 2], (a, b) => a - b, 0), []);
  const { spellCities } = await import("./bet-media/teams.ts");
  for (let k = 0; k < 2; k++) {
    assert.equal(spellCities("Los Angeles L vs Los Angeles C", "KXNBAGAME-1"), "Los Angeles Lakers vs Los Angeles Clippers");
    assert.equal(spellCities("Chicago WS wins", "KXMLBGAME-1"), "Chicago White Sox wins");
    assert.equal(spellCities("Los Angeles Lakers", "KXNBAGAME-1"), "Los Angeles Lakers");
    assert.equal(spellCities("Los Angeles L", "KXFED-1"), "Los Angeles L");
  }
});

test("the parts the check after tabs26 saw move hold their place", () => {
  assert.match(comp("econ-calendar.tsx"), /min-h-\[36rem\] text-sm text-muted">Reading the agency schedules/);
  assert.match(comp("fed-money.tsx"), /href=\{NYFED_RATES_PAGE\} hold="min-h-\[40rem\]"/);
  assert.match(comp("revenue-lag-body.tsx"), /min-h-\[100dvh\] text-sm text-muted">Reading the latest filed revenue/);
  assert.match(comp("dividends-tab.tsx"), /onMethod \? "min-h-\[32\.5rem\] sm:min-h-\[3rem\]"/);
  assert.match(comp("desk.tsx"), /min-h-\[44rem\] text-sm text-muted">Checking whether the S&P/);
});

test("Kalshi's questions do not wait for the board; a silent coin stream is made up for in 1.5 s", () => {
  // tabs28: the list no longer waits for the board at all (tabs28.test.ts), so there is nothing to start beside it.
  assert.match(read("src/lib/bets.functions.ts"), /attachMarksAtHand\(sql, page\.rows\)/);
  assert.match(read("src/lib/use-live-prices.ts"), /export const COIN_FIRST_MS = 1_500;/);
});
