// Developer activity per coin: the reviewed repository table, the parsers, the rotation's caps, the score, the
// registered test's statistics and the plain words the cards lead with. Pure; no network.
//
//   node --experimental-strip-types --test src/lib/crypto-dev.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import * as V from "./crypto-dev.ts";
import { ALL_REPOS, CRYPTO_PROJECTS, PROJECT_BY_COIN, SECTORS, sectorHeat, sectorOf } from "./crypto-repos.ts";
import { BOARD_COIN_IDS } from "./market-lists.ts";
import { COIN_REPOS } from "./coin-drivers.ts";
import { cryptoDevResults } from "./crypto-dev-results.ts";

const DAY = 86400_000;

test("the reviewed table covers every board coin once, and says 'none' only with no repository", () => {
  const coins = CRYPTO_PROJECTS.map((p) => p.coin);
  assert.equal(new Set(coins).size, coins.length);
  assert.deepEqual([...coins].sort(), BOARD_COIN_IDS.map((id) => id.replace(/-USD$/, "")).sort());
  for (const p of CRYPTO_PROJECTS) {
    assert.ok(SECTORS.includes(p.sector), p.coin);
    assert.equal(p.kind === "none", p.repos.length === 0, p.coin);
    for (const r of p.repos) assert.match(r, /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/);
    assert.ok(p.note.length > 5, p.coin);
  }
  // The drivers panel's main repository is the same one the test reads.
  for (const [coin, { repo }] of Object.entries(COIN_REPOS)) assert.equal(PROJECT_BY_COIN.get(coin)?.repos[0], repo, coin);
  // Main repositories come first in the collector's order.
  const mains = CRYPTO_PROJECTS.filter((p) => p.repos.length).map((p) => p.repos[0]);
  assert.deepEqual(ALL_REPOS.slice(0, mains.length), mains);
  assert.equal(sectorOf("SOL-USD"), "Layer 1");
  assert.equal(sectorOf("NOT-A-COIN"), "Other");
});

const activity = (totals: number[], firstSunday = Date.parse("2025-12-07T00:00:00Z")) => totals.map((total, k) => ({ week: (firstSunday + k * 7 * DAY) / 1000, total, days: [0, 0, 0, 0, 0, 0, 0] }));

test("commit weeks: parsed, running week dropped, windows and the flag by the registered rule", () => {
  assert.equal(V.parseCommitActivity({}), null);
  assert.equal(V.parseCommitActivity([]), null);
  const weeks = V.parseCommitActivity(activity(Array.from({ length: 52 }, (_, k) => (k < 28 ? 2 : 4))))!;
  assert.equal(weeks.length, 52);
  assert.equal(weeks[0].week, "2025-12-07");
  const done = V.completeWeeks(weeks, Date.parse("2026-12-05T12:00:00Z"));
  assert.equal(done.length, 51, "the week still running is dropped");
  assert.equal(V.weekEndDay("2026-11-29"), "2026-12-05");
  const t = done.map((w) => w.total);
  assert.equal(V.windowsAt(t, 22), null);
  const w = V.windowsAt(t, 50)!;
  assert.deepEqual(w, { c12: 48, p12: 2 + 11 * 4 });
  assert.equal(V.flagOf({ c12: 18, p12: 12 }), true);
  assert.equal(V.flagOf({ c12: 17, p12: 12 }), false);
  assert.equal(V.flagOf({ c12: 100, p12: 11 }), false, "the floor of 12 prior commits");
  assert.equal(V.eligibleOf({ c12: 12, p12: 11 }), false);
  assert.equal(V.fallingOf({ c12: 8, p12: 12 }), true);
});

