// weak47-b: one refusal stops every reader (ingest/stored-pauses.ts), with made-up refusals for each kind of caller: a
// lane step, a warm feed, a page's section store, a collect route's reader and the source check. No network, no database.
import "../../../scripts/no-real-fetch.mjs";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { meteredFetch, NetMeter, setCallerSource } from "../net-meter.ts";
import { askStoredPause, checkHold, gateHolds, holdsEveryone, isHostPaused, oldPauseLapsed, SHORT_WAIT_HOSTS, shortWait, waitFor, LIST_KEY, noteAnswer, pausesHost, resetStoredPauses, secondRefusal, storedHold, storedUntil, syncStoredPauses, TRIAL_MS, type Run } from "../ingest/stored-pauses.ts";
import { noteState } from "../collector-budget.ts";
import { runSections } from "../feed-store.server.ts";
import { loadFeed } from "../feed-cache.server.ts";
import { judgeFeed } from "../feed-cadence.ts";
import { lastAnswer, lastWords, type ConnResult } from "../connections.ts";
import { waitMinutes } from "../news-pipeline.ts";

const H = 3600_000;
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
beforeEach(() => resetStoredPauses());

/** A fake store: host_state rows, the week list and the trial claims, shared by "processes" (each a reset state). */
const store = (rows: Array<{ host: string; until: number | null; status: number | null; challenge?: boolean; refused?: number }>, claims = new Set<string>()) => {
  const seen: string[] = [];
  const run: Run = async (text, params) => {
    seen.push(text);
    if (text.startsWith("insert into kv") && text.includes("$2")) {
      const k = String(params[0]);
      if (claims.has(k)) return [];
      claims.add(k);
      return [{ key: k }];
    }
    if (text.startsWith("select host")) return rows.filter((r) => r.until != null).map((r) => ({ challenge: false, ...r }));
    if (text.startsWith("select value->'hosts'")) return [{ hosts: Object.fromEntries(rows.filter((r) => r.until == null).map((r) => [r.host, { why: "it refused all 9 asks" }])), bans: null }];
    if (text.startsWith("update host_state")) for (const h of params[0] as string[]) rows.splice(rows.findIndex((r) => r.host === h), 1);
    if (text.startsWith("insert into host_state")) rows.push({ host: String(params[0]), until: Date.parse(String(params[1])), status: params[2] as number });
    return [];
  };
  return { run, seen, rows };
};

test("a refusal met by any caller stops every other caller, and nothing is sent", async () => {
  let sent = 0;
  const f = meteredFetch((async () => { sent += 1; return new Response("", { status: 403 }); }) as typeof fetch, new NetMeter(), true);
  setCallerSource(() => "jobs:lane=bets");
  assert.equal((await f("https://api.stlouisfed.org/a")).status, 403, "the first caller sees the refusal itself");
  for (const caller of ["jobs:lane=feeds", "page fn abc", "collect", "api:sources", "jobs:warm=1"]) {
    setCallerSource(() => caller);
    await assert.rejects(f("https://api.stlouisfed.org/b"), (e: Error) => e.name === "TimeoutError" && isHostPaused(e), caller);
  }
  setCallerSource(null);
  assert.equal(sent, 1);
});

test("another process learns the pause from the store, reads it at most once a minute, and only when handed a query", async () => {
  const now = Date.now();
  const db = store([{ host: "api.weather.gov", until: now + 5 * H, status: 403, refused: now }]);
  assert.equal(await askStoredPause("api.weather.gov"), null, "no copy yet and none on its way: nothing wakes the database");
  void syncStoredPauses(db.run, now);
  assert.match((await askStoredPause("api.weather.gov"))!, /answer 403; until/, "a request made while the first copy is read waits for it");
  await syncStoredPauses(db.run, now + 30_000);
  assert.equal(db.seen.filter((t) => t.startsWith("select host")).length, 1);
  await syncStoredPauses(db.run, now + 61_000);
  assert.equal(db.seen.filter((t) => t.startsWith("select host")).length, 2);
});

