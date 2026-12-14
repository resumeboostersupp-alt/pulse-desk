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