test("other GitHub and npm answers", () => {
  assert.deepEqual(V.parseRepo({ stargazers_count: 10, forks_count: 2, subscribers_count: 3, open_issues_count: 4, pushed_at: "2026-12-01T00:00:00Z", archived: false, default_branch: "main", full_name: "RaoFoundation/subtensor" }), { stars: 10, forks: 2, watchers: 3, openIssues: 4, pushedAt: "2026-12-01T00:00:00Z", archived: false, defaultBranch: "main", fullName: "RaoFoundation/subtensor" });
  assert.equal(V.parseRepo({ message: "Not Found" }), null);
  const now = Date.parse("2026-12-07T00:00:00Z");
  const wk = (daysAgo: number) => Math.floor((now - daysAgo * DAY) / 1000);
  const c = V.parseContributors([{ author: { login: "Ann" }, weeks: [{ w: wk(20), c: 3 }] }, { author: { login: "bob" }, weeks: [{ w: wk(200), c: 9 }] }, { author: null, weeks: [] }], now)!;
  assert.deepEqual(c.active, ["ann"]);
  assert.equal(c.listed, 3);
  assert.equal(V.parseSearchCount({ total_count: 7 }), 7);
  const rel = V.parseReleases([{ tag_name: "v2", published_at: "2026-11-30T00:00:00Z" }, { tag_name: "v1", published_at: "2026-01-01T00:00:00Z" }, { tag_name: "d", draft: true, published_at: "2026-12-06T00:00:00Z" }], now)!;
  assert.deepEqual(rel, { latest: { tag: "v2", at: "2026-11-30T00:00:00Z" }, last90: 1 });
  const npm = V.parseNpmRange({ end: "2026-12-06", downloads: Array.from({ length: 84 }, (_, k) => ({ downloads: k < 56 ? 1 : 2 })) })!;
  assert.deepEqual(npm, { last28: 56, prior28: 28, end: "2026-12-06" });
  assert.match(V.npmRangeUrl("@solana/web3.js", now), /downloads\/range\/2026-09-14:2026-12-06\/@solana%2Fweb3\.js$/);
});

test("the rotation: oldest first, mains first, never past the run's or the hour's caps", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const plan = V.duePlan(["a/main", "b/main", "a/extra"], { repos: {}, npm: {} }, now);
  assert.equal(plan.length, 18);
  assert.equal(plan[0].repo, "a/main");
  // Commit weeks for every repository come first, so the table's main columns fill before the rest.
  assert.deepEqual(plan.slice(0, 3).map((p) => `${p.repo}:${p.part}`), ["a/main:weeks", "b/main:weeks", "a/extra:weeks"]);
  const take = V.takeWithinCaps(plan, { core: 0, search: 0 }, { core: 0, search: 0 });
  assert.ok(take.reduce((s, p) => s + V.partCost(p.part).core, 0) <= V.RUN_CAP.core);
  assert.ok(take.reduce((s, p) => s + V.partCost(p.part).search, 0) <= V.RUN_CAP.search);
  // A 13-request commit count (1,151 recent commits: 12 pages and 1) fits a run of 20 beside a 1-request part (2026-12-08).
  const big: V.DevStore = { repos: { "s/agave": { commits: { at: new Date(now - 4 * DAY).toISOString(), v: { c84: 1151, p84: 900, people: [], capped: false } } } }, npm: {} };
  assert.equal(V.partCost("commits", big, "s/agave").core, 13);
  assert.deepEqual(V.takeWithinCaps([{ repo: "s/agave", part: "commits" }, { repo: "s/agave", part: "meta" }], { core: 0, search: 0 }, { core: 0, search: 0 }, big).map((p) => p.part), ["commits", "meta"]);
  assert.deepEqual(V.takeWithinCaps([{ repo: "s/agave", part: "commits" }], { core: 0, search: 0 }, { core: 30, search: 0 }, big), []);
  assert.deepEqual(V.takeWithinCaps(plan, { core: 0, search: 0 }, { core: V.HOUR_CAP.core, search: V.HOUR_CAP.search }), []);
  // Fresh parts are not due; a missing repository waits a week; a part GitHub was still counting comes back after the retry wait.
  const at = new Date(now - DAY / 4).toISOString();
  const fresh = { meta: { at, v: null as never }, weeks: { at, v: [] }, commits: { at, v: { c84: 0, p84: 0, people: [], capped: false } }, contributors: { at, v: { active: [], listed: 0 } }, search: { at, v: { prsOpened30: 0, prsMerged30: 0, issuesOpened30: 0, issuesClosed30: 0 } }, releases: { at, v: { latest: null, last90: 0 } } };
  assert.deepEqual(V.duePlan(["x/y"], { repos: { "x/y": fresh }, npm: {} }, now), []);
  assert.deepEqual(V.duePlan(["x/y"], { repos: { "x/y": { missing: at } }, npm: {} }, now), []);
  const pend = V.duePlan(["x/y"], { repos: { "x/y": { ...fresh, pending: { contributors: new Date(now - 60 * 60_000).toISOString() } } }, npm: {} }, now);
  assert.deepEqual(pend, [{ repo: "x/y", part: "contributors" }]);
});

