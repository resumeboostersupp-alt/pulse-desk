// e2e13: lists every kept copy that could outlive a fix (src/lib/e2e13/kept-copies.ts), with its stamp if it has one.
//   node --experimental-strip-types scripts/kept-copies.mjs [--all | --kv]
// Reads the source only: no network, no database. A report, not a gate.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { copyCounts, keptCopies } from "../src/lib/e2e13/kept-copies.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const files = [];
for (const dir of ["src", "server"]) {
  for (const e of readdirSync(join(root, dir), { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !/\.tsx?$/.test(e.name) || /\.test\.|\.d\.ts$/.test(e.name)) continue;
    const path = join(e.parentPath, e.name);
    files.push({ file: relative(root, path), text: readFileSync(path, "utf8") });
  }
}
const sites = keptCopies(files);
console.table(copyCounts(sites));
const show = process.argv.includes("--all") ? sites : process.argv.includes("--kv") ? sites.filter((s) => s.place === "kv") : sites.filter((s) => s.stamp || s.place === "edge");
for (const s of show) console.log(`${s.place.padEnd(7)} ${(s.stamp ?? "no stamp").padEnd(8)} ${s.file}:${s.line}  ${s.text.slice(0, 110)}`);
