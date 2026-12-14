// The Actions scorer end to end on a SYNTHETIC part (never stored data): parts in, results file out, and the export's
// part planner. scripts/catalysts5-study.mjs runs as a child process exactly as the workflow runs it.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { partsOf } from "./export.server.ts";
import { mulberry32 } from "./study.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));

test("partsOf: greedy by bar-days, never an empty part, order kept", () => {
  const plan = [{ s: "A", src: "ms" as const, n: 200 }, { s: "B", src: "cd" as const, n: 200 }, { s: "C", src: "cd" as const, n: 50 }, { s: "D", src: "ti" as const, n: 500 }];
  assert.deepEqual(partsOf(plan, 300).map((p) => p.map((x) => x.s)), [["A"], ["B", "C"], ["D"]]);
  assert.deepEqual(partsOf([], 300), []);
});

test("scripts/catalysts5-study.mjs score: synthetic part -> results file with hashes and every type", () => {
  const dir = mkdtempSync(join(tmpdir(), "c5-"));
  const rnd = mulberry32(3);
  const day0 = Math.round(Date.parse("2022-01-03T00:00:00Z") / 86_400_000);
  const days: number[] = [];
  for (let d = day0; days.length < 400; d++) {
    const wd = new Date(d * 86_400_000).getUTCDay();
    if (wd !== 0 && wd !== 6) days.push(d);
  }
  const symbols = Array.from({ length: 40 }, (_, k) => {
    let px = 5 + rnd() * 10;
    const c = days.map(() => (px *= Math.exp((rnd() - 0.5) * 0.04)));
    return { s: k === 0 ? "SPY" : `T${k}`, src: "cd", ind: `I${k % 4}`, d: days, c, v: null, sf: null, ev: [[days[100 + k], "agreement"]], f4: [], si: [] };
  });
  writeFileSync(join(dir, "part-0000.json.gz"), gzipSync(Buffer.from(JSON.stringify({ v: 1, part: 0, parts: 1, symbols, fomc: [days[150]] }))));
  const out = join(dir, "results.ts");
  execFileSync(process.execPath, ["--experimental-strip-types", "scripts/catalysts5-study.mjs", "score", dir], { cwd: root, env: { ...process.env, CATALYSTS5_OUT: out }, stdio: "pipe" });
  const text = readFileSync(out, "utf8");
  assert.match(text, /export const catalysts5Study: StoredStudy = /);
  const json = JSON.parse(text.slice(text.indexOf("= ") + 2, text.lastIndexOf(";")));
  assert.equal(json.status, "scored");
  assert.equal(json.types.length, 23);
  assert.equal(json.totals.symbols, 39); // SPY is the benchmark, not a study series
  assert.match(json.registerHash, /^[0-9a-f]{64}$/);
  assert.match(json.dataHash, /^[0-9a-f]{64}$/);
  assert.equal(json.types.find((t: { type: string }) => t.type === "agreement").verdict, "too few to tell");
});