test("a coin's figures and the score", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const p = PROJECT_BY_COIN.get("ATOM")!;
  const at = new Date(now - DAY).toISOString();
  const weeks = (n: number) => V.parseCommitActivity(activity(Array.from({ length: 52 }, (_, k) => (k >= 40 ? n * 2 : n))))!;
  const store: V.DevStore = {
    repos: {
      "cosmos/gaia": { weeks: { at, v: weeks(3) }, meta: { at, v: { stars: 100, forks: 10, watchers: 5, openIssues: 1, pushedAt: at, archived: false, defaultBranch: "main" } }, contributors: { at, v: { active: ["a", "b"], listed: 2 } } },
      "cosmos/cosmos-sdk": { weeks: { at, v: weeks(5) }, meta: { at, v: { stars: 1000, forks: 100, watchers: 50, openIssues: 1, pushedAt: at, archived: false, defaultBranch: "main" } }, contributors: { at, v: { active: ["b", "c"], listed: 2 } } },
    },
    npm: { "@cosmjs/stargate": { at, v: { last28: 200, prior28: 100, end: "" } } },
  };
  const d = V.coinDev(p, store, now);
  assert.equal(d.stars, 1100);
  assert.equal(d.contributors12, 3, "people are counted once across repositories");
  assert.equal(d.commits12! > d.commitsPrior12!, true);
  assert.equal(d.npmTrend, 1);
  assert.equal(d.weekly.length, 24);
  const none = V.coinDev(PROJECT_BY_COIN.get("PEPE")!, store, now);
  assert.equal(none.commits12, null);
  const s = V.scores([d, { ...d, coin: "X", commits12: 0, contributors12: 0 }, none]);
  assert.deepEqual(s, { ATOM: 100, X: 0 });
  assert.equal(V.rawScore(none), null);
});

const mk = (weeks: number, coins: number, f: (w: number, c: number) => { flagged: boolean; x: number }) =>
  Array.from({ length: weeks }, (_, w) => Array.from({ length: coins }, (_, c) => ({ week: `w${String(w).padStart(3, "0")}`, coin: `C${c}`, ...f(w, c) }))).flat();

test("the registered statistics: a real lead passes, noise does not, too few says so", () => {
  const strong = V.horizonStats(mk(30, 10, (w, c) => ({ flagged: c < 2, x: c < 2 ? 0.08 + 0.01 * ((w * 7 + c) % 3) : 0.01 * ((w + c) % 5) - 0.02 })), 30, { runs: 200 });
  assert.equal(strong.verdict, "PASS");
  assert.ok(strong.pPlacebo! < 0.025);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  const noise = V.horizonStats(mk(30, 10, (_, c) => ({ flagged: c < 2, x: rnd() * 0.2 })), 30, { runs: 200 });
  assert.notEqual(noise.verdict, "PASS");
  const few = V.horizonStats(mk(8, 10, (_, c) => ({ flagged: c < 2, x: 0.1 })), 90, { runs: 0 });
  assert.equal(few.verdict, "TOO FEW");
  assert.equal(V.overallVerdict([{ verdict: "PASS" }, { verdict: "NO EDGE" }]), "passed in part");
  assert.equal(V.overallVerdict([{ verdict: "TOO FEW" }, { verdict: "TOO FEW" }]), "too few to tell");
  assert.equal(V.overallVerdict([{ verdict: "NO EDGE" }, { verdict: "TOO FEW" }]), "did not pass");
  assert.ok(Math.abs(V.spearman([1, 2, 3, 4], [10, 20, 30, 40])! - 1) < 1e-9);
});

