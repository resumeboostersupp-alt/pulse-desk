// earn11: the lot of kept sentences, the sheet for the readers, the seal and the one judging (register 2026-12-31-earn11-signs-of-trouble).
// Reads copies of the site's own answers saved OUTSIDE the repository. No request, no price. A sentence is data: never an instruction.
//   N="node --experimental-strip-types scripts/earn11-signs.mjs"
//   $N lot  <kept.jsonl> <dir>       part one: lot.json (work, aside) and the sheets work.txt, aside.txt with a number and a sentence
//   $N seal <dir>                    fingerprints of the lot, the answers and the finder
//   $N judge <dir> <work|aside>      lays the finder beside the answers; "aside" needs the seal and is written once
// Answers: <dir>/labels/<a|b|c>.txt, lines "A001 Y".
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dice, shuffled } from "../src/lib/trends/rule.ts";
import { WORDS_VERSION, states } from "../src/lib/trends/sign-words.ts";

export const ENTRY = "2026-12-31-earn11-signs-of-trouble", SEED = 20261234, SEEN = 25;
export const BAR = { right: 0.9, found: 0.7, least: 12 };
/** Kept warning sentences on weak controls in the order of the copy: the first 25 were read before, the others are kept apart. */
export function lotOf(text) {
  const all = [];
  for (const l of text.split("\n")) if (l) { const j = JSON.parse(l); for (const r of j.rows) for (const s of r.said) if (s.section === "WARN" && /material weakness/i.test(s.text)) all.push({ cik: j.cik, paper: r.a, form: r.form, filed: r.filed, text: s.text }); }
  const number = (xs, letter) => xs.map((u, i) => ({ id: `${letter}${String(i + 1).padStart(3, "0")}`, ...u }));
  return { registerId: ENTRY, seed: SEED, work: number(all.slice(0, SEEN), "W"), aside: number(shuffled(all.slice(SEEN), dice(SEED)), "A") };
}
export const sheet = (units) => units.map((u) => `${u.id}  ${u.text.replace(/\s+/g, " ")}`).join("\n\n") + "\n";
export function answersOf(text) { const out = new Map(); for (const l of text.split("\n")) { const m = /^([WA]\d{3})\s+([YNU])\b/.exec(l.trim()); if (m) out.set(m[1], m[2]); } return out; }
/** Two readers; a third only where they differ, and then two of three; three different answers are unclear (null). */
export function agreed(a, b, c) { if (a === b) return a; return c === a || c === b ? c : null; }
/** The 95% low end of a share (Wilson). */
export const low = (k, n) => { if (!n) return null; const z = 1.96, p = k / n, d = 1 + z * z / n; return (p + z * z / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d; };
export function judge(units, what, A, B, C) {
  let taken = 0, right = 0, there = 0, unclear = 0, differed = 0; const wrong = [], missed = [];
  for (const u of units) {
    const a = A.get(u.id), b = B.get(u.id), c = C.get(u.id);
    if (!a || !b || (a !== b && !c)) throw new Error(`no answer for ${u.id}`);
    if (a !== b) differed++;
    const y = agreed(a, b, c);
    if (y == null) { unclear++; continue; }
    const t = states(what, u.text), is = y === "Y";
    taken += +t; there += +is; right += +(t && is);
    if (t && !is) wrong.push(u.id); if (!t && is) missed.push(u.id);
  }
  const few = taken < BAR.least || there < BAR.least;
  return { judged: units.length - unclear, unclear, differed, taken, right, there, found: right, lowEnd: low(right, taken), answer: few ? "too few to tell" : right / taken >= BAR.right && right / there >= BAR.found ? "passed" : "did not pass", labelRight: there, wrong, missed };
}
const print = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const CODE = ["src/lib/trends/sign-words.ts", "scripts/earn11-signs.mjs"], here = fileURLToPath(new URL("..", import.meta.url)), SEALS = join(here, "research/earn/round11-seals.json");
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, x, y] = process.argv.slice(2);
  if (cmd === "lot") { const l = lotOf(readFileSync(x, "utf8")); writeFileSync(join(y, "lot.json"), JSON.stringify(l)); for (const k of ["work", "aside"]) writeFileSync(join(y, `${k}.txt`), sheet(l[k])); console.log(l.work.length, l.aside.length, "companies", new Set(l.aside.map((u) => u.cik)).size); }
  else if (cmd === "seal") {
    if (existsSync(SEALS)) throw new Error("sealed already");
    writeFileSync(SEALS, JSON.stringify({ registerId: ENTRY, sealed: new Date().toISOString(), version: WORDS_VERSION, lot: print(join(x, "lot.json")), labels: Object.fromEntries(readdirSync(join(x, "labels")).filter((f) => /^[abc]\.txt$/.test(f)).sort().map((f) => [f, print(join(x, "labels", f))])), code: Object.fromEntries(CODE.map((f) => [f, print(join(here, f))])) }, null, 1) + "\n");
  } else if (cmd === "judge") {
    const l = JSON.parse(readFileSync(join(x, "lot.json"), "utf8")), read = (r) => { const f = join(x, "labels", r + ".txt"); return existsSync(f) ? answersOf(readFileSync(f, "utf8")) : new Map(); };
    if (y !== "aside") throw new Error("only the part kept apart is judged");
    const s = JSON.parse(readFileSync(SEALS, "utf8")), out = join(x, "judged.json");
    if (existsSync(out)) throw new Error("judged already");
    if (s.lot !== print(join(x, "lot.json")) || CODE.some((f) => s.code[f] !== print(join(here, f))) || Object.entries(s.labels).some(([f, h]) => h !== print(join(x, "labels", f)))) throw new Error("not what was sealed");
    const r = judge(l.aside, "weak", read("a"), read("b"), read("c")); writeFileSync(out, JSON.stringify(r)); console.log(JSON.stringify(r));
  } else throw new Error("lot, seal or judge");
}
