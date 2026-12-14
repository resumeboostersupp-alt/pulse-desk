import { test } from "node:test";
import assert from "node:assert/strict";
import { gatedHost } from "./ingest/refused-hosts.ts";
import { CONNECTIONS, KEYED, UPPER_SNAKE, gateNote, fillProbe, hostOfUrl, isConnReport, listProblems, mayReuse, probeUrl, runPool, stateFor, summarise, type Connection, type ConnResult } from "./connections.ts";

const NOW = Date.UTC(2026, 11, 2, 15, 0, 0); // a Wednesday

test("the list is sound: unique ids, https probes on their own host, UPPER_SNAKE keys, no key in any probe", () => {
  assert.deepEqual(listProblems(CONNECTIONS, KEYED, NOW), []);
  assert.equal(new Set(CONNECTIONS.map((c) => c.id)).size, CONNECTIONS.length);
  for (const c of CONNECTIONS) {
    assert.ok(probeUrl(c, NOW).startsWith("https://"), c.id);
    if (c.needsKey != null) assert.match(c.needsKey, UPPER_SNAKE);
  }
});

test("the list covers the sources the site reads", () => {
  const hosts = new Set(CONNECTIONS.map((c) => c.host));
  for (const h of ["api.elections.kalshi.com", "gamma-api.polymarket.com", "clob.polymarket.com", "data-api.polymarket.com", "query1.finance.yahoo.com", "site.api.espn.com", "api.open-meteo.com", "api.weather.gov", "api.stlouisfed.org", "fred.stlouisfed.org", "api.fiscaldata.treasury.gov", "api.bls.gov", "publicreporting.cftc.gov", "cdn.finra.org", "cdn.cboe.com", "www.deribit.com", "news.google.com"]) {
    assert.ok(hosts.has(h), h);
  }
  assert.equal(CONNECTIONS.filter((c) => c.paced).map((c) => c.host).join(), "api.elections.kalshi.com");
});

test("FRED heads KEYED and its connection sends the key only at request time", () => {
  assert.equal(KEYED[0].env, "FRED_API_KEY");
  const fred = CONNECTIONS.find((c) => c.needsKey === "FRED_API_KEY")!;
  assert.deepEqual(fred.keyIn, { query: "api_key" });
  assert.doesNotMatch(fred.probe, /api_key/);
});

test("listProblems catches each kind of mistake", () => {
  const good: Connection = { id: "a", name: "A", host: "a.example", probe: "https://a.example/x", needsKey: null, file: "src/lib/x.ts" };
  const problems = listProblems(
    [
      good,
      { ...good },
      { ...good, id: "b", probe: "http://a.example/x" },
      { ...good, id: "c", needsKey: "lower_case", keyIn: { header: "X-Key" } },
      { ...good, id: "d", probe: "https://a.example/x?api_key=abc" },
      { ...good, id: "e", probe: "https://other.example/x" },
      { ...good, id: "f", probe: "https://a.example/{nope}" },
      { ...good, id: "g", needsKey: "G_KEY" },
    ],
    [{ env: "UNUSED_KEY", name: "U", signup: "https://u.example", freeTier: "", unlocks: "" }],
    NOW,
  );
  const text = problems.join("\n");
  assert.match(text, /a: id appears twice/);
  assert.match(text, /b: probe is not https/);
  assert.match(text, /c: needsKey is not UPPER_SNAKE/);
  assert.match(text, /d: probe carries a key/);
  assert.match(text, /e: probe host is not a\.example/);
  assert.match(text, /f: probe has an unknown placeholder/);
  assert.match(text, /g: needsKey without keyIn/);
  assert.match(text, /g: G_KEY is not listed in KEYED/);
  assert.match(text, /UNUSED_KEY: no connection reads it/);
});

test("placeholders fill from the clock", () => {
  assert.equal(fillProbe("{today}|{weekAgo}|{year}|{nextYear}|{quarter}|{hoopsSeason}|{prevWeekday}|{boeWeekAgo}", NOW), "2026-12-02|2026-11-25|2026|2027|2026Q4|2027|20261201|25/Nov/2026");
  // A Monday's previous weekday is the Friday before.
  assert.equal(fillProbe("{prevWeekday}", Date.UTC(2026, 10, 30, 12)), "20261127");
  assert.equal(fillProbe("{hoopsSeason}", Date.UTC(2026, 2, 1)), "2026");
  assert.equal(fillProbe("{unknown}", NOW), "{unknown}");
  assert.equal(hostOfUrl("not a url"), "");
});

test("summarise counts each state", () => {
  const states = ["ok", "ok", "down", "refusing", "needs key", "cooling off", "not probed", "ok"] as const;
  assert.deepEqual(summarise(states.map((state) => ({ state }))), { total: 8, ok: 3, down: 1, refusing: 1, needsKey: 1, coolingOff: 1, notProbed: 1 });
  assert.deepEqual(summarise([]), { total: 0, ok: 0, down: 0, refusing: 0, needsKey: 0, coolingOff: 0, notProbed: 0 });
});

