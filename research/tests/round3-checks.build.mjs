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
  "2026-12-14-learn1-wl-model-history": "checked: run again on prices as they traded by two programs that agree to the last digit; it still did not pass",
  "2026-12-21-learn8-rating-base-rates": "checked in part: the Signal card's shares were run again on prices as they traded by two programs that agree, on a longer list of stocks and funds than the older run had; the likely laggards cannot be compared, because that list holds many bond funds",
  "2026-12-21-learn8-formula-fair-ties": "checked: run again on prices as they traded by two programs that agree; the reading stands at 20 and at 60 sessions",
  "2026-12-08-explosive4-stocks-history": "checked: run again on prices as they traded by two programs that agree; every bar is still met",
  "2026-12-13-explosive4-contraction-ablation": "checked: run again on prices as they traded by two programs that agree; still no measurable help",
  "2026-12-14-m9-explosive4-earnings-short-ablation": "checked: run again on prices as they traded by two programs that agree; both readings stand",
  "2026-12-14-explosive-closes-only": "checked in part: its history figures were run again on prices as they traded; its open forward record was not read",
  "2026-12-07-squeeze-v2-history": "checked: run again on prices as they traded; three targets read as before in two programs, and for +50% within 20 sessions the two programs differ, because the site's own fit broke in two months",
  "2026-12-31-tests3c-win-rate-and-base-rates-on-traded-prices": "checked: two programs written apart agree to the last digit",
  "2026-12-31-tests3c-big-moves-and-squeeze-on-traded-prices": "checked: two programs written apart agree but for one squeeze target, reported in both ways",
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
