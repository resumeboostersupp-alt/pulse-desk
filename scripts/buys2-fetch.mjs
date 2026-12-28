// buys2 (2026-12-27): the store reads its run needs, once each: the learn export (catalysts5=status, part), the filings
// export (filings=status, export, history) and the as-filed revenue rows (revgrowth=rows). Site routes only, store reads only; no
// market-data or SEC host is asked. EVERY call waits for the database window (minutes :00 to :08 and :30 to :38 UTC).
// A refusal (401, 403, 418, 429, 451) stops the run; it is never retried another way.
//
//   SITE=... CRON_SECRET=... node scripts/buys2-fetch.mjs <dir>
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Milliseconds until a store read may start: 0 inside minutes 0-8 of each half hour. */
export function waitMs(nowMs) {
  const into = nowMs % 1_800_000;
  return into < 9 * 60_000 ? 0 : 1_800_000 - into + 1_000;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main(dir) {
  const site = process.env.SITE, secret = process.env.CRON_SECRET;
  if (!site || !secret) throw new Error("SITE and CRON_SECRET are needed");
  mkdirSync(dir, { recursive: true });
  const get = async (q, endOn404 = false) => {
    for (let n = 1; n <= 3; n++) {
      const w = waitMs(Date.now());
      if (w > 0) { console.log(`outside the window at ${new Date().toISOString()}: waiting ${Math.round(w / 1000)} s`); await sleep(w); }
      const res = await fetch(`${site}/api/jobs?${q}`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(180_000) }).catch((e) => ({ ok: false, status: String(e?.name ?? e) }));
      if (res.ok) return res;
      if ((res.status === 404 || (res.status === 400 && q.startsWith("filings=history"))) && endOn404) return null;
      console.log(`${q}: ${res.status} (try ${n})`);
      if ([401, 403, 418, 429, 451].includes(res.status)) break;
      await sleep(5_000 * n);
    }
    throw new Error(`${q} failed: the run stops with no result`);
  };
  const save = async (name, res) => { const b = Buffer.from(await res.arrayBuffer()); writeFileSync(`${dir}/${name}`, b); return b.length; };
  await save("fl-status.json", await get("filings=status"));
  const status = await (await get("catalysts5=status")).json();
  writeFileSync(`${dir}/c5-status.json`, JSON.stringify(status));
  let bytes = 0;
  for (let p = 0; p < status.parts; p++) bytes += await save(`c5-${String(p).padStart(4, "0")}.json.gz`, await get(`catalysts5=part&part=${p}`));
  console.log(`${new Date().toISOString()} learn export: ${status.symbols} symbols, ${status.parts} parts, ${(bytes / 1e6).toFixed(1)} MB`);
  let fl = 0;
  for (; ; fl++) { const r = await get(`filings=export&part=${fl}`, true); if (!r) break; await save(`fl-${String(fl).padStart(4, "0")}.jsonl.gz`, r); }
  console.log(`${new Date().toISOString()} filings export: ${fl} parts`);
  // figures back to 2009 (register 2026-12-27-buys2-history-source-addendum); none before that code is live and filled
  await save("fh-dry.json", await get("filings=history-dry"));
  let fh = 0;
  for (; ; fh++) { const r = await get(`filings=history&part=${fh}`, true); if (!r) break; await save(`fh-${String(fh).padStart(4, "0")}.jsonl.gz`, r); }
  console.log(`${new Date().toISOString()} figures back to 2009: ${fh} parts`);
  let rg = 0;
  for (; ; rg++) { const r = await get(`revgrowth=rows&part=${rg}`, true); if (!r) break; await save(`rg-${String(rg).padStart(2, "0")}.json.gz`, r); }
  console.log(`${new Date().toISOString()} revenue rows: ${rg} groups`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv[2] ?? "buys2-parts");