test("stateFor reads a status", () => {
  assert.equal(stateFor(200).state, "ok");
  assert.equal(stateFor(429).state, "refusing");
  assert.equal(stateFor(403).state, "refusing");
  assert.equal(stateFor(0).state, "down");
  assert.equal(stateFor(500).state, "down");
  assert.equal(stateFor(404).state, "down");
  assert.equal(stateFor(404, [200, 404]).state, "ok");
});

test("runPool keeps to six at once, one per host, and keeps order", async () => {
  const items = ["h1", "h1", "h1", "h2", "h3", "h4", "h5", "h6", "h7", "h8", "h2"].map((host, i) => ({ host, i }));
  let running = 0;
  let peak = 0;
  const busy = new Set<string>();
  const out = await runPool(
    items,
    6,
    (x) => x.host,
    async (x) => {
      assert.ok(!busy.has(x.host), `two at once on ${x.host}`);
      busy.add(x.host);
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      busy.delete(x.host);
      if (x.i === 4) throw new Error("boom");
      return x.i;
    },
    (x) => -x.i,
  );
  assert.equal(peak, 6);
  assert.deepEqual(out, [0, 1, 2, 3, -4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(await runPool([], 6, () => "", async () => 1, () => 0), []);
});

test("mayReuse: refusals stand six hours, rationed sources their own hours, an ok answer two hours, nothing else", () => {
  const c: Connection = { id: "a", name: "A", host: "a.example", probe: "https://a.example/", needsKey: null, file: "src/lib/x.ts" };
  const r = (state: ConnResult["state"], hoursAgo: number, status: number | null = 200): ConnResult => ({ id: "a", name: "A", host: "a.example", file: "src/lib/x.ts", needsKey: null, keySet: null, state, ok: state === "ok", status, ms: 10, at: new Date(NOW - hoursAgo * 3600000).toISOString(), note: "" });
  assert.equal(mayReuse(r("refusing", 5, 429), c, NOW), true);
  assert.equal(mayReuse(r("refusing", 7, 429), c, NOW), false);
  // apiaudit 2026-12-08: an unrationed source's ok answer stands OK_STANDS_HOURS; a down one is probed again.
  assert.equal(mayReuse(r("ok", 1), c, NOW), true);
  assert.equal(mayReuse(r("ok", 2.1), c, NOW), false);
  assert.equal(mayReuse(r("down", 0.6, 500), c, NOW), false);
  assert.equal(mayReuse(r("ok", 11), { ...c, everyHours: 12 }, NOW), true);
  assert.equal(mayReuse(r("ok", 13), { ...c, everyHours: 12 }, NOW), false);
  assert.equal(mayReuse(r("needs key", 1, null), { ...c, everyHours: 12 }, NOW), false);
  assert.equal(mayReuse(undefined, c, NOW), false);
});

test("isConnReport accepts a stored report and rejects other shapes", () => {
  const report = { at: "2026-12-02T15:00:00.000Z", fresh: true, counts: summarise([]), results: [{ id: "a", at: "2026-12-02T15:00:00.000Z", state: "ok", ok: true }], keyed: [] };
  assert.equal(isConnReport(report), true);
  assert.equal(isConnReport({ ...report, results: [{ id: "a", at: "x", state: "weird", ok: true }] }), false);
  assert.equal(isConnReport(null), false);
  assert.equal(isConnReport([]), false);
});

test("M11: hosts that serve web pages, or block bots, are probed at most every six hours", () => {
  const scraped = ["rotten-tomatoes", "billboard", "box-office-mojo", "kworb", "aaa-gas", "dratings", "tennis-abstract", "moneypuck", "bitbo", "yahoo-earnings", "cboe-page", "fed-board", "tsa", "census", "clubelo", "anthropic-docs", "xai-docs", "ons", "occ"];
  for (const id of scraped) {
    const c = CONNECTIONS.find((x) => x.id === id);
    assert.ok(c, id);
    assert.ok(c.noProbe || (c.everyHours ?? 0) >= 6, `${id} is probed every half hour`);
  }
  // An HTML page is the probe most likely to meet a bot challenge: every probe ending in "/" or ".html" (and not under /api/) is rationed.
  for (const c of CONNECTIONS) {
    if (c.noProbe || /\/api[./]/.test(c.probe) || !/(\/|\.html?)$/.test(c.probe.split("?")[0])) continue;
    assert.ok((c.everyHours ?? 0) >= 6, `${c.id} (${c.probe}) is a web page probed every half hour`);
  }
});

test("actionsgreen: no connection on the refused-host gate is probed (Wikipedia was, and alarmed daily)", () => {
  const wiki = CONNECTIONS.find((c) => c.id === "wikipedia");
  assert.ok(wiki, "the Wikipedia connection is listed");
  assert.match(gateNote(wiki!) ?? "", /^Not asked: en\.wikipedia\.org is on the refused list/);
  assert.equal(gateNote({ host: "sdmx.oecd.org" }), null);
  // Every gated host's connection is either marked noProbe or stopped by the gate before any request.
  for (const c of CONNECTIONS) if (gatedHost(c.host)) assert.ok(c.noProbe || gateNote(c), c.id);
});
