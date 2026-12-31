// earn12: the lot, seals and one judging of ws4 (weak controls, register 2026-12-31-earn12-weak-controls-ws4). The drawing and the judging
// are the sealed ones of scripts/earn12-read.mjs. Reads a copy of the site's own answer saved OUTSIDE the repository. No request, no price.
//   N="node --experimental-strip-types scripts/earn12-weak4.mjs"
//   $N code                                             before the lot is opened
//   $N lot   <weak.json.gz> <kept.jsonl> <ws2's lot.json> <dir>
//   $N seal  <dir>
//   $N judge <dir>                                      once
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { answersOf, sheet } from "./earn11-signs.mjs";
import { drawn, judge } from "./earn12-read.mjs";
import { statesWeakness } from "../src/lib/trends/sign-words4.ts";

const ID = "2026-12-31-earn12-weak-controls-ws4", here = fileURLToPath(new URL("..", import.meta.url)), SEALS = join(here, "research/earn/round12-seals-ws4.json");
export const CODE4 = ["src/lib/trends/sign-words4.ts", "src/lib/trends/sign-words2.ts", "scripts/earn12-weak4.mjs", "scripts/earn12-read.mjs", "scripts/earn11-signs.mjs"];
const print = (f) => createHash("sha256").update(readFileSync(f)).digest("hex"), seals = () => (existsSync(SEALS) ? JSON.parse(readFileSync(SEALS, "utf8")) : {}), keep = (s) => writeFileSync(SEALS, JSON.stringify(s, null, 1) + "\n");
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, x, y, z, w] = process.argv.slice(2), s = seals();
  if (cmd === "code") { if (s.code) throw new Error("sealed already"); keep({ registerId: ID, codeSealed: new Date().toISOString(), code: Object.fromEntries(CODE4.map((f) => [f, print(join(here, f))])) }); process.exit(0); }
  if (!s.code || CODE4.some((f) => s.code[f] !== print(join(here, f)))) throw new Error("the finder is not the sealed one");
  if (cmd === "lot") {
    const d = JSON.parse(gunzipSync(readFileSync(x)).toString("utf8")), out = [...readFileSync(y, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).cik), ...JSON.parse(readFileSync(z, "utf8")).units.map((u) => u.cik)];
    if (d.sign !== "weak") throw new Error("another sign's file");
    const l = drawn(d.rows, out); writeFileSync(join(w, "lot.json"), JSON.stringify({ registerId: ID, held: d.rows.length, ...l })); writeFileSync(join(w, "aside.txt"), sheet(l.units)); console.log("held", d.rows.length, "left", l.left, "drawn", l.units.length);
  } else if (cmd === "seal") {
    if (s.lot) throw new Error("sealed already");
    keep({ ...s, sealed: new Date().toISOString(), lot: print(join(x, "lot.json")), labels: Object.fromEntries(readdirSync(join(x, "labels")).filter((f) => /^[abc]\.txt$/.test(f)).sort().map((f) => [f, print(join(x, "labels", f))])) });
  } else if (cmd === "judge") {
    const out = join(x, "judged.json"), read = (r) => { const f = join(x, "labels", r + ".txt"); return existsSync(f) ? answersOf(readFileSync(f, "utf8")) : new Map(); };
    if (existsSync(out)) throw new Error("judged already");
    if (s.lot !== print(join(x, "lot.json")) || Object.entries(s.labels).some(([f, h]) => h !== print(join(x, "labels", f)))) throw new Error("not what was sealed");
    const r = judge(JSON.parse(readFileSync(join(x, "lot.json"), "utf8")).units, statesWeakness, read("a"), read("b"), read("c")); writeFileSync(out, JSON.stringify(r)); console.log(JSON.stringify(r));
  } else throw new Error("code, lot, seal or judge");
}
