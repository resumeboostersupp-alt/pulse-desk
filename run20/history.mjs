// sig20 data run (never merged): the figures back to 2009, read once from the site's own store inside the database window. Counts only in the log.
import { mkdirSync, writeFileSync } from "node:fs";
const dir = process.argv[2], { SITE, CRON_SECRET } = process.env;
mkdirSync(dir, { recursive: true });
const wait = async () => { const into = Date.now() % 1_800_000; if (into >= 8.5 * 60_000) { const w = 1_800_000 - into + 3_000; console.log(`wait ${Math.round(w / 1000)} s`); await new Promise((r) => setTimeout(r, w)); } };
const get = async (q) => { await wait(); return fetch(`${SITE}/api/jobs?${q}`, { headers: { authorization: `Bearer ${CRON_SECRET}` }, signal: AbortSignal.timeout(180_000) }); };
const dry = await get("filings=history-dry");
console.log("dry", dry.status);
writeFileSync(`${dir}/dry.json`, await dry.text());
let n = 0;
for (; n < 400; n++) { const r = await get(`filings=history&part=${n}`); if (!r.ok) { console.log("end", r.status); break; } writeFileSync(`${dir}/fh-${String(n).padStart(4, "0")}.gz`, Buffer.from(await r.arrayBuffer())); }
console.log("parts", n);
