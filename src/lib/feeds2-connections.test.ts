// Feeds round 2 (2026-12-08), part 1: every current connection diagnosed. These pin the fixes down.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exchangeRefusals, EXCHANGE_HOST } from "./bets-guard.ts";
import { ACCEPTED_REFUSALS, ACCEPTED_REFUSED_HOSTS, judgeSources, onlyHosts, readPauses } from "./source-watch.ts";
import { CONNECTIONS } from "./connections.ts";
import { NEWS_SOURCES, NEWS_REFUSED } from "./news-pipeline.ts";
import { shockHeld, SHOCK_RETRY_DAYS } from "./supply-shock.server.ts";
import { buildEiaGasRead, eiaGasFrom, forgetAaa, isAaaRefusal, loadAaa, type RefusalStore } from "./outside/gas-prices.ts";

const NOW = Date.parse("2026-12-08T15:00:00Z");
const ago = (h: number) => NOW - h * 3600_000;
const iso = (h: number) => new Date(ago(h)).toISOString();

test("the exchanges' refusal record keeps only Kalshi and Polymarket hosts (the recurring false alarm)", () => {
  // What one server's in-memory list held on 2026-12-08: AAA refused the connection check's probe 10 hours ago.
  const all = { "gasprices.aaa.com": ago(10), "api.elections.kalshi.com": ago(146), "clob.polymarket.com": ago(1), "www.globenewswire.com": ago(16) };
  assert.deepEqual(Object.keys(exchangeRefusals(all)).sort(), ["api.elections.kalshi.com", "clob.polymarket.com"]);
  assert.ok(EXCHANGE_HOST.test("gamma-api.polymarket.com"));
  assert.ok(!EXCHANGE_HOST.test("notkalshi.com.evil.io"));
});

test("the source watch reads only exchange hosts from exchange-refusals: AAA's 403 no longer stops the exchange readers", () => {
  // The polluted record as stored: Kalshi's last refusal 6 days ago, AAA's 10 hours ago.
  const value = { "api.elections.kalshi.com": ago(146), "gasprices.aaa.com": ago(10) };
  const p = readPauses([{ key: "exchange-refusals", value, at: iso(10) }], NOW);
  assert.equal(p.length, 1);
  assert.equal(p[0].active, false, "Kalshi's six-day-old refusal is not an active day pause");
  const fresh = readPauses([{ key: "exchange-refusals", value: { "api.elections.kalshi.com": ago(2), "gasprices.aaa.com": ago(1) }, at: iso(1) }], NOW);
  assert.equal(fresh[0].active, true);
  assert.deepEqual(fresh[0].hosts, ["api.elections.kalshi.com"]);
  assert.equal(Math.round(fresh[0].hours), 2, "the pause starts at Kalshi's refusal, not AAA's");
  assert.deepEqual(onlyHosts({ "a.kalshi.com": 1, "x.org": 2 }, /kalshi\.com$/), { "a.kalshi.com": 1 });
});

test("a host-keyed hold names its host and says the reader's other hosts are still read", () => {
  const p = readPauses([{ key: "news-sources-refusals", value: { "www.prnewswire.com": { status: 429, at: iso(3) } }, at: iso(3) }], NOW, (id) => CONNECTIONS.find((c) => c.id === id)?.host);
  const v = judgeSources({}, p, NOW);
  const w = v.watch.find((x) => x.id === "news-sources-refusals");
  assert.ok(w);
  assert.match(w.text, /\(www\.prnewswire\.com only; its other hosts are still read\)/);
});

test("GlobeNewswire, FTC and AAA refusals are accepted for good: no watch line, no alarm, not probed", () => {
  for (const id of ["globenewswire", "ftc-rss", "aaa-gas"]) {
    assert.ok(ACCEPTED_REFUSALS[id], id);
    assert.ok(CONNECTIONS.find((c) => c.id === id)?.noProbe, `${id} is not probed`);
  }
  for (const h of ["www.globenewswire.com", "gasprices.aaa.com", "www.ftc.gov"]) assert.ok(ACCEPTED_REFUSED_HOSTS.has(h));
  const p = readPauses([{ key: "news-sources-refusals", value: { "www.globenewswire.com": { status: 403, at: iso(21) } }, at: iso(21) }, { key: "aaa-gas-refusal", value: { "gasprices.aaa.com": { status: 403, at: iso(30) } }, at: iso(30) }], NOW);
  assert.equal(p.length, 0);
  assert.ok(!NEWS_SOURCES.some((s) => s.host === "www.ftc.gov"), "the FTC feed is out of the pipeline");
  assert.ok(NEWS_REFUSED.some((r) => r.host === "www.ftc.gov"));
});

