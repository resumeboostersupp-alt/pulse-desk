// kpm5 item 2: how often the difference finder (bet-terms.ts pairParts) is right about two listings paying on the same
// thing. 410 real pairs of stored rules, read and labelled by one reader from the two rules alone, before the finder was
// run on them: 170 the finder was then mended on ("built"), 120 labelled after the mend ("held"), and 120 the site had
// itself matched ("matched"). Labels are of what the two pay on; a different stated close is not a different bet.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pairDifferences, pairKind, pairParts, paysApart, storedTerms } from "./bet-terms.ts";
import { sameSource } from "./best-price.ts";
import { comparable, pairCheckOf } from "./best-bets.ts";
import { compareVenues } from "./bet-value.ts";

type Listing = [event: string, outcome: string, rule: string, closes: string | null];
type Row = [set: "built" | "held" | "matched", label: string, kalshi: Listing, polymarket: Listing];
const ROWS = JSON.parse(readFileSync(new URL("../../data/fixtures/kpm5-pair-labels.json", import.meta.url), "utf8")) as Row[];
const side = (venue: string, [event, outcome, rule, closesAt]: Listing) => ({ terms: storedTerms(venue, rule, null), closesAt, event, outcome });
const partsOf = (r: Row) => pairParts(side("kalshi", r[2]), side("polymarket", r[3]), sameSource);
/** The same question on both, on different terms: another day, edge, hour, fact or office. */
const TERMS = new Set(["date", "date1", "edge", "time", "fact-office", "fact-role", "fact-announce"]);

test("on 410 labelled pairs no same bet is called another bet, and nearly every difference in terms is found", () => {
  const n: Record<string, [number, number]> = {};
  const wrong: string[] = [];
  for (const r of ROWS) {
    const kind = r[1] === "same" ? "same" : TERMS.has(r[1]) ? "terms" : null;
    if (!kind) continue;
    const apart = partsOf(r).some((d) => d.kind === "pays");
    const c = (n[`${r[0]} ${kind}`] ??= [0, 0]);
    c[0] += 1;
    if (apart) c[1] += 1;
    if (kind === "same" && apart) wrong.push(`${r[2][0]}: ${r[2][1]}`);
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual(n, { "built same": [51, 0], "built terms": [28, 26], "held same": [17, 0], "held terms": [22, 20], "matched same": [120, 0] });
});

test("a later stated close is its own kind, never another bet", () => {
  const seen = ROWS.filter((r) => r[1] === "same").map((r) => pairKind(partsOf(r)));
  assert.ok(seen.filter((k) => k === "close").length > 80);
  assert.ok(!seen.includes("pays"));
  const s = (closesAt: string) => ({ terms: storedTerms("kalshi", "If X wins the 2027 race, then the market resolves to Yes.", null), closesAt });
  const d = pairParts(s("2028-01-01T00:00:00Z"), s("2027-01-01T00:00:00Z"), sameSource);
  assert.deepEqual(d.map((x) => x.kind), ["close"]);
  assert.deepEqual(pairDifferences(s("2028-01-01T00:00:00Z"), s("2027-01-01T00:00:00Z"), sameSource), d.map((x) => x.words));
});

test("the days, edges and hours read: a game's start is no last day, a name without a year takes the one nearest the close", () => {
  const k = (rule: string, outcome = "", closesAt: string | null = null) => ({ terms: storedTerms("kalshi", rule, null), closesAt, event: "", outcome });
  const p = (rule: string, outcome = "", closesAt: string | null = null) => ({ terms: storedTerms("polymarket", rule, null), closesAt, event: "", outcome });
  assert.deepEqual(paysApart(k("If A wins the game originally scheduled for Dec 31, 2026 at 5:00 PM EST, then the market resolves to Yes."), p("This market will resolve to Yes if A wins the game on January 2, 2027.")), []);
  assert.deepEqual(paysApart(k("If X leaves before Jan 1, 2027, then the market resolves to Yes."), p("This market will resolve to Yes if X leaves by the specified date, 11:59 PM ET.", "December 31", "2027-01-01T04:59:00Z")), []);
  assert.match(paysApart(k("If X leaves before Jan 1, 2029, then the market resolves to Yes."), p("This market will resolve to Yes if X leaves by the specified date, 11:59 PM ET.", "December 31", "2027-01-01T04:59:00Z")).join(), /Dec 31, 2028 on Kalshi and Dec 31, 2026 on Polymarket/);
  assert.deepEqual(paysApart(k("If the score is above 88 on Jan 11, 2027 at 10:00 AM ET, then the market resolves to Yes.", "Above 88"), p("This market will resolve to Yes if the score is at least the specified number at 10:00 AM ET on January 11, 2027.", "88+")), ["Exactly 88 is Yes on Polymarket and No on Kalshi."]);
});

test("two bets are never one bet to the pages: no lock-in check passes and neither side is called cheaper", () => {
  const close = "2027-01-11T15:00:00Z";
  const same = { settles: "Rotten Tomatoes", closesAt: close };
  assert.equal(comparable(same, same).verdict, "same");
  const c = comparable(same, same, ["Exactly 88 is Yes on Polymarket and No on Kalshi."]);
  assert.equal(c.verdict, "differ");
  assert.equal(c.words, "Not the same bet. Exactly 88 is Yes on Polymarket and No on Kalshi.");
  const check = pairCheckOf(null, new Map([["K", ["Exactly 88 is Yes on Polymarket and No on Kalshi."]]]))({ id: "K", ...same }, same);
  assert.deepEqual([check.same, check.apart], [false, true]);
  const now = Date.now();
  const at = new Date(now).toISOString();
  const pick = (over: object) => ({ breakEven: 0.5, seenAt: at, there: { venue: "polymarket", ask: 0.4, fee: 0, cost: 0.4, seenAt: at, ...over } });
  assert.equal(compareVenues(pick({}), "kalshi", now).state, "cheaper");
  assert.equal(compareVenues(pick({ check }), "kalshi", now).state, "apart");
});
