// audit15 (test hygiene, standing rule from 2026-12-23): a preload that makes every real outside request fail.
// audit14 found a test whose first board read ran before its fake network was in place, so it may have reached Kalshi
// from a builder's Mac (a refused host). Run tests that touch a reader with
//   NODE_OPTIONS="--import ./scripts/no-real-fetch.mjs" node --experimental-strip-types --test <files>
// and any request to a host other than this machine throws at once, naming the host, instead of leaving the machine.
// A test that installs its own fake fetch replaces this one as before; putting the real fetch back puts this one back
// (the saved "real" fetch is this guard). Requests to localhost, 127.0.0.1 and [::1] (a test's own server) still go.
// The audit15 suite runs its children with this preload, and scripts/fetch-guard.test.mjs keeps new tests honest.

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const realFetch = globalThis.fetch;

/**
 * The host a fetch input names, or "" when it cannot be read.
 * @param {any} input
 * @returns {string}
 */
export function hostOfInput(input) {
  try {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input && typeof input.url === "string" ? input.url : String(input);
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/**
 * Every request seen by the guard and refused, for a test that wants to assert none was tried.
 * @type {string[]}
 */
export const refusedByGuard = [];

/**
 * @param {any} input
 * @param {any} [init]
 * @returns {Promise<Response>}
 */
export function guardedFetch(input, init) {
  const host = hostOfInput(input);
  if (LOCAL.has(host) && typeof realFetch === "function") return realFetch(input, init);
  refusedByGuard.push(host || "(unreadable url)");
  return Promise.reject(new Error(`no-real-fetch: a test tried to reach ${host || "an outside host"}; tests run on a fake network only (scripts/no-real-fetch.mjs)`));
}

globalThis.fetch = guardedFetch;
globalThis.__noRealFetch = true;
