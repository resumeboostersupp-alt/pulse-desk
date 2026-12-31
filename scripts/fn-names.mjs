// weak2 (W4, 2026-12-23): names the "page fn <hash>" callers on /api/health?detail=1's network block. The request tally
// (net-meter.ts callerOf) counts a page's server function under the first 12 characters of its id, which the build
// makes as sha256("<file relative to the repo>--<variable>_createServerFn_handler") (@tanstack/start-plugin-core,
// start-compiler generateFunctionId). So "page fn 8bebcaa47b97" (30 of api.eia.gov's 68 refused requests on 12-23) is
// src/lib/odds.functions.ts loadEconomy. Reads only this checkout; no network.
//
//   node scripts/fn-names.mjs 8bebcaa47b97 e665bc8bc0fc     names the given ids
//   node scripts/fn-names.mjs --health saved-health.json      names every page fn caller in a saved health answer
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The id the build gives a server function: TanStack Start's production rule. */
export function functionId(relativeFile, variable) {
  return createHash("sha256").update(`${relativeFile}--${variable}_createServerFn_handler`).digest("hex");
}

/** Every `const x = createServerFn(` in the given sources, as [file, variable]. Pure. */
export function serverFnsIn(files) {
  const out = [];
  for (const [file, text] of files) for (const m of String(text).matchAll(/(?:const|let)\s+([A-Za-z0-9_$]+)\s*=\s*createServerFn\b/g)) out.push([file, m[1]]);
  return out;
}

/** id prefix -> { file, name } for every server function in this checkout. */
export function nameTable(root = ROOT) {
  const list = execFileSync("git", ["grep", "-l", "createServerFn", "--", "src"], { cwd: root, encoding: "utf8" }).trim().split("\n").filter(Boolean);
  const table = new Map();
  for (const [file, name] of serverFnsIn(list.map((f) => [f, readFileSync(`${root}${f}`, "utf8")]))) table.set(functionId(file, name), { file, name });
  return table;
}

/** The function behind a caller label ("page fn abc123def456") or a bare id prefix; null when none matches. */
export function nameOf(table, label) {
  const prefix = String(label).replace(/^page fn\s+/, "").replace(/ check$/, "").trim().toLowerCase();
  if (!/^[0-9a-f]{6,64}$/.test(prefix)) return null;
  for (const [id, v] of table) if (id.startsWith(prefix)) return v;
  return null;
}

/** Each host's page-function callers in a saved health answer, named. Pure given the table. */
export function namedCallers(health, table) {
  const hosts = health?.network?.hosts ?? health?.network ?? [];
  const out = [];
  for (const h of Array.isArray(hosts) ? hosts : []) {
    for (const c of h.callersDay ?? []) {
      const fn = /^page fn /.test(c.caller) ? nameOf(table, c.caller) : null;
      out.push({ host: h.host, caller: c.caller, requests: c.requests, refusals: c.refusals, fn: fn ? `${fn.file} ${fn.name}` : null });
    }
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const table = nameTable();
  if (args[0] === "--health") {
    const rows = namedCallers(JSON.parse(readFileSync(args[1], "utf8")), table).filter((r) => r.refusals > 0 || args.includes("--all"));
    for (const r of rows) console.log(`${r.host}\t${r.requests} asked, ${r.refusals} refused\t${r.caller}${r.fn ? ` = ${r.fn}` : ""}`);
  } else {
    for (const a of args) {
      const fn = nameOf(table, a);
      console.log(`${a}\t${fn ? `${fn.file} ${fn.name}` : "no server function in this checkout has that id"}`);
    }
  }
}
