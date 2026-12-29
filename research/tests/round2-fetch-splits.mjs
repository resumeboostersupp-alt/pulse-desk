// tests round 2: the learn export's parts (dated splits per stock), read once inside the database window, for round2-traded-band.mjs.
//   SITE=... CRON_SECRET=... node research/tests/round2-fetch-splits.mjs <dir>
import { mkdirSync, writeFileSync } from "node:fs";
const dir = process.argv[2], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(dir, { recursive: true });
const get = async (q) => {
  for (let n = 1; n <= 4; n++) {
    for (;;) { const s = Math.floor(Date.now() / 1000) % 1800; if (s >= 20 && s < 510) break; await sleep(5000); }
    const res = await fetch(`${process.env.SITE}/api/jobs?${q}`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(180_000) }).catch(() => null);
    if (res?.ok) return res;
    if (res && [401, 403, 418, 429, 451].includes(res.status)) throw new Error(`refused (${res.status}): stopped, not asked again`);
    await sleep(5000 * n);
  }
  throw new Error(`${q} did not answer: the run stops with no result`);
};
const status = await (await get("catalysts5=status")).json();
for (let p = 0; p < status.parts; p++) writeFileSync(`${dir}/c5-${String(p).padStart(4, "0")}.json.gz`, Buffer.from(await (await get(`catalysts5=part&part=${p}`)).arrayBuffer()));
console.log(`${status.parts} parts, ${status.symbols} symbols, ${new Date().toISOString()}`);