test("after the pause ends one process asks once; a good answer frees all, a refusal pauses again", async () => {
  const now = Date.now();
  const rows = [{ host: "api.weather.gov", until: now - 1000, status: 403, refused: now - H - 1000 }];
  const claims = new Set<string>();
  const db = store(rows, claims);
  await syncStoredPauses(db.run, now);
  const answers = await Promise.all([askStoredPause("api.weather.gov"), askStoredPause("api.weather.gov"), askStoredPause("api.weather.gov")]);
  assert.equal(answers.filter((a) => a === null).length, 1, "one ask, not all");
  noteAnswer("api.weather.gov", 200, false);
  assert.equal(await askStoredPause("api.weather.gov"), null);
  await syncStoredPauses(db.run, now + 61_000);
  assert.deepEqual(db.rows, [], "the store is told");
  // Another process, the claim already taken: it waits, then sends one of its own.
  resetStoredPauses();
  const other = store([{ host: "api.weather.gov", until: now - 1000, status: 403, refused: now - H - 1000 }], claims);
  await syncStoredPauses(other.run, now);
  assert.match((await askStoredPause("api.weather.gov", () => now))!, /one request is testing it/);
  assert.equal(await askStoredPause("api.weather.gov", () => now + TRIAL_MS), null);
  assert.match((await askStoredPause("api.weather.gov", () => now + TRIAL_MS + 1))!, /testing/);
  noteAnswer("api.weather.gov", 403, false, now + TRIAL_MS + 2);
  assert.match(storedHold("api.weather.gov", now + TRIAL_MS + 3)!, /until/);
});

test("an ask that got no answer neither frees the host nor starts a day's pause", async () => {
  const now = Date.now();
  await syncStoredPauses(store([{ host: "api.weather.gov", until: now - TRIAL_MS, status: 403 }]).run, now);
  assert.equal(await askStoredPause("api.weather.gov", () => now), null);
  noteAnswer("api.weather.gov", null, false, now + 1);
  assert.ok(await askStoredPause("api.weather.gov", () => now + 2));
  assert.equal(await askStoredPause("api.weather.gov", () => now + TRIAL_MS + 2), null);
});

test("what counts: bans, challenges and rate limits; not a missing file, not an exchange's own rate limit", () => {
  assert.equal(pausesHost("a.example", 403, false), true);
  assert.equal(pausesHost("a.example", 429, false), true);
  assert.equal(pausesHost("a.example", 200, true), true);
  assert.equal(pausesHost("a.example", 404, false), false);
  assert.equal(pausesHost("cdn.finra.org", 403, false), false);
  assert.equal(pausesHost("api.elections.kalshi.com", 429, false), false, "exchange-pacer.ts keeps that pause");
  assert.equal(pausesHost("api.elections.kalshi.com", 403, false), true);
});

test("a host that refused every ask for a week is held until it is taken off the list", async () => {
  const now = Date.now();
  await syncStoredPauses(store([{ host: "never.example", until: null, status: null }]).run, now);
  assert.match((await askStoredPause("never.example"))!, /refused all 9 asks; not asked until the integrator lifts it/);
  assert.equal(LIST_KEY, "hosts-refused-week");
});

test("lane step: a paused host is a step cut short, not a failed run", () => {
  const note = "context failed: api.weather.gov is paused after a refusal (answer 403; until 2026-12-30 06:38 UTC) and was not asked";
  assert.equal(noteState(note), "degraded");
  assert.equal(noteState(`${note}; ledger failed: no rows`), "failed", "a real failure beside it still fails");
  assert.match(src("../jobs/run-lane.server.ts"), /thrown = !isHostPaused\(error\)/);
});

