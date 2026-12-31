// earn7 (register 2026-12-31-earn7-forecast-label-lot, part A): does a company's own forecast sentence say raised, cut or kept?
// The sentences stay in a folder outside the repository. No network, no price, no paid model.
//   node --experimental-strip-types scripts/earn7-forecast.mjs lot <said.jsonl> <left out.json> <lot.json>
//        sheet <said.jsonl> <lot.json> work|aside <sheet.txt>
//        judge <said.jsonl> <lot.json> <first.json> <second.json> <sha of first> <sha of second> <out.json>
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { low90 } from "./earn7-kept.mjs";
import { guidanceClass } from "../src/lib/filings/guidance.ts";
import * as F from "../src/lib/filings/forecast-label.ts";

export const LOT = Object.freeze({ seed: "earn7 forecast 20261231", want: { RAISED: 100, CUT: 100, REAFFIRMED: 50, NONE: 50 }, right: 0.85, found: 0.7, least: 12 }), WORDS = ["raised", "cut", "kept", "none"];
export const QUESTION = "For each sentence: does it say that the company itself now RAISED, CUT (or withdrew) or KEPT its own forecast of its sales or profit? Answer raised, cut, kept or none, one word a sentence.";
const sha = (s) => createHash("sha256").update(s).digest("hex"), md5 = (s) => createHash("md5").update(s).digest("hex"), OLD = { RAISED: "raised", CUT: "cut", REAFFIRMED: "kept", NONE: "none" };
export const oldRule = (s) => OLD[guidanceClass(s).cls];
/** One release a company, by lot; companies in the order of the entry. */
export function releasesOf(text, leftOut) {
  const by = new Map(); for (const l of text.split("\n")) if (l) { const o = JSON.parse(l); for (const r of o.rows) for (const s of r.said) if (/forecast/.test(s.section) && !leftOut.has(r.a) && !/^202[34]/.test(r.filed)) by.set(o.cik, [...(by.get(o.cik) ?? []), { id: sha(`${LOT.seed}|${r.a}`).slice(0, 10), cik: o.cik, sentence: s.text }]); }
  return [...by].sort((a, b) => (md5(`${LOT.seed}|${a[0]}`) < md5(`${LOT.seed}|${b[0]}`) ? -1 : 1)).map(([, all]) => all.sort((a, b) => (a.id < b.id ? -1 : 1))[0]);
}
export function lotOf(all) {
  const groups = Object.fromEntries(Object.keys(LOT.want).map((k) => [k, []])), held = {}, work = [], aside = [];
  for (const p of all) { const c = guidanceClass(p.sentence).cls; held[c] = (held[c] ?? 0) + 1; if (groups[c].length < LOT.want[c]) groups[c].push(p.id); }
  for (const ids of Object.values(groups)) ids.forEach((id, i) => (i % 2 ? aside : work).push(id));
  const mixed = (ids) => [...ids].sort((a, b) => (sha(`${LOT.seed}|sheet|${a}`) < sha(`${LOT.seed}|sheet|${b}`) ? -1 : 1));
  return { work: mixed(work), aside: mixed(aside), drawn: Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length])), held };
}
export function clean(json, ids) { const r = json.read ?? {}; if (ids.some((i) => !WORDS.includes(r[i])) || Object.keys(r).length !== ids.length) throw new Error("the labels do not fit the sheet"); return r; }
export function judge(items, a, b, rules, held) {
  const clear = items.filter((i) => a[i.id] === b[i.id]).map((i) => ({ ...i, is: a[i.id] })), n = {}; for (const x of clear) { x.k = guidanceClass(x.sentence).cls; n[x.k] = (n[x.k] ?? 0) + 1; }
  const score = (rule) => ["raised", "cut", "kept"].map((w) => {
    const there = clear.filter((x) => x.is === w).length, taken = clear.filter((x) => rule(x.sentence) === w).length, right = clear.filter((x) => x.is === w && rule(x.sentence) === w).length, share = taken ? right / taken : null, found = there ? right / there : null, sum = (f) => clear.filter(f).reduce((t, x) => t + held[x.k] / n[x.k], 0), all = sum((x) => x.is === w), rd = (x) => (x == null ? null : Number(x.toFixed(3)));
    return { label: w, there, taken, right, share: rd(share), found: rd(found), rightAtLeast: rd(low90(right, taken)), foundInAll: all ? rd(sum((x) => x.is === w && rule(x.sentence) === w) / all) : null, verdict: there < LOT.least ? "too few to tell" : share != null && share >= LOT.right && found >= LOT.found ? "passed" : "did not pass" };
  });
  return { sentences: items.length, clear: clear.length, unclear: items.filter((i) => a[i.id] !== b[i.id]).map((i) => i.id), versions: Object.fromEntries(Object.entries(rules).map(([k, f]) => [k, score(f)])) };
}
function main([what, ...a]) {
  const text = (f) => readFileSync(f, "utf8"), json = (f) => JSON.parse(text(f));
  if (what === "lot") { if (existsSync(a[2])) throw new Error("the lot is fixed already"); const lot = lotOf(releasesOf(text(a[0]), new Set(json(a[1]).map((x) => x[0])))); writeFileSync(a[2], `${JSON.stringify(lot)}\n`); console.log(lot.work.length, "+", lot.aside.length, JSON.stringify({ held: lot.held, drawn: lot.drawn }), "sha256", sha(readFileSync(a[2]))); return; }
  const lot = json(a[1]), by = new Map(); for (const l of text(a[0]).split("\n")) if (l) for (const r of JSON.parse(l).rows) for (const s of r.said) if (/forecast/.test(s.section)) { const id = sha(`${LOT.seed}|${r.a}`).slice(0, 10); if (!by.has(id)) by.set(id, { id, sentence: s.text }); }
  if (what === "sheet") { if (!["work", "aside"].includes(a[2])) throw new Error("work or aside"); writeFileSync(a[3], `${QUESTION}\n\n${lot[a[2]].map((i) => `${i}\n${by.get(i).sentence}\n`).join("\n")}`); }
  else if (what === "judge") {
    if (existsSync(a[6])) throw new Error("judged already: once is all the entry allows"); const files = [a[2], a[3]].map((f) => readFileSync(f)); files.forEach((f, i) => { if (sha(f) !== a[4 + i]) throw new Error("the labels are not the ones that were sealed"); });
    const r = judge(lot.aside.map((i) => by.get(i)), ...files.map((f) => clean(JSON.parse(f), lot.aside)), { fl1: oldRule, [F.FORECAST_VERSION]: F.forecastLabel }, lot.held);
    writeFileSync(a[6], `${JSON.stringify({ registerId: "2026-12-31-earn7-forecast-label-lot", status: "scored", part: "A", reader: "an AI reader, twice", labelsSha256: [a[4], a[5]], held: lot.held, drawn: lot.drawn, ...r }, null, 1)}\n`); console.log(text(a[6]));
  } else throw new Error("lot, sheet or judge");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
