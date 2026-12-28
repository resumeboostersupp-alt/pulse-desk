// audit29 data run (never merged): the stored closes each stock's own page shows, read as the page reads them, for every
// stock the older rule reads up and every rated stock from $5 with $20M a day. Inside the database window, four at a time.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createRequire } from "node:module";
const dir = process.argv[2];
const { SITE, PW } = process.env;
mkdirSync(dir, { recursive: true });
const left = () => 8.5 * 60_000 - (Date.now() % 1_800_000);
const gate = async (need = 0) => { if (left() < need) { const w = 1_800_000 - (Date.now() % 1_800_000) + 3_000; console.log(`wait ${Math.round(w / 1000)} s`); await new Promise((r) => setTimeout(r, w)); } };
const { chromium } = createRequire(`${PW}/`)("playwright");
const b = await chromium.launch();
const cx = await b.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
const rows = [];
const cut = (line) => { const out = []; let cur = "", q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c; } out.push(cur); return out; };
for (const [i, [lo, hi]] of [["", "2"], ["2", "6"], ["6", "12"], ["12", "30"], ["30", ""]].entries()) {
  await gate(60_000);
  const p = await cx.newPage();
  const ef = new URLSearchParams({ reading: "yes", sort: "signal", ...(lo ? { minPrice: lo } : {}), ...(hi ? { maxPrice: hi } : {}) }).toString();
  await p.goto(`${SITE}/?tab=screener&v=every&ef=${encodeURIComponent(ef)}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await p.waitForSelector("[data-every-csv]", { timeout: 60_000 });
  await p.waitForTimeout(3_000);
  const [d] = await Promise.all([p.waitForEvent("download", { timeout: 90_000 }), p.click("[data-every-csv]")]);
  const f = `${dir}/every-${i}.csv`;
  await d.saveAs(f);
  const ls = readFileSync(f, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#") && !l.startsWith('"#'));
  const head = cut(ls[0]);
  for (const l of ls.slice(1)) { const v = cut(l); rows.push(Object.fromEntries(head.map((h, k) => [h, v[k]]))); }
  await p.close();
}
const OLD = /The uptrend is weak|Trades under \$20M|More than 5% below|Under \$5 a share|Usual daily trading not known|Under a year of|other share class|laggard|trust cash|stricter/i;
const want = [...new Set(rows.filter((r) => /^LEANS UP|^BUY/.test(r.reading) || OLD.test(r.reason) || (Number(r.close) >= 5 && Number(r.dollars_a_day) >= 2e7)).map((r) => r.symbol))];
console.log("rows", rows.length, "stocks to read", want.length);
// One real page load gives the request the page makes; the others repeat it for their own symbol.
await gate(60_000);
const p = await cx.newPage();
const seen = p.waitForRequest((r) => r.method() === "POST" && /_serverFn/.test(r.url()) && (r.postData() ?? "").includes('"equity"') && (r.postData() ?? "").includes('"AAPL"'), { timeout: 60_000 });
await p.goto(`${SITE}/?tab=markets&s=AAPL&k=equity`, { waitUntil: "domcontentloaded", timeout: 60_000 });
const cands = [await seen];
p.on("request", (r) => { if (r.method() === "POST" && /_serverFn/.test(r.url()) && (r.postData() ?? "").includes('"equity"')) cands.push(r); });
await p.waitForTimeout(6_000);
let req = null;
for (const r of cands) { const t = await (await r.response())?.text().catch(() => ""); if (t?.includes('"barsSource"')) { req = r; break; } }
if (!req) throw new Error("the page's own request was not found");
const url = req.url(), body = req.postData();
const h = Object.fromEntries(Object.entries(req.headers()).filter(([k]) => /^(x-|accept$|content-type)/i.test(k)));
const got = {}; let bad = 0, stop = false;
for (let at = 0; at < want.length && !stop; at += 40) {
  await gate(25_000);
  const part = want.slice(at, at + 40);
  const res = await p.evaluate(async ({ url, body, h, part }) => {
    const out = [], q = [...part];
    await Promise.all(Array.from({ length: 4 }, async () => { for (let s; (s = q.shift()); ) { try { const r = await fetch(url, { method: "POST", headers: h, body: body.replaceAll('"AAPL"', JSON.stringify(s)) }); out.push([s, r.status, r.ok ? await r.text() : ""]); } catch { out.push([s, 0, ""]); } } }));
    return out;
  }, { url, body, h, part });
  for (const [s, st, t] of res) { if (t) got[s] = t; else { bad++; if ([401, 403, 418, 429, 451].includes(st)) stop = true; } }
}
await b.close();
console.log("read", Object.keys(got).length, "failed", bad, stop ? "stopped on a refusal" : "");
writeFileSync(`${dir}/bars.json.gz`, gzipSync(JSON.stringify(got)));
