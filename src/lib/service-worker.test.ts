// nextlevel bet 7 (integrator go 2026-12-14): the service worker (public/sw.js). It must never keep a 404 or an
// /api or server-function answer, must drop every cache of another build, and must leave the bet tabs' live reads
// (server functions, exchange sockets, any other host) alone. The worker is run here in a sandbox with fakes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { swUrl, SW_ON } from "./service-worker.ts";

type Listener = (e: any) => void;
function load(build = "abc1234") {
  const listeners: Record<string, Listener> = {};
  const caches = new Map<string, Map<string, any>>();
  const store = {
    open: async (name: string) => {
      if (!caches.has(name)) caches.set(name, new Map());
      const c = caches.get(name)!;
      return { match: async (k: any) => c.get(typeof k === "string" ? k : k.url), put: async (k: any, v: any) => void c.set(typeof k === "string" ? k : k.url, v) };
    },
    keys: async () => [...caches.keys()],
    delete: async (k: string) => caches.delete(k),
    match: async (k: any) => {
      for (const c of caches.values()) if (c.has(typeof k === "string" ? k : k.url)) return c.get(typeof k === "string" ? k : k.url);
      return undefined;
    },
  };
  const self: any = {
    location: new URL(`https://desk.example/sw.js?build=${build}`),
    addEventListener: (t: string, f: Listener) => (listeners[t] = f),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const fetched: string[] = [];
  const ctx = vm.createContext({ self, caches: store, URL, Response: FakeResponse, fetch: async (r: any) => { fetched.push(typeof r === "string" ? r : r.url); if (self.next === "FAIL") throw new TypeError("Failed to fetch"); return self.next ?? new FakeResponse("ok", { status: 200 }); }, Promise });
  vm.runInContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), ctx);
  return { self, listeners, caches, fetched };
}
class FakeResponse {
  status: number;
  ok: boolean;
  type: string;
  redirected = false;
  body: string;
  headers: Map<string, string>;
  constructor(body: string, init: { status?: number; headers?: Record<string, string> } = {}) {
    this.body = body;
    this.status = init.status ?? 200;
    this.ok = this.status >= 200 && this.status < 300;
    this.type = "basic";
    this.headers = new Map(Object.entries(init.headers ?? {}));
  }
  clone() {
    return this;
  }
}
const req = (url: string, extra: Record<string, unknown> = {}) => ({ url, method: "GET", mode: "cors", destination: "", ...extra });
async function onFetch(sw: ReturnType<typeof load>, r: ReturnType<typeof req>): Promise<any> {
  let answered = null as Promise<any> | null;
  sw.listeners.fetch({ request: r, respondWith: (p: Promise<any>) => (answered = Promise.resolve(p)), waitUntil: () => {} });
  return answered ? await answered : null;
}

test("the page registers the worker with its build in the address, and never in development", () => {
  assert.equal(swUrl("abc1234"), "/sw.js?build=abc1234");
  assert.equal(swUrl("dev"), null);
  assert.equal(swUrl(""), null);
  assert.equal(SW_ON, true);
});

test("/api, server functions, other hosts and non-GET requests are not touched at all", async () => {
  const sw = load();
  for (const u of ["https://desk.example/api/quotes?x=1", "https://desk.example/_serverFn/abc?createServerFn", "https://api.elections.kalshi.com/trade-api/v2/markets", "https://gamma-api.polymarket.com/events", "https://desk.example/api/health"]) {
    assert.equal(await onFetch(sw, req(u)), null, u);
  }
  assert.equal(await onFetch(sw, req("https://desk.example/assets/app-1.js", { method: "POST" })), null);
  assert.equal(sw.fetched.length, 0);
});

test("a hashed asset is kept after a 200 and answered from the cache next time; a 404 is never kept", async () => {
  const sw = load();
  sw.self.next = new FakeResponse("js", { status: 200 });
  await onFetch(sw, req("https://desk.example/assets/app-1.js"));
  assert.equal(sw.fetched.length, 1);
  await onFetch(sw, req("https://desk.example/assets/app-1.js"));
  assert.equal(sw.fetched.length, 1, "second answer from the cache");
  sw.self.next = new FakeResponse("missing", { status: 404 });
  const r = await onFetch(sw, req("https://desk.example/assets/gone-2.js"));
  assert.equal(r.status, 404, "the 404 is passed on");
  await onFetch(sw, req("https://desk.example/assets/gone-2.js"));
  assert.equal(sw.fetched.length, 3, "and asked again: never kept");
  const kept = [...sw.caches.values()].flatMap((c) => [...c.keys()]);
  assert.deepEqual(kept, ["https://desk.example/assets/app-1.js"]);
});

