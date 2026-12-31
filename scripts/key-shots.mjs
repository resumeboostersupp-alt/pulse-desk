// weak1 (W1 b): photographs the key pages of the deployed site at 1440 and 375 px (scripts/key-shots-lib.mjs) into
// live-check/key-shots/, with key-shots.json saying what each load asked of other hosts, and checks the quiet view.
// Every outside request is refused and every outside socket held inside the browser, as the live check does: the photos
// show what the site's own server draws. Never fails the job: a dirty quiet load is a ::warning:: line.
//   SMOKE_BASE, SMOKE_PLAYWRIGHT, SMOKE_CHROMIUM as for scripts/smoke.mjs; KEY_OUT (default live-check/key-shots).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { markOwnCheck } from "./own-check.mjs";
import { SITE, hostOf } from "./smoke-lib.mjs";
import { CSP_REFUSAL, KEY_SHOTS, KEY_VIEWPORTS, keyShotsMarkdown, quietVerdict, runStep, shotName } from "./key-shots-lib.mjs";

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

async function shoot(browser, shot, vp) {
  const rec = { id: shot.id, viewport: vp.name, path: shot.path, quiet: !!shot.quiet, outsideHosts: {}, socketsHeld: [], cspRefusals: [], file: null, error: null };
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
    if (CSP_REFUSAL.test(t) && rec.cspRefusals.length < 10) rec.cspRefusals.push(t.slice(0, 200));
  });
  try {
    let res = null;
    // tabs36: a load that times out may still have drawn the page; the photo shows what it drew.
    await runStep(rec, "load", async () => { res = await page.goto(`${base}${shot.path}`, { waitUntil: "domcontentloaded", timeout: 60_000 }); });
    if (shot.quiet && res) rec.cspHeader = /connect-src 'self';/.test((await res.allHeaders())?.["content-security-policy"] ?? "");
    await page.waitForFunction(() => (document.querySelector("main")?.innerText ?? "").length > 200, null, { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(6_000);
    // tabs36: each step may miss without losing the photo; a miss is in rec.missed and the summary's note column.
    if (shot.click) {
      if (await runStep(rec, `click "${shot.click}"`, () => page.getByRole("button", { name: shot.click, exact: true }).first().click({ timeout: 10_000 }))) await page.waitForTimeout(6_000);
    }
    if (shot.open) {
      // tabs35: a panel's rows arrive with the view's own read (the Bets events board), later than a chart's buttons.
      if (await runStep(rec, `open ${shot.open}`, () => page.locator(`${shot.open}:visible`).first().click({ timeout: 20_000 }))) await page.waitForTimeout(3_000);
    }
    if (shot.scrollTo) {
      const target = page.locator(shot.scrollTo).first();
      // tabs35: a section taller than the screen was brought in at its middle (the scorecard's photo of run 51283696475
      // showed table rows, not its heading and answer line); its top goes to the top, below the sticky header and tabs.
      if (await runStep(rec, `scroll to ${shot.scrollTo}`, () => target.scrollIntoViewIfNeeded({ timeout: 15_000 }))) {
        // tabs36: a fixed 140 px left the heading under the phone's two tab rows (run 51334381440: 158 px of sticky bars);
        // the offset is now the lowest bottom edge of whatever stays pinned at the top, plus a little room.
        await target.evaluate((el) => {
          el.scrollIntoView({ block: "start" });
          const pinned = [...document.querySelectorAll("body *")].filter((e) => { const cs = getComputedStyle(e); if (cs.position !== "sticky" && cs.position !== "fixed") return false; if (el.contains(e)) return false; const r = e.getBoundingClientRect(); const stuck = cs.position === "fixed" || Math.abs(r.top - (parseFloat(cs.top) || 0)) <= 1; return stuck && r.top >= 0 && r.top < 240 && r.height > 0 && r.height < 160 && r.width > window.innerWidth / 2; });
          window.scrollBy(0, -(Math.max(0, ...pinned.map((e) => e.getBoundingClientRect().bottom)) + 8));
        }).catch(() => {});
        await page.waitForTimeout(1_500);
      }
    }
    if (shot.quiet) rec.note = (await page.locator("[data-quiet-note]").count()) > 0;
    const file = shotName(shot, vp.name);
    await page.screenshot({ path: join(outDir, file), fullPage: false });
    rec.file = file;
  } catch (e) {
    rec.error = String(e?.message ?? e).split("\n")[0].slice(0, 200);
  }
  await context.close();
  return rec;
}

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ headless: true, ...(env.SMOKE_CHROMIUM ? { executablePath: env.SMOKE_CHROMIUM } : {}) });
const records = [];
// One load at a time: twenty-odd loads, no burst on the site.
for (const shot of KEY_SHOTS) for (const vp of KEY_VIEWPORTS) {
  const rec = await shoot(browser, shot, vp);
  records.push(rec);
  const q = rec.quiet ? quietVerdict(rec) : null;
  console.log(`${rec.error ? "!!" : rec.missed ? "~~" : "ok"} ${rec.id}@${rec.viewport} ${rec.file ?? rec.error}${rec.missed ? ` (missed: ${rec.missed.map((m) => m.step).join(", ")})` : ""}${q ? ` quiet ${q.clean ? "clean" : q.problems.join("; ")}` : ""}`);
  if (q && !q.clean) console.log(`::warning title=Quiet view::${rec.id}@${rec.viewport}: ${q.problems.join("; ")}`);
}
await browser.close();
writeFileSync(join(outDir, "key-shots.json"), JSON.stringify({ at: new Date().toISOString(), base, records: records.map((r) => (r.quiet ? { ...r, verdict: quietVerdict(r) } : r)) }, null, 1));
const md = keyShotsMarkdown(records);
writeFileSync(join(outDir, "key-shots.md"), md);
if (env.GITHUB_STEP_SUMMARY) writeFileSync(env.GITHUB_STEP_SUMMARY, md, { flag: "a" });
