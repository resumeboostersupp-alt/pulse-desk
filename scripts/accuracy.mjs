// The standing accuracy check (dataaudit3 stage C, 2026-12-14). Opens every page id of the deployed site once, at
// 1440 px, in a headless browser; keeps every answer the page's own server functions and /api endpoints give; decodes
// them and recomputes the derived figures in them (src/lib/accuracy-check.ts, pure and tested); compares one market's
// price between the answers of one page; writes a per-page report and fails on any figure that does not agree.
// Runs in GitHub Actions hourly while US markets are open and once a day (.github/workflows/accuracy-check.yml):
// the recomputation is the Actions machine's work, not a builder's.
//
//   node --experimental-strip-types scripts/accuracy.mjs
//
// Environment (all optional):
//   ACCURACY_BASE        the site (default the live address)
//   ACCURACY_OUT         where the reports go (default ./accuracy-check)
//   ACCURACY_ONLY        comma-separated page ids, to try a few
//   ACCURACY_CONCURRENCY loads at once (default 3)
//   ACCURACY_PLAYWRIGHT  a folder where the playwright package is installed, when it is not in node_modules
//   ACCURACY_CHROMIUM    a chromium executable to use instead of playwright's own
//   ACCURACY_POST=1      post the summary to /api/jobs?accuracy=store with CRON_SECRET from the environment; the
//                        secret is sent only as the bearer token and never printed
// Exit code: 0 green or amber, 1 red (any figure that does not agree), 2 the run itself could not start.
// The browser asks only the site itself: every outside request is blocked and every outside WebSocket held (the same
// rule as the live check, after Kraken's 429 of 2026-12-13), so the check never contacts an outside host. The site's
// own 429 stops the run.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { TAB_IDS, groupOf } from "../src/lib/nav.ts";
import { decodeAnswer, checkAnswer, crossCheckPrices, crossCheckChanges } from "../src/lib/accuracy-check.ts";
import { checkPageText, PROSE_PAGES } from "../src/lib/accuracy-dom.ts";
import { SITE, MARKETS, hostOf } from "./smoke-lib.mjs";

