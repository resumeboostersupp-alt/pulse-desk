// Feeds round 3 (2026-12-08): feed classes and cadences, the warm steps, the always-live monitor, the per-feed data
// monitors, Coinbase pacing and Retry-After, the coins' close availability rule and the daily check's accepted refusals.
//
//   node --experimental-strip-types --test src/lib/feeds3.test.ts
import { closeAfter } from "./test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { FEED_RULES, ruleFor, warmedCadenceMs, warmHosts, warmJobs, WARM_BEAT_MS } from "./feed-classes.ts";
import { judgeFeed, judgeFeeds, feedsSentence, FEED_ROWS_SQL } from "./feed-cadence.ts";
import { addSample, judgeLive, lateWarmed } from "./feed-live.ts";
import { biggestJump, runMonitors, seriesGaps, type MonitorInputs } from "./feed-monitors.ts";
import { dueJobs, warmEarlyMs, warmFeeds, WARM_JOBS } from "./feed-warm.server.ts";
import { feedChip } from "./feed-chip.ts";
import { politeRequest, retryAfterMs, resetHosts, HOST_MIN_GAP_MS } from "./polite-fetch.ts";
import { pauseUntil } from "./crypto-drivers.server.ts";
import { coinClosesReady, coinGap, coinsToWrite } from "./collector-rules.ts";
import { acceptedNow, reconcileAccepted, type DailyHealth } from "./health-daily.ts";
import { PAUSE_KEYS } from "./source-watch.ts";
import { REFUSED_HOSTS } from "./ingest/refused-hosts.ts";
import { memory } from "./__fixtures__/free-feeds/kit.ts";

const NOW = Date.parse("2026-12-08T18:00:00Z");
const MIN = 60_000;
const H = 60 * MIN;

// ------------------------------------------------------------------ every feed has a class and a cadence

/** Every kept-copy key the source tree writes: loadFeed specs (`key: "feed:…"`) and the section stores' ids. */
function keysInSource(): string[] {
  const out = new Set<string>();
  const walk = (dir: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${f.name}`;
      if (f.isDirectory()) {
        if (f.name !== "__fixtures__") walk(p);
      } else if (/\.ts$/.test(f.name) && !/\.test\.ts$/.test(f.name)) {
        const src = readFileSync(p, "utf8");
        for (const m of src.matchAll(/key: [`"](feed:[a-z0-9-]+)(:\$\{)?/g)) out.add(m[2] ? `${m[1]}:` : m[1]);
      }
    }
  };
  walk(new URL(".", import.meta.url).pathname.replace(/\/$/, ""));
  return [...out].sort();
}

test("every feed key a reader writes has a rule: a class and a cadence", () => {
  const keys = keysInSource();
  assert.ok(keys.length > 90, `found ${keys.length} feed keys`);
  const missing = keys.filter((k) => !ruleFor(k.endsWith(":") ? `${k}X` : k));
  assert.deepEqual(missing, [], "add these to FEED_RULES in feed-classes.ts");
  // The section stores' sections.
  for (const k of ["weather-live:metar", "weather-live:cli", "hazards:spc-today", "hazards:usgs-events", "rates-extra:td-auctioned", "rates-extra:nyfed-rrp", "market-wide:ofr-fsi", "nass-qs:prices", "activity-index:indeed"]) assert.equal(ruleFor(k)?.cls, "warmed", k);
});

test("the brief's late list: weather, NWS, METAR, CLI, hazards, tides, Polymarket history are WARMED; per-coin tapes are ON-VIEW", () => {
  for (const k of ["feed:nws-alerts", "weather-live:metar", "hazards:spc-today", "hazards:usgs-events", "feed:polymarket-history", "feed:noaa-tides", "hazards:swpc-flares", "hazards:swpc-kp", "feed:nws-afd", "weather-live:cli"]) assert.equal(ruleFor(k)?.cls, "warmed", k);
  assert.equal(ruleFor("feed:coin-tape:ALGO")?.cls, "on-view");
  assert.equal(ruleFor("feed:coin-history:ALGO")?.cls, "on-view");
  assert.equal(ruleFor("feed:news-moves")?.cls, "on-view");
});