test("FRED: the refused public CSV is neither probed nor read; the keyed API is", () => {
  assert.ok(CONNECTIONS.find((c) => c.id === "fred-csv")?.noProbe);
  const src = readFileSync(new URL("./fred.ts", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/fredgraph\.csv/.test(src));
  assert.match(src, /api\.stlouisfed\.org\/fred\/series\/observations/);
});

test("Google News (supply shock): a refusal holds a week, then one more try; the watch shows it as restarting by itself", () => {
  assert.equal(SHOCK_RETRY_DAYS, 7);
  assert.equal(shockHeld(iso(30), NOW), true);
  assert.equal(shockHeld(iso(7 * 24 + 1), NOW), false);
  assert.equal(shockHeld("not a time", NOW), true);
  const p = readPauses([{ key: "supply-shock-refusals", value: { "news.google.com": { status: 429, at: iso(30), why: "answered 429" } }, at: iso(30) }], NOW);
  assert.equal(p.length, 1);
  assert.ok(p[0].until);
  const v = judgeSources({}, p, NOW);
  assert.equal(v.alarms.length, 0, "a held search that restarts by itself is not an alarm");
  assert.match(v.watch[0].text, /starts again by itself after 2026-12-14 09:00 UTC/);
});

test("AAA: a 403 is written down once and AAA is never asked again", async () => {
  forgetAaa();
  let asked = 0;
  const writes: Array<[number, string]> = [];
  let kept: { at: string; status: number } | null = null;
  const store: RefusalStore = { get: async () => kept, set: async (status, at) => { writes.push([status, at]); kept = { status, at }; } };
  const f = (async () => {
    asked++;
    return new Response("<html>Forbidden</html>", { status: 403, headers: { "content-type": "text/html" } });
  }) as typeof fetch;
  assert.equal(await loadAaa(NOW, { fetch: f, store }), null);
  assert.equal(await loadAaa(NOW + 60_000, { fetch: f, store }), null);
  assert.equal(asked, 1);
  assert.deepEqual(writes.map((w) => w[0]), [403]);
  // A fresh instance (memory gone) reads the kept refusal and does not ask either.
  forgetAaa();
  assert.equal(await loadAaa(NOW + 120_000, { fetch: f, store }), null);
  assert.equal(asked, 1);
  assert.equal(isAaaRefusal(200, "challenge"), true);
  assert.equal(isAaaRefusal(503, null), false);
  forgetAaa();
});

test("EIA weekly gasoline (GASREGW, rows in the FRED reader's shape): a gap is never a zero, and the read names no settling range", () => {
  // Made-up rows in fredSeries' output shape: a "." observation reaches here as a missing value (NaN), never as 0.
  const points = [{ d: "2026-11-17", v: 3.058 }, { d: "2026-11-24", v: 3.031 }, { d: "2026-12-01", v: NaN }];
  const g = eiaGasFrom(points);
  assert.deepEqual(g, { date: "2026-11-24", value: 3.031, prior: { date: "2026-11-17", value: 3.058 } });
  assert.equal(eiaGasFrom([{ d: "2026-12-01", v: 0 }]), null);
  const read = buildEiaGasRead({ id: "q", title: "Gas prices on Dec 15?", outcomes: [] } as never, g!, NOW);
  assert.equal(read.id, "eia-gas");
  assert.match(read.value, /^\$3\.031 in the week of 2026-11-24/);
  assert.match(read.detail, /not the settlement figure/);
  assert.ok(!/is in the range/.test(read.detail));
});

test("ESPN: no reader's URL names an ESPN API host; its connection rows are not probed; the board reads nflverse", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { refusedHost } = await import("./refused-hosts.ts");
  const root = new URL("../", import.meta.url).pathname; // src/
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) {
        if (f !== "__fixtures__" && f !== "node_modules") walk(p);
      } else if (/\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f)) files.push(p);
    }
  };
  walk(root);
  // Rows that describe sources (names, the refused list, the connection list checked below) are not readers.
  const listing = /(\/lib\/connections\.ts|\/lib\/sources\.ts|\/lib\/refused-hosts\.ts)$/;
  const offenders: string[] = [];
  for (const f of files) {
    if (listing.test(f)) continue;
    const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    // Any URL on an ESPN host other than a page link for people (www.espn.com), which is never fetched.
    for (const m of code.matchAll(/https?:\/\/([a-z0-9.-]*espn(?:cdn)?\.com)/gi)) if (m[1].toLowerCase() !== "www.espn.com") offenders.push(`${f.slice(root.length)}: ${m[1]}`);
  }
  assert.deepEqual(offenders, []);
  for (const c of CONNECTIONS.filter((x) => refusedHost(x.host))) assert.ok(c.noProbe, `${c.id} is not probed`);
  assert.ok(refusedHost("https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard"));
  assert.equal(refusedHost("https://github.com/nflverse"), null);
});

