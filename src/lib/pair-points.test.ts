// kpm192 (register 2027-01-01-kpm192-rule-check-labels and -second-unseen-lot): the points on which two rules for one question can
// pay on different things. The labels are of two blind model readers, saved before the reading was run on them.
//   node --experimental-strip-types --test src/lib/pair-points.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { sameSource } from "./best-price.ts";
import { matchKey, periodYear } from "./bets.ts";
import { kalshiTerms, pairKind, pairParts, polymarketTerms, storedTerms, type PairSide } from "./bet-terms.ts";
import { pairAll, pairPoints, pointSide, pointsOf } from "./pair-points.ts";
import { tsxImports } from "./test-tsx.ts";
import { wholeRules } from "./test-whole-rules.ts";

type Side = [event: string, outcome: string, rule: string, ends: string | null];
type Row = { set: string; kept?: boolean; third?: number; a: string[]; b: string[]; kalshi: Side; polymarket: Side };
const rows = (f: string) => JSON.parse(readFileSync(new URL(`../../data/fixtures/${f}.json`, import.meta.url), "utf8")) as Row[];
const words = (x: Side) => ({ text: x[2], cut: /…$/.test(x[2]), event: x[0], outcome: x[1] });
const side = (x: Side, kalshi: boolean): PairSide => ({ terms: kalshi ? kalshiTerms({ rules_primary: x[2] }) : polymarketTerms({ description: x[2] }), closesAt: x[3], event: x[0], outcome: x[1] });
/** Labels both readers gave; "other" is another question, person or number, which the site's own joining of titles keeps apart. */
const labelOf = (r: Row) => (r.a[0] !== r.b[0] || r.a[0] === "UNCLEAR" ? "not agreed" : r.a[0] === "SAME" ? "same" : ["question", "person", "number"].includes(r.a[1]) ? "other" : "apart");
function count(list: readonly Row[]) {
  const n = { apart: 0, apartOld: 0, apartNow: 0, same: 0, sameNow: 0, sameToldApart: 0, otherNowSiteJoins: 0 };
  for (const r of list) {
    const label = labelOf(r), old = pairParts(side(r.kalshi, true), side(r.polymarket, false), sameSource).filter((d) => d.kind !== "close"), now = pairPoints(words(r.kalshi), words(r.polymarket));
    const accepted = !old.length && !now.length, key = (x: Side) => matchKey(x[0], x[1], periodYear(x[0], x[3]));
    if (label === "apart") { n.apart++; if (!old.length) n.apartOld++; if (accepted) n.apartNow++; }
    if (label === "same") { n.same++; if (accepted) n.sameNow++; if (!old.some((d) => d.kind === "pays") && now.some((d) => d.kind === "pays")) n.sameToldApart++; }
    if (label === "other" && accepted && key(r.kalshi) && key(r.kalshi) === key(r.polymarket)) n.otherNowSiteJoins++;
  }
  return n;
}

test("the second lot, seen by nobody before the reading was fixed: no pair that pays on something else is accepted", () => {
  assert.deepEqual(count(rows("kpm192-pair-labels-2")), { apart: 25, apartOld: 22, apartNow: 0, same: 24, sameNow: 0, sameToldApart: 1, otherNowSiteJoins: 0 });
});

test("the kept third of the first lot, read once and no longer unseen", () => {
  const kept = [...rows("kpm192-pair-labels").filter((r) => r.kept), ...rows("kpm191-pair-labels").filter((r) => r.third === 0)];
  assert.deepEqual(count(kept), { apart: 29, apartOld: 21, apartNow: 0, same: 47, sameNow: 1, sameToldApart: 0, otherNowSiteJoins: 0 });
});

const K = (s: string, event = "Who wins the Alder Prize in 2027?") => ({ text: s, event, outcome: "Ann Lee" });
const both = (k: string, p: string, event?: string) => pairPoints(K(k, event), K(p, event)).map((d) => `${d.kind} ${d.point}`);
const NONE = "If no winner is announced by December 31, 2027, the market resolves to No.";

