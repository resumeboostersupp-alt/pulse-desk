// tests2: a page may not quote an average gain from a history study unless the study's price basis is named.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join, posix } from "node:path";
import { BASIS_WORDS, PRICE_BASIS, TO_MEASURE } from "./price-basis.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const AVERAGE = /["\s{;,]"?(avg|avgReturn|average|mean|meanNet|meanExcess|meanReturn|baseAvg|medianReturn|avgRet|net|cagr|excessReturn|ret)"?\??\s*:/;
/** The Tests list and the figures fold open every file there is and print each study's own words; they are not a page's quote. */
const NOT_A_PAGE = /\/(test-ledger|results-files|price-basis)\.ts$|\/changelog/;

/** Results files that hold an average and are opened, for more than a type, by code that is not itself a test. */
export function quoted(files: ReadonlyMap<string, string>): string[] {
  const out = new Set<string>();
  for (const [f, text] of files) {
    if (NOT_A_PAGE.test(f)) continue;
    for (const m of text.matchAll(/(import type[^;]*?from\s*|from\s*|import\()"([^"]+results(?:\.ts)?)"/g)) {
      if (m[1].startsWith("import type")) continue;
      const at = m[2].startsWith("@/") ? `src/${m[2].slice(2)}` : posix.normalize(posix.join(dirname(f), m[2]));
      const file = at.endsWith(".ts") ? at : `${at}.ts`;
      if (AVERAGE.test(files.get(file) ?? "")) out.add(file);
    }
  }
  return [...out].sort();
}
const src = new Map(readdirSync(join(ROOT, "src"), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f)).map((f) => [`src/${f}`, readFileSync(join(ROOT, "src", f), "utf8")]));

test("every results file with an average that a page opens has its price basis named", () => {
  const files = quoted(src);
  assert.ok(files.length > 80, `${files.length} found: the search still sees the results files`);
  assert.deepEqual(files.filter((f) => !PRICE_BASIS[f] && !/register-fdr/.test(f)), [], "name each in price-basis.ts: were its prices as traded, and did it choose or charge by a price level?");
  assert.deepEqual(Object.keys(PRICE_BASIS).filter((f) => !src.has(f)), [], "named files that are gone");
  for (const [f, x] of Object.entries(PRICE_BASIS)) assert.ok(BASIS_WORDS[x.basis] && x.why.length > 10, f);
});

test("the check can fail: a new study with an average, opened by a page, is caught; a type or a count is not", () => {
  const plant = (page: string, results: string) => quoted(new Map([["src/components/p.tsx", page], ["src/lib/new-results.ts", results]]));
  assert.deepEqual(plant('import { r } from "@/lib/new-results";', 'export const r = {"avg": 0.03};'), ["src/lib/new-results.ts"]);
  assert.deepEqual(plant('const r = await import("../lib/new-results.ts");', "export const r = { mean: 0.03 };"), ["src/lib/new-results.ts"]);
  assert.deepEqual(plant('import type { R } from "@/lib/new-results";', 'export const r = {"avg": 0.03};'), []);
  assert.deepEqual(plant('import { r } from "@/lib/new-results";', 'export const r = {"n": 3};'), []);
});

/** Counted on 2026-12-29 (40) and after tests3 (36, then 29, then 14, then 8, then 6; ten of the studies that left can not be run again). A study may leave this list when its figures are measured on traded prices; none may join it. */
const KNOWN = 6;
test("no new study chooses or charges stocks by a price level that later splits have moved", () => {
  assert.ok(TO_MEASURE.length <= KNOWN, `${TO_MEASURE.length} studies: choose on the price as it traded (the learn export's split factors, as scripts/buys5.mjs does)`);
});

test("no page reads the Under $10 averages that were taken on moved prices", () => {
  const readers = [...src].filter(([f, t]) => !NOT_A_PAGE.test(f) && !/tests2\/under10-traded\.ts$/.test(f) && /(?<!import type[^;]*)from "[^"]*(cheap-stocks|m6-next-open|m7-vol-matched)-results(\.ts)?"|import\("[^"]*(cheap-stocks|m6-next-open|m7-vol-matched)-results(\.ts)?"\)/.test(t)).map(([f]) => f);
  assert.deepEqual(readers, ["src/components/today-digest.tsx"], "Today reads only whether a list passed");
});
