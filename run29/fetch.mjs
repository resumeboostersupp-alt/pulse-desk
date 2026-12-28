// audit29 data run (never merged): the stored rows the independent recount needs. Read-only site routes, inside the database window.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const [dir] = process.argv.slice(2);
const { SITE, CRON_SECRET, PW } = process.env;
mkdirSync(dir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gate = async () => { const into = Date.now() % 1_800_000; if (into > 8.5 * 60_000) { const w = 1_800_000 - into + 2_000; console.log(`wait ${Math.round(w / 1000)} s`); await sleep(w); } };
const get = async (q) => {
  for (let n = 1; n <= 3; n++) {
    await gate();
    const r = await fetch(`${SITE}/api/jobs?${q}`, { headers: { Authorization: `Bearer ${CRON_SECRET}` }, signal: AbortSignal.timeout(180_000) }).catch((e) => ({ ok: false, status: String(e?.name) }));
    if (r.ok) return r;
    console.log(`${q.slice(0, 60)}: ${r.status}`);
    if ([401, 403, 418, 429, 451].includes(r.status)) break;
    await sleep(4_000 * n);
  }
  throw new Error("a read failed");
};
// 1. the page's own download, through a browser, as a visitor presses it
const { chromium } = createRequire(`${PW}/`)("playwright");
await gate();
const b = await chromium.launch();
const cx = await b.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
const cuts = [["", "2"], ["2", "6"], ["6", "12"], ["12", "30"], ["30", ""]];
for (const [i, [lo, hi]] of cuts.entries()) {
  await gate();
  const p = await cx.newPage();
  const ef = new URLSearchParams({ reading: "yes", sort: "signal", ...(lo ? { minPrice: lo } : {}), ...(hi ? { maxPrice: hi } : {}) }).toString();
  await p.goto(`${SITE}/?tab=screener&v=every&ef=${encodeURIComponent(ef)}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await p.waitForSelector("[data-every-csv]", { timeout: 60_000 });
  await p.waitForTimeout(4_000);
  if (!i) { const t = await p.locator("[data-strict-note]").first().textContent({ timeout: 20_000 }).catch(() => null); console.log("page note:", t); }
  const [d] = await Promise.all([p.waitForEvent("download", { timeout: 90_000 }), p.click("[data-every-csv]")]);
  await d.saveAs(`${dir}/every-${i}.csv`);
  console.log("csv", lo, hi, await d.suggestedFilename());
  await p.close();
}
await b.close();
// 2. the forward records of the session, from the export route's estimates pages
const page = async (after, limit) => (await get(`backup=page&table=estimates&limit=${limit}&after=${encodeURIComponent(JSON.stringify([String(after)]))}`)).json();
let lo = 0, hi = 2_000_000;
const from = Date.parse("2026-12-24T20:30:00Z"), to = Date.parse("2026-12-25T18:00:00Z");
while (hi - lo > 200) {
  const mid = Math.floor((lo + hi) / 2), r = await page(mid, 1);
  const row = r.lines[0] ? JSON.parse(r.lines[0]) : null;
  if (!row || Date.parse(row.made_at) >= from) hi = mid; else lo = mid;
}
console.log("estimates from id", lo);
const kept = [];
for (let at = lo, n = 0; n < 60; n++) {
  const r = await page(at, 800);
  let last = null;
  for (const l of r.lines) { const x = JSON.parse(l); last = x; if (x.slot === "2026-12-24" && ["stocks", "wide", "day"].includes(x.subject)) kept.push(x); }
  if (!last || Date.parse(last.made_at) > to) break;
  at = last.id;
}
console.log("records", kept.map((x) => `${x.kind} ${(x.detail.rows ?? x.detail.top ?? []).length}`).join(", "));
writeFileSync(`${dir}/records.json`, JSON.stringify(kept));
// 3. the price histories
const st = await (await get("catalysts5=status")).json();
for (let p = 0; p < st.parts; p++) writeFileSync(`${dir}/c5-${String(p).padStart(4, "0")}.json.gz`, Buffer.from(await (await get(`catalysts5=part&part=${p}`)).arrayBuffer()));
console.log(`history: ${st.symbols} symbols, ${st.parts} parts`);
