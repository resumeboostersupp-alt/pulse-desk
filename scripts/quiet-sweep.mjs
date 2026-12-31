// weak2 (W1, 2026-12-23): opens every page of the deployed site once in the quiet view (?quiet=1) at 1440 px and says
// which pages reached another host, held a socket, lacked the site-only policy, failed to load or drew nothing
// (scripts/quiet-sweep-lib.mjs). Outside requests are refused and outside sockets held inside the browser, as the live
// check does. One load at a time (49 pages, about 5 s each). A page is photographed only when it is not clean. Never
// fails the job: each dirty page is a ::warning:: line.
//   node --experimental-strip-types scripts/quiet-sweep.mjs   (type stripping reads the page list in src/lib/nav.ts)
//   SMOKE_BASE, SMOKE_PLAYWRIGHT, SMOKE_CHROMIUM as for scripts/smoke.mjs; KEY_OUT (default live-check/key-shots).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { markOwnCheck } from "./own-check.mjs";
import { SITE, hostOf } from "./smoke-lib.mjs";
import { CSP_REFUSAL, KEY_VIEWPORTS } from "./key-shots-lib.mjs";
import { QUIET_BLANK_CHARS, SECOND_LOOK_MS, quietTabShots, sweepMarkdown, sweepVerdict } from "./quiet-sweep-lib.mjs";

const env = process.env;
const base = (env.SMOKE_BASE || SITE).replace(/\/+$/, "");
const siteHost = hostOf(base);
const outDir = resolve(env.KEY_OUT || "live-check/key-shots");
mkdirSync(outDir, { recursive: true });

async function loadPlaywright() {
  const tries = [env.SMOKE_PLAYWRIGHT ? join(env.SMOKE_PLAYWRIGHT, "noop.js") : null, join(process.cwd(), "noop.js")].filter(Boolean);
  for (const from of tries) {
    try {
      const mod = await import(pathToFileURL(createRequire(from).resolve("playwright")).href);
      return mod.chromium ? mod : mod.default;
    } catch {
      // not here: the next folder
    }
  }
  throw new Error("the playwright package was not found (set SMOKE_PLAYWRIGHT)");
}

async function load(browser, shot, vp) {
  const rec = { id: shot.id, tab: shot.tab, viewport: vp.name, path: shot.path, quiet: true, outsideHosts: {}, socketsHeld: [], cspRefusals: [], textChars: null, file: null, error: null };
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, serviceWorkers: "block", colorScheme: "dark" });
  await markOwnCheck(context, base);
  await context.route("**/*", (route) => {
    const h = hostOf(route.request().url());
    if (h && h !== siteHost) {
      rec.outsideHosts[h] = (rec.outsideHosts[h] ?? 0) + 1;
      return route.abort("blockedbyclient");
    }
    return route.continue();
  });
  await context.routeWebSocket((url) => url.hostname.toLowerCase() !== siteHost, (ws) => {
    const h = hostOf(ws.url());
    if (!rec.socketsHeld.includes(h)) rec.socketsHeld.push(h);
  });
  const page = await context.newPage();
  page.on("console", (m) => {
    const t = m.text();
    // weak3: with the script that asked (the console message's location), so a report can be traced to its source.
    if (CSP_REFUSAL.test(t) && rec.cspRefusals.length < 10) {
      const loc = typeof m.location === "function" ? m.location() : null;
      rec.cspRefusals.push({ text: t.slice(0, 200), at: loc?.url ? `${loc.url}:${loc.lineNumber ?? 0}:${loc.columnNumber ?? 0}` : "" });
    }
  });
  try {
    const started = Date.now();
    const res = await page.goto(`${base}${shot.path}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    rec.cspHeader = /connect-src 'self';/.test((await res?.allHeaders())?.["content-security-policy"] ?? "");
    await page.waitForFunction(() => (document.querySelector("main")?.innerText ?? "").length > 200, null, { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(3_000);
    rec.note = (await page.locator("[data-quiet-note]").count()) > 0;
    rec.textChars = await page.evaluate(() => (document.querySelector("main")?.innerText ?? "").trim().length);
    // tabs38: a page that looks blank gets one more look, past the price board's own 30 s deadline, so a slow read
    // ("Opening the market…" in run 51508659654, where three earlier runs drew 9,000 to 27,000 characters) is named slow,
    // not blank. Only a blank page waits; a clean sweep takes no longer.
    if (rec.textChars < QUIET_BLANK_CHARS) {
      await page.waitForFunction((n) => (document.querySelector("main")?.innerText ?? "").trim().length >= n, QUIET_BLANK_CHARS, { timeout: SECOND_LOOK_MS }).catch(() => {});
      rec.secondLook = { chars: await page.evaluate(() => (document.querySelector("main")?.innerText ?? "").trim().length), afterMs: Date.now() - started };
    }
    if (!sweepVerdict(rec).clean) {
      rec.file = `quiet-tab-${shot.tab}@${vp.name}.png`;
      await page.screenshot({ path: join(outDir, rec.file), fullPage: false });
    }
  } catch (e) {
    rec.error = String(e?.message ?? e).split("\n")[0].slice(0, 200);
  }
  await context.close();
  return rec;
}

const { TAB_IDS } = await import("../src/lib/nav.ts");
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ headless: true, ...(env.SMOKE_CHROMIUM ? { executablePath: env.SMOKE_CHROMIUM } : {}) });
const wide = KEY_VIEWPORTS[0];
const records = [];
for (const shot of quietTabShots(TAB_IDS)) {
  const rec = await load(browser, shot, wide);
  records.push(rec);
  const v = sweepVerdict(rec);
  console.log(`${v.clean ? "ok" : "!!"} ${rec.tab}${v.clean ? "" : ` ${v.problems.join("; ")}`}`);
  if (!v.clean) console.log(`::warning title=Quiet view::${rec.tab}: ${v.problems.join("; ")}`);
}
await browser.close();
writeFileSync(join(outDir, "quiet-sweep.json"), JSON.stringify({ at: new Date().toISOString(), base, records: records.map((r) => ({ ...r, verdict: sweepVerdict(r) })) }, null, 1));
const md = sweepMarkdown(records);
writeFileSync(join(outDir, "quiet-sweep.md"), md);
if (env.GITHUB_STEP_SUMMARY) writeFileSync(env.GITHUB_STEP_SUMMARY, md, { flag: "a" });
console.log(md.split("\n")[2]);
