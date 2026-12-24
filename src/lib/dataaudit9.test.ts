// dataaudit9 (fifth data and formula audit, 2026-12-14): every test here was run on integrator 7d51862d first and
// failed there (research/dataaudit9/failing-first.log in the builder's notes).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { REFUSED_HOSTS } from "./ingest/refused-hosts.ts";
import { fredForCopy, fredApiPoints } from "./fred.ts";

// ---------------------------------------------------------------- F1: no scheduled job asks an "everywhere" refused host
/** Every script a workflow runs, and every script those reach (shell scripts' script paths, relative imports). */
function scheduledScripts(): string[] {
  const seen = new Set<string>();
  const queue: string[] = [];
  const take = (text: string, from: string) => {
    for (const m of text.matchAll(/scripts\/[A-Za-z0-9_.-]+\.(?:mjs|js|cjs|ts|sh|py)/g)) queue.push(m[0]);
    if (from.startsWith("scripts/")) for (const m of text.matchAll(/from\s+["']\.\/([A-Za-z0-9_.-]+\.(?:mjs|js|ts))["']|import\(\s*["']\.\/([A-Za-z0-9_.-]+\.(?:mjs|js|ts))["']\s*\)/g)) queue.push(`scripts/${m[1] ?? m[2]}`);
  };
  for (const f of readdirSync(".github/workflows")) take(readFileSync(`.github/workflows/${f}`, "utf8"), `.github/workflows/${f}`);
  while (queue.length) {
    const f = queue.pop()!;
    if (seen.has(f) || !existsSync(f)) continue;
    seen.add(f);
    take(readFileSync(f, "utf8"), f);
  }
  return [...seen].sort();
}

/** Lines that name an http(s) address on the host or a subdomain of it. */
function addressesOf(text: string, host: string): string[] {
  const re = new RegExp(`https?://([a-z0-9-]+\\.)*${host.replace(/\./g, "\\.")}(?![a-z0-9.-])`, "i");
  return text.split("\n").filter((line) => re.test(line));
}

test("F1: no workflow, and no script a workflow runs, names an address on a host refused everywhere", () => {
  const files = [...readdirSync(".github/workflows").map((f) => `.github/workflows/${f}`), ...scheduledScripts()];
  assert.ok(files.includes("scripts/macro-snapshot.mjs"), "the walk reaches macro.yml's script");
  assert.ok(files.length > 30, `the walk found ${files.length} files`);
  const hits: string[] = [];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const r of REFUSED_HOSTS.filter((x) => x.scope === "everywhere")) for (const line of addressesOf(text, r.host)) hits.push(`${f}: ${r.host}: ${line.trim().slice(0, 120)}`);
  }
  assert.deepEqual(hits, []);
});

test("F1: the address check itself finds a refused host's address (positive control)", () => {
  assert.equal(addressesOf("fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=X`)", "fred.stlouisfed.org").length, 1);
  assert.equal(addressesOf("const u = 'https://site.api.espn.com/apis'", "espn.com").length, 1);
  assert.equal(addressesOf("https://api.stlouisfed.org/fred/series", "fred.stlouisfed.org").length, 0);
  assert.equal(addressesOf("// fred.stlouisfed.org is refused", "fred.stlouisfed.org").length, 0);
});

test("F1: the server's copy route reads only the FRED API and says which series did not answer", async () => {
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    asked.push(new URL(url).host);
    const id = new URL(url).searchParams.get("series_id");
    if (id === "GONE") return new Response("no", { status: 500 });
    const desc = new URL(url).searchParams.get("sort_order") === "desc";
    const rows = [{ date: "2026-12-10", value: "4.1" }, { date: "2026-12-11", value: "." }, { date: "2026-12-12", value: "4.2" }];
    return Response.json({ observations: desc ? [...rows].reverse() : rows });
  }) as unknown as typeof fetch;
  const read = await fredForCopy(["DGS10", "GONE", "bad id;", "DGS10"], { key: "k", fetcher, now: Date.parse("2026-12-14T12:00:00Z") });
  assert.deepEqual(asked, ["api.stlouisfed.org", "api.stlouisfed.org"]);
  assert.deepEqual(read.series.DGS10, [{ d: "2026-12-10", v: 4.1 }, { d: "2026-12-12", v: 4.2 }]);
  assert.deepEqual(read.missing, ["GONE"]);
  assert.deepEqual(read.refused, ["bad id;"]);
  assert.equal(read.takenAt, "2026-12-14T12:00:00.000Z");
  // full=1 is the whole history, oldest first.
  assert.deepEqual(await fredApiPoints("DGS10", { key: "k", fetcher, full: true }), [{ d: "2026-12-10", v: 4.1 }, { d: "2026-12-12", v: 4.2 }]);
  // No key: nothing is asked.
  assert.equal(await fredApiPoints("DGS10", { key: null, fetcher }), null);
  assert.equal(asked.length, 3);
});