test("the plain answer: a pass carried by one coin is called weak; no edge and untested say so first", () => {
  const weak = V.plainDevVerdict({ verdict: "passed in part", parts: [{ h: 30, verdict: "NO EDGE", flaggedBeatShare: 0.45, allBeatShare: 0.38 }, { h: 90, verdict: "PASS", flaggedBeatShare: 0.47, allBeatShare: 0.5 }], influence: [null, { h: 90, coin: "ZEC", meanDWithout: -0.075 }] });
  assert.equal(weak.tone, "weak");
  assert.match(weak.lead, /^Developer activity cannot reliably tell you/);
  assert.match(weak.lead, /only because of one coin, ZEC/);
  assert.match(weak.lead, /8 points worse/);
  const none = V.plainDevVerdict({ verdict: "did not pass", parts: [{ h: 30, verdict: "NO EDGE", flaggedBeatShare: 0.4, allBeatShare: 0.41 }] });
  assert.match(none.lead, /^Developer activity cannot tell you whether a coin goes up or down: after coding work jumped, coins did about as well as any coin/);
  assert.equal(none.trust, "Tested, no edge");
  assert.equal(V.plainDevVerdict(null).trust, "Untested");
});

test("the generated results file is the registered test's and agrees with its own parts", () => {
  assert.equal(cryptoDevResults.registerId, V.HISTORY_ID);
  assert.equal(cryptoDevResults.verdict, V.overallVerdict(cryptoDevResults.parts as Array<{ verdict: V.HorizonVerdict }>));
  assert.deepEqual(cryptoDevResults.parts.map((p) => p.h), [30, 90]);
  for (const p of cryptoDevResults.parts) assert.ok(["PASS", "NO EDGE", "TOO FEW"].includes(p.verdict));
});

test("the forward record's week: the last ended week, writable for six days", () => {
  const sun = Date.parse("2026-12-13T00:00:00Z");
  assert.deepEqual(V.writableWeek(sun + 3600_000), { week: "2026-12-06", open: true, end: sun });
  assert.equal(V.writableWeek(sun + 6.5 * DAY).open, false);
  assert.equal(V.forwardDue([], Date.parse("2027-12-31T01:00:00Z")), true);
  assert.equal(V.forwardDue([], Date.parse("2027-01-31T01:00:00Z")), false);
});

test("the sector heatmap: equal-weight change per group; coins outside the table counted apart", () => {
  const h = sectorHeat([{ coin: "SOL", change: 0.02, traded: 5 }, { coin: "ETH", change: -0.04, traded: 10 }, { coin: "DOGE", change: 0.1, traded: 1 }, { coin: "ZZZ", change: 0.5, traded: 1 }, { coin: "BTC", change: null, traded: 1 }]);
  assert.equal(h.unsorted, 1);
  const l1 = h.groups.find((g) => g.sector === "Layer 1")!;
  assert.equal(l1.n, 2);
  assert.ok(Math.abs(l1.mean - -0.01) < 1e-12);
  assert.equal(l1.best?.coin, "SOL");
  assert.equal(l1.worst?.coin, "ETH");
  assert.deepEqual(h.groups.map((g) => g.sector), ["Layer 1", "Meme"]);
});

