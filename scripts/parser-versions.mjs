// e2e14: keeps src/lib/parser-versions.ts, the one table of the versions of the parsers behind the kept copies.
//   node --experimental-strip-types scripts/parser-versions.mjs                     lists what changed (exit 1 when anything did)
//   ... --bump <key> ... | --bump-changed    the figures read differently now: version + 1, so kept copies are read again
//   ... --same <key> ... | --same-changed    they do not: only the print is updated
// Reads and writes files of the repo only: no network, no database.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parserPrints } from "../src/lib/parser-scan.ts";
import { PARSERS } from "../src/lib/parser-versions.ts";

const root = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const file = `${root}/src/lib/parser-versions.ts`;
const [mode, ...named] = process.argv.slice(2);
const { prints } = parserPrints(root);
const changed = [...prints].filter(([k, p]) => PARSERS[k]?.[1] !== p.print).map(([k]) => k);
const gone = Object.keys(PARSERS).filter((k) => !prints.has(k));
if (!mode) {
  for (const k of changed) console.log(`${k in PARSERS ? "changed" : "new    "}  ${k}  (${prints.get(k).files.join(", ")})`);
  for (const k of gone) console.log(`gone     ${k}`);
  if (!changed.length && !gone.length) console.log(`${prints.size} kept copies, all as in the table`);
  process.exit(changed.length || gone.length ? 1 : 0);
}
if (!/^--(bump|same)(-changed)?$/.test(mode)) throw new Error(`unknown option ${mode}`);
const picked = new Set(mode.endsWith("-changed") ? changed : named);
for (const k of picked) if (!prints.has(k)) throw new Error(`no kept copy ${k}`);
const rows = [...prints].map(([k, p]) => {
  const old = PARSERS[k];
  if (!old) return [k, 1, p.print];
  return picked.has(k) ? [k, old[0] + (mode.startsWith("--bump") ? 1 : 0), p.print] : [k, old[0], old[1]];
});
const text = readFileSync(file, "utf8");
const body = rows.map(([k, v, p]) => `  ${JSON.stringify(k)}: [${v}, ${JSON.stringify(p)}],`).join("\n");
writeFileSync(file, text.replace(/(\/\/ table:start\n)[\s\S]*?( *\/\/ table:end)/, `$1${body}\n$2`));
console.log(`${rows.length} rows written, ${picked.size} ${mode.startsWith("--bump") ? "bumped" : "kept at their version"}`);
