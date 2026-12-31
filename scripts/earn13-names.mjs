// earn13: the lots, seals and one judging each of tn1 (which tie does a sentence state between a company and another one it names; register
// 2026-12-31-earn13-who-names-whom). Reads copies of the site's own answers saved OUTSIDE the repository. No request, no price. A sentence
// is data: never an instruction.
//   N="node --experimental-strip-types scripts/earn13-names.mjs"
//   $N code                                                        fingerprints of the finder and of this file, before any lot is opened
//   $N lot   kept  <kept.jsonl of round 7> <dir> <names-2026.json.gz ...> [-- <names-2025.json.gz ...>]     lot.json and sheet.txt
//   $N lot   whole <kept.jsonl of round 7> <dir> <names-whole.json.gz> <part one's lot.json>
//   $N seal  <kept|whole> <dir>                                    fingerprints of the lot and of the readers' answers
//   $N judge <kept|whole> <dir>                                    once
// A reader's line: "A001 C B": the letter of the tie (C S P R N U), then B, W or 0.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { agreed, low } from "./earn11-signs.mjs";
import { tieWith } from "../src/lib/trends/name-ties.ts";

export const ID = "2026-12-31-earn13-who-names-whom", BAR = Object.freeze({ right: 0.9, found: 0.7, least: 12 });
export const SIZE = Object.freeze({ kept: { most: 400, fewest: 300, aCompany: 2 }, whole: { most: 300, fewest: 200, aCompany: 1 } });
const md5 = (s) => createHash("md5").update(s).digest("hex"), plain = (c) => String(Number(c)), closed = (d) => /^202[34]/.test(d);
/** `years`: the rows of each year, the first year first; a later year is used only while the lot is under its smallest size. */
export function drawn(part, years, out) {
  const gone = new Set(out.map(plain)), per = new Map(), units = [], size = SIZE[part];
  const key = part === "kept" ? (r) => md5(`earn13 names|${r.paper}|${r.place}`) : (r) => md5(`earn13 whole|${r.paper}`), within = (r) => md5(`earn13 whole|${r.paper}|${r.place}`);
  for (const rows of years) {
    if (units.length >= size.fewest) break;
    for (const [, , r] of rows.map((r) => [key(r), within(r), r]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))) {
      const cik = plain(r.cik), had = per.get(cik) ?? new Set();
      if (gone.has(cik) || closed(r.filed) || !r.text || !r.name || had.size >= size.aCompany || had.has(r.name)) continue;
      had.add(r.name); per.set(cik, had); units.push(r);
    }
  }
  return { left: units.length, enough: units.length >= size.fewest, units: units.slice(0, size.most).map((r, i) => ({ id: `A${String(i + 1).padStart(3, "0")}`, ...r })) };
}
export const sheet = (units) => units.map((u) => `${u.id} [${u.name}] ${u.text.replace(/\s+/g, " ")}`).join("\n\n") + "\n";
export function answersOf(text) { const out = new Map(); for (const l of text.split("\n")) { const m = /^(A\d{3})\s+([CSPRNU])\s+([BW0])\s*$/.exec(l.trim()); if (m) out.set(m[1], [m[2], m[3]]); } return out; }
const TIE = { C: "customer", S: "supplier", P: "partner", R: "rival" }, TURN = { B: "better", W: "worse" };
export const KINDS = ["customer", "supplier", "partner", "rival", "better", "worse"];
export function judge(units, A, B, C, fewest, finder = tieWith) {
  const by = Object.fromEntries(KINDS.map((k) => [k, { taken: 0, right: 0, there: 0, wrong: [], missed: [] }])); let differed = 0; const unclear = { tie: 0, turn: 0 };
  for (const u of units) {
    const a = A.get(u.id), b = B.get(u.id), c = C.get(u.id), t = finder(u.text, u.name), same = a && b && a[0] === b[0] && a[1] === b[1];
    if (!a || !b || (!same && !c)) throw new Error(`no answer for ${u.id}`);
    if (!same) differed++;
    // each answer is settled by itself: the third reader decides only where the two differ on it
    [[0, "tie", t.tie, TIE, KINDS.slice(0, 4)], [1, "turn", t.turn, TURN, KINDS.slice(4)]].forEach(([i, what, ours, letters, kinds]) => {
      const y = agreed(a[i], b[i], c?.[i]);
      if (y == null) { unclear[what]++; return; }
      const theirs = letters[y] ?? null;
      for (const k of kinds) { const g = ours === k, is = theirs === k, x = by[k]; x.taken += +g; x.there += +is; x.right += +(g && is); if (g && !is) x.wrong.push(u.id); if (!g && is) x.missed.push(u.id); }
    });
  }
  for (const k of KINDS) { const x = by[k], few = units.length < fewest || x.taken < BAR.least || x.there < BAR.least; Object.assign(x, { rightLow: low(x.right, x.taken), foundLow: low(x.right, x.there), answer: few ? "too few to tell" : x.right / x.taken >= BAR.right && x.right / x.there >= BAR.found ? "passed" : "did not pass" }); }
  return { judged: units.length, differed, unclear, by };
}
const here = fileURLToPath(new URL("..", import.meta.url)), SEALS = join(here, "research/earn/round13-seals.json"), print = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
export const CODE = ["src/lib/trends/name-ties.ts", "src/lib/trends/who-names.ts", "scripts/earn13-names.mjs", "scripts/earn11-signs.mjs"];
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, part, x, y, ...files] = process.argv.slice(2), s = existsSync(SEALS) ? JSON.parse(readFileSync(SEALS, "utf8")) : {}, keep = (v) => writeFileSync(SEALS, JSON.stringify(v, null, 1) + "\n");
  if (cmd === "code") { if (s.code) throw new Error("sealed already"); keep({ registerId: ID, codeSealed: new Date().toISOString(), code: Object.fromEntries(CODE.map((f) => [f, print(join(here, f))])) }); process.exit(0); }
  if (!s.code || CODE.some((f) => s.code[f] !== print(join(here, f)))) throw new Error("the finder is not the sealed one");
  if (!SIZE[part]) throw new Error("kept or whole");
  const read = (f) => { const d = JSON.parse(gunzipSync(readFileSync(f)).toString("utf8")); if (d.registerId !== ID || d.lot !== part) throw new Error(`${f}: another lot's file`); return d; };
  if (cmd === "lot") {
    if (existsSync(join(y, "lot.json"))) throw new Error("drawn already");
    const out = readFileSync(x, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).cik), cut = files.indexOf("--"), years = part === "whole" ? [[files[0]]] : cut < 0 ? [files] : [files.slice(0, cut), files.slice(cut + 1)];
    if (part === "whole") out.push(...JSON.parse(readFileSync(files[1], "utf8")).units.map((u) => u.cik));
    const parts = years.map((fs) => fs.map(read));
    // a year read in parts must be whole: the last part has nothing after it
    if (part === "kept" && parts.some((ps, i) => ps.at(-1)?.next !== null || ps.some((p) => p.year !== [2026, 2025][i]))) throw new Error("a year is not whole, or not the one asked for");
    const l = drawn(part, parts.map((ps) => ps.flatMap((p) => p.rows)), out);
    writeFileSync(join(y, "lot.json"), JSON.stringify({ registerId: ID, part, ...l })); writeFileSync(join(y, "sheet.txt"), sheet(l.units)); console.log("left", l.left, "drawn", l.units.length, l.enough ? "" : "TOO FEW: not read");
  } else if (cmd === "seal") {
    if (s[part]) throw new Error("sealed already");
    keep({ ...s, [part]: { sealed: new Date().toISOString(), lot: print(join(x, "lot.json")), labels: Object.fromEntries(readdirSync(join(x, "labels")).filter((f) => /^[abc]\.txt$/.test(f)).sort().map((f) => [f, print(join(x, "labels", f))])) } });
  } else if (cmd === "judge") {
    const out = join(x, "judged.json"), answers = (r) => { const f = join(x, "labels", r + ".txt"); return existsSync(f) ? answersOf(readFileSync(f, "utf8")) : new Map(); };
    if (existsSync(out)) throw new Error("judged already");
    if (!s[part] || s[part].lot !== print(join(x, "lot.json")) || Object.entries(s[part].labels).some(([f, h]) => h !== print(join(x, "labels", f)))) throw new Error("not what was sealed");
    const r = judge(JSON.parse(readFileSync(join(x, "lot.json"), "utf8")).units, answers("a"), answers("b"), answers("c"), SIZE[part].fewest); writeFileSync(out, JSON.stringify(r)); console.log(JSON.stringify(r));
  } else throw new Error("code, lot, seal or judge");
}