test("warm feed and section store: the kept copy stays with the reason, no request, no failure counted", async () => {
  noteAnswer("api.tidesandcurrents.noaa.gov", 429, false);
  const wrote: unknown[] = [];
  const sql = (async (p: TemplateStringsArray, ...a: unknown[]) => { if (/insert/.test(p.join(""))) wrote.push(a); return []; }) as never;
  let read = 0;
  const v = await loadFeed({ key: "feed:noaa-tides", source: "Tides", refreshMs: 1, read: async () => { read += 1; return {}; } } as never, { sql });
  assert.match(v.note!, /^Not asked: api\.tidesandcurrents\.noaa\.gov paused after a refusal/);
  const s = await runSections("hazards", { x: { id: "x", host: "api.tidesandcurrents.noaa.gov", freshMs: 1, read: async () => { read += 1; return {}; } } }, Date.now(), { sql });
  assert.match(s.x.note!, /^Not asked:/);
  assert.equal(read, 0);
  assert.deepEqual(wrote, []);
  assert.equal(judgeFeed({ key: "feed:noaa-tides", value: { at: Date.now() - 30 * H } }, Date.now()).state, "paused");
});

test("source check: asks neither, and says what the source answered last", () => {
  const server = src("../connections.server.ts");
  const probe = server.slice(server.indexOf("async function probe"), server.indexOf("await fetch("));
  assert.ok(probe.indexOf("checkHold(c.host") > 0 && probe.indexOf("gateNote(c)") > 0, "both are looked at before any request");
  const r = { state: "refusing", status: 403, at: "2026-12-29T11:38:00.000Z" } as ConnResult;
  assert.equal(lastWords(lastAnswer(r)), " When last asked, on 2026-12-29, it answered 403.");
  assert.deepEqual(lastAnswer({ state: "cooling off", status: null, last: lastAnswer(r) } as ConnResult), lastAnswer(r), "carried through every later check");
});

test("a news source that never answers is asked less and less, up to once a week", () => {
  assert.equal(waitMinutes(20, 0), 20);
  assert.equal(waitMinutes(20, 2), 20);
  assert.equal(waitMinutes(20, 4), 80);
  assert.equal(waitMinutes(20, 44), 7 * 1440);
  assert.equal(waitMinutes(360, undefined), 360);
});

test("a bot check or a 451: a burst is one refusal, a second within a week holds the host, one after a week starts again", () => {
  const t = Date.now();
  const D = 24 * H;
  assert.equal(secondRefusal(null, t), false);
  assert.equal(secondRefusal(t - 9_000, t), false, "the same burst");
  assert.equal(secondRefusal(t - 6 * D, t), true);
  assert.equal(secondRefusal(t - 7 * D, t), false);
  for (const h of ["ban.example", "api.weather.gov"]) {
    noteAnswer(h, 200, true, t);
    noteAnswer(h, 200, true, t + 5_000);
    assert.equal(storedUntil(h), t + 5_000 + D, "a day, on the short-wait hosts too");
    noteAnswer(h, 451, false, t + D + 10_000);
    assert.match(storedHold(h, t + 30 * D)!, /until the integrator lifts it/);
  }
});

test("a 403 from a public data host: an hour, doubling with each refusal in a row, a day at most, never held for good", () => {
  assert.deepEqual([...SHORT_WAIT_HOSTS].sort(), ["api.stlouisfed.org", "api.weather.gov", "markets.newyorkfed.org", "www.atlantafed.org", "www.clevelandfed.org"]);
  assert.equal(shortWait("fred.stlouisfed.org"), false, "the refused file host stays off");
  assert.deepEqual([1, 2, 3, 4, 5, 6, 40].map((n) => waitFor(n) / H), [1, 2, 4, 8, 16, 24, 24]);
  let t = Date.now();
  noteAnswer("api.weather.gov", 403, false, t);
  noteAnswer("api.weather.gov", 403, false, t + 9_000);
  assert.equal(storedUntil("api.weather.gov"), t + H, "a burst is one refusal");
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    t = storedUntil("api.weather.gov")! + 60_000;
    assert.equal(storedHold("api.weather.gov", t), null);
    noteAnswer("api.weather.gov", 403, false, t);
    assert.equal(storedUntil("api.weather.gov"), t + waitFor(n));
    assert.doesNotMatch(storedHold("api.weather.gov", t + 1)!, /integrator/);
  }
  t = storedUntil("api.weather.gov")! + 60_000;
  noteAnswer("api.weather.gov", 200, false, t);
  assert.equal(storedUntil("api.weather.gov"), null);
  noteAnswer("api.weather.gov", 403, false, t + H);
  assert.equal(storedUntil("api.weather.gov"), t + 2 * H, "an answer ends the run: back to an hour");
});

