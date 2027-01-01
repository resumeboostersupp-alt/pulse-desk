import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as C from "./content.ts";
import * as J from "./content-judge.ts";
import * as W from "./content-words.ts";
import { resultsSaid } from "./content.server.ts";

const T = (d: string, h = 21): number => Date.parse(`${d}T${String(h).padStart(2, "0")}:05:00Z`);
const paper = (d: string, end: string, o: Partial<C.Paper> = {}): C.Paper => ({ at: T(d), filed: d, end, up: 1, accruals: -0.02, debt: 0.3, shares: 1e7, sharesOn: d, ...o });
const none: C.Known = { papers: [], releases: [], sales: [], figures: [], split: () => 1 };
/** The evening of 2026-08-04, New York summer time: closed at 20:00 UTC, open again at 13:30. */
const w: C.Window = { before: T("2026-08-04", 20) - 300_000, open: Date.parse("2026-08-05T13:30:00Z"), close: Date.parse("2026-08-05T20:00:00Z"), lo: Date.parse("2025-01-01T05:00:00Z") };
const at = (k: Partial<C.Known>, last = Number.NaN, win = w) => C.valuesAt({ ...none, ...k }, win, last);

test("a report counts only when it was in before the open; the release until the close", () => {
  const before = paper("2026-05-05", "2026-03-31", { accruals: 0, debt: 0.35, shares: 1.1e7 }), now = paper("2026-08-04", "2026-06-30");
  const v = at({ papers: [before, now] }).v; assert.equal(v[2], 1); assert.ok(Math.abs(v[5] - 0.02) < 1e-12); assert.ok(Math.abs(v[6] + 0.05) < 1e-12); assert.ok(Math.abs(v[7] - (1 / 1.1 - 1)) < 1e-12);
  assert.ok(at({ papers: [before, { ...now, at: w.open }] }).v.slice(2, 8).every((x) => Number.isNaN(x)), "a report at the open is too late");
  assert.ok(Number.isNaN(at({ papers: [before, { ...now, at: w.before - 1 }] }).v[2]), "one from before the last close was known already");
  assert.equal(at({ releases: [{ at: w.open, guidance: "RAISED", tone: 0 }] }).v[4], 1); assert.ok(Number.isNaN(at({ releases: [{ at: w.close, guidance: "RAISED", tone: 0 }] }).v[4]));
});
test("a split is no sale of shares, and a paper from the closed years is not read", () => {
  const before = paper("2026-05-05", "2026-03-31"), now = paper("2026-08-04", "2026-06-30", { shares: 2e7 });
  assert.ok(Math.abs(at({ papers: [before, now], split: () => 2 }).v[7]) < 1e-12);
  const early: C.Window = { before: Date.parse("2025-02-04T21:00:00Z"), open: Date.parse("2025-02-05T14:30:00Z"), close: Date.parse("2025-02-05T21:00:00Z"), lo: Date.parse("2025-01-01T05:00:00Z") };
  const v = at({ papers: [paper("2024-11-05", "2024-09-30"), paper("2025-02-04", "2024-12-31", { at: early.before + 1 })], releases: [{ at: T("2024-11-05"), guidance: "NONE", tone: 0.1 }, { at: early.before + 1, guidance: "CUT", tone: 0.5 }] }, 0.2, early).v;
  assert.equal(v[2], 1); assert.ok([v[5], v[6], v[7], v[8]].every((x) => Number.isNaN(x))); assert.equal(C.sidesOf(v)[4], 0, "a cut is in neither group");
});
test("sales growth and its pace come from the new report; the growth known before is the report before's", () => {
  const v = at({ sales: [{ at: T("2026-05-05"), grow: 0.1, now: 0.1, before: 0.2 }, { at: T("2026-08-04"), grow: 0.3, now: 0.26, before: 0.1 }] });
  assert.equal(v.v[0], 0.3); assert.ok(Math.abs(v.v[1] - 0.16) < 1e-12); assert.equal(v.pastGrowth, 0.1);
});
test("sides: better, worse, between, not known; a pair needs both", () => {
  assert.deepEqual(C.sidesOf([0.2, -0.05, 0, 0.01, -1, 0, -0.02, 0.02, -0.15, 0.1]), [1, -1, 0, 1, -1, 0, 1, -1, -1, 1]);
  assert.ok(C.sidesOf(new Array(10).fill(Number.NaN)).every((x) => Number.isNaN(x)));
  assert.equal(C.pairOf(1, 1), 1); assert.equal(C.pairOf(-1, -1), -1); assert.equal(C.pairOf(1, -1), 0); assert.ok(Number.isNaN(C.pairOf(1, Number.NaN)));
});
test("the judge: finds a gap that is there, none that is not, and never 21 sessions after a forecast or tone", () => {
  let s = 5; const u = () => (s = (s * 16807) % 2147483647) / 2147483647, z = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(6.283185307 * u());
  const ev: J.Event[] = Array.from({ length: 6000 }, (_, i) => { const month = 24000 + (i % 48), side = J.NAMES.map(() => (u() < 0.5 ? 1 : -1)), move = 0.11 * z() + 0.04 * side[2]; return { stock: i % 700, month, season: Math.floor(month / 3), late: i % 48 >= 30, base: [z(), z(), z(), z(), z()], past: u() < 0.3 ? Number.NaN : 0.4 * u() - 0.1, side, move, open: 0.6, spy: [0, 0, 0], like: [0.01 * z(), 0.02 * z(), 0.04 * z()], cost: 0.006, year: "2025" }; });
  const r = J.reckon(ev, new Array(200).fill(1), (p) => { const o = p.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]), q: number[] = []; let low = 1; for (let k = o.length - 1; k >= 0; k--) { low = Math.min(low, (o[k][0] * o.length) / (k + 1)); q[o[k][1]] = low; } return q; });
  assert.equal(r.features.profit.big.word, "tells them apart"); assert.equal(r.features.profit.day.word, "moves the average"); assert.ok(Math.abs(r.features.profit.day.gap - 8) < 1);
  for (const n of ["sales", "pace", "debt", "last"]) assert.equal(r.features[n].big.word, "does not tell them apart clearly", n);
  assert.deepEqual(r.rule?.features.map((x: { id: string }) => x.id), ["profit"]); assert.match(r.rule?.word, /^names the side better/);
  for (const [n, f] of Object.entries(r.features)) { assert.equal(f.left.length, /raised|tone/.test(n) ? 2 : 3, n); for (const x of f.left) assert.equal(x.word, "nothing left that pays"); }
});
test("the page's figures are the stored run's, only features that stood apart are told, and the words are plain", () => {
  const r = JSON.parse(readFileSync(new URL("../../../research/cause/round5.json", import.meta.url), "utf8"));
  assert.deepEqual([W.SAID_ALL.days, W.SAID_ALL.rises, W.SAID_ALL.falls], [r.all.n, r.all.jumped, r.all.fell]);
  assert.deepEqual([...W.TOLD], C.IDS.filter((n) => r.features[n].big.word === "tells them apart"));
  const points = JSON.parse(readFileSync(new URL("../../../research/cause/round10.json", import.meta.url), "utf8")).pace.pace;
  for (const n of W.TOLD) { const { better: g, worse: b } = n === "pace" ? points : r.features[n].days, s = W.SAID[n]; assert.deepEqual([s[1], s[2], s[3], s[5], s[6], s[7]], [g.n, g.jumped, g.fell, b.n, b.jumped, b.fell], n); }
  const days = [{ day: "2026-08-05", up: true, said: "SPg" }, { day: "2026-05-06", up: false, said: "PR" }];
  assert.equal(W.daySaid(days[1]), "profit per share above the same quarter a year before; a raised forecast"); assert.equal(W.oftenOf(days).length, 4);
  assert.deepEqual(W.oftenOf([days[1]]).map((x) => [x.rises, x.falls]), [["73", "45"], ["81", "29"]]);
  assert.doesNotMatch(`${W.saidIntro("ABC")} ${W.saidSmall} ${W.TOLD.map((n) => W.SAID[n].join(" ")).join(" ")}`, /NaN|undefined|Infinity|\bbuy\b|\bsell\b|chance of|will rise/i);
});
test("the list: a stock's newest big results days, four at most, none from the closed years", async () => {
  const { CONTENT_DAYS } = await import("./content-days.ts"); assert.deepEqual(resultsSaid("NOSUCH"), []);
  for (const l of CONTENT_DAYS.split("\n")) { assert.match(l, /^[A-Z.]+:[0-9a-z]{3}[+-][sgpmrt]+(,[0-9a-z]{3}[+-][sgpmrt]+)*$/i); const d = resultsSaid(l.slice(0, l.indexOf(":"))); assert.ok(d.length >= 1 && d.length <= 4); for (const x of d) assert.ok(x.day >= "2019-01-01" && x.day <= "2026-12-01" && !/^202[34]/.test(x.day), x.day); assert.deepEqual(d.map((x) => x.day), d.map((x) => x.day).sort().reverse()); }
});
test("what a visitor sees", async () => {
  const { tsxImports, wordsOf } = await import("../test-tsx.ts"); tsxImports();
  const [{ ResultsDays }, { createElement }, { renderToStaticMarkup }] = await Promise.all([import("../../components/results-days.tsx"), import("react"), import("react-dom/server")]);
  const t = wordsOf(renderToStaticMarkup(createElement(ResultsDays, { symbol: "ABC", last: null, said: [{ day: "2026-08-05", up: false, said: "p" }] })));
  assert.match(t, /^When results came out What the results said on the newest days they moved ABC 15%/); assert.match(t, /Aug 5, 2026, a fall: profit per share below the same quarter a year before\./); assert.match(t, /a year before 36 69 /);
  assert.equal(wordsOf(renderToStaticMarkup(createElement(ResultsDays, { symbol: "ABC", last: null, said: [] }))), "");
});