test("a page is always read from the network (bet tabs included); offline, a plain offline page, never a stored copy", async () => {
  const sw = load();
  sw.self.next = new FakeResponse("<html>kalshi</html>", { status: 200 });
  const r = await onFetch(sw, req("https://desk.example/?tab=kalshi", { mode: "navigate", destination: "document" }));
  assert.equal(r.body, "<html>kalshi</html>");
  assert.equal([...sw.caches.values()].flatMap((c) => [...c.keys()]).length, 0, "no page is kept");
  const failing = load();
  failing.self.next = "FAIL";
  const offline = await onFetch(failing, req("https://desk.example/?tab=kalshi", { mode: "navigate", destination: "document" }));
  assert.equal(offline.status, 503);
  assert.match(offline.body, /You are offline/);
  assert.doesNotMatch(offline.body, /kalshi/i, "never a stored copy of a bet page");
});

test("activating a new build drops every cache of another build, and nothing else", async () => {
  const sw = load("new5678");
  const names = ["pulse-desk-assets-old1234", "pulse-desk-assets-new5678", "someone-else"];
  for (const n of names) sw.caches.set(n, new Map());
  let done: Promise<any> | null = null;
  sw.listeners.activate({ waitUntil: (p: Promise<any>) => (done = p) });
  await done;
  assert.deepEqual([...sw.caches.keys()].sort(), ["pulse-desk-assets-new5678", "someone-else"]);
});

test("the worker answers the offline page itself when the network fails", async () => {
  const src = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
  assert.match(src, /You are offline/);
  assert.doesNotMatch(src, /cache\.put\([^)]*navigate/);
});

// clientwatch (2026-12-14): a worker whose cache cannot be read must not fail the site's own files (the owner's page
// that never started, under a worker, on desktop Chrome). The cache is a speed-up: on any cache error the network
// answers, as with no worker at all.
test("a cache that cannot be opened or read still lets the site's files load from the network", async () => {
  const vmCaches = { open: async () => { throw new DOMException("The operation failed for reasons unrelated to the database itself", "UnknownError"); } };
  // Re-run the worker with the broken store.
  const listeners: Record<string, Listener> = {};
  const self: any = { location: new URL("https://desk.example/sw.js?build=b1"), addEventListener: (t: string, f: Listener) => (listeners[t] = f), skipWaiting: async () => {}, clients: { claim: async () => {} } };
  const fetched: string[] = [];
  vm.runInContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), vm.createContext({ self, caches: vmCaches, URL, Response: FakeResponse, fetch: async (r: any) => { fetched.push(r.url); return new FakeResponse("js", { status: 200 }); }, Promise }));
  let answered = null as Promise<any> | null;
  listeners.fetch({ request: req("https://desk.example/assets/app-1.js"), respondWith: (p: Promise<any>) => (answered = Promise.resolve(p)), waitUntil: () => {} });
  const r = await answered!;
  assert.equal(r.status, 200, "the file is served from the network");
  assert.deepEqual(fetched, ["https://desk.example/assets/app-1.js"]);
  // A put that fails is ignored too.
  const listeners2: Record<string, Listener> = {};
  const self2: any = { ...self, addEventListener: (t: string, f: Listener) => (listeners2[t] = f) };
  const putFails = { open: async () => ({ match: async () => undefined, put: async () => { throw new DOMException("quota", "QuotaExceededError"); } }) };
  vm.runInContext(readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8"), vm.createContext({ self: self2, caches: putFails, URL, Response: FakeResponse, fetch: async () => new FakeResponse("js", { status: 200 }), Promise }));
  let answered2 = null as Promise<any> | null;
  listeners2.fetch({ request: req("https://desk.example/assets/app-2.js"), respondWith: (p: Promise<any>) => (answered2 = Promise.resolve(p)), waitUntil: () => {} });
  assert.equal((await answered2!).status, 200);
});
