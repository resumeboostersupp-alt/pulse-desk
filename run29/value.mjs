// audit29 data run (never merged): every row of the Undervalued list, as its page reads it (store only). Counts only here.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const dir = process.argv[2]; const { SITE, PW, TAB } = process.env;
mkdirSync(dir, { recursive: true });
const left = () => 9 * 60_000 - (Date.now() % 1_800_000);
if (left() < 400_000) { const w = 1_800_000 - (Date.now() % 1_800_000) + 5_000; console.log(`wait ${Math.round(w / 1000)} s`); await new Promise((r) => setTimeout(r, w)); }
const { chromium } = createRequire(`${PW}/`)("playwright");
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
let hit = null;
p.on("response", async (r) => { if (hit || r.request().method() !== "POST" || !/_serverFn/.test(r.url())) return; const body = r.request().postData() ?? ""; if (!body.includes('"offset"')) return; const t = await r.text().catch(() => ""); if (t.includes('"evSales"') && t.includes('"marketValue"')) hit = r.request(); });
await p.goto(`${SITE}/?tab=${TAB}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
for (let i = 0; i < 40 && !hit; i++) { await p.mouse.wheel(0, 600); await p.waitForTimeout(700); }
if (!hit) throw new Error("the list's own request was not seen");
const h = Object.fromEntries(Object.entries(hit.headers()).filter(([k]) => /^(x-|accept$|content-type)/i.test(k)));
const set = (n, o) => { if (n && typeof n === "object") { if (Array.isArray(n.p?.k)) n.p.k.forEach((k, i) => { if (k in o) n.p.v[i] = { t: 0, s: o[k] }; }); Object.values(n).forEach((x) => set(x, o)); } return n; };
const pages = [];
for (let off = 0; off < 6000; off += 200) {
  if (left() < 20_000) { console.log("window closing at", off); break; }
  const body = JSON.stringify(set(JSON.parse(hit.postData()), { offset: off, limit: 200 }));
  const [st, t] = await p.evaluate(async ({ url, h, body }) => { const r = await fetch(url, { method: "POST", headers: h, body }); return [r.status, await r.text()]; }, { url: hit.url(), h, body });
  if (st !== 200) { console.log("status", st); break; }
  pages.push(t);
  if (!t.includes('"marketValue"')) break;
}
await b.close();
console.log("pages", pages.length);
writeFileSync(`${dir}/value.json`, JSON.stringify(pages));
