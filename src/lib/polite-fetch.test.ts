// The shared request rules (polite-fetch.ts) and what loadFeed does with them (feed-cache.server.ts), platform health
// round 2026-12-08.
//
//   node --experimental-strip-types --test src/lib/polite-fetch.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { HOST_HOLD_MS, politeRequest, type PoliteInit } from "./polite-fetch.ts";
import { FAILED_RETRY_MS, isEmptyRead, loadFeed, warmEarly } from "./feed-cache.server.ts";
import { memory } from "./__fixtures__/free-feeds/kit.ts";

type Call = { url: string; headers: Record<string, string>; at: number };
/** A fetch that answers from a script, one entry per call; records each call. Fresh per test (holds are per fetch). */
function scripted(answers: Array<Response | Error | ((url: string) => Response | Promise<Response>)>) {
  const calls: Call[] = [];
  let i = 0;
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: { ...((init?.headers as Record<string, string>) ?? {}) }, at: Date.now() });
    const a = answers[Math.min(i++, answers.length - 1)];
    if (a instanceof Error) throw a;
    return typeof a === "function" ? a(url) : a.clone();
  };
  return { fn, calls };
}
const init = (over: Partial<PoliteInit> = {}): PoliteInit => ({ timeoutMs: 2000, deadline: Date.now() + 10_000, ...over });
const sleeps: number[] = [];
const fast = { sleep: async (ms: number) => void sleeps.push(ms), random: () => 0.5 };
const text = (r: Response) => r.text();
const timeoutError = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });

test("a 200 is read once; its ETag and Last-Modified come back", async () => {
  const f = scripted([new Response("hello", { status: 200, headers: { etag: '"v1"', "last-modified": "Mon, 07 Dec 2026 10:00:00 GMT" } })]);
  const out = await politeRequest(f.fn, "https://a.example/x", init(), text, fast);
  assert.equal(out.kind, "ok");
  assert.equal(out.kind === "ok" && out.value, "hello");
  assert.deepEqual(out.kind === "ok" && out.validators, { etag: '"v1"', lastModified: "Mon, 07 Dec 2026 10:00:00 GMT" });
  assert.equal(f.calls.length, 1);
});

test("one retry after a 5xx or a network error, after a 250-750 ms wait; never a third request", async () => {
  sleeps.length = 0;
  const a = scripted([new Response("", { status: 503 }), new Response("ok", { status: 200 })]);
  const ok = await politeRequest(a.fn, "https://a.example/x", init(), text, fast);
  assert.equal(ok.kind, "ok");
  assert.equal(ok.tries, 2);
  assert.deepEqual(sleeps, [500], "random 0.5 -> 250 + 250 ms");
  const b = scripted([new Response("", { status: 502 }), new Response("", { status: 500 }), new Response("never", { status: 200 })]);
  const bad = await politeRequest(b.fn, "https://b.example/x", init(), text, fast);
  assert.equal(bad.kind, "failed");
  assert.equal(b.calls.length, 2, "one retry only");
  const c = scripted([new TypeError("fetch failed"), new Response("ok", { status: 200 })]);
  const net = await politeRequest(c.fn, "https://c.example/x", init(), text, fast);
  assert.equal(net.kind, "ok");
  assert.equal(c.calls.length, 2);
});

test("no retry after a timeout, a 404, or when the deadline leaves no room", async () => {
  const t = scripted([timeoutError(), new Response("late", { status: 200 })]);
  const slow = await politeRequest(t.fn, "https://a.example/x", init(), text, fast);
  assert.equal(slow.kind === "failed" && slow.reason, "timed out");
  assert.equal(t.calls.length, 1, "a slow host is not asked twice");
  const n = scripted([new Response("", { status: 404 }), new Response("x", { status: 200 })]);
  const missing = await politeRequest(n.fn, "https://a.example/y", init(), text, fast);
  assert.equal(missing.kind === "failed" && missing.status, 404);
  assert.equal(n.calls.length, 1);
  const d = scripted([new Response("", { status: 503 }), new Response("x", { status: 200 })]);
  const tight = await politeRequest(d.fn, "https://a.example/z", init({ deadline: Date.now() + 1200 }), text, fast);
  assert.equal(tight.kind, "failed");
  assert.equal(d.calls.length, 1, "no retry with under the wait plus 1.5 s left");
});

