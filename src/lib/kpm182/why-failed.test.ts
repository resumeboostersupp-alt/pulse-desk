// kpm182: each way a request by name can fail, by asking the real kalshi() against a made-up exchange.
import "../../../scripts/no-real-fetch.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports } from "../test-pglite.ts";
import { whyFailed } from "./why-failed.ts";

aliasImports();
const { kalshi } = await import("../odds.functions.ts"), guard = await import("../bets-guard.ts"), URL_ = "https://api.elections.kalshi.com/trade-api/v2/markets";
const told = async (answer: () => Response | Promise<Response>) => {
  const real = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = (async () => { sent += 1; return answer(); }) as typeof fetch;
  try { await kalshi("/markets?tickers=A"); return { why: "answered", sent }; } catch (e) { return { why: whyFailed(e, guard.pausedFor(URL_)), sent }; } finally { globalThis.fetch = real; }
};

test("what Kalshi says, no answer, and our own pause after a refusal are told apart", async () => {
  assert.deepEqual(await told(() => new Response("{}", { status: 503 })), { why: "Kalshi gave an error", sent: 1 });
  assert.deepEqual(await told(() => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); }), { why: "no answer in time", sent: 1 });
  assert.deepEqual(await told(() => { throw new TypeError("fetch failed"); }), { why: "no answer in time", sent: 1 });
  assert.deepEqual(await told(() => new Response("{}", { status: 429 })), { why: "Kalshi refused", sent: 1 });
  // From here on a pause runs: nothing is sent, however often a page is opened.
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await told(() => new Response("{}")), { why: "our own pause, nothing sent", sent: 0 });
  guard.forgetRefusals();
});

test("a full line is ours, and is a pause when another server's pause is what turned it away", () => {
  assert.equal(whyFailed(new Error("Kalshi queue is full"), false), "our own line full, nothing sent");
  assert.equal(whyFailed(new Error("Kalshi queue is full"), true), "our own pause, nothing sent");
  assert.equal(whyFailed(new Error("x"), false), "other");
});
