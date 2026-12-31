// earn11: which papers stand as a sign, what came afterwards, and the words a visitor reads. Made-up companies only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Line } from "./numbers-page.ts";
import { signResults } from "./sign-results.ts";
import { ws1Part2, ws2Results, ws3Results, ws4Results } from "./said-results.ts";
import { MOST_LINES, SAID, aboutAnother, assembleSigns, papersSay, quoted, signWords, withoutSaid, type AnySign, type Paper, type SaidSign } from "./signs.ts";

const p = (accession: string, form: string, filed: string, period: string | null = null, items = ""): Paper => ({ accession, form, filed, period, items });
const say = (papers: Paper[], from = "2025-12-31", asOf = "2026-12-31") => papersSay(papers, from, asOf, (a) => `https://example.test/${a}`), day = (d: string) => d;
const line = (kind: Line["kind"]): Line => ({ kind, from: { end: "2025-09-30", x: 14, day: "2025-11-05", url: null }, to: { end: "2026-09-30", x: 5, day: "2026-11-05", url: "https://example.test/q" } });
const first = (xs: readonly AnySign[]): AnySign => { const x = xs[0]; assert.ok(x); return x; };

test("a late notice: put right only by the report of the same time, and never guessed", () => {
  const nt = p("a", "NT 10-K", "2026-03-31", "2025-12-31");
  const right = say([nt, p("b", "10-Q", "2026-04-02", "2025-12-31"), p("c", "10-K", "2026-04-14", "2025-12-31"), p("d", "10-K/A", "2026-04-02", "2025-12-31")]).signs;
  assert.equal(right.length, 1); assert.deepEqual(right[0]?.after, { form: "10-K", day: "2026-04-14", url: "https://example.test/c" });
  assert.match(signWords(first(right), day, "2026-12-31").then, /^The report came on 2026-04-14, 14 days after this notice\.$/);
  const waiting = say([nt, p("c", "10-K", "2026-04-14", "2024-12-31")]).signs; assert.equal(waiting[0]?.after, null); assert.match(signWords(first(waiting), day, "2026-12-31").then, /We had not seen that report by 2026-12-31/);
  for (const papers of [[p("a", "NT 10-K", "2026-03-31", null), p("c", "10-K", "2026-04-14", "2025-12-31")], [nt, p("c", "10-K", "2026-04-14", null)]]) { const s = say(papers).signs; assert.equal(s[0]?.after, null); assert.match(signWords(first(s), day, "2026-12-31").then, /We cannot tell/); }
  assert.deepEqual(say([p("a", "NT 10-K/A", "2026-03-31", "2025-12-31")]).signs, [], "a changed notice is no new notice");
  assert.equal(say([p("a", "NT 10-Q", "2026-05-15", "2026-03-31"), p("b", "10-Q", "2026-05-15", "2026-03-31")]).signs[0]?.after?.form, "10-Q", "the same day counts");
});

test("withdrawn figures: a changed report is named, and that we did not check it; a heading is not found inside another number", () => {
  const s = say([p("a", "8-K", "2026-08-01", null, "4.02,9.01"), p("b", "10-Q/A", "2026-07-01"), p("c", "10-K/A", "2026-09-10")]).signs;
  assert.equal(s[0]?.after?.day, "2026-09-10"); assert.match(signWords(first(s), day, "2026-12-31").then, /did not check/);
  assert.deepEqual(say([p("a", "8-K", "2026-08-01", null, "14.02,4.021")]).signs, []);
});

test("papers of 2023 and 2024, and older than the days looked at, are never read", () => {
  assert.deepEqual(say([p("a", "NT 10-K", "2024-04-01", "2023-12-31"), p("b", "8-K", "2023-04-01", null, "4.02")], "2022-01-01").signs, []);
  assert.deepEqual(say([p("a", "NT 10-K", "2025-12-31", "2025-09-30"), p("b", "8-K", "2027-01-01", null, "4.02")]).signs, []);
});

