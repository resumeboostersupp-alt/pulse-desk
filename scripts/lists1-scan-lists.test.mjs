// lists1 (owner 2026-12-20, "Yes, amend and drop"): the two scan lists hold common shares only, judged on the real
// files: the $1B+ list, the cheap list and the exchanges' symbol file as committed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cheapList } from "./cheap-universe-build.mjs";
import { commonOnly, directoryIndex, pruneFiles, readDirectoryRows, rowProblem, splitListFile } from "./scan-lists-common.mjs";

const root = new URL("..", import.meta.url);
const rows = readDirectoryRows(root);
const index = directoryIndex(rows);
const list = (path) => splitListFile(readFileSync(new URL(path, root), "utf8")).body;
const DROPPED = ["CDZIP", "EAI", "ELC", "EMP", "ENJ", "ENO", "FCNCP", "FRMEP", "GJS", "LILAP", "MNSBP", "WAFDP"];

test("the symbol file is read whole (13,270 rows on 2026-12-06), so the kind codes decide", () => {
  assert.ok(rows.length > 10_000, `${rows.length} rows`);
  assert.equal(index.get("BRK-B")?.code, "s");
});

test("neither scan list holds a listing securityKind marks as a preferred, note, warrant, unit or right", () => {
  const res = pruneFiles(root, { write: false, rows });
  for (const r of res) {
    assert.ok(r.before > 2000, `${r.path} read ${r.before} rows`);
    assert.deepEqual(r.dropped.map((d) => d.s), [], `${r.path} still holds ${r.dropped.map((d) => `${d.s} (${d.kind})`).join(", ")}`);
  }
});

test("the 12 dropped symbols are non-common by the symbol file's own code, and in neither list", () => {
  const inLists = new Set([...list("src/lib/universe-data.ts").markets, ...list("src/lib/cheap-universe-data.ts").markets].map((m) => m.s));
  for (const s of DROPPED) {
    const p = rowProblem({ s }, index);
    assert.ok(p, `${s} reads as a common share`);
    assert.equal(p.by, "symbol file", s);
    assert.ok(["note", "preferred"].includes(p.kind), `${s} is a ${p.kind}`);
    assert.ok(!inLists.has(s), `${s} is back in a scan list`);
  }
});

test("common shares, class shares, ADRs and funds stay (FCNCA, BRK-B, TSM, ARCC, IBIT)", () => {
  const { kept, dropped } = commonOnly([{ s: "FCNCA" }, { s: "BRK-B" }, { s: "TSM" }, { s: "ARCC" }, { s: "IBIT" }, { s: "FCNCP" }], index);
  assert.deepEqual(kept.map((r) => r.s), ["FCNCA", "BRK-B", "TSM", "ARCC", "IBIT"]);
  assert.deepEqual(dropped.map((d) => d.s), ["FCNCP"]);
});

test("the cheap-list builder leaves a preferred out once it has the symbol file, by the feed's full name too", () => {
  const feed = [
    { symbol: "FCNCP", name: "First Citizens BancShares, Inc. Depositary Shares", sector: "Finance", industry: "Major Banks", marketCap: "500000000", lastsale: "$16.53" },
    { symbol: "ZZZQP", name: "Example Corp 6.5% Fixed-to-Floating Rate Non-Cumulative Perpetual Shares", sector: "Finance", industry: "Banks", marketCap: "300000000", lastsale: "$24.10" },
    { symbol: "FCNCA", name: "First Citizens BancShares, Inc. Class A Common Stock", sector: "Finance", industry: "Major Banks", marketCap: "25000000000", lastsale: "$1990.00" },
  ];
  assert.deepEqual(cheapList(feed, index).map((m) => m.s), ["FCNCA"]);
  // Without the index (the old call), only the old filters run; the row shape is unchanged.
  const old = cheapList(feed);
  assert.ok(old.some((m) => m.s === "FCNCP"));
  assert.deepEqual(Object.keys(old[0]).sort(), ["cap", "ind", "last", "n", "s", "sec"]);
});

test("the register amendment covers every earlier entry that names either list, and changes no earlier entry", () => {
  const entries = JSON.parse(readFileSync(new URL("research/register.json", root), "utf8")).entries;
  const at = entries.findIndex((e) => e.id === "2026-12-20-lists1-scan-lists-common-shares-only");
  assert.ok(at > 0, "the amendment is in the register");
  const a = entries[at];
  const named = entries.slice(0, at).filter((e) => /universe-data|cheap-universe|cheapUniverse/.test(JSON.stringify(e))).map((e) => e.id);
  assert.deepEqual([...a.coversNamed].sort(), [...named].sort());
  const ids = new Set(entries.map((e) => e.id));
  for (const c of [...a.coversNamed, ...a.coversByCode.map((x) => x.id)]) assert.ok(ids.has(c), `${c} is not a register id`);
  for (const w of ["Yes, amend and drop", "securityKind", "stay exactly as recorded", "with and without"]) assert.ok(JSON.stringify(a).includes(w), `the amendment says ${w}`);
});