test("a refusal (403/418/429/451 or a challenge page) is never retried, and the host is held for the other readers", async () => {
  for (const status of [403, 418, 429, 451]) {
    const f = scripted([new Response("", { status }), new Response("x", { status: 200 })]);
    const out = await politeRequest(f.fn, "https://r.example/a", init(), text, fast);
    assert.equal(out.kind, "refused");
    assert.equal(out.kind === "refused" && out.status, status);
    assert.equal(f.calls.length, 1, `${status} not retried`);
    // Another reader on the same fetch function asks the same host: no request goes out.
    const again = await politeRequest(f.fn, "https://r.example/other-path", init(), text, fast);
    assert.equal(again.kind, "refused");
    assert.equal(f.calls.length, 1, "held");
    // A different host is not affected (and is never asked in its place by the reader).
    const other = await politeRequest(f.fn, "https://s.example/a", init(), text, fast);
    assert.equal(other.kind, "ok");
  }
  const ch = scripted([new Response("<html>Just a moment</html>", { status: 200, headers: { "cf-mitigated": "challenge" } })]);
  const out = await politeRequest(ch.fn, "https://c.example/a", init(), text, fast);
  assert.equal(out.kind === "refused" && out.challenge, true, "a challenge page is a refusal, whatever its status");
  // The hold ends after HOST_HOLD_MS; with shareHolds off (a test's own fetch in the loaders) nothing is held.
  let t = Date.now();
  const h = scripted([new Response("", { status: 429 }), new Response("x", { status: 200 })]);
  await politeRequest(h.fn, "https://h.example/a", init(), text, { ...fast, clock: () => t });
  t += HOST_HOLD_MS + 1;
  const later = await politeRequest(h.fn, "https://h.example/a", init({ deadline: t + 10_000 }), text, { ...fast, clock: () => t });
  assert.equal(later.kind, "ok");
  const u = scripted([new Response("", { status: 429 }), new Response("x", { status: 200 })]);
  await politeRequest(u.fn, "https://u.example/a", init(), text, { ...fast, shareHolds: false });
  assert.equal((await politeRequest(u.fn, "https://u.example/a", init(), text, { ...fast, shareHolds: false })).kind, "ok");
});

test("one request at a time per host (two for Yahoo's chart host); other hosts run beside it", async () => {
  let inFlight: Record<string, number> = {};
  const most: Record<string, number> = {};
  const fn = async (url: string) => {
    const host = new URL(url).host;
    inFlight[host] = (inFlight[host] ?? 0) + 1;
    most[host] = Math.max(most[host] ?? 0, inFlight[host]);
    await new Promise((r) => setTimeout(r, 30));
    inFlight[host]--;
    return new Response("ok", { status: 200 });
  };
  const urls = ["https://one.example/1", "https://one.example/2", "https://one.example/3", "https://two.example/1", "https://two.example/2", "https://query1.finance.yahoo.com/a", "https://query1.finance.yahoo.com/b", "https://query1.finance.yahoo.com/c"];
  const outs = await Promise.all(urls.map((u) => politeRequest(fn, u, init(), text, fast)));
  assert.ok(outs.every((o) => o.kind === "ok"));
  assert.equal(most["one.example"], 1);
  assert.equal(most["two.example"], 1);
  assert.equal(most["query1.finance.yahoo.com"], 2);
  inFlight = {};
  // The wait for a turn counts against the deadline: a request whose turn does not come in time is not sent.
  const slowFn = async () => {
    await new Promise((r) => setTimeout(r, 200));
    return new Response("ok", { status: 200 });
  };
  const deadline = Date.now() + 100;
  const [first, second] = await Promise.all([politeRequest(slowFn, "https://w.example/1", init({ deadline: Date.now() + 5000 }), text, fast), politeRequest(slowFn, "https://w.example/2", init({ deadline }), text, fast)]);
  assert.equal(first.kind, "ok");
  assert.equal(second.kind === "failed" && second.reason, "out of time waiting for its turn");
});