test("ordinary papers never stand alone; exchange notices and debt due sooner never stand at all; at most four lines", () => {
  const ordinary = [p("a", "8-K", "2026-02-01", null, "4.01"), p("b", "S-3", "2026-03-01"), p("c", "424B5", "2026-04-01"), p("d", "8-K", "2026-05-01", null, "3.01,2.04")];
  assert.equal(assembleSigns("Made Up", say(ordinary), null), null);
  const one = assembleSigns("Made Up", say([...ordinary, p("e", "NT 10-Q", "2026-05-15", "2026-03-31"), p("f", "8-K", "2026-06-01", null, "4.02")]), { lines: [line("cash-low"), line("gross-better"), line("shares-more")], unread: ["shares-fewer", "sales-slower"] });
  assert.ok(one); assert.deepEqual(one.signs.map((s) => s.kind), ["cash-low", "withdrawn", "late"], "newest first"); assert.deepEqual(one.ordinary.map((o) => o.kind), ["auditor"]); assert.ok(one.signs.length + one.ordinary.length <= MOST_LINES);
  assert.deepEqual(one.good.map((l) => l.kind), ["gross-better"], "the good stands beside it"); assert.deepEqual(one.unread, ["shares-fewer"]); assert.equal(JSON.stringify(one).includes("score"), false);
  assert.equal(assembleSigns("Made Up", say([p("e", "NT 10-Q", "2026-05-15", "2026-03-31")]), null)?.unread, null);
});

test("a company's own sentence is no sign until its finder passed", () => {
  assert.equal(signResults.weak.answer, "too few to tell"); assert.deepEqual([ws1Part2.answer, ws2Results.answer], ["did not pass", "did not pass"]);
  assert.deepEqual([ws3Results.sign, ws4Results.sign].sort(), [...SAID].sort()); for (const r of [ws3Results, ws4Results]) { assert.equal(r.answer, "passed"); assert.ok(r.right / r.taken >= r.bar.right && r.right / r.there >= r.bar.found && r.taken >= r.bar.least && r.there >= r.bar.least); }
  const round12 = JSON.parse(readFileSync(new URL("../../../research/earn/round12.json", import.meta.url), "utf8")); for (const [k, r] of Object.entries({ ws1Part2, ws2Results, ws3Results, ws4Results })) { const { wrong, missed, ...rest } = round12[k]; assert.deepEqual(rest, JSON.parse(JSON.stringify(r))); assert.equal(wrong.length, r.taken - r.right); assert.equal(missed.length, r.there - r.right); }
  const whole = JSON.parse(readFileSync(new URL("../../../research/earn/round11.json", import.meta.url), "utf8")); assert.deepEqual(JSON.parse(JSON.stringify(signResults.weak)), whole.weak); assert.equal(signResults.judged, whole.judged);
});

const said = (kind: SaidSign["kind"], over: Partial<SaidSign> = {}): SaidSign => ({ kind, paper: { form: "10-K", day: "2026-03-30", url: "https://example.test/k" }, quote: "There is substantial doubt.", after: null, again: null, ...over });
test("a company's own sentence: its words, its report, and what the newest later report holds; no more than four signs", () => {
  const later = { form: "10-Q", day: "2026-11-05", url: "https://example.test/q" };
  assert.match(signWords(said("doubt"), day, "2026-12-31").what, /^Its yearly report of 2026-03-30 says: "There is substantial doubt\."/); assert.match(signWords(said("doubt"), day, "2026-12-31").then, /not read a later report/);
  assert.match(signWords(said("weak", { after: later }), day, "2026-12-31").then, /found no such sentence in its report of 2026-11-05/); assert.match(signWords(said("weak", { again: later }), day, "2026-12-31").then, /did not check if they say/);
  const one = assembleSigns("Made Up", say([p("e", "NT 10-Q", "2026-05-15", "2026-03-31"), p("f", "8-K", "2026-06-01", null, "4.02")]), { lines: [line("cash-low")], unread: [] }, [said("doubt"), said("weak")]);
  assert.ok(one); assert.equal(one.signs.length, MOST_LINES); assert.deepEqual(withoutSaid(one)?.signs.map((s) => s.kind), ["cash-low", "withdrawn", "late"]);
  const only = assembleSigns("Made Up", say([]), null, [said("doubt")]); assert.ok(only); assert.equal(withoutSaid(only), null, "switched off, nothing is left of it");
  assert.equal(quoted("There is  doubt."), "There is doubt."); assert.match(quoted("x".repeat(400)), / …$/); assert.match(quoted("cut off in the"), / …$/);
});
test("doubt about somebody else names nobody", () => {
  assert.equal(aboutAnother("These factors raise substantial doubt about TeraMade's ability to continue as a going concern.", "TeraMade Inc."), false);
  assert.equal(aboutAnother("These factors raise substantial doubt about TeraMade's ability to continue as a going concern.", "Other Holdings"), true);
  assert.equal(aboutAnother("There is substantial doubt about the Company's ability to continue as a going concern.", null), false);
  assert.equal(aboutAnother("OUR LARGEST TENANT HAS DETERMINED THAT THERE IS SUBSTANTIAL DOUBT.", "Made Up"), true);
});