test("the run of refusals is shared: the next process doubles from it, and the day stored before this rule counts as an hour", async () => {
  const t = Date.now();
  const rows = [{ host: "api.weather.gov", until: t + 10 * H, status: 403, challenge: false, refused: t - 14 * H }, { host: "api.stlouisfed.org", until: t - 1000, status: 403, challenge: false, refused: t - 2 * H - 1000 }];
  const run: Run = async (text) => (text.startsWith("select host") ? rows : text.startsWith("select value->'hosts'") ? [{ hosts: null, bans: null, waits: { "api.stlouisfed.org": { n: 2, at: t - 2 * H - 1000 } } }] : text.includes("returning key") ? [{ key: "x" }] : []);
  await syncStoredPauses(run, t);
  assert.equal(storedHold("api.weather.gov", t), null, "the stored day is let go after its first hour");
  assert.equal(await askStoredPause("api.weather.gov", () => t), null, "one reader asks");
  assert.match((await askStoredPause("api.weather.gov", () => t))!, /testing/, "the others wait for it");
  noteAnswer("api.stlouisfed.org", 403, false, t);
  assert.equal(storedUntil("api.stlouisfed.org"), t + 4 * H, "the third in a row");
});

test("a 403 from any other host stops no other reader; the source check leaves the host for a day", () => {
  const t = Date.now();
  assert.equal(holdsEveryone("other.example", 403, false), false);
  noteAnswer("other.example", 403, false, t);
  assert.equal(storedHold("other.example", t + 1), null);
  assert.match(checkHold("other.example", t + 1)!, /answer 403/);
  assert.equal(checkHold("other.example", t + 25 * H), null);
});

test("a reader's own day-long pause is let go on the short-wait hosts only, and only one made before this rule", () => {
  assert.equal(oldPauseLapsed(["api.weather.gov"], { status: 403 }), true);
  assert.equal(oldPauseLapsed(["api.weather.gov"], {}), true);
  assert.equal(oldPauseLapsed(["api.weather.gov"], { status: 451 }), false);
  assert.equal(oldPauseLapsed(["api.weather.gov"], { status: 403, own: true }), false, "a bot-check page the gate could not see");
  assert.equal(oldPauseLapsed(["api.weather.gov", "other.example"], { status: 403 }), false);
  assert.equal(oldPauseLapsed([], {}), false);
  assert.equal(gateHolds("api.weather.gov", 403), false, "the gate holds nothing yet: the reader keeps its own");
  noteAnswer("api.weather.gov", 403, false);
  assert.equal(gateHolds("api.weather.gov", 403), true);
  const old = { at: Date.now() - H, pausedAt: Date.now() - H, status: 403 };
  resetStoredPauses();
  assert.notEqual(judgeFeed({ key: "weather-live:cli", value: old }, Date.now()).state, "paused");
});

test("a rate limit is obeyed for its Retry-After, else an hour, and never holds a host for good", () => {
  const t = Date.now();
  noteAnswer("limit.example", 429, false, t, 90_000);
  assert.equal(storedUntil("limit.example"), t + 90_000);
  noteAnswer("api.open-meteo.com", 429, false, t);
  assert.equal(storedUntil("api.open-meteo.com"), t + H, "no exception for the forecasts");
  noteAnswer("api.open-meteo.com", 429, false, t + 25 * H);
  assert.doesNotMatch(storedHold("api.open-meteo.com", t + 25 * H + 1)!, /integrator/);
});

test("Open-Meteo is asked one request at a time, whichever of its hosts", async () => {
  let now = 0;
  let most = 0;
  const f = meteredFetch((async () => { now += 1; most = Math.max(most, now); await new Promise((r) => setTimeout(r, 5)); now -= 1; return new Response("{}"); }) as typeof fetch, new NetMeter(), true);
  await Promise.all(["api", "previous-runs-api", "api"].map((h) => f(`https://${h}.open-meteo.com/v1/forecast`)));
  assert.equal(most, 1);
});