test("NFL slate from nflverse: abbreviations, the line, game state, injuries matched by name and team only when unique", async () => {
  const { slateFromCore, statusByPid, lineText, lineResult } = await import("./nfl-slate.ts");
  const side = (team: string, out: unknown[] = [], questionable: unknown[] = []) => ({ team, out, questionable });
  const m = (id: string, week: number, played: boolean, kickoff: number, home: string, away: string, spread: number | null) =>
    ({ id, season: 2026, week, type: "REG", day: "2026-12-14", kickoff, home: side(home, [{ id: "00-1", name: "Puka Nacua", team: home, pos: "WR", week, status: "Out", practice: "", injury: "Ankle" }]), away: side(away), neutral: false, div: false, stadiumId: "", stadium: "", roof: "dome", played, homeScore: null, awayScore: null, model: null, eloHome: 0, market: { home: 0.62, spread, total: 47.5, homeMl: -160, awayMl: 135 }, firstSpread: null, notes: [] });
  const core = { season: 2026, week: 14, matchups: [m("2026_14_WAS_LA", 14, true, NOW - 86400_000, "LA", "WAS", 3), m("2026_15_KC_LA", 15, false, NOW + 86400_000, "LA", "KC", -2.5)] } as never;
  const s = slateFromCore(core, NOW)!;
  assert.equal(s.week, 15, "every week-14 game is final, so the next week is shown");
  const g = s.games[0];
  assert.equal(g.home, "LAR");
  assert.equal(g.state, "pre");
  assert.equal(g.homeSpread, 2.5, "nflverse's spread_line -2.5 (away favoured) is +2.5 in the board's convention");
  assert.equal(g.line, "KC -2.5");
  assert.equal(g.indoor, true);
  assert.equal(lineText("LAR", "KC", 0), "PK");
  const names = new Map([["4426515", "Puka Nacua"], ["999", "Puka Nacua"]]);
  assert.equal(statusByPid(g.injuries, names, { "4426515": "LAR", "999": "SEA" }).get("4426515"), "Out");
  assert.equal(statusByPid(g.injuries, names, { "4426515": "LAR", "999": "LAR" }).size, 0, "two players of one name on one team: left out");
  assert.equal(slateFromCore(null, NOW), null);
  assert.equal(lineResult(20, 20), null);
  assert.equal(lineResult(27, 20), "home");
});

test("collector notes: one odd option chain and a props read held by its retry gap are degraded, not failed", async () => {
  const { noteState } = await import("./collector-budget.ts");
  const { oddNote } = await import("./options-activity.ts");
  // The notes seen in db-audit failedBy on 2026-12-08, before and after.
  assert.equal(noteState("options: Alpaca read 7 chains, 1 unreadable"), "failed");
  assert.equal(noteState(`options: Alpaca read 7 chains${oddNote(7, 1)}`), "degraded");
  assert.equal(noteState(`options: Alpaca read 0 chains${oddNote(0, 8)}`), "failed", "a run that read nothing is still failed");
  assert.equal(oddNote(5, 0), "");
  assert.equal(noteState("nflverse props not stored: The newest files could not be read a little while ago; these are the last figures read."), "failed");
  assert.equal(noteState("nflverse props skipped: its last try came under half an hour ago without a read, so this run asked nothing (asked again after the retry gap)"), "degraded");
});

test("Polymarket fee rate: read at rate × p × (1 − p) only for an exponent-1 schedule; fees off is zero", async () => {
  const { polymarketFeeRate } = await import("./bets.ts");
  assert.equal(polymarketFeeRate({ feesEnabled: true, feeSchedule: { rate: 0.02, exponent: 1 } }), 0.02);
  assert.equal(polymarketFeeRate({ feesEnabled: true, feeSchedule: { rate: 0.02, exponent: 2 } }), null);
  assert.equal(polymarketFeeRate({ feesEnabled: true, feeSchedule: { rate: 0.02 } }), 0.02, "no exponent given: the standard schedule, as favourite-quote polyRateOf reads it");
  assert.equal(polymarketFeeRate({ feesEnabled: false, feeSchedule: { rate: 0.02, exponent: 2 } }), 0);
  assert.equal(polymarketFeeRate({ feesEnabled: true, feeSchedule: { rate: 0, exponent: 2 } }), 0);
});
