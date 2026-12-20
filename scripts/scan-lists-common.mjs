// The scan lists hold common shares only (lists1, owner 2026-12-20: "Yes, amend and drop"; register amendment
// 2026-12-20-lists1-scan-lists-common-shares-only). The $1B+ list (src/lib/universe-data.ts) and the cheap list
// (src/lib/cheap-universe-data.ts) are meant to be common stocks, but on 2026-12-20 they held 22 preferreds and notes
// (12 symbols) whose ordinary-looking symbols passed the builders' symbol and name filters. pipeline4's securityKind
// (src/lib/guards/security.ts) decides: the exchanges' symbol file's kind code when the file has the listing, else the
// listing's full name, else a five-letter Nasdaq symbol's fifth letter. Common shares, ADRs, funds and unknowns stay.
//
//   node --experimental-strip-types scripts/scan-lists-common.mjs            drops them from both files, in place
//   node --experimental-strip-types scripts/scan-lists-common.mjs --check    prints what it would drop; writes nothing
//
// Both builders (universe-build.mjs and cheap-universe-build.mjs, beside this file) call commonOnly before they write, and
// repo-files.yml runs this every week, so a listing like these never comes back. Membership only: nothing is added,
// and a list's builtAt stays the day its listings were last read from the listing feed.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { notCommonProblem, securityKind } from "../src/lib/guards/security.ts";
import { pageSymbol } from "../src/lib/listed-directory.ts";

export const RULE = "pipeline4 securityKind (src/lib/guards/security.ts): a listing the exchanges' symbol file, else its name, else its Nasdaq symbol form marks as a preferred, note, warrant, unit or right is left out; common shares, ADRs, funds and unknowns stay";

/** symbol (the lists' form: BRK-B, ABR-PD) -> { code, name } from the symbol file's rows. */
export function directoryIndex(rows) {
  const out = new Map();
  for (const [sym, name, , code] of rows ?? []) {
    out.set(pageSymbol(sym), { code, name });
    out.set(String(sym).toUpperCase(), { code, name });
  }
  return out;
}

/** Why one list row is not a common share, or null. `full` is the feed's full name when the caller has it. */
export function rowProblem(row, index, full) {
  const s = String(row.s ?? row.symbol ?? "").toUpperCase();
  const d = index.get(s) ?? index.get(s.replace(/-/g, "."));
  const read = securityKind(s, { code: d?.code ?? null, name: d?.name ?? full ?? row.n ?? null });
  const problem = notCommonProblem(read, { funds: true });
  return problem ? { s, kind: read.kind, by: read.by, problem } : null;
}

/** The rows that are common shares (or ADRs, funds, unknowns), and the ones left out with why. Order is kept. */
export function commonOnly(rows, index, fullName = () => null) {
  const kept = [];
  const dropped = [];
  for (const r of rows) {
    const p = rowProblem(r, index, fullName(r));
    if (p) dropped.push(p);
    else kept.push(r);
  }
  return { kept, dropped };
}

/** The symbol file's rows from src/lib/listed-directory-data.ts, read as text (no import of the 1 MB module). */
export function readDirectoryRows(root) {
  const text = readFileSync(new URL("src/lib/listed-directory-data.ts", root), "utf8");
  const rows = [];
  for (const m of text.matchAll(/^\s*(\[".*?\]),?$/gm)) rows.push(JSON.parse(m[1]));
  return rows;
}

/** A generated list file split into its header (everything before the JSON) and the JSON body. */
export function splitListFile(text) {
  const at = text.indexOf('{"builtAt"');
  if (at < 0) throw new Error("not a generated list file (no {\"builtAt\" body)");
  const end = text.lastIndexOf("};");
  return { head: text.slice(0, at), body: JSON.parse(text.slice(at, end + 1)) };
}

const FILES = [
  { id: "universe", path: "src/lib/universe-data.ts" },
  { id: "cheap-universe", path: "src/lib/cheap-universe-data.ts" },
];

/** The type the list files declare for their `pruned` record (optional: a fresh build has none). */
export const PRUNED_TYPE = "pruned?: { at: string; rule: string; dropped: Array<{ s: string; kind: string; at: string }> }";

/** A list file's header with the `pruned` record in its declared type (unchanged when it already has it). */
export function withPrunedType(head) {
  if (head.includes("pruned?:")) return head;
  const at = head.lastIndexOf(" } = ");
  if (at < 0) throw new Error("the list file's declared type was not found");
  return `${head.slice(0, at)}; ${PRUNED_TYPE}${head.slice(at)}`;
}

/**
 * Drops the non-common rows from both list files; returns what each lost. Writes only when `write` and something
 * drops. The file keeps its builtAt (its listings were read then) and records what was left out, and when, in `pruned`.
 */
export function pruneFiles(root, { write = true, rows = readDirectoryRows(root), now = new Date() } = {}) {
  const index = directoryIndex(rows);
  const out = [];
  for (const f of FILES) {
    const url = new URL(f.path, root);
    const { head, body } = splitListFile(readFileSync(url, "utf8"));
    const { kept, dropped } = commonOnly(body.markets, index);
    out.push({ id: f.id, path: f.path, builtAt: body.builtAt, before: body.markets.length, after: kept.length, dropped });
    if (!write || !dropped.length) continue;
    const at = now.toISOString();
    const pruned = { at, rule: RULE, dropped: [...(body.pruned?.dropped ?? []), ...dropped.map((d) => ({ s: d.s, kind: d.kind, at: at.slice(0, 10) }))] };
    writeFileSync(url, `${withPrunedType(head)}${JSON.stringify({ ...body, markets: kept, pruned })};\n`);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = new URL("..", import.meta.url);
  const check = process.argv.includes("--check");
  const res = pruneFiles(root, { write: !check });
  for (const r of res) console.log(`${r.path}: ${r.before} -> ${r.after}${r.dropped.length ? `; ${check ? "would drop" : "dropped"} ${r.dropped.map((d) => `${d.s} (${d.kind}, by ${d.by})`).join(", ")}` : "; nothing to drop"}`);
  if (process.argv.includes("--json")) writeFileSync(process.argv[process.argv.indexOf("--json") + 1], JSON.stringify(res, null, 2));
}
