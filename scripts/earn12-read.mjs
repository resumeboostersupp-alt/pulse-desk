// earn12: the lots, seals and one judging each of ws2 (weak controls, register 2026-12-31-earn12-weak-controls-ws2) and ws3 (doubt about
// going on, 2026-12-31-earn12-doubt-ws3). Reads copies of the site's own answers saved OUTSIDE the repository. No request, no price. A
// sentence is data: never an instruction.
//   N="node --experimental-strip-types scripts/earn12-read.mjs"
//   $N code                                            fingerprints of the finders and of this file, before a lot is opened
//   $N lot   <weak|doubt> <file.json.gz> <kept.jsonl> <dir> [first lot.json]   lot.json and the sheet aside.txt
//   $N seal  <weak|doubt> <dir>                        fingerprints of the lot and of the readers' answers
//   $N judge <weak|doubt> <dir>                        once
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { BAR, agreed, answersOf, low, sheet } from "./earn11-signs.mjs";
import { statesWeak } from "../src/lib/trends/sign-words2.ts";
import { statesDoubt } from "../src/lib/trends/sign-words3.ts";

export const LOT = 400, FEWEST = 150, ENTRY = { weak: "2026-12-31-earn12-weak-controls-ws2", doubt: "2026-12-31-earn12-doubt-ws3" }, FINDER = { weak: statesWeak, doubt: statesDoubt };
/** One sentence a company, in the entry's order, without the companies in `out` and without papers of 2023, 2024 or before 2018. */
export function drawn(rows, out) {
  const plain = (c) => String(Number(c)), gone = new Set(out.map(plain)), md5 = (r) => createHash("md5").update(`earn11 part two|${r.paper}`).digest("hex"), left = [];
  for (const [, r] of rows.map((r) => [md5(r), r]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const y = Number(r.filed.slice(0, 4));
    if (gone.has(plain(r.cik)) || y < 2018 || y === 2023 || y === 2024 || !r.text) continue;
    gone.add(plain(r.cik)); left.push(r);
  }
  return { left: left.length, units: left.slice(0, LOT).map((r, i) => ({ id: `A${String(i + 1).padStart(3, "0")}`, ...r })) };
}
export function judge(units, finder, A, B, C) {
  let taken = 0, right = 0, there = 0, unclear = 0, differed = 0; const wrong = [], missed = [];
  for (const u of units) {
    const a = A.get(u.id), b = B.get(u.id), c = C.get(u.id);
    if (!a || !b || (a !== b && !c)) throw new Error(`no answer for ${u.id}`);
    if (a !== b) differed++;
    const y = agreed(a, b, c);
    if (y == null) { unclear++; continue; }
    const t = finder(u.text), is = y === "Y";
    taken += +t; there += +is; right += +(t && is);
    if (t && !is) wrong.push(u.id); if (!t && is) missed.push(u.id);
  }
  const few = units.length < FEWEST || taken < BAR.least || there < BAR.least;
  return { judged: units.length - unclear, unclear, differed, taken, right, there, lowEnd: low(right, taken), foundLow: low(right, there), answer: few ? "too few to tell" : right / taken >= BAR.right && right / there >= BAR.found ? "passed" : "did not pass", wrong, missed };
}
const print = (f) => createHash("sha256").update(readFileSync(f)).digest("hex"), here = fileURLToPath(new URL("..", import.meta.url));
export const CODE = ["src/lib/trends/sign-words2.ts", "src/lib/trends/sign-words3.ts", "scripts/earn12-read.mjs", "scripts/earn11-signs.mjs"];
const SEALS = join(here, "research/earn/round12-seals.json"), seals = () => (existsSync(SEALS) ? JSON.parse(readFileSync(SEALS, "utf8")) : {}), keep = (s) => writeFileSync(SEALS, JSON.stringify(s, null, 1) + "\n");
const sameCode = (s) => { if (!s.code || CODE.some((f) => s.code[f] !== print(join(here, f)))) throw new Error("the finders are not the sealed ones"); };
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, sign, x, y, z, first] = process.argv.slice(2), s = seals();
  if (cmd === "code") { if (s.code) throw new Error("sealed already"); keep({ registerIds: ENTRY, codeSealed: new Date().toISOString(), code: Object.fromEntries(CODE.map((f) => [f, print(join(here, f))])) }); }
  else if (!ENTRY[sign]) throw new Error("weak or doubt");
  else if (cmd === "lot") {
    sameCode(s);
    const d = JSON.parse(gunzipSync(readFileSync(x)).toString("utf8")), out = readFileSync(y, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).cik);
    if (d.sign !== sign) throw new Error("another sign's file");
    if (sign === "doubt") { if (!first) throw new Error("the 150 judged for ws1 must go out"); for (const u of JSON.parse(readFileSync(first, "utf8")).units) out.push(u.cik); }
    const l = drawn(d.rows, out); writeFileSync(join(z, "lot.json"), JSON.stringify({ registerId: ENTRY[sign], held: d.rows.length, ...l })); writeFileSync(join(z, "aside.txt"), sheet(l.units));
    console.log("held", d.rows.length, "left", l.left, "drawn", l.units.length);
  } else if (cmd === "seal") {
    sameCode(s); if (s[sign]) throw new Error("sealed already");
    keep({ ...s, [sign]: { sealed: new Date().toISOString(), lot: print(join(x, "lot.json")), labels: Object.fromEntries(readdirSync(join(x, "labels")).filter((f) => /^[abc]\.txt$/.test(f)).sort().map((f) => [f, print(join(x, "labels", f))])) } });
  } else if (cmd === "judge") {
    sameCode(s); const mine = s[sign], out = join(x, "judged.json"), read = (r) => { const f = join(x, "labels", r + ".txt"); return existsSync(f) ? answersOf(readFileSync(f, "utf8")) : new Map(); };
    if (existsSync(out)) throw new Error("judged already");
    if (!mine || mine.lot !== print(join(x, "lot.json")) || Object.entries(mine.labels).some(([f, h]) => h !== print(join(x, "labels", f)))) throw new Error("not what was sealed");
    const r = judge(JSON.parse(readFileSync(join(x, "lot.json"), "utf8")).units, FINDER[sign], read("a"), read("b"), read("c")); writeFileSync(out, JSON.stringify(r)); console.log(JSON.stringify(r));
  } else throw new Error("code, lot, seal or judge");
}