test("every warm job named by a rule has a runner, every warmed rule names hosts, and no refused host is warmed", () => {
  for (const [job, rules] of warmJobs()) {
    assert.ok(WARM_JOBS[job], `warm job "${job}" (${rules.map((r) => r.key).join(", ")}) has no runner`);
    for (const r of rules) assert.ok(r.hosts?.length && r.lane, `${r.key} names its hosts and lane`);
  }
  for (const lane of ["feeds", "bets", "stocks"] as const) for (const h of warmHosts(lane)) assert.ok(!REFUSED_HOSTS.some((x) => h === x.host || h.endsWith(`.${x.host}`)), `${h} is refused`);
  // Only the bets lane may reach the exchanges.
  for (const h of [...warmHosts("feeds"), ...warmHosts("stocks")]) assert.ok(!/polymarket\.com$|kalshi\.com$/.test(h), h);
});

test("a warmed cadence never goes under the collector's half-hour beat", () => {
  assert.equal(warmedCadenceMs({ everyMs: 10 * MIN }), WARM_BEAT_MS);
  assert.equal(warmedCadenceMs({ everyMs: 6 * H }), 6 * H);
});

// ------------------------------------------------------------------ the feed check by class

test("feed check: a warmed feed is judged by its rule even with no stored cadence; a warmed feed never read is late", () => {
  const nws = judgeFeed({ key: "feed:nws-alerts", value: { at: NOW - 50 * MIN } }, NOW);
  assert.equal(nws.state, "ok", "50 min is inside twice the 30-min warmed cadence");
  assert.equal(nws.cls, "warmed");
  assert.equal(judgeFeed({ key: "feed:nws-alerts", value: { at: NOW - 70 * MIN, every: 10 * MIN } }, NOW).state, "late");
  const v = judgeFeeds([{ key: "feed:nws-alerts", value: { at: NOW - 5 * MIN } }], NOW);
  const never = v.feeds.find((f) => f.key === "hazards:spc-today");
  assert.equal(never?.state, "late");
  assert.match(never!.text, /never read yet/);
  assert.equal(v.total, FEED_RULES.filter((r) => r.cls === "warmed" && !r.prefix).length);
});

test("feed check: on-view feeds are judged when viewed; unlisted and retired keys never reach the header's counts", () => {
  const rows = [
    { key: "feed:coin-tape:ALGO", value: { at: NOW - 3 * H, every: MIN } },
    { key: "feed:coin-tape:ADA", value: { at: NOW - 3 * H, every: MIN, failures: 4 } },
    { key: "feed:some-old-thing", value: { at: NOW - 30 * H } },
    { key: "feed:bybit-positioning", value: { at: NOW - 300 * H, every: 30 * MIN } },
  ];
  const v = judgeFeeds(rows, NOW);
  assert.equal(v.feeds.find((f) => f.key === "feed:coin-tape:ALGO")?.state, "ok", "three hours old is fine for a tape nobody opened");
  assert.equal(v.onView.failing, 1);
  assert.ok(v.problems.some((p) => p.key === "feed:coin-tape:ADA" && p.cls === "on-view"));
  assert.ok(!v.problems.some((p) => p.key === "feed:coin-tape:ALGO"));
  assert.equal(v.unlisted, 1);
  assert.ok(!v.feeds.some((f) => f.key === "feed:bybit-positioning"), "retired keys are left out");
  assert.equal(v.counts.unknown, 0, "no warmed feed is 'unknown' any more");
  assert.match(feedsSentence(v), /feeds the collector keeps warm: .*read when a page asks/);
});

// ------------------------------------------------------------------ the warm step

test("warm step: the due jobs of a lane, most overdue first; fresh copies are not due", () => {
  const rows = [
    { key: "feed:nws-alerts", value: { at: NOW - 40 * MIN } },
    { key: "feed:noaa-tides", value: { at: NOW - 5 * MIN } },
    { key: "hazards:spc-today", value: { at: NOW - 2 * H } },
  ];
  const due = dueJobs(rows, "feeds", NOW);
  assert.equal(due[0].job === "hazards" || due[0].overdue === Infinity, true);
  assert.ok(due.some((d) => d.job === "weather outlooks" && d.keys.includes("feed:nws-alerts")));
  assert.ok(!dueJobs(rows, "bets", NOW).some((d) => d.job === "weather outlooks"), "a lane warms only its own jobs");
  assert.ok(dueJobs(rows, "bets", NOW).some((d) => d.job === "polymarket history"));
});

