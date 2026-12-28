// audit29 data run (never merged): the filed quarters behind a shadow list, as the stock page reads them. Counts only here.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const dir = process.argv[2];
const { SITE, PW, CRON_SECRET } = process.env;
mkdirSync(dir, { recursive: true });
const left = () => 9 * 60_000 - (Date.now() % 1_800_000);
const gate = async (need = 0) => { if (left() < need) { const w = 1_800_000 - (Date.now() % 1_800_000) + 5_000; console.log(`wait ${Math.round(w / 1000)} s`); await new Promise((r) => setTimeout(r, w)); } };
const { chromium } = createRequire(`${PW}/`)("playwright");
const b = await chromium.launch();
await gate(400_000);
const r0 = await fetch(`${SITE}/api/jobs?mode=buys7-dry`, { headers: { authorization: `Bearer ${CRON_SECRET}` } });
const dry = await r0.json();
if (!dry.names?.length) throw new Error(`dry route ${r0.status}`);
writeFileSync(`${dir}/dry.json`, JSON.stringify(dry));
console.log("names", dry.names.length, "read", dry.counts?.ok);
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const got = [];
p.on("response", async (r) => { if (r.request().method() !== "POST" || !/_serverFn/.test(r.url())) return; const t = await r.text().catch(() => ""); got.push({ q: r.request(), t }); });
await p.goto(`${SITE}/?tab=markets&s=AAPL&k=equity`, { waitUntil: "domcontentloaded", timeout: 60_000 });
const find = (keys) => got.find((g) => (g.q.postData() ?? "").includes('"AAPL"') && keys.every((k) => g.t.includes(`"${k}"`)));
const CARD = ["quartersOnFile", "closeSource"], VIEW = ["valuation", "derived", "ttm"];
for (let i = 0; i < 40 && !(find(CARD) && find(VIEW)); i++) {
  await p.evaluate(() => { for (const d of document.querySelectorAll("details:not([open])")) d.open = true; });
  await p.mouse.wheel(0, 900);
  await p.waitForTimeout(700);
}
for (const [label, keys] of [["card", CARD], ["view", VIEW]]) {
  const g = find(keys);
  if (!g) { console.log(label, "request not found"); continue; }
  const h = Object.fromEntries(Object.entries(g.q.headers()).filter(([k]) => /^(x-|accept$|content-type)/i.test(k)));
  const out = {};
  for (const s of dry.names) {
    const [st, t] = await p.evaluate(async ({ url, body, h, s }) => { const r = await fetch(url, { method: "POST", headers: h, body: body.replaceAll('"AAPL"', JSON.stringify(s)) }); return [r.status, await r.text()]; }, { url: g.q.url(), body: g.q.postData(), h, s });
    out[s] = t;
    if (st !== 200) console.log(label, "status", st);
  }
  writeFileSync(`${dir}/${label}.json`, JSON.stringify(out));
  console.log(label, "read", Object.keys(out).length);
}
await b.close();
