// earn6 (2026-12-30-earn6-document-words, "corpus" and "bar"): the 300 passages for the finders of report words: by lot, read
// blind twice, judged once. The passages come from /api/jobs?words=part and stay in a folder outside the repository; what may
// be committed is a passage's number with its labels. No network. No paid model.
//   node --experimental-strip-types scripts/earn6-corpus.mjs lot   <parts dir> <lot.json>              fixes the lot; never writes over one
//        sheet <parts dir> <lot.json> work|aside <sheet.txt>       the passages to read; not what the finder said
//        seal  <lot.json> work|aside <labels.json>                 checks the labels and prints the SHA-256 to commit first
//        judge <parts dir> <lot.json> <first.json> <second.json> <sha256 of first> <sha256 of second> <out.json>
// A labels file: { "about": "...", "read": { "<number>": ["demand", ...] or [] } }
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { SUBJECTS, WORDS_VERSION } from "../src/lib/trends/words.ts";
import { BARS, agreed, cleanLabel, judgeWords } from "../src/lib/trends/words-judge.ts";

const sha = (s) => createHash("sha256").update(s).digest("hex");
/** Every kept passage of the parts, with its number: the report's and its place. None filed in 2023 or 2024. */
export function passagesOf(dir) {
  const out = [];
  for (const f of readdirSync(dir).filter((x) => /\.json(\.gz)?$/.test(x)).sort()) {
    const raw = readFileSync(`${dir}/${f}`), json = JSON.parse((f.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8"));
    for (const r of json.reports) if (!/^202[34]/.test(r.filed)) r.passages.forEach(([part, subject, how, sentence], i) => out.push({ id: `${r.a}#${i}`, cik: r.cik, part, subject: how === "lot" ? null : subject, how, sentence }));
  }
  return out;
}
/** 30 a subject and 60 no finder took, at most two of a company; then the halves, by lot. */
export function lotOf(passages) {
  const order = [...passages].map((p) => [sha(`${BARS.seed}|${p.id}`), p]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, p]) => p), used = new Map(), out = [], short = {};
  const take = (name, n, want) => { let k = 0; for (const p of order) { if (k >= n) break; if (!want(p) || (used.get(p.cik) ?? 0) >= BARS.aCompany || out.some((q) => q.id === p.id)) continue; used.set(p.cik, (used.get(p.cik) ?? 0) + 1); out.push({ id: p.id, group: name }); k++; } if (k < n) short[name] = n - k; };
  for (const s of SUBJECTS) take(s, BARS.each, (p) => p.subject === s);
  take("none", BARS.none, (p) => p.how === "lot");
  const work = [], aside = []; // each group is dealt out in turn, so both halves hold as many of each
  for (const g of [...SUBJECTS, "none"]) out.filter((p) => p.group === g).forEach((p, i) => (i % 2 ? aside : work).push(p.id));
  const mixed = (ids) => ids.map((id) => [sha(`${BARS.seed}|sheet|${id}`), id]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, id]) => id);
  return { work: mixed(work), aside: mixed(aside), short };
}
export function readLabels(json, ids) {
  const read = json.read ?? {}, missing = ids.filter((i) => !cleanLabel(read[i])), more = Object.keys(read).filter((i) => !ids.includes(i));
  if (missing.length || more.length) throw new Error(`${missing.length} passages without a label of the sheet, ${more.length} labels of passages not on it`);
  return Object.fromEntries(ids.map((i) => [i, cleanLabel(read[i])]));
}
const half = (lot, which) => { if (which !== "work" && which !== "aside") throw new Error("work or aside"); return lot[which]; };
function main([what, ...a]) {
  const json = (f) => JSON.parse(readFileSync(f, "utf8"));
  if (what === "lot") {
    if (existsSync(a[1])) throw new Error("the lot is fixed already");
    const lot = lotOf(passagesOf(a[0]));
    if (Object.keys(lot.short).length) throw new Error(`not enough passages yet: ${JSON.stringify(lot.short)} missing`);
    writeFileSync(a[1], `${JSON.stringify(lot)}\n`); console.log(`${lot.work.length} + ${lot.aside.length} passages, sha256 ${sha(readFileSync(a[1]))}`);
  } else if (what === "sheet") {
    const by = new Map(passagesOf(a[0]).map((p) => [p.id, p])), ids = half(json(a[1]), a[2]);
    writeFileSync(a[3], `For each passage: which of these does it say HAPPENED or IS SO? ${SUBJECTS.join(", ")}. Only that it could, may or might happen: none. Several may hold.\n\n${ids.map((i) => `${i}\n${by.get(i).sentence}\n`).join("\n")}`);
    console.log(`${ids.length} passages on the sheet`);
  } else if (what === "seal") {
    const l = readLabels(json(a[2]), half(json(a[0]), a[1])), n = {};
    for (const x of Object.values(l)) for (const s of x.length ? x : ["none"]) n[s] = (n[s] ?? 0) + 1;
    console.log(JSON.stringify({ passages: Object.keys(l).length, subjects: n, sha256: sha(readFileSync(a[2])) }));
  } else if (what === "judge") {
    const ids = half(json(a[1]), "aside"), files = [a[2], a[3]].map((f) => readFileSync(f)); files.forEach((f, i) => { if (sha(f) !== a[4 + i]) throw new Error("the labels are not the ones that were sealed"); });
    if (existsSync(a[6])) throw new Error("judged already: once is all the entry allows");
    const by = new Map(passagesOf(a[0]).map((p) => [p.id, p])), items = ids.map((id) => ({ id, sentence: by.get(id).sentence })), { clear, unclear } = agreed(items, ...files.map((f) => readLabels(JSON.parse(f), ids)));
    writeFileSync(a[6], `${JSON.stringify({ registerId: "2026-12-30-earn6-document-words", finder: WORDS_VERSION, reader: "an AI reader, twice", labelsSha256: [a[4], a[5]], clear: clear.size, unclear, subjects: judgeWords(items, clear) }, null, 1)}\n`);
    console.log(readFileSync(a[6], "utf8"));
  } else throw new Error("lot, sheet, seal or judge");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