test("conditional request: the kept validators go out; a 304 says the kept copy is current", async () => {
  const f = scripted([new Response(null, { status: 304 })]);
  const out = await politeRequest(f.fn, "https://a.example/x", init({ validators: { etag: '"v1"', lastModified: "Mon, 07 Dec 2026 10:00:00 GMT" } }), text, fast);
  assert.equal(out.kind, "not-modified");
  assert.equal(f.calls[0].headers["If-None-Match"], '"v1"');
  assert.equal(f.calls[0].headers["If-Modified-Since"], "Mon, 07 Dec 2026 10:00:00 GMT");
  const g = scripted([new Response("x", { status: 200 })]);
  await politeRequest(g.fn, "https://a.example/x", init(), text, fast);
  assert.equal(g.calls[0].headers["If-None-Match"], undefined, "no validators, no conditional header");
});

// ------------------------------------------------------------------ loadFeed (feed-cache.server.ts)

const NOW = Date.parse("2026-12-08T15:00:00Z");
const HOUR = 3600_000;
const kept = async (sql: Awaited<ReturnType<typeof memory>>, key: string) => {
  const [row] = await (sql as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<Array<{ value: unknown }>>)`select value from kv where key = ${key}`;
  return (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as Record<string, unknown> | undefined;
};

test("loadFeed: a store-only read never asks the source and says when nothing, or nothing recent, is kept", async () => {
  const sql = await memory();
  const f = scripted([new Response(JSON.stringify([1, 2]), { status: 200 })]);
  const spec = { key: "feed:test-store-only", source: "Test source", refreshMs: 24 * HOUR, read: async (get: (u: string) => Promise<unknown>) => (await get("https://t.example/a")) as number[] | null };
  const none = await loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: NOW, storeOnly: true });
  assert.equal(f.calls.length, 0);
  assert.equal(none.data, null);
  assert.match(none.note!, /not been read yet; the site's collector reads them/);
  const read = await loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: NOW });
  assert.deepEqual(read.data, [1, 2]);
  assert.equal((await kept(sql, spec.key))?.every, 24 * HOUR, "the feed's cadence is kept beside its copy");
  const fresh = await loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: NOW + 30 * HOUR, storeOnly: true });
  assert.equal(fresh.note, null, "under twice the cadence: shown as it is");
  const late = await loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: NOW + 49 * HOUR, storeOnly: true });
  assert.deepEqual(late.data, [1, 2]);
  assert.match(late.note!, /last read 2026-12-08 15:00 UTC, later than planned/);
  assert.equal(f.calls.length, 1);
});

test("loadFeed: a failed read is remembered for 15 minutes, so page views do not ask a failing host each time", async () => {
  const sql = await memory();
  const f = scripted([new Response("", { status: 404 })]);
  const spec = { key: "feed:test-failing", source: "Test source", refreshMs: 6 * HOUR, read: async (get: (u: string) => Promise<unknown>) => (await get("https://t.example/a")) as number[] | null };
  const a = await loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: NOW });
  assert.match(a.note!, /could not be read just now/);
  const b = await loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: NOW + 5 * 60_000 });
  assert.match(b.note!, /could not be read a moment ago/);
  assert.equal(f.calls.length, 1);
  await loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: NOW + FAILED_RETRY_MS + 1 });
  assert.equal(f.calls.length, 2);
  assert.equal((await kept(sql, spec.key))?.failures, 2, "failures in a row are counted for the feed check");
});