test("jobs1: a half-hourly key read 29 minutes ago is due on this run, not the next (the Fed path read every 60 minutes)", () => {
  const rows = [{ key: "feed:fed-path", value: { at: NOW - 29 * MIN } }];
  assert.ok(dueJobs(rows, "feeds", NOW).some((d) => d.job === "fed path"), "29 minutes into a 30-minute cadence: due");
  const fresh = [{ key: "feed:fed-path", value: { at: NOW - 20 * MIN } }];
  assert.ok(!dueJobs(fresh, "feeds", NOW).some((d) => d.job === "fed path"), "20 minutes: not yet (never twice in one run's spacing)");
  assert.equal(warmEarlyMs(12 * H), 10 * MIN, "at most 10 minutes early");
});

test("warm step: runs due jobs while their budget fits, waits the rest, and writes the always-live sample", async () => {
  const base = await memory();
  const sql = Object.assign(base, { query: (text: string) => (base as unknown as (s: TemplateStringsArray) => Promise<unknown[]>)(Object.assign([text], { raw: [text] }) as unknown as TemplateStringsArray) }) as never;
  const ran: string[] = [];
  const jobs = Object.fromEntries(Object.entries(WARM_JOBS).map(([k, j]) => [k, { budgetMs: j.budgetMs, run: async () => void ran.push(k) }]));
  let t = NOW;
  const note = await warmFeeds(sql, "feeds", NOW + 25_000, { now: () => (t += 1_000), jobs });
  assert.match(note, /^warm feeds partial: /);
  assert.ok(ran.length >= 1 && ran.length < Object.keys(jobs).length);
  assert.match(note, /live check: \d+ of \d+ warmed late/);
  const rows = (await (base as unknown as (s: TemplateStringsArray, ...v: unknown[]) => Promise<Array<{ value: { samples: unknown[] } }>>)`select value from kv where key = ${"feed-live"}`);
  assert.equal(rows[0].value.samples.length, 1);
  assert.ok(FEED_ROWS_SQL.includes("feed:%"));
});

// ------------------------------------------------------------------ always live

test("always live: a day of half-hour samples gives each warmed feed its share; a missed beat is not counted as live", () => {
  let store: unknown = null;
  for (let i = 0; i < 48; i++) store = addSample(store, { at: NOW - (47 - i) * 30 * MIN, late: i < 2 ? ["feed:nws-alerts"] : [] });
  const live = judgeLive(store, NOW, ["feed:nws-alerts", "hazards:spc-today"]);
  assert.equal(live.samples, 48);
  assert.equal(live.worst?.key, "feed:nws-alerts");
  assert.ok(Math.abs(live.worst!.share - 46 / 48) < 1e-9);
  assert.equal(live.below.length, 1);
  assert.equal(live.level, "amber");
  assert.match(live.text, /1 of 2 warmed feeds .* Worst: feed:nws-alerts, live 95\.8%/);
  // A sample in the same beat replaces the earlier one; older than a day falls off.
  const again = addSample(store, { at: NOW + 5 * MIN, late: [] });
  assert.equal((again as { samples: unknown[] }).samples.length, 48);
  const thin = judgeLive(addSample(null, { at: NOW, late: [] }), NOW, ["feed:nws-alerts"]);
  assert.equal(thin.level, "amber", "a day with under half its beats sampled cannot be called green");
  assert.deepEqual(lateWarmed({ feeds: [{ key: "a", cls: "warmed", state: "late" }, { key: "b", cls: "on-view", state: "late" }] as never }), ["a"]);
});

test("the header chip names the worst warmed feed and turns amber under the target", () => {
  const chip = feedChip({ ok: true, checks: [], feeds: { text: "x", counts: { ok: 120 }, problems: [], live: { target: 0.99, samples: 48, level: "amber", worst: { key: "feed:nws-alerts", share: 0.9 }, below: [{ key: "feed:nws-alerts", share: 0.9 }], text: "t" } } });
  assert.equal(chip.tone, "warn");
  assert.match(chip.label, /1 feed under 99\.0% live/);
  assert.ok(chip.lines.some((l) => l.key === "feed:nws-alerts" && /90\.0% of the last 24 hours/.test(l.text)));
  assert.equal(feedChip({ ok: true, checks: [], feeds: { text: "x", counts: { ok: 3 }, problems: [] } }).tone, "up");
});