test("F1: the macro copy script and the macro backtests read FRED through the server", () => {
  for (const f of ["scripts/macro-snapshot.mjs", "scripts/backtest-macro.mjs", "scripts/backtest-pm-price-ladder.mjs"]) {
    const text = readFileSync(f, "utf8");
    assert.equal(addressesOf(text, "fred.stlouisfed.org").length, 0, f);
    assert.match(text, /fred-via-site\.mjs/, f);
  }
  assert.match(readFileSync(".github/workflows/macro.yml", "utf8"), /CRON_SECRET: \$\{\{ secrets\.CRON_SECRET \}\}/);
});

// ---------------------------------------------------------------- H1: My holdings across a split
import { holdingSplitFactor, holdingValues, onTodaysShares } from "./desk-figures.ts";

test("H1: a 2-for-1 after the holding was added doubles the shares and halves the price paid", () => {
  const events = { splits: [{ t: Date.parse("2026-09-01T13:30:00Z"), ratio: 2 }] };
  const f = holdingSplitFactor(events, "2026-06-01", "2026-12-14");
  assert.equal(f, 2);
  const h = onTodaysShares({ id: "ABC", paid: 100, qty: 10 }, f);
  assert.deepEqual(h, { id: "ABC", paid: 50, qty: 20 });
  const v = holdingValues([h], () => 55);
  assert.equal(v.rows[0].value, 1100);
  assert.equal(v.rows[0].cost, 1000);
  assert.equal(v.rows[0].gain, 100);
  assert.ok(Math.abs(v.total! / v.cost! - 1 - 0.1) < 1e-12);
});

test("H1: no adjustment for a split on or before the day added, with no date, or with no events", () => {
  const events = { splits: [{ t: Date.parse("2026-06-01T13:30:00Z"), ratio: 2 }, { t: Date.parse("2026-03-01T13:30:00Z"), ratio: 3 }] };
  assert.equal(holdingSplitFactor(events, "2026-06-01", "2026-12-14"), 1);
  assert.equal(holdingSplitFactor(events, "", "2026-12-14"), 1);
  assert.equal(holdingSplitFactor(null, "2026-01-01", "2026-12-14"), 1);
  assert.equal(holdingSplitFactor(events, "2026-01-01", "2026-12-14"), 6);
  // A 1-for-10 reverse split: a tenth of the shares at ten times the price paid.
  const rev = onTodaysShares({ paid: 2, qty: 100 }, holdingSplitFactor({ splits: [{ t: Date.parse("2026-10-01T13:30:00Z"), ratio: 0.1 }] }, "2026-06-01", "2026-12-14"));
  assert.ok(Math.abs(rev.paid - 20) < 1e-9 && Math.abs((rev.qty as number) - 10) < 1e-9);
  // No quantity stays no quantity.
  assert.deepEqual(onTodaysShares({ paid: 100, qty: null }, 2), { paid: 50, qty: null });
});

