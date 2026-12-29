// tests round 2: one line for every register entry, "how checked, result" or "not checked, because", for the integrator to join
// with round 1's ledger-of-checks.json (its key "2"). Run: node research/tests/round2-checks.build.mjs CHECK_ROWS.json
// CHECK_ROWS.json is what round2-check-rows.mjs writes. HAND holds what one reader found; the rest follows from the entry's words and rows.
import { readFileSync, writeFileSync } from "node:fs";
const here = (f) => new URL(f, import.meta.url);
const reg = JSON.parse(readFileSync(here("../register.json"), "utf8")).entries;
const rows = JSON.parse(readFileSync(process.argv[2], "utf8")).kinds;
const HAND = JSON.parse(readFileSync(here("./round2-hand.json"), "utf8"));
const known = JSON.parse(readFileSync(here("./round2-known.json"), "utf8")).findings;

// A kind is matched by its whole name; the ones that are plain words too are left to HAND.
const PLAIN = new Set(["entry", "exit", "factor", "game", "pick", "exam", "halt", "crowd"]);
const kindsOf = (text) => Object.keys(rows).filter((k) => !PLAIN.has(k) && new RegExp(`(?<![\\w-])${k}(?![\\w-])`).test(text));
const RULE = /AMENDMENT|not a signal|Descriptive only, with no pass or fail|no test, no cell/i;
const entries = reg.map((e) => {
  const text = JSON.stringify(e), id = e.id;
  if (HAND[id]) return { id, checks: { 2: HAND[id] } };
  const live = /-forward|-live|-shadow/.test(id), ks = kindsOf(text);
  if (RULE.test(text) && !live) return { id, checks: { 2: "not checked, because it is a rule, a repair or a count and forecasts nothing itself; the rows it governs were read under the test it belongs to" } };
  if (live && ks.length) {
    const n = ks.reduce((s, k) => s + rows[k].rows, 0), inputs = ks.reduce((s, k) => s + rows[k].inputsChecked, 0);
    const bad = known.filter((q) => ks.includes(q.kind));
    const tail = bad.length ? `found and explained: ${bad.map((q) => q.why).join("; ")}` : "no input later than its row and no row written after its outcome began";
    return { id, checks: { 2: `every stored row read by the checker (${n.toLocaleString("en-US")} rows of ${ks.join(", ")}; ${inputs.toLocaleString("en-US")} times): ${tail}${ks.some((k) => rows[k].inputsChecked < rows[k].rows) ? "; rows that keep no input time cannot be shown clean from the row" : ""}` } };
  }
  if (live && /crowd|weather|props|kalshi|polymarket|bets?\b/i.test(text) && rows.crowd) return { id, checks: { 2: `the bet rows this test reads were read by the checker (${rows.crowd.rows.toLocaleString("en-US")} rows of crowd): no input later than its row; this test's own judge was not run` } };
  if (live) return { id, checks: { 2: "not checked, because no stored row could be tied to it by name: it has written none yet, or keeps them outside the forward table" } };
  if (ks.length && /descriptive|running/i.test(text) && !/did not pass/i.test(text)) return { id, checks: { 2: `not checked, because its script was not opened this round; the stored rows it names (${ks.slice(0, 4).join(", ")}) were read by the checker` } };
  return { id, checks: { 2: "not checked, because it is not among the passed ones: this round read the code or timing of every passed and partly passed test, and of the live ones. A look at the future usually helps a test, so the ones that failed come last (round 7)" } };
});
writeFileSync(here("./round2-checks.json"), JSON.stringify({ about: "Round 2 of 10, only what was known. One line an entry, to join with ledger-of-checks.json by id.", entries }, null, 1) + "\n");
const c = {};
for (const e of entries) { const k = HAND[e.id] ? "by hand" : e.checks[2].slice(0, 34); c[k] = (c[k] ?? 0) + 1; }
console.log(entries.length, c);