// ------------------------------------------------------------------ data-quality monitors

const BASE: MonitorInputs = { now: NOW, shapes: [], previousShapes: {}, treasury: null, fredDgs10: null, coinbaseBtc: null, krakenBtc: null, deribitOi: [], bitfinexOi: [], kp: null };

test("monitors: a changed answer shape, an impossible figure, a duplicate day, a gap and a jump are flagged amber", () => {
  const r = runMonitors({
    ...BASE,
    shapes: [{ key: "feed:x", type: "object", fields: "a,b" }, { key: "feed:y", type: "array", fields: "day,v" }],
    previousShapes: { "feed:x": "object:a,b,c", "feed:y": "array:day,v" },
    treasury: { date: "2026-12-07", y10: 41, y2: 4.1, s2s10: 0.4 },
    kp: 12,
    deribitOi: [{ day: "2026-12-01", totalCoins: 100, coin: "BTC" }, { day: "2026-12-02", totalCoins: 30, coin: "BTC" }, { day: "2026-12-02", totalCoins: 31, coin: "BTC" }, { day: "2026-12-05", totalCoins: 32, coin: "BTC" }],
  });
  const ids = r.findings.filter((f) => f.level === "amber").map((f) => f.id);
  for (const id of ["shape:feed:x", "range:tsy", "range:kp", "dup:feed:deribit-oi-days", "gap:feed:deribit-oi-days", "jump:feed:deribit-oi-days"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("shape:feed:y"));
  assert.deepEqual(seriesGaps(["2026-12-01", "2026-12-03", "2026-12-03"]), { duplicates: ["2026-12-03"], missing: 1 });
  assert.equal(biggestJump([{ day: "2026-12-01", v: 10 }, { day: "2026-12-02", v: 15 }])?.change, 0.5);
});

test("monitors: Treasury vs FRED on the same date, Coinbase vs Kraken within an hour, Deribit vs Bitfinex over a week", () => {
  const ok = runMonitors({ ...BASE, treasury: { date: "2026-12-07", y10: 4.12 }, fredDgs10: { date: "2026-12-07", value: 4.12 }, coinbaseBtc: { at: NOW, price: 90_000 }, krakenBtc: { at: NOW - 20 * MIN, mark: 90_300 } });
  assert.ok(ok.findings.filter((f) => f.kind === "agreement").every((f) => f.level === "green"));
  const bad = runMonitors({ ...BASE, treasury: { date: "2026-12-07", y10: 4.12 }, fredDgs10: { date: "2026-12-07", value: 4.32 }, coinbaseBtc: { at: NOW, price: 90_000 }, krakenBtc: { at: NOW - 20 * MIN, mark: 95_000 } });
  assert.deepEqual(bad.findings.filter((f) => f.level === "amber").map((f) => f.id).sort(), ["agree:btc", "agree:dgs10"]);
  const other = runMonitors({ ...BASE, treasury: { date: "2026-12-08", y10: 4.12 }, fredDgs10: { date: "2026-12-07", value: 4.32 } });
  assert.equal(other.findings.find((f) => f.id === "agree:dgs10")?.level, "green", "different dates are not compared");
  const days = (v0: number, v7: number) => [{ day: "2026-12-01", v: v0 }, { day: "2026-12-08", v: v7 }];
  const oi = runMonitors({ ...BASE, deribitOi: days(100, 50).map((d) => ({ day: d.day, totalCoins: d.v, coin: "BTC" })), bitfinexOi: days(100, 101).map((d) => ({ day: d.day, coins: d.v })) });
  assert.equal(oi.findings.find((f) => f.id === "agree:oi")?.level, "amber");
});

// ------------------------------------------------------------------ Coinbase: pace and Retry-After

test("polite fetch: Coinbase is paced to its published limit, and a 429's Retry-After is kept and holds the host", async () => {
  assert.equal(HOST_MIN_GAP_MS["api.exchange.coinbase.com"], 250);
  const starts: number[] = [];
  let clock = 1_000_000;
  const fetchFn = (async () => {
    starts.push(clock);
    return new Response("{}", { status: 200 });
  }) as never;
  const deps = { clock: () => clock, sleep: async (ms: number) => void (clock += ms), shareHolds: true };
  const init = { timeoutMs: 5000, deadline: clock + 60_000 };
  for (let i = 0; i < 3; i++) await politeRequest(fetchFn, "https://api.exchange.coinbase.com/products/BTC-USD/candles", init, async (r) => r.json(), deps);
  assert.deepEqual(starts.map((s) => s - starts[0]), [0, 250, 500]);
  resetHosts(fetchFn);
  const refusing = (async () => new Response("", { status: 429, headers: { "retry-after": "120" } })) as never;
  const out = await politeRequest(refusing, "https://api.exchange.coinbase.com/products", init, async (r) => r.json(), deps);
  assert.equal(out.kind, "refused");
  assert.equal(out.kind === "refused" ? out.retryAfterMs : null, 120_000);
  assert.equal(retryAfterMs("Wed, 09 Dec 2026 00:00:30 GMT", Date.parse("2026-12-09T00:00:00Z")), 30_000);
  assert.equal(retryAfterMs("soon", 0), null);
});

test("coin drivers: a 429 pauses Coinbase for its Retry-After (at least an hour), a 403 for a day", () => {
  assert.equal(pauseUntil(NOW, 429, null), NOW + H);
  assert.equal(pauseUntil(NOW, 429, 3 * H), NOW + 3 * H);
  assert.equal(pauseUntil(NOW, 403, null), NOW + 24 * H);
});

// ------------------------------------------------------------------ the coins' finished-day close

test("entries: coins wait until 00:30 UTC for the close; a blank close in the first hours is 'not yet' and retried", () => {
  assert.equal(coinClosesReady(Date.parse("2026-12-08T00:07:00Z")), false);
  assert.equal(coinClosesReady(Date.parse("2026-12-08T00:37:00Z")), true);
  const days = ["2026-12-06", "2026-12-08"];
  assert.equal(coinGap(days, "2026-12-07", Date.parse("2026-12-08T00:37:00Z")), "not yet");
  assert.equal(coinGap(days, "2026-12-07", Date.parse("2026-12-08T09:00:00Z")), "no close");
  assert.equal(coinGap(days, "2026-12-07"), "no close", "without a time the old rule stands");
  // The retry set is the union of the last days' coins: a coin missed two days running is still retried.
  assert.deepEqual([...(coinsToWrite(["BTC"], ["BTC", "ALGO", "ETH"]).only ?? [])].sort(), ["ALGO", "ETH"]);
});

// ------------------------------------------------------------------ the daily check re-reads accepted refusals

test("daily check: a stored AAA pause (manual, 3 days, red) is green once accepted; other reds stay red", () => {
  assert.ok(acceptedNow({ id: "aaa-gas-refusal", connections: PAUSE_KEYS["aaa-gas-refusal"].connections }));
  assert.ok(acceptedNow({ hosts: ["gasprices.aaa.com"] }));
  assert.equal(acceptedNow({ id: "govinfo-refusal", connections: PAUSE_KEYS["govinfo-refusal"].connections }), null);
  const stored: DailyHealth = {
    at: "2026-12-08T03:09:00Z", level: "red", ok: false, counts: { green: 1, amber: 0, red: 2 },
    items: [
      { id: "pause-aaa-gas-refusal", group: "sources", level: "red", text: "AAA gas price reader: paused itself 3 days ago (until a person clears it)." },
      { id: "pause-govinfo-refusal", group: "sources", level: "red", text: "GovInfo: paused." },
      { id: "collector", group: "collector", level: "green", text: "ok" },
    ],
  };
  const now = reconcileAccepted(stored, PAUSE_KEYS);
  assert.equal(now.items[0].level, "green");
  assert.match(now.items[0].text, /accepted for good/);
  assert.equal(now.items[1].level, "red");
  assert.deepEqual(now.counts, { green: 2, amber: 0, red: 1 });
  const onlyAaa = reconcileAccepted({ ...stored, items: [stored.items[0], stored.items[2]] }, PAUSE_KEYS);
  assert.equal(onlyAaa.level, "green");
  assert.equal(onlyAaa.ok, true);
});

// ------------------------------------------------------------------ news coverage engine

import { coverageOf, coverageStore, coverageLine, coverageRecord, splitSubject, COVERAGE_RULE } from "./coverage.ts";
import { collectCoverage, coverageFor } from "./coverage.server.ts";

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

test("coverage: a spike needs Z >= 3 AND the minimum count; quiet days the pipeline kept nothing are left out", () => {
  const active = new Set<string>();
  const days: Array<{ subject: string; day: string; n: number }> = [];
  for (let i = 1; i <= 30; i++) {
    const d = dayOf(NOW - i * 24 * H);
    if (i % 7 === 0) continue; // the pipeline kept nothing that day: not a zero
    active.add(d);
    days.push({ subject: "t:NVDA", day: d, n: i % 2 ? 1 : 0 });
  }
  const all = coverageOf(days, [{ subject: "t:NVDA", n24: 6, n1: 2 }, { subject: "t:ZZZZ", n24: 2, n1: 0 }, { subject: "bad", n24: 9, n1: 9 }], active, NOW);
  const nv = all.find((c) => c.subject === "t:NVDA")!;
  assert.equal(nv.days, 26);
  assert.ok(nv.spike && nv.z >= COVERAGE_RULE.z);
  const zz = all.find((c) => c.subject === "t:ZZZZ")!;
  assert.ok(zz.z >= 2 && !zz.spike, "2 stories against a usual of 0 is under the minimum count");
  assert.equal(all.length, 2, "a subject without a tag prefix is not judged");
  assert.deepEqual(splitSubject("k:fda"), { kind: "topic", name: "fda" });
  const s = coverageStore(all, active.size, NOW);
  assert.deepEqual(s.spikes.map((c) => c.name), ["NVDA"]);
  assert.match(coverageLine(nv), /^News coverage spike: 6 distinct stories in the last 24 hours/);
  assert.deepEqual(coverageRecord(s, all).judged, ["NVDA", "ZZZZ"]);
  assert.match(coverageLine(nv), /not a forecast/);
});

test("coverage step: syndicated copies count once, the store is written, and the day's forward record once after 21:00 UTC", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table news_items (id text primary key, source text not null, lane text not null, url text not null, title text not null, title_norm text not null, snippet text not null default '', published timestamptz, fetched timestamptz not null default now(), tickers text[] not null default '{}', tags jsonb not null default '[]'::jsonb, coins text[] not null default '{}', sectors text[] not null default '{}', kinds text[] not null default '{}', dilutive boolean not null default false, cluster text not null);
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));`);
  const tag = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  };
  const sql = Object.assign(tag, { query: async (text: string, params: unknown[] = []) => (await pg.query(text, params)).rows }) as never;
  const late = Date.parse("2026-12-08T22:00:00Z");
  let id = 0;
  const add = async (at: number, ticker: string, cluster: string) => {
    id++;
    await pg.query(`insert into news_items (id, source, lane, url, title, title_norm, published, fetched, tickers, sectors, cluster) values ($1, 's', 'markets', 'u', 't', 't', $2, $2, $3, '{Technology}', $4)`, [String(id), new Date(at).toISOString(), [ticker], cluster]);
  };
  for (let i = 1; i <= 20; i++) {
    await add(late - i * 24 * H - H, "AAA", `a${i}`);
    await add(late - i * 24 * H - H, "BBB", `b${i}`);
  }
  for (let k = 0; k < 6; k++) {
    await add(late - (k + 1) * H, "AAA", `spike${k}`);
    await add(late - (k + 1) * H + 60_000, "AAA", `spike${k}`); // a syndicated copy: same cluster
  }
  const note = await collectCoverage(sql, late);
  assert.match(note, /news coverage: \d+ subjects judged over \d+ counted days; 2 spikes \((AAA, Technology|Technology, AAA)\); forward record for 2026-12-08 written \(1 flagged of 1 company\)/);
  const got = await coverageFor(sql, "t:AAA");
  assert.equal(got?.c.n24, 6);
  assert.ok(got?.c.spike);
  const again = await collectCoverage(sql, late + 30 * MIN);
  assert.ok(!again.includes("forward record"), "the record is never rewritten");
  const early = await collectCoverage(sql, Date.parse("2026-12-09T10:00:00Z"));
  assert.ok(!early.includes("forward record"));
});

// Feed audit round 5 (2026-12-09): copies a collector step writes are judged against their own max age, not "unlisted".
test("round 5: a copy kept by a collector step is judged against its max age; dead copies are retired", () => {
  const now = Date.parse("2026-12-09T03:00:00Z");
  const h = 3600_000;
  const v = judgeFeeds(
    [
      { key: "feed:news-press", value: { at: new Date(now - 5 * h).toISOString() } },
      { key: "feed:congress-house-index", value: { at: now - 80 * h } },
      { key: "feed:listed-directory", value: { rowAt: now - 20 * h } },
      { key: "feed:coin-dev:AAVE", value: { at: now - 40 * h, every: 6 * h } },
      { key: "feed:sweep2-fpi", value: { at: now - 400 * h } },
      { key: "feed:made-up-key", value: { at: now - h } },
    ],
    now,
  );
  const of = (key: string) => v.feeds.find((f) => f.key === key);
  assert.equal(of("feed:news-press")?.cls, "step");
  assert.equal(of("feed:news-press")?.state, "ok");
  assert.equal(of("feed:news-press")?.status, "live");
  assert.equal(of("feed:congress-house-index")?.state, "late", "80 hours against a 72-hour limit");
  assert.match(of("feed:congress-house-index")?.text ?? "", /kept by a collector step; last written 3 days ago, past its 3 days limit/);
  assert.equal(of("feed:listed-directory")?.state, "ok", "the row's own write time is used when the copy carries none");
  assert.equal(of("feed:coin-dev:AAVE"), undefined, "retired: not judged");
  assert.equal(of("feed:sweep2-fpi"), undefined);
  assert.deepEqual(v.step, { total: 3, late: 1 });
  assert.equal(v.unlisted, 1);
  assert.equal(v.counts.late, v.feeds.filter((f) => f.cls === "warmed" && f.state === "late").length, "the header's counts stay the warmed feeds'");
  assert.match(feedsSentence(v), /3 more are written by collector steps on their own schedule \(1 past its limit\)\. 1 kept copy is not named by any reader rule\./);
});

test("tabs17: every scheduled feed has its last read, its due time and its late time; a late step copy is listed late; an overdue warmed feed says so", async () => {
  const { feedSchedule, monitorOf } = await import("./feed-cadence.ts");
  const now = Date.parse("2026-12-20T18:16:00Z");
  const H = 3_600_000;
  const rows = [
    // A warmed feed read 45 minutes ago on a 30-minute cadence: overdue, not yet late (late past twice its cadence).
    { key: "feed:nws-alerts", value: { at: now - 45 * 60_000 } },
    // A step copy last written 5 days ago, past its 2-day limit (feed:commod-shock-news on 2026-12-20).
    { key: "feed:commod-shock-news", value: { at: new Date(now - 120.7 * H).toISOString() } },
    // A warmed feed read on time.
    { key: "weather-live:metar", value: { at: now - 10 * 60_000 } },
  ];
  const v = judgeFeeds(rows, now);
  const sched = feedSchedule(v.feeds, now);
  const shock = sched.find((r) => r.key === "feed:commod-shock-news")!;
  assert.equal(shock.cls, "step");
  assert.equal(shock.late, true);
  assert.equal(shock.lateAt, new Date(now - 120.7 * H + 48 * H).toISOString());
  assert.equal(sched[0].late, true, "late ones first");
  const nws = sched.find((r) => r.key === "feed:nws-alerts")!;
  assert.equal(nws.late, false);
  assert.equal(nws.dueAt, new Date(now - 15 * 60_000).toISOString());
  assert.equal(nws.lateAt, new Date(now + 15 * 60_000).toISOString());
  const metar = sched.find((r) => r.key === "weather-live:metar")!;
  assert.ok(metar.lastRead && metar.dueAt && Date.parse(metar.dueAt) > now);
  // Before: an overdue warmed feed read "Read within its cadence." with no due time.
  const m = monitorOf(rows[0], now);
  assert.equal(m.status, "live");
  assert.match(m.reason, /^Due 15 minutes ago and not read yet; late if not read by 2026-12-20 18:31 UTC/);
  assert.equal(monitorOf(rows[2], now).reason, "Read within its cadence.");
  // Feeds read only when a page asks have no due time and are not listed.
  assert.ok(feedSchedule(judgeFeeds([{ key: "feed:coin-history:BTC", value: { at: now - H } }], now).feeds, now).every((r) => r.key !== "feed:coin-history:BTC"));
});
