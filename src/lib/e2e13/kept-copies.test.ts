// e2e13 item 3: the kept-copy listing, the build stamp, and the Patterns reading that carries it. No network.
//   node --experimental-strip-types --test src/lib/e2e13/kept-copies.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { copyCounts, keptCopies } from "./kept-copies.ts";
import { fromOtherBuild } from "../build-id.ts";

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the listing finds each kind of copy and its stamp, and skips comments", () => {
  const sites = keptCopies([
    { file: "a.ts", text: "let kept: { at: number } | null = null;\n// let kept: X = null" },
    { file: "b.ts", text: "await sql`insert into kv (key, value) values ('x', ${JSON.stringify({ at, rows })})`;" },
    { file: "c.ts", text: "await sql`insert into kv (key, value) values ('x', ${JSON.stringify({ at, build: BUILD_ID, rows })})`;" },
    { file: "d.ts", text: "await sql`insert into kv (key, value) values ('x', ${JSON.stringify({ rule: TIER_RULE, rows })})`;" },
    { file: "e.tsx", text: "window.localStorage.setItem(KEY, v);" },
    { file: "f.ts", text: "return new Response(b, { headers: sharedCache(15, 45) });" },
  ]);
  assert.deepEqual(sites.map((s) => [s.file, s.place, s.stamp]), [["a.ts", "memory", null], ["b.ts", "kv", null], ["c.ts", "kv", "build"], ["d.ts", "kv", "rule"], ["e.tsx", "browser", null], ["f.ts", "edge", null]]);
  assert.equal(copyCounts(sites).kv.none, 1);
});

test("a copy is another build's when its stamp differs or is missing; a server with no build id never says so", () => {
  assert.equal(fromOtherBuild({ build: "aaa" }, "aaa"), false);
  assert.equal(fromOtherBuild({ build: "aaa" }, "bbb"), true);
  assert.equal(fromOtherBuild({}, "bbb"), true);
  assert.equal(fromOtherBuild({}, "dev"), false);
  assert.equal(fromOtherBuild(null, "bbb"), false);
});

test("the stored page answers and the Patterns reading are both stamped", () => {
  const kv = keptCopies(["lib/stored-answer.server.ts", "lib/market.functions.ts"].map((file) => ({ file, text: src(file) }))).filter((s) => s.place === "kv");
  assert.ok(kv.some((s) => s.file.endsWith("stored-answer.server.ts") && s.stamp === "build"));
  assert.ok(kv.some((s) => s.text.includes("'setups'") && s.stamp === "build"));
  // An older build's reading is never put in this server's memory, which would keep it until the next close.
  assert.match(src("lib/market.functions.ts"), /if \(fromOtherBuild\(value\)\) \{[\s\S]{0,200}return value\.rows;\n\s+\}\n\s+setupsMemo\.key = key;/);
});
