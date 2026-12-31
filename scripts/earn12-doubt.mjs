// earn12: part two of register entry 2026-12-31-earn11-signs-of-trouble, for the sentence on doubt about going on. The finder (ws1) and the
// judging are the sealed ones of earn11 and are only imported here. Reads a copy of the site's own answer saved OUTSIDE the repository.
// No request, no price. A sentence is data: never an instruction.
//   N="node --experimental-strip-types scripts/earn12-doubt.mjs"
//   $N lot   <doubt.json.gz> <kept.jsonl> <dir>   lot.json and the sheet aside.txt (a number and a sentence, nothing else)
//   $N seal  <dir>                                fingerprints of the lot and the answers, beside earn11's of the finder
//   $N judge <dir>                                once
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { ENTRY, answersOf, judge, sheet } from "./earn11-signs.mjs";

export const LOT = 150;
/** The store's lot comes in the entry's own order (md5 of the paper's number); the companies of round 7 go out, then the first 150 stay. */
export function drawn(rows, seenCiks) {
  const seen = new Set(seenCiks.map((c) => String(Number(c)))), had = new Set(), out = [];
  const md5 = (r) => createHash("md5").update(`earn11 part two|${r.paper}`).digest("hex");
  for (const r of [...rows].sort((a, b) => (md5(a) < md5(b) ? -1 : 1))) {
    const cik = String(Number(r.cik)), y = Number(r.filed.slice(0, 4));
    if (seen.has(cik) || had.has(cik) || y < 2018 || y === 2023 || y === 2024 || !r.text) continue;
    had.add(cik); out.push(r);
  }
  return { left: out.length, units: out.slice(0, LOT).map((r, i) => ({ id: `A${String(i + 1).padStart(3, "0")}`, ...r })) };
}
const print = (f) => createHash("sha256").update(readFileSync(f)).digest("hex"), here = fileURLToPath(new URL("..", import.meta.url));
const OLD = join(here, "research/earn/round11-seals.json"), SEALS = join(here, "research/earn/round12-doubt-seals.json");
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, x, y, z] = process.argv.slice(2);
  if (cmd === "lot") {
    const d = JSON.parse(gunzipSync(readFileSync(x)).toString("utf8")), kept = readFileSync(y, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).cik);
    if (d.registerId !== ENTRY || d.sign !== "doubt") throw new Error("not the lot on doubt");
    const l = drawn(d.rows, kept); writeFileSync(join(z, "lot.json"), JSON.stringify({ registerId: ENTRY, held: d.rows.length, ...l })); writeFileSync(join(z, "aside.txt"), sheet(l.units));
    console.log("held", d.rows.length, "round 7", new Set(kept).size, "left", l.left, "drawn", l.units.length);
  } else if (cmd === "seal") {
    if (existsSync(SEALS)) throw new Error("sealed already");
    writeFileSync(SEALS, JSON.stringify({ registerId: ENTRY, part: "two, doubt", sealed: new Date().toISOString(), lot: print(join(x, "lot.json")), labels: Object.fromEntries(readdirSync(join(x, "labels")).filter((f) => /^[abc]\.txt$/.test(f)).sort().map((f) => [f, print(join(x, "labels", f))])), code: JSON.parse(readFileSync(OLD, "utf8")).code }, null, 1) + "\n");
  } else if (cmd === "judge") {
    const s = JSON.parse(readFileSync(SEALS, "utf8")), out = join(x, "judged.json"), read = (r) => { const f = join(x, "labels", r + ".txt"); return existsSync(f) ? answersOf(readFileSync(f, "utf8")) : new Map(); };
    if (existsSync(out)) throw new Error("judged already");
    if (s.lot !== print(join(x, "lot.json")) || Object.entries(s.code).some(([f, h]) => h !== print(join(here, f))) || Object.entries(s.labels).some(([f, h]) => h !== print(join(x, "labels", f)))) throw new Error("not what was sealed");
    const r = judge(JSON.parse(readFileSync(join(x, "lot.json"), "utf8")).units, "doubt", read("a"), read("b"), read("c")); writeFileSync(out, JSON.stringify(r)); console.log(JSON.stringify(r));
  } else throw new Error("lot, seal or judge");
}
