// cause6: names, register lines, public days, the reading of trial records, big moves both ways, and the page's words. Made-up
// companies and prices, but for the study's own stored counts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as X from "./around.ts";
import { DRUG_DAYS } from "./drug-days.ts";
import { bookOf, makerOf, nameOf } from "./drug-names.ts";
import * as N from "./drug-news.ts";
import * as W from "./drug-words.ts";
import { pOf, resultOf } from "./trial-result.ts";
import type { Board } from "../rise/like.ts";
import { studiedDrug } from "../rise/beside.server.ts";
import { foundWords, saidOf } from "../rise/beside-words.ts";

const book = bookOf([
  { s: "ZZA", n: "Zorvane Therapeutics, Inc. Common Stock", maker: true }, { s: "ZZB", n: "Alphakor Holdings, Inc.", maker: true }, { s: "ZZC", n: "Quillon Diagnostics", maker: true }, { s: "ZZD", n: "Quillon Medical", maker: false },
  { s: "RCEL", n: "AVITA Medical, Inc.", maker: true }, { s: "BMY", n: "Bristol-Myers Squibb Company", maker: true },
]);
test("a register's name finds its company by plain rules, and two that fit are neither", () => {
  assert.deepEqual(makerOf(book, "ZORVANE THERAPS INC", "2025-01-02"), { s: "ZZA", how: "same name" });
  assert.deepEqual(makerOf(book, "ZORVANE", "2025-01-02"), { s: "ZZA", how: "telling part" });
  assert.equal(makerOf(book, "Zorvane Surgical", "2025-01-02"), null, "another trade");
  assert.equal(makerOf(book, "Alpha Kor Tec", "2025-01-02"), null, "words kept apart");
  assert.equal(makerOf(book, "QUILLON", "2025-01-02"), null, "two companies share it");
  assert.equal(makerOf(book, "Avita Corporation", "2025-01-02"), null);
  assert.equal(makerOf(book, "Celgene", "2019-06-01"), null, "not yet bought"); assert.equal(makerOf(book, "Celgene", "2020-06-01")?.s, "BMY");
  assert.equal(nameOf("Novartis Pharms Corp.").full, nameOf("NOVARTIS PHARMACEUTICALS CORPORATION").full);
});
test("register lines: generics, labels and estimated days are left out", () => {
  const sub = (o: object) => ({ submission_status: "AP", submission_status_date: "20250110", ...o });
  const drugs = N.fromDrugs([{ application_number: "NDA1", sponsor_name: "ZORVANE", products: [{ brand_name: "ZOR" }], submissions: [sub({ submission_type: "ORIG" }), sub({ submission_type: "SUPPL", submission_class_code: "EFFICACY" }), sub({ submission_type: "SUPPL", submission_class_code: "LABELING" })] }, { application_number: "ANDA2", sponsor_name: "ZORVANE", submissions: [sub({ submission_type: "ORIG" })] }]);
  assert.deepEqual(drugs.map((e) => [e.kind, e.day, e.what]), [["new-drug", "2025-01-10", "ZOR"], ["new-use", "2025-01-10", "ZOR"]]);
  const trial = (type: string) => ({ protocolSection: { identificationModule: { nctId: "NCT1", briefTitle: "T" }, statusModule: { resultsFirstPostDateStruct: { date: "2025-01-10", type } }, sponsorCollaboratorsModule: { leadSponsor: { name: "Zorvane" } } } });
  assert.equal(N.fromTrials([trial("ACTUAL"), trial("ESTIMATED")]).length, 1);
});
test("a decision counts only beside the company's own paper that session or the next; a posting counts by itself", () => {
  const at = (kind: N.Kind, t: number, id: string): N.Found => ({ kind, maker: "Z", day: "2025-01-10", id, what: "", s: "ZZA", how: "same name", t });
  const { events, untold } = N.eventsOf([at("new-drug", 10, "a"), at("new-drug", 11, "b"), at("rejection", 20, "c"), at("results-posted", 30, "d")], () => [11, 22]);
  assert.deepEqual(events.map((e) => [e.kind, e.t, e.d, e.items.length]), [["new-drug", 11, 10, 2], ["results-posted", 30, 30, 1]]); assert.deepEqual(untold.map((f) => f.id), ["c"]);
  const sold = { kind: "new-drug" as const, maker: "ZORVANE", id: "NDA214783", what: "" };
  assert.equal(N.belong([{ ...sold, day: "2021-07-16" }, { ...sold, day: "2022-07-16" }], book, () => 5).length, 1, "another company held it then");
});
test("a trial's main goals: met, missed, mixed, or not told", () => {
  const g = (...p: string[]) => [{ title: "Pain at week 12", analyses: p.map((pValue) => ({ pValue })) }];
  assert.equal(resultOf(g("<0.0001", "0.03")), "met"); assert.equal(resultOf(g("0.05", ".61")), "missed"); assert.equal(resultOf(g("0.01", "0.4")), "mixed"); assert.equal(resultOf(g("<0.05")), "met"); assert.equal(resultOf([]), "not told");
  assert.equal(resultOf([{ title: "Number with adverse events", analyses: [{ pValue: "0.001" }] }]), "not told"); assert.equal(resultOf([{ title: "HbA1c", analyses: [{ pValue: "0.6", nonInferiorityType: "NON_INFERIORITY" }] }]), "not told"); assert.equal(resultOf(g("0.001"), "OBSERVATIONAL"), "not told");
  assert.equal(pOf(">0.9"), 0.9); assert.equal(pOf("n/a"), null);
  assert.equal(X.together(["met", "not told"]), "met"); assert.equal(X.together(["met", "missed"]), "mixed"); assert.equal(X.together(["not told"]), "not told");
});
test("big moves are found alike up and down, and one that all like stocks made is none", () => {
  const N0 = 60, row = (g: number) => Float64Array.from([10, 10 * g]), make = (g: (i: number) => number): Board => ({ days: ["2025-01-09", "2025-01-10"], syms: Array.from({ length: N0 }, (_, i) => `S${i}`), sector: [], C: Array.from({ length: N0 }, (_, i) => row(g(i))), P: Array.from({ length: N0 }, () => [10, 10]), D: Array.from({ length: N0 }, () => [2e6, 2e6]), have: [] });
  const one = make((i) => (i === 3 ? 1.2 : i === 4 ? 0.8 : 1)), any = () => true;
  assert.deepEqual(X.bigMoves(one, [1, 1], 1, any).map((m) => m.i), [3]); assert.deepEqual(X.bigMoves(one, [1, 1], -1, any).map((m) => m.i), [4]);
  assert.equal(X.bigMoves(make(() => 1.2), [1, 1], 1, any).length, 0);
  const e = X.around({ t: 1, d: 1 }, [10, 12], [10, 11], [1, 1], [1, 1]); assert.ok(Math.abs(e!.move - 0.2) < 1e-12 && Math.abs(e!.open! - 0.1) < 1e-12);
  assert.deepEqual([0.15, 0.05, 0, -0.05, -0.15].map(X.bandOf), ["jumped", "rose", "hardly", "slipped", "fell"]);
});
test("the page's counts are the study's, its words neither advise nor explain", () => {
  const c = JSON.parse(readFileSync(new URL("../../../research/cause/cause6-score.json", import.meta.url), "utf8")).B.day, of = (g: string) => ({ n: c[g].n, jumped: c[g].jumped, fell: c[g].fell, hardly: c[g].hardly });
  assert.deepEqual(W.ALL, { approved: of("approved"), refused: of("rejection"), posted: of("trial posted") });
  assert.doesNotMatch(W.allCases, /NaN|undefined|\bbuy\b|\bsell\b|because|caused/i);
  assert.equal(W.drugText("new-drug", "ZUSDURI"), "The FDA approved Zusduri"); assert.equal(W.drugText("device-approved", "Optune Pax"), "The FDA approved the device Optune Pax");
});
test("each entry stands on an open day beside a rise, with the register's page and day", () => {
  for (const [s, x] of Object.entries(DRUG_DAYS)) for (const [day, l] of Object.entries(x)) { assert.match(day, /^20(19|2[0-256])-/); assert.ok(day <= "2026-12-01"); for (const f of studiedDrug(s, day)!) { assert.ok(f.day <= day); assert.match(f.url, /^https:\/\/(www\.accessdata\.fda\.gov|clinicaltrials\.gov|open\.fda\.gov)\//); } assert.ok(l.length); }
  const drug = studiedDrug("URGN", "2025-06-12"); assert.equal(studiedDrug("URGN", "2025-06-11"), undefined);
  assert.equal(saidOf("URGN", [{ day: "2025-06-12", gain: 0.5, found: "", drug }]), "We found something beside the one rise we could look up."); assert.equal(foundWords("r"), "Company results.");
});
