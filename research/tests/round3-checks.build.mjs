// tests round 3 (the right answer key): one line for every register entry, to join with ledger-of-checks.json (its key "3").
//   node --experimental-strip-types research/tests/round3-checks.build.mjs <key out.json>
import { readFileSync, writeFileSync } from "node:fs";
import { PRICE_BASIS } from "../../src/lib/tests2/price-basis.ts";
import { verdictFor } from "../../src/lib/test-ledger.ts";
const here = (f) => new URL(f, import.meta.url), reg = JSON.parse(readFileSync(here("../register.json"), "utf8")).entries;
const key = JSON.parse(readFileSync(process.argv[2], "utf8")).kinds, n = (k) => `${key[k].agree} of ${key[k].checked}`;
const HAND = {
  "2026-12-30-algo29-score-chance-history": `checked by round3_key.py: ${n("nfl")} NFL and ${n("nhl")} NHL final scores agree with the plays or goals counted one by one and with the separate tables`,
  "2026-12-30-algo29-before-start-history": `checked in part: it uses the same games and final scores as 2026-12-30-algo29-score-chance-history (${n("nfl")} NFL and ${n("nhl")} NHL scores agree)`,
  "2026-12-08-swing-setups-history": `checked: ${n("swing")} trades shown on the site agree in exit day, ending, result and lead over SPY; its $5 line was run again on prices as they traded by two programs, and its verdict stands`,
  "2026-12-27-buys1-strict-buy-history": "checked: run again on prices as they traded by two programs that agree; −0.19% over SPY, not −0.26%; the verdict stands",
  "2026-12-27-buys1-signal-buy-why": "checked in part: every BUY, the strong and the other ones were run again on prices as they traded by two programs that agree; no lead either way. The other splits were not run again",
  "2026-12-31-tests3-strict-buy-history-on-traded-prices": "checked: two programs written apart agree, and four planted mistakes each moved the figures",
  "2026-12-31-tests3-older-buy-and-swing-on-traded-prices": "checked: two programs written apart agree; the random draws are in the first only",
  "2026-12-31-tests3-answer-key-check": "checked: seven planted mistakes, one a kind, were each caught",
};
const files = new Map();
for (const m of readFileSync(here("../../src/lib/test-ledger.ts"), "utf8").matchAll(/^ {2}"([^"]+)": \{\s*file: "([^"]+)"/gm)) files.set(m[1], m[2]);
const entries = [];
for (const e of reg) {
  const id = e.id, text = JSON.stringify(e), v = (await verdictFor(id, reg).catch(() => ({ verdict: null }))).verdict;
  const basis = PRICE_BASIS[files.get(id)]?.basis;
  const say = HAND[id]
    ?? (v === "running" || v === "not yet run" ? "not checked, because it is still open or has no result: what it holds is left out of this round by rule"
    : v === "void" || v === "withdrawn" ? "not checked, because it was set aside and nothing rests on it"
    : /-(rule|amendment|feed|repair|v\d+-rule|judge-rows|rows)$/.test(id) || /AMENDMENT|not a signal/.test(text) ? "not checked, because it is a rule, a repair or a count and has no outcome of its own"
    : basis === "later splits" ? "not checked, because its price level still stands on prices later splits had changed: named in price-basis.ts and next in line to be run again"
    : basis === "later splits, measured" ? "checked in round 2: run again on prices as they traded; both figures are on the page"
    : /kalshi|polymarket|\bbets?\b|weather|props/i.test(id) ? "not checked, because the settled results of its bets are not in a second file on this Mac, and the ones held here belong to tests that are still open"
    : "not checked, because its own outcomes were not opened one by one; the stored prices, dividends and trading days that stock outcomes rest on were sampled");
  entries.push({ id, checks: { 3: say } });
}
writeFileSync(here("./round3-checks.json"), JSON.stringify({ about: "Round 3 of 10, the right answer key. One line an entry, to join with ledger-of-checks.json by id.", entries }, null, 1) + "\n");
const c = {}; for (const e of entries) { const k = e.checks[3].slice(0, 60); c[k] = (c[k] ?? 0) + 1; }
console.log(entries.length, c);