test("H1: the holdings page values holdings on today's share basis", () => {
  const page = readFileSync("src/components/holdings.tsx", "utf8");
  assert.match(page, /holdingValues\(adjusted,/);
  assert.match(page, /gainOn\(paidNow,/);
});

// ---------------------------------------------------------------- L1: collector run-time percentiles, nearest rank
import { collectorStats } from "./collector-stats.ts";

test("L1: collector p90 of ten runs is the ninth, not the slowest; the median of two is their mean", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ ms: (i + 1) * 1000, ok: true, note: "done" }));
  const s = collectorStats(rows);
  assert.equal(s.runMs.p90, 9000);
  assert.equal(s.runMs.median, 5500);
  assert.equal(s.runMs.max, 10000);
  assert.equal(collectorStats([{ ms: 1000, ok: true, note: "done" }, { ms: 2000, ok: true, note: "done" }]).runMs.median, 1500);
  assert.equal(collectorStats([{ ms: 7000, ok: true, note: "done" }]).runMs.p90, 7000);
});

// ---------------------------------------------------------------- V1: validity rules where a store had none
import { DATASETS } from "./data-status/registry.ts";

test("V1: stores that had no validity rule now carry one (impossible values, future dates, upside-down bands)", () => {
  const want = ["marketstack-history", "insider-trades", "short-interest-history", "congress", "senate", "dividend-marks", "bet-marks", "filing-reactions"];
  for (const id of want) {
    const d = DATASETS.find((x) => x.id === id);
    assert.ok(d, id);
    assert.ok((d.validity ?? []).length > 0, `${id} has a validity rule`);
    for (const v of d.validity ?? []) assert.match(v.sql, /^select count\(\*\)::int as bad from /, `${id}/${v.id}`);
  }
  // The big tables are read through their leading key or an index, never end to end.
  const sql = (id: string) => (DATASETS.find((x) => x.id === id)?.validity ?? []).map((v) => v.sql).join(" ");
  assert.match(sql("bet-marks"), /closes_at > now\(\)/);
  assert.match(sql("short-interest-history"), /settle_date > current_date - 60/);
  assert.match(sql("congress"), /filing_date > current_date - 90/);
  assert.match(sql("dividend-marks"), /month = \(select max\(month\)/);
});

// ---------------------------------------------------------------- G1/G2: range records read under their entries' rules
import { CONFORMAL_STOCK_RULE, conformalGroups, modelRecord } from "./range-record.ts";

test("G1: the conformal stock ranges read at 5,000 over 12 weeks, held 77 to 83, groups 74 to 86 where 500 or more", () => {
  const C = CONFORMAL_STOCK_RULE;
  const opts = (groups: ReturnType<typeof conformalGroups> = []) => ({ readAt: C.readAt, readPeriods: C.readPeriods, holding: C.holding, groups, groupHolding: C.groupHolding, groupMin: C.groupMin });
  // 60 graded at 75 in 100 over 12 weeks: the shown-ranges rule called it "holding"; this entry has not read yet.
  assert.equal(modelRecord("conformal-5", { n: 60, held: 45, below: 8, above: 7 }, 60, 12, null, null, opts()).state, "too few to read");
  // 6,000 at 75 in 100: inside 74-86, outside 77-83.
  assert.equal(modelRecord("conformal-20", { n: 6000, held: 4500, below: 750, above: 750 }, 6000, 13, null, null, opts()).state, "not holding");
  assert.equal(modelRecord("conformal-20", { n: 6000, held: 4800, below: 600, above: 600 }, 6000, 13, null, null, opts()).state, "holding");
  // A swing third of 600 at 70 in 100 fails it; one of 400 at 70 in 100 is below the 500 floor and is not judged.
  const g = conformalGroups({ "report|wild": { n: 300, held: 210, below: 45, above: 45 }, "plain|wild": { n: 300, held: 210, below: 45, above: 45 }, "plain|calm": { n: 5400, held: 4590, below: 405, above: 405 } });
  assert.deepEqual(g.map((x) => [x.label, x.n]), [["windows with a report", 300], ["the calm third", 5400], ["the middling third", 0], ["the wild third", 600]]);
  const r = modelRecord("conformal-20", { n: 6000, held: 4800, below: 600, above: 600 }, 6000, 13, null, null, opts(g));
  assert.equal(r.state, "not holding");
  assert.match(r.line, /the wild third held 70 in 100/);
  const small = conformalGroups({ "plain|wild": { n: 400, held: 280, below: 60, above: 60 }, "plain|calm": { n: 5600, held: 4520, below: 540, above: 540 } });
  assert.equal(modelRecord("conformal-20", { n: 6000, held: 4800, below: 600, above: 600 }, 6000, 13, null, null, opts(small)).state, "holding");
});

test("G2: the 12-month price range reads at 60 graded stocks with no floor on distinct months", () => {
  assert.equal(modelRecord("price-12m", { n: 60, held: 48, below: 6, above: 6 }, 60, 1, null, null, { readPeriods: 1 }).state, "holding");
  const server = readFileSync("src/lib/range-record.server.ts", "utf8");
  assert.match(server, /id === "price-12m" \? \{ readPeriods: 1 \}/);
  assert.match(server, /modelRecord\("conformal-5", [^\n]*conformalOpts\(/);
  assert.match(server, /modelRecord\("conformal-20", [^\n]*conformalOpts\(/);
});

// ---------------------------------------------------------------- G4: revenue-growth forward record judged once
import { forwardTally as revgrowthTally, judgeCut, JUDGE_BY } from "./revgrowth-forward.ts";
import type { ForwardDetail, ForwardOutcome } from "./revgrowth-forward.ts";

test("G4: the revenue-growth record is judged on the rows graded when its counts were first reached; later rows cannot flip it", () => {
  const mk = (p: number, grew: 0 | 1, day: string): { detail: ForwardDetail; outcome: ForwardOutcome } => ({ detail: { quarters: [], cls: "ok", growthNow: 0.2, pGrow: p, pPace: null, pYear: null, next: null, model: "m", base: 0.6, persist: 0.7 } as ForwardDetail, outcome: { grew, nextGrowth: 0, keptPace: null, nextEnd: "x", gradedOn: day } });
  const good: Array<{ detail: ForwardDetail; outcome: ForwardOutcome }> = [];
  for (let i = 0; i < 400; i++) {
    const high = i % 2 === 0;
    const grew = (high ? i % 20 !== 0 : i % 20 === 1) ? 1 : 0;
    good.push(mk(high ? 0.9 : 0.1, grew as 0 | 1, `2027-0${(i % 4) + 1}-15`));
  }
  assert.equal(revgrowthTally(good, "2027-05-01").verdict, "PASS");
  // 2,000 later rows from a forecaster that is always wrong: before, they joined the judgement and turned it.
  const late = Array.from({ length: 2000 }, (_, i) => mk(0.9, 0, `2027-0${(i % 3) + 6}-15`));
  const after = revgrowthTally([...good, ...late], "2027-09-01");
  assert.equal(after.verdict, "PASS");
  assert.equal(after.graded, 400);
  // Short at the deadline: too few to tell, not "not yet".
  assert.equal(revgrowthTally(good.slice(0, 100), "2028-01-02").verdict, "TOO FEW TO TELL");
  assert.equal(revgrowthTally(good.slice(0, 100), "2027-06-01").verdict, "NOT YET");
  assert.equal(JUDGE_BY, "2027-12-31");
  assert.equal(judgeCut([{ day: "2027-01-01", month: "2027-01" }], "2027-12-31"), "2027-12-31");
});

// ---------------------------------------------------------------- S5 (stage B): every script, not only scheduled ones
import { refuseAtStart, everywhereHosts } from "../../scripts/refused-guard.mjs";

test("S5: every script that names an address on a host refused everywhere stops at the start of its run", () => {
  const files = readdirSync("scripts").filter((f) => /\.(mjs|js|cjs|ts)$/.test(f) && !/\.test\.(mjs|ts)$/.test(f)).map((f) => `scripts/${f}`);
  assert.ok(files.length > 50, `${files.length} scripts read`);
  const bad: string[] = [];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const r of REFUSED_HOSTS.filter((x) => x.scope === "everywhere")) {
      if (!addressesOf(text, r.host).length) continue;
      // The stop must come before the script's first request, and name a host it refuses.
      const stop = Math.max(text.search(/refuseAtStart\(\[/), text.search(/throw new Error\("[^"]*refused list/));
      const firstFetch = text.search(/\bfetch\(|\bget\(`https?:|getCached\(/);
      if (stop < 0 || (firstFetch >= 0 && stop > firstFetch)) bad.push(`${f}: ${r.host}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("S5: the stop throws for a refused host and its subdomains, and lets another host through (positive control)", () => {
  assert.ok(everywhereHosts().includes("api.nasdaq.com"));
  assert.throws(() => refuseAtStart(["api.nasdaq.com"], "x.mjs"), /refused list/);
  assert.throws(() => refuseAtStart(["sports.core.api.espn.com"], "x.mjs"), /refused list/);
  assert.doesNotThrow(() => refuseAtStart(["api.stlouisfed.org"], "x.mjs"));
});

// ---------------------------------------------------------------- O7 (stage B): post-count quartiles, nearest rank
import { nearestRank } from "./outside/post-counter.ts";

test("O7: the post-count range's quarter marks are nearest ranks (28 runs: the 7th and the 21st)", () => {
  const runs = Array.from({ length: 28 }, (_, i) => i + 1);
  assert.equal(nearestRank(runs, 0.25), 7);
  assert.equal(nearestRank(runs, 0.75), 21);
  assert.equal(nearestRank([5], 0.25), 5);
  assert.equal(nearestRank([1, 2, 3], 0), 1);
  assert.equal(nearestRank([1, 2, 3], 1), 3);
  assert.match(readFileSync("src/lib/outside/post-counter.ts", "utf8"), /const q = \(p: number\) => nearestRank\(sorted, p\);/);
});

// ---------------------------------------------------------------- O1/O2/O8 (stage B): one fee rule per leg and venue
import { ladderFee, legFee, pairBest } from "./bets-strategy.ts";
import { pairAfterFees } from "./bet-value.ts";
import { crossGap } from "./bets-board.ts";

test("O1: a ladder's two fees at the series' own rate, each order rounded up to the cent", () => {
  // S&P ladder (0.035): easier rung ask 0.40, harder rung bid 0.44: 1 cent + 1 cent, so +2 cents remain of the 4.
  assert.ok(Math.abs(0.04 - ladderFee("kalshi", 0.4, 0.035, 0.44, 0.035) - 0.02) < 1e-12);
  // The standard series (0.07, or no stored rate): 2 cents + 2 cents.
  assert.ok(Math.abs(ladderFee("kalshi", 0.4, null, 0.44, null) - 0.04) < 1e-12);
  // Polymarket at its listed 0.05: 0.05 x (0.24 + 0.2464) = 0.02432, not 0.
  assert.ok(Math.abs(ladderFee("polymarket", 0.4, 0.05, 0.44, 0.05) - 0.02432) < 1e-9);
  assert.equal(ladderFee("polymarket", 0.4, 0, 0.44, 0), 0);
});

test("O1: Polymarket's fee is C x rate x p x (1 - p) rounded to 5 decimals per order; Kalshi's rounds up per order", () => {
  assert.equal(legFee("polymarket", 0.5, 0.05, 100), 0.0125); // $1.25 on 100 shares (Polymarket's own example)
  assert.equal(legFee("polymarket", 0.5, 0.01, 100), 0.0025);
  assert.equal(legFee("polymarket", 0.001, 0.01, 1), 0.00001); // 0.00000999 rounds to the smallest fee
  assert.equal(legFee("polymarket", 0.5, null, 1), 0.0125); // unknown rate: the 0.05 ceiling
  assert.equal(legFee("kalshi", 0.5, 0.035, 1), 0.01);
  assert.equal(legFee("kalshi", 0.5, null, 1), 0.02);
  assert.equal(legFee("kalshi", 0.5, null, 100), 0.0175);
  assert.equal(legFee("kalshi", 1, null, 1), 0);
});

test("O1: the gap scanner's stored and live ladder figures and the cross figure use the shared rule", () => {
  const server = readFileSync("src/lib/bets.server.ts", "utf8");
  assert.doesNotMatch(server, /rate: 0\.07 \}\)/, "no hard-coded Kalshi rate on the live re-check");
  assert.doesNotMatch(server, /const orderFee = /);
  // audit21 (owner yes 2026-12-24): each of the stored and live figures is costed twice, at 100 a side and on one contract.
  assert.equal((server.match(/ladderFee\(/g) ?? []).length, 4, "stored and live ladder figures, at 100 and at one");
  // audit16: the cross figure's rule moved into bets-strategy.ts crossLegs (the gap recompute check calls it too).
  assert.match(server, /crossLegs\(kBid, kAsk, kRate, pBid, pAsk, pRate\)/);
  assert.match(readFileSync("src/lib/bets-strategy.ts", "utf8"), /legFee\("polymarket", 1 - pBid, pRate\)/);
  assert.match(readFileSync("src/lib/bet-gap-sql.ts", "utf8"), /k\.fee_rate as k_rate, p\.fee_rate as p_rate/);
});

test("O2: the Both board's pair figure and the event card's are one function and agree", () => {
  const k = { venue: "kalshi" as const, price: 0.475, bid: 0.47, ask: 0.48, feeRate: null };
  for (const rate of [null, 0, 0.02]) {
    const p = { venue: "polymarket", id: "p", price: 0.51, bid: 0.505, ask: 0.515, feeRate: rate, url: "", seenAt: null };
    const board = crossGap(k, p).afterFees;
    const card = pairAfterFees(k, p);
    assert.ok(board != null && card != null && Math.abs(board - card) < 1e-12, `rate ${rate}: board ${board}, card ${card}`);
    assert.equal(board, pairBest(k, p, 100)!.pays);
  }
});

// ---------------------------------------------------------------- H1b (stage B): the Positions table across a split
import { positionRows } from "./holdings-extra.ts";

test("H1b: the Positions table's since-paid reads the splits on file after the day added", () => {
  const h = [{ id: "ABC", symbol: "ABC", kind: "equity", paid: 100, since: "2026-06-01" }];
  const prices = [{ id: "ABC", price: 55 }];
  const splits = (s: string) => (s === "ABC" ? [{ day: "2026-09-01", factor: 2 }, { day: "2026-09-02", factor: 2 }] : undefined);
  // A 2-for-1 (dated twice by two stores) after the day added: paid 50 a share now, +10%.
  assert.ok(Math.abs((positionRows(h, prices, splits, "2026-12-14")[0].sincePaid as number) - 0.1) < 1e-12);
  // Before the split day, or with no day added, nothing changes.
  assert.ok(Math.abs((positionRows([{ ...h[0], since: "2026-09-01" }], prices, splits, "2026-12-14")[0].sincePaid as number) + 0.45) < 1e-12);
  assert.ok(Math.abs((positionRows([{ ...h[0], since: undefined }], prices, splits, "2026-12-14")[0].sincePaid as number) + 0.45) < 1e-12);
  const server = readFileSync("src/lib/holdings-extra.server.ts", "utf8");
  assert.match(server, /from marketstack_splits where symbol = any\(\$\{symbols\}::text\[\]\)/);
  assert.match(readFileSync("src/components/holdings-extra-body.tsx", "utf8"), /\(sym\) => extra\?\.rows\[sym\]\?\.splits/);
});
