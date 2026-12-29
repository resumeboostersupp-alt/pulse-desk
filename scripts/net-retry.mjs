// cicd5 6 (2026-12-29): one more try, twice, for a request whose connection dropped; never for an answer. On 12-29 a
// release waited all night because one git fetch could not find github.com. A refusal (any 4xx, 429 included) and a
// server's own error are answers: they go back to the caller as they are.
//
// A read may be asked again after any broken connection. A request that changes something is asked again only when it
// never left (no address, no connection), so nothing is started twice.
export const RETRY_MS = Object.freeze([3_000, 15_000]);
const NEVER_LEFT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** fetch with those rules. `make` returns the options afresh for each try (a timeout signal runs once). */
export async function fetchRetry(url, make = () => ({}), { fetch = globalThis.fetch, sleep = wait, waits = RETRY_MS } = {}) {
  for (let i = 0; ; i++) {
    const init = make();
    try {
      return await fetch(url, init);
    } catch (e) {
      const read = /^(GET|HEAD)$/i.test(init.method ?? "GET");
      if (i >= waits.length || !(read || NEVER_LEFT.has(e?.cause?.code))) throw e;
      await sleep(waits[i]);
    }
  }
}

/** The same for a command (git, gh): asked again only when its error says the connection failed. */
export const DROPPED = /could not resolve host|couldn't resolve host|failed to connect|connection (?:refused|reset|timed out)|network is unreachable|operation timed out|TLS handshake timeout|error connecting to|no such host|i\/o timeout|unexpected EOF|early EOF/i;
export async function runRetry(run, cmd, args, { sleep = wait, waits = RETRY_MS } = {}) {
  for (let i = 0; ; i++) {
    try {
      return run(cmd, args);
    } catch (e) {
      if (i >= waits.length || !DROPPED.test(`${e?.stderr ?? ""}\n${e?.message ?? ""}`)) throw e;
      await sleep(waits[i]);
    }
  }
}