const env = process.env;
const base = (env.ACCURACY_BASE || SITE).replace(/\/+$/, "");
const outDir = resolve(env.ACCURACY_OUT || "accuracy-check");
const concurrency = Math.max(1, Math.min(6, Number(env.ACCURACY_CONCURRENCY) || 3));
const only = (env.ACCURACY_ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
const siteHost = hostOf(base);
const SETTLE_MS = 15_000;
mkdirSync(join(outDir, "answers"), { recursive: true });
// Every distinct answer is kept once (by its body's hash) in answers/<page>.json.gz, so a finding can be read from the
// deployed server's own answer later without asking any host again (dataaudit4).
const keptBodies = new Set();

async function loadPlaywright() {
  const tries = [env.ACCURACY_PLAYWRIGHT ? join(env.ACCURACY_PLAYWRIGHT, "noop.js") : null, join(process.cwd(), "noop.js")].filter(Boolean);
  for (const from of tries) {
    try {
      const p = createRequire(from).resolve("playwright");
      const mod = await import(pathToFileURL(p).href);
      return mod.chromium ? mod : mod.default;
    } catch {
      // not installed here: try the next folder
    }
  }
  throw new Error("the playwright package was not found (set ACCURACY_PLAYWRIGHT to the folder it is installed in)");
}

async function servedBuild() {
  try {
    const r = await fetch(`${base}/api/version`, { headers: { "user-agent": "pulse-desk-accuracy-check" }, signal: AbortSignal.timeout(20_000) });
    return r.ok ? ((await r.json())?.build ?? null) : null;
  } catch {
    return null;
  }
}

const BET_GROUP = (tab) => {
  try {
    return /bet/i.test(String(groupOf?.(tab) ?? "")) || ["kalshi", "polymarket", "bets", "weather", "politics", "nfl", "props", "sports"].includes(tab);
  } catch {
    return false;
  }
};

let siteRefused = false;

async function checkTab(browser, tab) {
  const rec = { tab, answers: 0, undecoded: 0, findings: [], tally: {}, ms: 0, error: null };
  const kept = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block" });
  await context.route("**/*", (route) => (hostOf(route.request().url()) === siteHost ? route.continue() : route.abort("blockedbyclient")));
  await context.routeWebSocket((url) => url.hostname.toLowerCase() !== siteHost, () => {});
  const page = await context.newPage();
  const now = Date.now();
  const prices = new Map();
  const changes = new Map();
  const pending = [];
  page.on("response", (r) => {
    const u = r.url();
    if (hostOf(u) !== siteHost) return;
    if (r.status() === 429) {
      siteRefused = true;
      return;
    }
    if (!u.includes("/_serverFn/") && !/\/api\/(?!pyth-token)/.test(u)) return;
    if (!/json|text\/plain|x-tss/i.test(r.headers()["content-type"] ?? "")) return;
    pending.push(
      r
        .text()
        .then((body) => {
          let raw;
          try {
            raw = JSON.parse(body);
          } catch {
            return; // a stream or a non-JSON answer: not read
          }
          rec.answers += 1;
          const value = decodeAnswer(raw);
          if (value === undefined) {
            rec.undecoded += 1;
            return;
          }
          const name = `${new URL(u).pathname.split("/").pop().slice(0, 10)}#${rec.answers}`;
          const hash = createHash("sha1").update(body).digest("hex");
          if (!keptBodies.has(hash)) {
            keptBodies.add(hash);
            kept.push({ name, url: new URL(u).pathname + new URL(u).search.slice(0, 300), hash, value });
          }
          rec.findings.push(...checkAnswer(value, now, rec.tally, prices, name, { bets: BET_GROUP(tab), changes }));
        })
        .catch(() => {}),
    );
  });
  const t0 = Date.now();
  try {
    // A market page (markets:stock, ...) opens one market of that kind, as the live check does; its answers carry the
    // price check across sources (price-consensus) that the consensus rule recomputes.
    const market = tab.startsWith("markets:") ? MARKETS.find((m) => `markets:${m.kind}` === tab) : null;
    const path = market ? `/?tab=markets&s=${encodeURIComponent(market.id)}&k=${market.k}` : tab === "today" ? "/" : `/?tab=${encodeURIComponent(tab)}&v=all`;
    await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForTimeout(SETTLE_MS);
  } catch (err) {
    rec.error = String(err?.message ?? err).split("\n")[0].slice(0, 200);
  }
  // The drawn page: its visible text, judged line by line (accuracy-dom.ts).
  if (!rec.error && !PROSE_PAGES.has(tab)) {
    try {
      const text = await page.evaluate(() => document.body?.innerText ?? "");
      for (const f of checkPageText(text, Date.now(), rec.tally)) rec.findings.push({ ...f, path: "page text" });
    } catch {
      // the page went away: its answers are still judged
    }
  }
  await Promise.all(pending);
  rec.findings.push(...crossCheckPrices(prices), ...crossCheckChanges(changes));
  try {
    writeFileSync(join(outDir, "answers", `${tab.replace(/[^\w.-]/g, "-")}.json.gz`), gzipSync(JSON.stringify(kept)));
  } catch {
    // an answer that cannot be written as JSON: the findings still stand
  }
  rec.ms = Date.now() - t0;
  await context.close().catch(() => {});
  return rec;
}

function report(records, meta) {
  const lines = [`# Accuracy check ${meta.at}`, "", `Build ${meta.build ?? "unknown"} · ${meta.checked} figures recomputed · ${meta.fail} wrong · ${meta.warn} to look at`, ""];
  lines.push("| page | answers | figures checked | wrong | to look at |", "|---|---:|---:|---:|---:|");
  for (const r of records) lines.push(`| ${r.tab} | ${r.answers} | ${Object.values(r.tally).reduce((s, x) => s + x, 0)} | ${r.findings.filter((f) => f.severity === "fail").length} | ${r.findings.filter((f) => f.severity === "warn").length} |`);
  for (const r of records) {
    if (!r.findings.length && !r.error) continue;
    lines.push("", `## ${r.tab}`);
    if (r.error) lines.push(`- the page did not load: ${r.error}`);
    for (const f of r.findings.slice(0, 200)) lines.push(`- **${f.severity}** [${f.rule}] ${f.text} (\`${f.path.slice(0, 160)}\`)`);
    if (r.findings.length > 200) lines.push(`- and ${r.findings.length - 200} more in report.json`);
  }
  return lines.join("\n") + "\n";
}

async function main() {
  const started = new Date().toISOString();
  const build = await servedBuild();
  const tabs = [...TAB_IDS.filter((t) => t !== "markets"), ...MARKETS.map((m) => `markets:${m.kind}`)].filter((t) => !only.length || only.includes(t));
  console.log(`build served: ${build ?? "unknown"}; ${tabs.length} pages, ${concurrency} at once`);
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: true, ...(env.ACCURACY_CHROMIUM ? { executablePath: env.ACCURACY_CHROMIUM } : {}) });
  const records = [];
  let next = 0;
  const worker = async () => {
    while (next < tabs.length && !siteRefused) {
      const tab = tabs[next++];
      const rec = await checkTab(browser, tab);
      records.push(rec);
      const fail = rec.findings.filter((f) => f.severity === "fail").length;
      console.log(`${records.length}/${tabs.length} ${fail ? "!!" : "ok"} ${tab}: ${rec.answers} answers, ${Object.values(rec.tally).reduce((s, x) => s + x, 0)} figures, ${fail} wrong`);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  await browser.close();
  if (siteRefused) console.log("the site answered 429: the run stopped asking it");
  // The second sources the deployed server already holds (GET /api/jobs?accuracy=truth, accuracy-truth.ts): board
  // stocks against Marketstack's stored closes, the collector's daily price audit, Marketstack's own comparison.
  if (env.CRON_SECRET && !only.length) {
    const rec = { tab: "truth", answers: 0, undecoded: 0, findings: [], tally: {}, ms: 0, error: null };
    try {
      const r = await fetch(`${base}/api/jobs?accuracy=truth`, { headers: { authorization: `Bearer ${env.CRON_SECRET}`, "user-agent": "github-actions-accuracy-check" }, signal: AbortSignal.timeout(90_000) });
      if (r.ok) {
        const t = await r.json();
        rec.answers = 1;
        rec.tally = t.byRule ?? {};
        rec.findings = (t.findings ?? []).map((f) => ({ ...f, path: "second source" }));
        console.log(`second sources: ${t.checked} figures; ${(t.notes ?? []).join("; ")}`);
      } else rec.error = `the second-source check answered HTTP ${r.status} (not deployed yet?)`;
    } catch (err) {
      rec.error = `the second-source check did not answer: ${String(err?.message ?? err).slice(0, 120)}`;
    }
    records.push(rec);
  }
  const order = (t) => (TAB_IDS.includes(t) ? TAB_IDS.indexOf(t) : 1000 + t.length);
  records.sort((a, b) => order(a.tab) - order(b.tab));

  const byRule = {};
  for (const r of records) for (const [k, v] of Object.entries(r.tally)) byRule[k] = (byRule[k] ?? 0) + v;
  const all = records.flatMap((r) => r.findings.map((f) => ({ ...f, tab: r.tab })));
  const loadFails = records.filter((r) => r.error).map((r) => ({ tab: r.tab, rule: "load", severity: "warn", text: `did not load: ${r.error}` }));
  const checked = Object.values(byRule).reduce((s, x) => s + x, 0);
  const fail = all.filter((f) => f.severity === "fail").length;
  const warn = all.filter((f) => f.severity === "warn").length + loadFails.length;
  const runUrl = env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` : null;
  const summary = {
    at: started,
    build,
    level: fail > 0 || siteRefused ? "red" : warn > 0 ? "amber" : "green",
    tabs: records.map((r) => ({ tab: r.tab, answers: r.answers, checked: Object.values(r.tally).reduce((s, x) => s + x, 0), fail: r.findings.filter((f) => f.severity === "fail").length, warn: r.findings.filter((f) => f.severity === "warn").length })),
    checked,
    fail,
    warn,
    byRule,
    failures: all.filter((f) => f.severity === "fail").slice(0, 25).map((f) => ({ tab: f.tab, rule: f.rule, text: f.text })),
    runUrl,
  };
  const md = report(records, { at: started, build, checked, fail, warn });
  writeFileSync(join(outDir, "report.md"), md);
  writeFileSync(join(outDir, "report.json"), JSON.stringify({ summary, findings: all, loadFails }, null, 1));
  if (env.GITHUB_STEP_SUMMARY) writeFileSync(env.GITHUB_STEP_SUMMARY, md.length > 900_000 ? md.slice(0, 900_000) + "\n…cut; the whole report is in the artifact\n" : md, { flag: "a" });
  console.log(`\n${summary.level.toUpperCase()}: ${checked} figures recomputed on ${records.length} pages; ${fail} wrong, ${warn} to look at`);
  for (const f of summary.failures) console.log(` - ${f.tab} [${f.rule}] ${f.text}`);

  if (env.ACCURACY_POST === "1" && checked > 0) {
    const secret = env.CRON_SECRET;
    if (!secret) console.log("not posted: the cron secret is not in the environment");
    else {
      try {
        const r = await fetch(`${base}/api/jobs?accuracy=store`, { method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json", "user-agent": "github-actions-accuracy-check" }, body: JSON.stringify(summary), signal: AbortSignal.timeout(30_000) });
        console.log(`summary posted to the site: HTTP ${r.status}`);
      } catch (err) {
        console.log(`summary not posted: ${String(err?.message ?? err).slice(0, 120)}`);
      }
    }
  }
  if (env.GITHUB_OUTPUT) writeFileSync(env.GITHUB_OUTPUT, `level=${summary.level}\nfail=${fail}\n`, { flag: "a" });
  // In Actions a red run does not fail the job (a failed job emails the owner; the owner asked for an issue instead,
  // which the workflow's next step opens). Run by hand, red still exits 1.
  process.exit(summary.level === "red" && env.ACCURACY_RED_EXIT !== "0" ? 1 : 0);
}

main().catch((err) => {
  console.error(`the accuracy check could not run: ${String(err?.message ?? err)}`);
  process.exit(2);
});