test("two rules that say the same on every point are left alone; each point is told by kind", () => {
  const w = wholeRules("Ann Lee");
  assert.deepEqual(pairPoints(K(w.kalshi), K(w.polymarket)), []);
  const prize = "If Ann Lee wins the Alder Prize in 2027, then the market resolves to Yes.";
  assert.deepEqual(both(`${prize} If two people share the prize, each of them resolves to Yes. ${NONE}`, `${prize} If two people share the prize, this market will resolve to "Other". ${NONE}`), ["pays shared"]);
  assert.deepEqual(both(`${prize} ${NONE}`, `${prize} If two people share the prize, this market will resolve to "Other". ${NONE}`), ["open shared"]);
  assert.deepEqual(both(prize, prize), ["open shared", "open lastday"]);
  const post = "Next mayor of Alder?", vote = "If Ann Lee wins the election for mayor of Alder, then the market resolves to Yes.", sworn = "If Ann Lee is sworn in as mayor of Alder, then the market resolves to Yes.";
  assert.ok(both(vote, sworn, post).includes("pays office"));
  const acting = "Interim or acting holders do not count.", counts = "An interim or acting holder counts.";
  assert.ok(both(`${sworn} ${acting}`, `${sworn} ${counts}`, post).includes("pays replaced"));
  assert.ok(both(sworn, `${sworn} ${acting}`, post).includes("open replaced"));
});

test("the words say which point is not said, by which exchange, and when only the start of a rule is held", () => {
  const prize = "If Ann Lee wins the Alder Prize in 2027, then the market resolves to Yes.";
  const [d] = pairPoints({ ...K(`${prize} ${NONE}`), cut: true }, K(`${prize} If two people share the prize, this market will resolve to "Other". ${NONE}`));
  assert.equal(d.words, "Polymarket pays nobody when a win is shared. Kalshi's rule we hold does not say what happens with a shared or tied win (we hold only its start).");
});

test("with no rule text held for one of them the two are not shown to be one bet", () => {
  assert.deepEqual(pointsOf({ terms: null, closesAt: null }, { terms: null, closesAt: null }).map((d) => d.kind), ["open"]);
  assert.match(pairPoints(K(""), K("If Ann Lee wins, this resolves to Yes."))[0].words, /no rule text for Kalshi/);
});

test("the stored start and the kept sentences are one text, each sentence once, and a sentence broken off gives way to the whole one", () => {
  const whole = "If two people share the prize, each of them will resolve to Yes.";
  const s = pointSide({ terms: { v: 1, must: "If Ann wins, then Yes.", tie: whole } as PairSide["terms"], closesAt: null, rule: "If Ann wins, then Yes. If two people share the…" });
  assert.deepEqual([s.text, s.cut], [`If Ann wins, then Yes. ${whole}`, true]);
  const alone = pointSide({ terms: null, closesAt: null, rule: "If Ann wins, then Yes. If two people share the…" });
  assert.equal(alone.text, "If Ann wins, then Yes. If two people share the…");
});

test("a point left open is its own kind: under a difference in pay or source, over a later close", () => {
  const s = (rule: string, closesAt: string): PairSide => ({ terms: storedTerms("kalshi", rule, null), closesAt, event: "Who wins the Alder Prize in 2027?", outcome: "Ann Lee", rule });
  const rule = "If Ann Lee wins the Alder Prize in 2027, then the market resolves to Yes.";
  const d = pairAll(s(rule, "2028-06-01T00:00:00Z"), s(rule, "2028-01-01T00:00:00Z"), sameSource);
  assert.deepEqual([...new Set(d.map((x) => x.kind))].sort(), ["close", "open"]);
  assert.equal(pairKind(d), "open");
  assert.equal(pairKind([...d, { kind: "part", words: "" }]), "rules");
  assert.equal(pairKind([...d, { kind: "pays", words: "" }]), "pays");
});

test("the page names the open point and does not call the two one bet", async () => {
  tsxImports();
  const { PairRules } = await import("../components/bet-terms.tsx");
  const html = renderToStaticMarkup(h(PairRules as unknown as ComponentType<Record<string, unknown>>, { diff: ["Neither rule we hold says what happens with a shared or tied win."], kind: "open" }));
  assert.match(html, /Not shown to be the same bet\. Neither rule we hold says what happens with a shared or tied win\./);
  assert.doesNotMatch(html, /two different bets|No difference was seen/);
});
