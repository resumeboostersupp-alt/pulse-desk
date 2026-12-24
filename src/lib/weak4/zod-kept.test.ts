// weak4 W1: weak3's zod jitless import was dropped from the page bundle. package.json said "sideEffects": false, so the
// bundler treated `import "@/lib/zod-jitless"` (a side-effect-only import) as removable: the served index bundle of build
// c925f2c1 has zod's eval probe but no `jitless:!0`, and the 06:01Z quiet sweep still said "Policy reports: 49 of 49
// pages (eval from index-ON3mVFZl.js ×49)". The fix names that one file as having side effects; every other file stays
// side-effect free, as before.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as { sideEffects: unknown };

test("package.json keeps the zod jitless module as the only file with side effects", () => {
  assert.deepEqual(pkg.sideEffects, ["./src/lib/zod-jitless.ts"]);
});

test("the module still sets jitless and is still the router's first import", () => {
  assert.match(readFileSync(new URL("../zod-jitless.ts", import.meta.url), "utf8"), /config\(\{ jitless: true \}\)/);
  const router = readFileSync(new URL("../../router.tsx", import.meta.url), "utf8");
  assert.equal(router.split("\n").find((l) => l.startsWith("import ")), 'import "@/lib/zod-jitless";');
});
