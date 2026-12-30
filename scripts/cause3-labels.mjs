// cause3 (2026-12-30-cause3-companies-own-words, "corpus" and "bars"): the papers to be labelled, by lot and blind, and the
// judging of the sorter. The papers' words come from /api/jobs?papers=part and stay in a folder outside the repository; what
// may be committed is the paper's number with its label. No network.
//   node --experimental-strip-types scripts/cause3-labels.mjs pool  <parts dir> <pool.json>
//        fixes the pool once 1,000 papers are read: their numbers in the order of the lot. It never writes over a pool.
//   node --experimental-strip-types scripts/cause3-labels.mjs sheet <parts dir> <pool.json> learn|aside|twice <sheet.txt>
//        the papers to read: number, subjects, title, first paragraphs. Not its list, its stock's move or the rule's answer.
//   node --experimental-strip-types scripts/cause3-labels.mjs seal  <pool.json> learn|aside|twice <labels.json>
//        checks that every paper has one label of the sheet, and prints the SHA-256 to commit before the rule is run.
//   node --experimental-strip-types scripts/cause3-labels.mjs judge <parts dir> <pool.json> <aside.json> <twice.json> <sha256 of aside.json> <out.json>
// A labels file: { "about": "...", "read": { "<number>": ["<kind>", 1 | 0 | -1], ... } }
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { BARS, judgeSort, sameTwice } from "../src/lib/cause/sort-judge.ts";
import { DIRECTED, KINDS, SORT_TESTED, SORT_VERSION, sortPaper } from "../src/lib/cause/sort.ts";

export const SEED = "cause3 corpus 2026-12-30";
const sha = (s) => createHash("sha256").update(s).digest("hex");
export function papersOf(dir) {
  const by = new Map();
  for (const f of readdirSync(dir).filter((x) => /\.json\.gz$/.test(x))) for (const p of JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")).papers) by.set(p.a, p);
  return by;
}
export const lotOf = (numbers) => [...numbers].map((a) => [sha(`${SEED}|${a}`), a]).sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([, a]) => a);
export function partOf(pool, which) {
  const aside = pool.slice(BARS.learn, BARS.learn + BARS.aside);
  if (which === "learn") return pool.slice(0, BARS.learn);
  if (which === "aside") return aside;
  if (which === "twice") return aside.slice(0, BARS.twice); // the lot has already mixed them
  throw new Error("learn, aside or twice");
}
export function readLabels(json, numbers) {
  const read = json.read ?? {}, missing = numbers.filter((a) => !read[a]), more = Object.keys(read).filter((a) => !numbers.includes(a));
  if (missing.length || more.length) throw new Error(`${missing.length} papers without a label, ${more.length} labels of papers not on the sheet`);
  return numbers.map((a) => {
    const [kind, way = 0] = read[a];
    if (!KINDS.includes(kind) || ![-1, 0, 1].includes(way) || (way !== 0 && !DIRECTED.includes(kind))) throw new Error(`${a}: not a label of the sheet`);
    return { a, kind, way };
  });
}
export const card = (p) => `${p.a}  subjects ${p.items.join(", ")}  ${p.rel ? "press release" : "main paper"}\nTITLE ${p.title || "(none)"}\n${p.lead}\n`;
function main([what, ...a]) {
  const json = (f) => JSON.parse(readFileSync(f, "utf8"));
  if (what === "pool") {
    if (existsSync(a[1])) throw new Error("the pool is fixed already");
    const by = papersOf(a[0]);
    if (by.size < BARS.pool) throw new Error(`${by.size} papers read; the pool is fixed at ${BARS.pool} or more`);
    writeFileSync(a[1], `${JSON.stringify({ seed: SEED, papers: by.size, lot: lotOf(by.keys()) })}\n`);
    console.log(`${by.size} papers in the pool, sha256 ${sha(readFileSync(a[1]))}`);
  } else if (what === "sheet") {
    const by = papersOf(a[0]), mine = partOf(json(a[1]).lot, a[2]);
    writeFileSync(a[3], `Kinds: ${KINDS.join(", ")}. Way (1 good, -1 bad, 0) only for: ${DIRECTED.join(", ")}.\n\n${mine.map((n) => card(by.get(n))).join("\n")}`);
    console.log(`${mine.length} papers on the sheet`);
  } else if (what === "seal") {
    const l = readLabels(json(a[2]), partOf(json(a[0]).lot, a[1])), n = {};
    for (const x of l) n[x.kind] = (n[x.kind] ?? 0) + 1;
    console.log(JSON.stringify({ papers: l.length, kinds: n, sha256: sha(readFileSync(a[2])) }));
  } else if (what === "judge") {
    if (!SORT_TESTED && SORT_VERSION === 0) throw new Error("version 0 is the draft written before a paper was read; it is not judged");
    const by = papersOf(a[0]), lot = json(a[1]).lot, raw = readFileSync(a[2]);
    if (sha(raw) !== a[4]) throw new Error("the labels are not the ones that were sealed");
    const aside = readLabels(JSON.parse(raw), partOf(lot, "aside")), twice = sameTwice(aside, readLabels(json(a[3]), partOf(lot, "twice")));
    const said = new Map(aside.map((l) => [l.a, sortPaper(by.get(l.a))]));
    const out = { registerId: "2026-12-30-cause3-companies-own-words", rule: SORT_VERSION, reader: "an AI reader", labelsSha256: a[4], twice, ...(twice.clear ? judgeSort(aside, said) : { void: "the two readings do not agree enough" }) };
    writeFileSync(a[5], `${JSON.stringify(out, null, 1)}\n`);
    console.log(JSON.stringify({ twice, share: out.share, passed: out.kinds?.filter((k) => k.verdict === "passed").map((k) => k.kind) }));
  } else throw new Error("pool, sheet, seal or judge");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
