// earn7 (register 2026-12-31-earn7-kept-sentences-lot): a first lot for the finders of report words, from the sentences the site
// keeps already. The sentences stay in a folder outside the repository. No network, no price, no paid model.
//   node --experimental-strip-types scripts/earn7-kept.mjs lot   <kept.jsonl> <lot.json>                      fixes the lot; never writes over one
//        sheet <kept.jsonl> <lot.json> work|aside <sheet.txt>     number and sentence only
//        seal  <lot.json> work|aside <labels.json>                checks the labels, prints the SHA-256 to commit first
//        judge <kept.jsonl> <lot.json> <first.json> <second.json> <sha of first> <sha of second> <out.json>
// kept.jsonl: one line a company and kind, { cik, kind, rows: [{ a: accession, form, filed, said: [{ section, text }] }] }
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readLabels } from "./earn6-corpus.mjs";
import * as W from "../src/lib/trends/words.ts";
import { agreed, judgeWords } from "../src/lib/trends/words-judge.ts";

export const LOT = Object.freeze({ seed: "earn7 kept 20261231", each: 30, near: 60, other: 40, aCompany: 2 });
export const QUESTION = `For each sentence: which of these does it say HAPPENED or IS SO? ${W.SUBJECTS.join(", ")}. What could, may or might happen: none. Several may hold; most hold none.`;
const sha = (s) => createHash("sha256").update(s).digest("hex"), of1 = (s) => W.saidIn(s).filter((x) => x.happened).map((x) => x.subject);

export function sentencesOf(text) {
  const out = new Map();
  for (const l of text.split("\n")) if (l) { const o = JSON.parse(l); if (o.kind !== "annual" && o.kind !== "quarterly") continue; for (const r of o.rows) { if (/^202[34]/.test(r.filed)) continue; for (const s of r.said) { if (s.section === "WARN" || s.section === "PR") continue; const id = sha(`${LOT.seed}|${r.a}|${s.text}`).slice(0, 10); out.set(id, { id, cik: o.cik, sentence: s.text }); } } }
  return [...out.values()];
}
/** What a sentence was drawn from: the first subject its finder took, else whether it names one at all. */
export const stratumOf = (s) => of1(s)[0] ?? (W.NEAR.test(s) ? "near" : "other");
export function lotOf(all) {
  const order = all.map((p) => [sha(`${LOT.seed}|${p.id}`), p]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, p]) => p), used = new Map(), room = Object.fromEntries([...W.SUBJECTS.map((s) => [s, LOT.each]), ["near", LOT.near], ["other", LOT.other]]), groups = Object.fromEntries(Object.keys(room).map((k) => [k, []]));
  for (const p of order) {
    if ((used.get(p.cik) ?? 0) >= LOT.aCompany) continue;
    const took = of1(p.sentence), g = took.length ? W.SUBJECTS.find((s) => took.includes(s) && room[s] > 0) : room[stratumOf(p.sentence)] > 0 ? stratumOf(p.sentence) : undefined;
    if (!g) continue;
    room[g]--; groups[g].push(p.id); used.set(p.cik, (used.get(p.cik) ?? 0) + 1);
  }
  const work = [], aside = [], held = {}; for (const ids of Object.values(groups)) ids.forEach((id, i) => (i % 2 ? aside : work).push(id));
  for (const p of all) { const k = stratumOf(p.sentence); held[k] = (held[k] ?? 0) + 1; }
  const mixed = (ids) => [...ids].sort((a, b) => (sha(`${LOT.seed}|sheet|${a}`) < sha(`${LOT.seed}|sheet|${b}`) ? -1 : 1));
  return { work: mixed(work), aside: mixed(aside), drawn: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length])), held };
}
/** The lower end of a share, 90 in 100 sure (Wilson, both sides). */
export function low90(k, n) { if (!n) return null; const z = 1.6449, p = k / n; return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n); }
/** The share found when each group counts for as many sentences as it was drawn from. */
export function foundInAll(items, clear, held, finder) {
  const seen = items.filter((i) => clear.has(i.id)).map((i) => ({ k: stratumOf(i.sentence), is: clear.get(i.id), says: finder(i.sentence) })), n = {}; for (const x of seen) n[x.k] = (n[x.k] ?? 0) + 1;
  return Object.fromEntries(W.SUBJECTS.map((s) => { let there = 0, got = 0; for (const x of seen) if (x.is.includes(s)) { const w = held[x.k] / n[x.k]; there += w; if (x.says.includes(s)) got += w; } return [s, there ? got / there : null]; }));
}
const rd = (x) => (x == null ? null : Number(x.toFixed(3)));
export function judge(items, lot, a, b, finders) {
  const { clear, unclear } = agreed(items, a, b), versions = {};
  for (const [v, f] of Object.entries(finders)) { const all = foundInAll(items, clear, lot.held, f); versions[v] = judgeWords(items, clear, f).map((x) => ({ ...x, share: rd(x.share), found: rd(x.found), rightAtLeast: rd(low90(x.right, x.taken)), foundInAll: rd(all[x.subject]) })); }
  return { sentences: items.length, clear: clear.size, unclear, versions };
}
function main([what, ...a]) {
  const text = (f) => readFileSync(f, "utf8"), json = (f) => JSON.parse(text(f)), half = (l, w) => { if (w !== "work" && w !== "aside") throw new Error("work or aside"); return l[w]; };
  if (what === "lot") { if (existsSync(a[1])) throw new Error("the lot is fixed already"); const all = sentencesOf(text(a[0])), lot = lotOf(all); writeFileSync(a[1], `${JSON.stringify(lot)}\n`); console.log(all.length, "sentences;", lot.work.length, "+", lot.aside.length, JSON.stringify({ held: lot.held, drawn: lot.drawn }), "sha256", sha(readFileSync(a[1]))); }
  else if (what === "sheet") { const by = new Map(sentencesOf(text(a[0])).map((p) => [p.id, p])); writeFileSync(a[3], `${QUESTION}\n\n${half(json(a[1]), a[2]).map((i) => `${i}\n${by.get(i).sentence}\n`).join("\n")}`); }
  else if (what === "seal") { const l = readLabels(json(a[2]), half(json(a[0]), a[1])), n = {}; for (const x of Object.values(l)) for (const s of x.length ? x : ["none"]) n[s] = (n[s] ?? 0) + 1; console.log(JSON.stringify({ sentences: Object.keys(l).length, ...(a[1] === "work" ? { subjects: n } : {}), sha256: sha(readFileSync(a[2])) })); }
  else if (what === "judge") {
    if (existsSync(a[6])) throw new Error("judged already: once is all the entry allows");
    const lot = json(a[1]), files = [a[2], a[3]].map((f) => readFileSync(f)); files.forEach((f, i) => { if (sha(f) !== a[4 + i]) throw new Error("the labels are not the ones that were sealed"); });
    const by = new Map(sentencesOf(text(a[0])).map((p) => [p.id, p])), items = lot.aside.map((i) => by.get(i)), of2 = W.saidIn2 && ((s) => W.saidIn2(s).filter((x) => x.happened).map((x) => x.subject));
    writeFileSync(a[6], `${JSON.stringify({ registerId: "2026-12-31-earn7-kept-sentences-lot", status: "scored", reader: "an AI reader, twice", labelsSha256: [a[4], a[5]], held: lot.held, drawn: lot.drawn, ...judge(items, lot, ...files.map((f) => readLabels(JSON.parse(f), lot.aside)), { v1: of1, ...(of2 ? { v2: of2 } : {}) }) }, null, 1)}\n`); console.log(text(a[6]));
  } else throw new Error("lot, sheet, seal or judge");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
