// weak1 (W1): in a browser-like global with ?quiet=1, sharedStreamClient() answers null (no socket can be opened);
// without it, a client is made. Each case runs in its own process (the decision is kept for the page's life).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const env = { ...process.env };
delete env.NODE_TEST_CONTEXT;

function run(search: string): string {
  const code = `
    const opened = [];
    const store = new Map();
    globalThis.window = { location: { search: ${JSON.stringify(search)} }, sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) }, setTimeout, clearTimeout, addEventListener() {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
    globalThis.document = { cookie: "", visibilityState: "visible", addEventListener() {} };
    globalThis.WebSocket = class { constructor(u) { opened.push(u); } };
    const { sharedStreamClient } = await import("./src/lib/stream-client.ts");
    const c = sharedStreamClient();
    process.stdout.write(JSON.stringify({ client: c !== null, opened }));
  `;
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], { cwd: root, encoding: "utf8", env, timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr.slice(-2000));
  return r.stdout.trim().split("\n").pop() ?? "";
}

test("?quiet=1: no stream client, no socket", () => {
  assert.deepEqual(JSON.parse(run("?quiet=1&tab=today")), { client: false, opened: [] });
});

test("an ordinary page still gets its stream client", () => {
  assert.equal(JSON.parse(run("?tab=today")).client, true);
});