test("loadFeed: an empty answer is stored but counted; a conditional feed's 304 keeps the copy and moves its time", async () => {
  const sql = await memory();
  const e = scripted([new Response("[]", { status: 200 })]);
  const spec = { key: "feed:test-empty", source: "Test source", refreshMs: HOUR, read: async (get: (u: string) => Promise<unknown>) => (await get("https://t.example/a")) as number[] | null };
  await loadFeed(spec, { sql, fetch: e.fn as typeof fetch, now: NOW });
  await loadFeed(spec, { sql, fetch: e.fn as typeof fetch, now: NOW + 2 * HOUR });
  assert.equal((await kept(sql, spec.key))?.emptyReads, 2);
  assert.equal(isEmptyRead({ a: [], b: null, c: {} }), true);
  assert.equal(isEmptyRead({ a: [1] }), false);
  assert.equal(isEmptyRead(0), false);

  const c = scripted([new Response(JSON.stringify([7]), { status: 200, headers: { etag: '"w1"' } }), new Response(null, { status: 304 })]);
  const cond = { ...spec, key: "feed:test-conditional", conditional: true };
  const first = await loadFeed(cond, { sql, fetch: c.fn as typeof fetch, now: NOW });
  assert.deepEqual(first.data, [7]);
  const second = await loadFeed(cond, { sql, fetch: c.fn as typeof fetch, now: NOW + 2 * HOUR });
  assert.equal(c.calls[1].headers["If-None-Match"], '"w1"');
  assert.deepEqual(second.data, [7]);
  assert.equal(second.readAt, new Date(NOW + 2 * HOUR).toISOString(), "a 304 means the copy is current now");
  assert.equal(second.note, null);
});

test("a request's time limit keeps Node running until it fires, and lets go once the request ends (debugall A2)", async () => {
  // In a fresh process, nothing but the time limit is pending: AbortSignal.timeout's unref'd timer let the event loop
  // run dry and the process exit (13: unsettled await) before the TimeoutError, which is how CI's net-meter test died.
  const { spawnSync } = await import("node:child_process");
  const mod = new URL("./polite-fetch.ts", import.meta.url).href;
  const script = `
    const { politeFetch } = await import(${JSON.stringify(mod)});
    const hang = (_u, init) => new Promise((_r, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
    const t0 = Date.now();
    const e = await politeFetch("https://hang.example/", { timeoutMs: 300 }, { fetchFn: hang, shareHolds: false }).catch((x) => x);
    const quick = await politeFetch("https://quick.example/", { timeoutMs: 60000 }, { fetchFn: async () => new Response("ok"), shareHolds: false });
    console.log(JSON.stringify({ name: e && e.name, ms: Date.now() - t0, status: quick.status }));`;
  const t0 = Date.now();
  const run = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script], { encoding: "utf8", timeout: 30_000 });
  assert.equal(run.status, 0, `exit ${run.status}: ${run.stderr.slice(0, 300)}`);
  const out = JSON.parse(run.stdout.trim().split("\n").pop() ?? "{}");
  assert.equal(out.name, "TimeoutError");
  assert.ok(out.ms >= 250 && out.ms < 5000, `${out.ms} ms`);
  assert.equal(out.status, 200);
  assert.ok(Date.now() - t0 < 20_000, "a finished request's 60 s limit does not keep the process alive");
});

test("jobs1: inside the warm step a half-hourly copy 25 minutes old is read again; a page view keeps it", async () => {
  const sql = await memory();
  const f = scripted([new Response(JSON.stringify([1]), { status: 200 }), new Response(JSON.stringify([2]), { status: 200 })]);
  const spec = { key: "feed:test-warm-early", source: "Test source", refreshMs: HOUR / 2, read: async (get: (u: string) => Promise<unknown>) => (await get("https://t.example/a")) as number[] | null };
  await loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: NOW });
  const later = NOW + 25 * 60_000;
  const page = await loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: later });
  assert.deepEqual(page.data, [1], "a page view: still fresh");
  assert.equal(f.calls.length, 1);
  const warm = await warmEarly(() => loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: later }));
  assert.deepEqual(warm.data, [2], "the warm step: due (7.5 minutes early is allowed)");
  assert.equal(f.calls.length, 2);
  const tooEarly = await warmEarly(() => loadFeed(spec, { sql, fetch: f.fn as typeof fetch, now: later + 10 * 60_000 }));
  assert.equal(f.calls.length, 2, "10 minutes after a read is too early even for the warm step");
  assert.deepEqual(tooEarly.data, [2]);
});
