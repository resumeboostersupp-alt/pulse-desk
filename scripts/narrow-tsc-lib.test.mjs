import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { changedTsFiles, narrowConfig } from "./narrow-tsc-lib.mjs";

test("the changed TypeScript files, tests included; deleted files, declarations and other kinds left out", () => {
  const ns = ["M\tsrc/lib/a.ts", "A\tsrc/lib/a.test.ts", "D\tsrc/lib/gone.ts", "R100\tsrc/old.tsx\tsrc/new.tsx", "M\tscripts/x.mjs", "M\tsrc/types.d.ts", "M\tsrc/lib/a.ts", ""].join("\n");
  assert.deepEqual(changedTsFiles(ns), ["src/lib/a.test.ts", "src/lib/a.ts", "src/new.tsx"]);
  assert.deepEqual(narrowConfig(["src/x.ts"]), { extends: "./tsconfig.json", compilerOptions: { noEmit: true, incremental: false }, include: [], files: ["src/x.ts"] });
  assert.deepEqual(narrowConfig(["src/routes/api/x.ts"]).files, ["src/routes/api/x.ts", "src/routeTree.gen.ts"], "a file route needs the generated tree for its path and handlers");
  assert.deepEqual(narrowConfig(["src/routes/__root.tsx"]).files, ["src/routes/__root.tsx"]);
});

test("the pre-push hook runs the conflict check and the narrow typecheck, and is executable", () => {
  const hook = readFileSync(new URL("./hooks/pre-push", import.meta.url), "utf8");
  assert.match(hook, /scripts\/conflict-markers\.test\.mjs/);
  assert.match(hook, /scripts\/narrow-tsc\.mjs/);
  assert.ok(statSync(new URL("./hooks/pre-push", import.meta.url)).mode & 0o100);
});
