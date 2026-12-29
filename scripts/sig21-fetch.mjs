// sig21: reads from the site's stored prices only the parts that hold the funds of the study, each once, inside the
// database window (minutes 0 to 8 of each half hour). Site route only (/api/jobs?catalysts5=status|part, store reads);
// no market-data host is asked. A refusal stops the run. Only the study's own funds are kept, on the runner.
//
//   SITE=... CRON_SECRET=... node --experimental-strip-types scripts/sig21-fetch.mjs <out-file.json>
import { gunzipSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { waitMs } from "./buys2-fetch.mjs";
import { ALL_FUNDS } from "../src/lib/sig21/funds.ts";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const site = process.env.SITE, secret = process.env.CRON_SECRET;
if (!site || !secret) throw new Error("SITE and CRON_SECRET are needed");

async function get(q) {
  for (let n = 1; n <= 3; n++) {
    const w = waitMs(Date.now());
    if (w > 0) { console.log(`outside the window at ${new Date().toISOString()}: waiting ${Math.round(w / 1000)} s`); await sleep(w); }
    const res = await fetch(`${site}/api/jobs?${q}`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(180_000) }).catch((e) => ({ ok: false, status: String(e?.name ?? e) }));
    if (res.ok) return res;
    console.log(`${q}: ${res.status} (try ${n})`);
    if ([401, 403, 418, 429, 451].includes(res.status)) break;
    await sleep(5_000 * n);
  }
  throw new Error(`${q} failed: the run stops with no result`);
}

const status = await (await get("catalysts5=status")).json();
const want = new Set(ALL_FUNDS), out = {}, versions = new Set();
const parts = status.plan.filter((p) => ALL_FUNDS.some((s) => s.localeCompare(p.from) >= 0 && s.localeCompare(p.to) <= 0));
console.log(`${status.symbols} symbols in ${status.parts} parts; ${parts.length} parts may hold the study's ${want.size} funds`);
for (const p of parts) {
  const b = JSON.parse(gunzipSync(Buffer.from(await (await get(`catalysts5=part&part=${p.part}`)).arrayBuffer())).toString("utf8"));
  versions.add(b.v ?? null);
  for (const x of b.symbols) if (!x.foreign && want.has(x.s)) out[x.s] = { src: x.src, d: x.d, c: x.c, v: x.v ?? null, sf: x.sf ?? null };
}
writeFileSync(process.argv[2], JSON.stringify({ readAt: new Date().toISOString(), versions: [...versions], funds: out }));
console.log(`${Object.keys(out).length} of ${want.size} funds found; export version ${[...versions].join(", ")}`);
