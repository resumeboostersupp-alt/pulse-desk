// sent3: the one judging of the reader of views (register 2026-12-31-sent3-who-says-what-v2; version 1 was judged by
// this script at commit 7c8222b7c: research/sent/round3.json). ALL=1 with learn opens all 900 pairs of the first lot, as version 2 may.
//   node --experimental-strip-types scripts/sent3-judge.mjs <lot.json> <labels folder> learn          free to run while the rules are written
//   node --experimental-strip-types scripts/sent3-judge.mjs <lot.json> <labels folder> sealed         once; writes research/sent/round3-v2.json and
//                                                                                       src/lib/views/reader-results.ts
// The lot (headlines) lies outside the repository. What is written holds place number, kind, heap and labels only.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { judgeViews, FIELDS } from "../src/lib/views/judge.ts";
import { readView } from "../src/lib/views/read.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const [lotFile, dir, half] = process.argv.slice(2);
if (!lotFile || !dir || !["learn", "sealed"].includes(half)) throw new Error("say the lot, the labels folder and learn or sealed");
export function readLabels(text) {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [n, ...f] = l.split("|").map((x) => x.trim());
    if (!/^\d+$/.test(n) || f.length !== 6) throw new Error(`not a label line: ${l}`);
    const dash = (x, none) => (x === "-" ? none : x);
    return { n: Number(n), holds: f[0], speaker: dash(f[1], "unsure"), direction: dash(f[2], "none"), reason: dash(f[3], "none"), span: dash(f[4], "none"), sure: dash(f[5], "none") };
  });
}
const lot = JSON.parse(readFileSync(lotFile, "utf8")).filter((p) => p.half === half || (half === "learn" && process.env.ALL));
const files = readdirSync(dir).filter((f) => (f.startsWith(`${half}-`) || (half === "learn" && process.env.ALL && f.startsWith("sealed-"))) && f.endsWith(".lab")).sort();
const raw = files.map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("");
const labels = new Map(readLabels(raw).map((l) => [l.n, l]));
const missing = lot.filter((p) => !labels.has(p.n));
if (missing.length) throw new Error(`${missing.length} pairs without a label`);
const kindOf = (p) => (p.cls === "equity" ? "stock" : p.cls === "crypto" ? "coin" : "other");
const pairs = lot.map((p) => ({ n: p.n, kind: kindOf(p), net: p.net, label: labels.get(p.n), read: readView({ title: p.t, symbol: p.a, name: p.name, cls: p.cls, outlet: p.outlet, voice: p.voice }) }));
const result = judgeViews(pairs);
const show = (r) => Object.entries(r).map(([k, v]) => `${k.padEnd(22)} said ${String(v.n).padStart(3)} right ${String(v.right).padStart(3)} low ${v.low == null ? "  - " : v.low.toFixed(2)} | labelled ${String(v.labelled).padStart(3)} found ${String(v.found).padStart(3)} ${v.passed ? "PASS" : v.n < 20 ? "too few" : "no"}`).join("\n");
console.log(show(result));
if (half === "learn") {
  if (process.env.WRONG) for (const p of pairs) {
    const L = p.label, R = p.read, t = lot.find((x) => x.n === p.n);
    const bad = FIELDS.filter((f) => (f === "holds" ? (L.holds === "view" && L.speaker !== "company") !== (R.holds === "view" && R.speaker !== "company") : L.holds === "view" && R.holds === "view" && L[f] !== R[f]));
    if (bad.length && (process.env.WRONG === "1" || bad.includes(process.env.WRONG))) console.log(`${p.n} ${t.cls} ${t.a} [${t.name}] {${t.outlet}} ${t.t}\n     label ${Object.values(L).slice(1).join("|")}\n     read  ${[R.holds, R.speaker, R.direction, R.reason, R.span, R.sure].join("|")} name=${R.name}`);
  }
} else {
  const out = `${ROOT}research/sent/round3-v2.json`;
  if (existsSync(out) && !process.env.SENT3_AGAIN) throw new Error("judged already: a sealed half is read once");
  const byKind = Object.fromEntries(["stock", "coin", "other"].map((k) => [k, judgeViews(pairs.filter((p) => p.kind === k))["holds:view"]]));
  const again = existsSync(`${dir}/again-1.lab`) ? readLabels(readFileSync(`${dir}/again-1.lab`, "utf8")) : [];
  const first = new Map(readdirSync(dir).filter((f) => /^(learn|sealed)-.*\.lab$/.test(f)).flatMap((f) => readLabels(readFileSync(`${dir}/${f}`, "utf8"))).map((l) => [l.n, l]));
  const both = again.filter((l) => first.has(l.n)), v = (l) => l.holds === "view" && l.speaker !== "company";
  const bothViews = both.filter((l) => v(l) && v(first.get(l.n)));
  const agree = { pairs: both.length, outsideView: both.filter((l) => v(l) === v(first.get(l.n))).length, views: bothViews.length, ...Object.fromEntries(["speaker", "direction", "reason", "span", "sure"].map((f) => [f, bothViews.filter((l) => l[f] === first.get(l.n)[f]).length])) };
  const json = { registerId: "2026-12-31-sent3-who-says-what-v2", half: "sealed", pairs: pairs.length, labelsSha256: createHash("sha256").update(raw).digest("hex"), labelledBy: "a separate AI reader per batch, not a person", classes: result, outsideViewByKind: byKind, notCalledAView: { pairs: pairs.filter((p) => p.read.holds !== "view").length, aViewByTheLabel: pairs.filter((p) => p.read.holds !== "view" && p.label.holds === "view" && p.label.speaker !== "company").length }, twoReaders: agree, rows: pairs.map((p) => [p.n, p.kind, p.net ? "net" : "rest", ...FIELDS.map((f) => p.label[f]), ...FIELDS.map((f) => p.read[f])]) };
  writeFileSync(out, `${JSON.stringify(json)}\n`);
  writeFileSync(`${ROOT}src/lib/views/reader-results.ts`, `// Written by scripts/sent3-judge.mjs from the sealed half, once. Do not edit by hand.\nimport type { ClassScore } from "./types.ts";\nexport const readerResults: { registerId: string; pairs: number; classes: Record<string, ClassScore> } = ${JSON.stringify({ registerId: json.registerId, pairs: json.pairs, classes: result }, null, 1)};\n`);
  console.log(JSON.stringify({ byKind, agree, sha: json.labelsSha256 }));
}