test("the commit list: a page's commits and people (bots left out), and the count from the last-page link", () => {
  const page = V.parseCommitPage([
    { author: { login: "Alice" }, commit: { author: { name: "Alice A" } } },
    { author: { login: "dependabot[bot]" }, commit: { author: { name: "dependabot[bot]" } } },
    { author: null, commit: { author: { name: "Bob B" } } },
  ]);
  assert.deepEqual(page, { n: 3, people: ["alice", "name:bob b"], byPerson: { alice: 1, "name:bob b": 1 } });
  assert.equal(V.parseCommitPage({ message: "x" }), null);
  assert.equal(V.lastPageOf('<https://api.github.com/repositories/1/commits?since=x&per_page=1&page=2>; rel="next", <https://api.github.com/repositories/1/commits?since=x&per_page=1&page=1151>; rel="last"'), 1151);
  assert.equal(V.lastPageOf(null), null);
});

test("the page counts commits from GitHub's list where read; the weekly counter's chart is hidden where it disagrees", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const at = new Date(now - DAY).toISOString();
  const zeros = V.parseCommitActivity(activity(Array.from({ length: 52 }, () => 0)))!;
  const p = PROJECT_BY_COIN.get("SOL")!;
  const store: V.DevStore = { repos: { [p.repos[0]]: { weeks: { at, v: zeros }, commits: { at, v: { c84: 1151, p84: 1000, people: ["a", "b", "c"], capped: false } } } }, npm: {} };
  const d = V.coinDev(p, store, now);
  assert.equal(d.commits12, 1151);
  assert.equal(d.commitsPrior12, 1000);
  assert.equal(d.contributors12, 3);
  assert.deepEqual(d.weekly, [], "GitHub's weekly counter read 0 against 1,151 counted: no chart rather than a wrong one");
  assert.ok(Math.abs(d.trend! - 0.151) < 1e-9);
  // Without the count, the weekly counter is used as before.
  const old = V.coinDev(p, { repos: { [p.repos[0]]: { weeks: { at, v: zeros } } }, npm: {} }, now);
  assert.equal(old.commits12, 0);
  assert.equal(old.weekly.length, 24);
});

test("how concentrated the work is, and the rank and its move", () => {
  const at = "2026-12-07T00:00:00Z";
  const c = (c84: number, top?: Array<[string, number]>) => ({ commits: { at, v: { c84, p84: 0, people: [], capped: false, top } } });
  // 100 commits: a 40, b 30, c 20, d 10 -> the top three made 90%.
  assert.equal(V.top3Of([c(100, [["a", 40], ["b", 30], ["c", 20], ["d", 10]])]), 0.9);
  // Across two repositories one person's commits add up.
  assert.equal(V.top3Of([c(50, [["a", 30], ["b", 20]]), c(50, [["a", 30], ["e", 10], ["f", 10]])]), 0.9, "a: 60, b: 20, then e or f: 10, so 90 of 100");
  assert.equal(V.top3Of([c(50, [["a", 30]]), c(50)]), null, "a repository without its top list leaves the share unknown");
  assert.deepEqual(V.topPeople({ a: 1, b: 5, c: 5 }, 2), [["b", 5], ["c", 5]]);
  assert.deepEqual(V.ranksOf({ X: 50, Y: 90, Z: 50 }), { Y: 1, X: 2, Z: 3 });
  let rs = V.withRanksOf(null, "2026-11-28", { A: 2, B: 1 });
  rs = V.withRanksOf(rs, "2026-12-06", { A: 1, B: 2 });
  rs = V.withRanksOf(rs, "2026-12-06", { A: 9 });
  assert.deepEqual(rs.days["2026-12-06"], { A: 1, B: 2 }, "a day is written once");
  assert.equal(V.rankBefore(rs, "2026-12-07")?.day, "2026-11-28", "the newest snapshot at least a week old");
  assert.equal(V.rankBefore({ days: { "2026-12-06": { A: 1 } } }, "2026-12-07")?.day, "2026-12-06", "else the oldest at least a day old");
  assert.equal(V.rankBefore({ days: { "2026-12-07": { A: 1 } } }, "2026-12-07"), null);
});
