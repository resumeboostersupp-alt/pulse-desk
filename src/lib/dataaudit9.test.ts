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
