// reach (nextlevel bet 2): the service worker's push handling. A push has no payload; the worker reads
// /api/push-alerts with the person's own cookie, never caches it, and shows one notification. Run in a sandbox.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

type Listener = (e: any) => any;
function load(answer: { status: number; body?: unknown } | "FAIL") {
  const listeners: Record<string, Listener> = {};
  const shown: Array<{ title: string; opts: any }> = [];
  const opened: string[] = [];
  const fetched: Array<{ url: string; init: any }> = [];
  const cachePuts: string[] = [];
  const windows: any[] = [];
  const self: any = {
    location: new URL("https://desk.example/sw.js?build=abc"),
    addEventListener: (t: string, f: Listener) => (listeners[t] = f),
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => windows, openWindow: async (u: string) => void opened.push(u) },
    registration: { showNotification: async (title: string, opts: any) => void shown.push({ title, opts }) },
  };
  const caches = { open: async () => ({ match: async () => undefined, put: async (k: any) => void cachePuts.push(String(k?.url ?? k)) }), keys: async () => [], delete: async () => true };
  const fetch = async (url: string, init: any) => {
    fetched.push({ url, init });
    if (answer === "FAIL") throw new TypeError("Failed to fetch");
    return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.body };
  };
  vm.runInContext(readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8"), vm.createContext({ self, caches, URL, Response: class {}, fetch, Promise }));
  return { self, listeners, shown, opened, fetched, cachePuts, windows };
}
async function push(sw: ReturnType<typeof load>) {
  let done: Promise<unknown> | null = null;
  sw.listeners.push({ data: null, waitUntil: (p: Promise<unknown>) => (done = p) });
  await done;
}

test("a push reads the person's released alerts with their cookie, uncached, and shows one notification", async () => {
  const sw = load({ status: 200, body: { signedIn: true, alerts: [{ id: "a", kind: "range-break", title: "AAPL closed above its 5-session range", body: "Close 213", at: "2026-12-15T12:30:00Z" }] } });
  await push(sw);
  assert.equal(sw.fetched.length, 1);
  assert.equal(sw.fetched[0].url, "/api/push-alerts");
  assert.equal(sw.fetched[0].init.credentials, "same-origin");
  assert.equal(sw.fetched[0].init.cache, "no-store");
  assert.deepEqual(sw.cachePuts, []);
  assert.equal(sw.shown.length, 1);
  assert.equal(sw.shown[0].title, "AAPL closed above its 5-session range");
  assert.equal(sw.shown[0].opts.body, "Close 213");
  assert.equal(sw.shown[0].opts.tag, "pulse-desk-alerts");
  assert.equal(sw.shown[0].opts.data.url, "/?tab=today");
});

test("several alerts become one notification with a count", async () => {
  const sw = load({ status: 200, body: { signedIn: true, alerts: [{ title: "One", body: "" }, { title: "Two", body: "" }, { title: "Three", body: "" }] } });
  await push(sw);
  assert.equal(sw.shown[0].title, "Pulse Desk: 3 alerts");
  assert.match(sw.shown[0].opts.body, /One · Two · Three/);
});

test("signed out, offline or an error: a plain 'alerts waiting' with nothing in it", async () => {
  for (const answer of [{ status: 401, body: { signedIn: false, alerts: [] } }, "FAIL" as const, { status: 503 }, { status: 200, body: { signedIn: true, alerts: [] } }]) {
    const sw = load(answer);
    await push(sw);
    assert.equal(sw.shown.length, 1);
    assert.equal(sw.shown[0].title, "Pulse Desk: alerts waiting");
    assert.match(sw.shown[0].opts.body, /Open the desk/);
  }
});

test("tapping the notification opens Today, or focuses an open desk window", async () => {
  const sw = load({ status: 200, body: { alerts: [] } });
  let done: Promise<unknown> | null = null;
  const note = { close: () => {}, data: { url: "/?tab=today" } };
  sw.listeners.notificationclick({ notification: note, waitUntil: (p: Promise<unknown>) => (done = p) });
  await done;
  assert.deepEqual(sw.opened, ["/?tab=today"]);
  const sw2 = load({ status: 200, body: { alerts: [] } });
  const focused: string[] = [];
  sw2.windows.push({ url: "https://desk.example/?tab=bets", focus: async () => void focused.push("f"), navigate: async (u: string) => void focused.push(u) });
  sw2.listeners.notificationclick({ notification: note, waitUntil: (p: Promise<unknown>) => (done = p) });
  await done;
  assert.deepEqual(focused, ["/?tab=today", "f"]);
  assert.deepEqual(sw2.opened, []);
});
