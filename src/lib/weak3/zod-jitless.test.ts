// weak3 (W1): with src/lib/zod-jitless.ts imported first, building and parsing a zod object never calls the Function
// constructor (the eval probe a strict policy reports on every page). Positive control: without it, zod does call it.
// Each case runs in its own process, since zod caches the probe's answer once per process.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const jitless = pathToFileURL(fileURLToPath(new URL("../zod-jitless.ts", import.meta.url))).href;

function functionCalls(withJitless: boolean): number {
  const script = `
    let calls = 0;
    const Real = globalThis.Function;
    globalThis.Function = new Proxy(Real, { construct(t, args) { calls++; return Reflect.construct(t, args); }, apply(t, self, args) { calls++; return Reflect.apply(t, self, args); } });
    ${withJitless ? `await import(${JSON.stringify(jitless)});` : ""}
    const { z } = await import("zod");
    const S = z.object({ channel: z.literal("c"), version: z.number().int().positive(), type: z.string().min(1) });
    for (let i = 0; i < 3; i++) S.parse({ channel: "c", version: 1, type: "hello" });
    console.log(String(calls));`;
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const out = execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script], { env, encoding: "utf8", cwd: fileURLToPath(new URL("../../..", import.meta.url)) });
  return Number(out.trim().split("\n").pop());
}

test("zod-jitless: no Function constructor call when the page builds and parses a schema", () => {
  assert.equal(functionCalls(true), 0);
});

test("zod-jitless positive control: zod probes with the Function constructor without it", () => {
  assert.ok(functionCalls(false) >= 1);
});

test("zod-jitless is the router's first import, so it runs before any schema is built", () => {
  const router = readFileSync(fileURLToPath(new URL("../../router.tsx", import.meta.url)), "utf8");
  const firstImport = router.split("\n").find((l) => l.startsWith("import "));
  assert.equal(firstImport, 'import "@/lib/zod-jitless";');
});
