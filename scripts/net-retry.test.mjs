// cicd5 6: a dropped connection is asked again, an answer never is.   node --test scripts/net-retry.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchRetry, runRetry, RETRY_MS } from "./net-retry.mjs";

const sleep = async () => {};
const drop = (code) => Object.assign(new TypeError("fetch failed"), { cause: { code } });
const fake = (...replies) => {
  const calls = [];
  return { calls, fetch: async (url, init) => { calls.push(init); const r = replies[Math.min(calls.length, replies.length) - 1]; if (r instanceof Error) throw r; return r; } };
};

test("a read is asked again after a dropped connection, with fresh options, and gives up after the last try", async () => {
  const f = fake(drop("ECONNRESET"), drop("ENOTFOUND"), new Response("ok"));
  let made = 0;
  assert.equal((await fetchRetry("https://x.test", () => ({ n: ++made }), { fetch: f.fetch, sleep })).status, 200);
  assert.deepEqual(f.calls.map((c) => c.n), [1, 2, 3]);
  const g = fake(drop("ECONNRESET"));
  await assert.rejects(fetchRetry("https://x.test", undefined, { fetch: g.fetch, sleep }), /fetch failed/);
  assert.equal(g.calls.length, RETRY_MS.length + 1);
});

test("an answer is never asked for again: refusals and server errors go back as they are", async () => {
  for (const status of [401, 403, 404, 418, 429, 451, 500, 502, 503]) {
    const f = fake(new Response("", { status }));
    assert.equal((await fetchRetry("https://x.test", undefined, { fetch: f.fetch, sleep })).status, status);
    assert.equal(f.calls.length, 1, String(status));
  }
});

test("a change is asked again only when it never left", async () => {
  const post = () => ({ method: "POST" });
  const reset = fake(drop("ECONNRESET"), new Response("ok"));
  await assert.rejects(fetchRetry("https://x.test", post, { fetch: reset.fetch, sleep }));
  assert.equal(reset.calls.length, 1, "it may have arrived");
  const dns = fake(drop("ENOTFOUND"), new Response("ok"));
  assert.equal((await fetchRetry("https://x.test", post, { fetch: dns.fetch, sleep })).status, 200);
});

test("git and gh: a lost connection is tried again, a refusal is not", async () => {
  const runs = (msg, okAt) => { let n = 0; return { run: () => { n++; if (n < okAt) throw Object.assign(new Error("Command failed"), { stderr: msg }); return "out"; }, n: () => n }; };
  const lost = runs("fatal: unable to access 'https://github.com/o/r.git/': Could not resolve host: github.com", 3);
  assert.equal(await runRetry(lost.run, "git", ["fetch"], { sleep }), "out");
  for (const msg of ["! [rejected] main -> main (non-fast-forward)", "gh: API rate limit exceeded (HTTP 403)", "HTTP 429", "remote: Permission denied"]) {
    const r = runs(msg, 3);
    await assert.rejects(runRetry(r.run, "git", ["push"], { sleep }));
    assert.equal(r.n(), 1, msg);
  }
});
