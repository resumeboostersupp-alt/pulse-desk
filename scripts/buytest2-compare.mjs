// buytest2: do the two benches agree? Hands worlds to research/buytest/second/bench.py and compares every call and total.
//   node --experimental-strip-types scripts/buytest2-compare.mjs <worlds> [python]     made-up worlds full of trouble; prints counts
import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runBench } from "../src/lib/buytest/bench.ts";
import { asJson, roughWorld } from "../src/lib/buytest/worlds.ts";

const SECOND = fileURLToPath(new URL("../research/buytest/second/bench.py", import.meta.url));
export const TOLERANCE = 1e-4;
export function second(worlds, python = "python3") {
  // files, not pipes: a world of tens of megabytes once stopped half way through a pipe
  const dir = mkdtempSync(join(tmpdir(), "bench-")), fds = [];
  try {
    writeFileSync(join(dir, "in.json"), JSON.stringify({ worlds }));
    fds.push(openSync(join(dir, "in.json"), "r"), openSync(join(dir, "out.json"), "w"));
    const r = spawnSync(python, ["-I", SECOND], { stdio: [fds[0], fds[1], "pipe"], encoding: "utf8", timeout: 600_000 });
    if (r.status !== 0) throw new Error(`the second program stopped: ${r.error ?? r.stderr.slice(-2000)}`);
    return JSON.parse(readFileSync(join(dir, "out.json"), "utf8")).outs;
  } finally {
    for (const f of fds) closeSync(f);
    rmSync(dir, { recursive: true, force: true });
  }
}
const same = (x, y) => (typeof x === "number" && typeof y === "number" ? Math.abs(x - y) <= TOLERANCE : Array.isArray(x) && Array.isArray(y) ? x.length === y.length && x.every((z, i) => z === y[i]) : (x ?? null) === (y ?? null));
/** Every difference between one world's two answers. Figures of calls that were not bought are compared by state, reason and sessions only. */
export function differences(one, two) {
  const out = [];
  one.calls.forEach((a, i) => {
    const b = two.calls[i], keys = ["id", "state", "why", "a", ...(a.state === "bought" ? ["e", "entryKind", "last", "exit", "p", "q", "k", "thin", "sizeKnown", "before", "after", "afterNothing", "afterTakeover", "spy", "like", "likeIds", "cash"] : [])];
    for (const k of keys) if (!same(a[k], b[k])) out.push(`${a.id} ${k}: ${JSON.stringify(a[k])} against ${JSON.stringify(b[k])}`);
  });
  for (const o of ["spy", "like", "cash"]) for (const w of ["before", "after"]) {
    const a = one.whole[o][w], b = two.whole[o][w];
    if (!a !== !b) out.push(`${o} ${w}: only one has it`);
    else if (a) for (const k of ["days", "mean", "error", "degrees", "t", "p", "calls", "middle", "shareAhead", "worstTenth"]) if (!same(a[k], b[k])) out.push(`${o} ${w} ${k}: ${a[k]} against ${b[k]}`);
  }
  if (one.whole.sizeNotKnown !== two.whole.sizeNotKnown) out.push("sizeNotKnown");
  if (!same(one.whole.goneCost, two.whole.goneCost)) out.push(`goneCost: ${one.whole.goneCost} against ${two.whole.goneCost}`);
  return out;
}
export function compareRough(n, from = 1, python = "python3") {
  const sum = { worlds: 0, calls: 0, states: {}, reasons: {}, exits: {}, withLike: 0, thin: 0, different: [] };
  const add = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
  for (let s = from; s < from + n; s += 25) {
    const set = Array.from({ length: Math.min(25, from + n - s) }, (_, i) => roughWorld(s + i)), one = set.map((x) => runBench(x.world, x.calls)), two = second(set.map((x) => asJson(x.world, x.calls)), python);
    one.forEach((r, i) => {
      sum.worlds++; sum.calls += r.calls.length;
      for (const c of r.calls) { add(sum.states, c.state); if (c.why) add(sum.reasons, c.why); if (c.state === "bought") { add(sum.exits, c.exit); if (c.like != null) sum.withLike++; if (c.thin) sum.thin++; } }
      for (const d of differences(r, two[i])) sum.different.push(`world ${s + i}: ${d}`);
    });
  }
  return sum;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const s = compareRough(Number(process.argv[2] ?? 300), 1, process.argv[3]);
  console.log(JSON.stringify({ ...s, different: s.different.length }, null, 1), s.different.slice(0, 25).join("\n"));
  if (s.different.length) process.exitCode = 1;
}
