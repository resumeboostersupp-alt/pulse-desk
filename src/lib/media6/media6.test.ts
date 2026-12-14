// media6's pure parts: the targeted text, the word-list reader (with made-up lists: the real dictionary is never in the
// repository), the newsroom copy and the scorer check's arithmetic. SYNTHETIC headlines unless named.
//   node --experimental-strip-types --test src/lib/media6/media6.test.ts
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { companyEntity, coinEntity } from "../sentiment-core/index.ts";
import { targetText } from "./target.ts";
import { LEX_GRID, lexiconStance } from "./lexicon.ts";
import { newsroomNewsRows } from "./newsroom-rows.ts";
// Loaded by a computed path so the type check does not walk the plain-JavaScript run script.
const EVAL = new URL("../../../scripts/media6-eval.mjs", import.meta.url).href;
const { mcnemar, passes, score } = (await import(EVAL)) as {
  mcnemar: (truth: string[], a: string[], b: string[]) => { aOnly: number; bOnly: number; p: number };
  passes: (chosen: { n: number; macroF1: number; wrongWay: number }, rules: { macroF1: number; wrongWay: number }) => { verdict: string; why: string };
  score: (rows: Array<[string, string]>) => { n: number; accuracy: number; macroF1: number; wrongWay: number };
};

const NV = companyEntity("NVDA", "NVIDIA Corporation");
const AMD = companyEntity("AMD", "Advanced Micro Devices, Inc.");

test("targeting keeps the part about the asset and drops a part about another company", () => {
  assert.equal(targetText("Nvidia rises while AMD falls", NV).text, "Nvidia rises");
  assert.equal(targetText("Nvidia rises while AMD falls", AMD).text, "AMD falls");
  const r = targetText("AMD stock sinks after Nvidia unveils new chip", AMD);
  assert.equal(r.text, "AMD stock sinks");
  assert.equal(r.targeted, true);
  assert.equal(targetText("Bitcoin slides as Ethereum ETF sees record inflows", coinEntity("ETH")!).text, "Ethereum ETF sees record inflows");
});

test("targeting never cuts a headline that names only the asset, or names it in every part, or not at all", () => {
  for (const t of ["Tesla falls as Musk sells shares", "Nvidia: shares jump after upgrade", "Apple and Nvidia lead gains", "Chip stocks slide as rates rise"]) {
    const r = targetText(t, NV);
    assert.equal(r.targeted, false, t);
    assert.equal(r.text, t);
  }
});

const LISTS = { positive: new Set(["PROFITABLE", "GAIN", "STRONG", "ACHIEVE"]), negative: new Set(["LOSS", "LOSSES", "WEAK", "LAWSUIT", "DECLINE"]) };
const S = { tau: 1, negateBoth: false, intens: 1.5 };

test("the word-list reader: plus and minus words, negation, intensifiers, questions and bare price moves", () => {
  assert.equal(lexiconStance("Acme posts strong quarter", null, LISTS, S).stance, "positive");
  assert.equal(lexiconStance("Acme faces lawsuit over losses", null, LISTS, S).stance, "negative");
  assert.equal(lexiconStance("Acme is not profitable yet", null, LISTS, S).stance, "negative");
  // negateBoth decides whether "no losses" flips.
  assert.equal(lexiconStance("Acme reports no losses", null, LISTS, S).stance, "negative");
  assert.equal(lexiconStance("Acme reports no losses", null, LISTS, { ...S, negateBoth: true }).stance, "positive");
  assert.equal(lexiconStance("Is Acme strong enough?", null, LISTS, S).stance, "neutral");
  // "declines" is a price word on the site's list, so a bare move is not tone.
  assert.equal(lexiconStance("Acme stock declines 4%", null, LISTS, S).stance, "neutral");
  const r = lexiconStance("Acme posts very strong quarter", "A weak note in the summary.", LISTS, { ...S, tau: 1.2 });
  assert.equal(r.score, 1);
  assert.equal(r.stance, "neutral");
  assert.equal(LEX_GRID.length, 16);
});

test("newsroom copy: recent items with a day of their own, the ticker as a high-confidence tag, the company's own voice", () => {
  const now = Date.parse("2026-12-14T15:00:00Z");
  const rows = newsroomNewsRows(
    [
      { title: "Zeta Robotics wins a contract", url: "http://www.zeta.example/news/a", day: "2026-12-10", summary: "Written for this test." },
      { title: "Zeta Robotics old news", url: "https://www.zeta.example/news/b", day: "2026-10-01", summary: "" },
      { title: "Zeta Robotics undated", url: "https://www.zeta.example/news/c", day: null, summary: "" },
    ],
    "zexa",
    now,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].url, "https://www.zeta.example/news/a");
  assert.deepEqual(rows[0].tickers, ["ZEXA"]);
  assert.equal(rows[0].source, "newsroom");
  assert.equal(rows[0].lane, "press");
  assert.equal(newsroomNewsRows([{ title: "x y z", url: "https://a.example/x", day: "2026-12-10", summary: "" }], "not a ticker", now).length, 0);
});

test("scorer check arithmetic: macro-F1, wrong-way, McNemar and the registered pass rule", () => {
  const s = score([["positive", "positive"], ["negative", "positive"], ["neutral", "neutral"], ["neutral", "negative"]]);
  assert.equal(s.n, 4);
  assert.equal(s.accuracy, 0.5);
  assert.equal(s.wrongWay, 1);
  assert.equal(mcnemar(["a", "a", "a"], ["a", "a", "b"], ["b", "b", "b"]).p, 0.5);
  const base = { n: 300, macroF1: 0.6, wrongWay: 5 };
  assert.equal(passes({ n: 300, macroF1: 0.63, wrongWay: 8 }, base).verdict, "passed");
  assert.equal(passes({ n: 300, macroF1: 0.629, wrongWay: 5 }, base).verdict, "did not pass");
  assert.equal(passes({ n: 300, macroF1: 0.7, wrongWay: 9 }, base).verdict, "did not pass");
  assert.equal(passes({ n: 150, macroF1: 0.9, wrongWay: 0 }, base).verdict, "too few to tell");
});

test("the Loughran-McDonald lists are never in the repository", () => {
  const walk = (d: string): string[] => readdirSync(new URL(d, new URL("../../../", import.meta.url)), { withFileTypes: true }).flatMap((e) => (e.name === "node_modules" || e.name === ".git" ? [] : e.isDirectory() ? walk(`${d}${e.name}/`) : [`${d}${e.name}`]));
  assert.deepEqual(walk("data/").concat(walk("scripts/")).filter((f) => /master.?dictionary|lm-dict|loughran/i.test(f)), []);
});
