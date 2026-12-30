// rise1: reads the stored 15-year price history through the site's own job route, a part at a time, and keeps the
// answers as they come (gzip). Resumable: a part already on disk is not asked again. EVERY call waits for the database
// window (minutes 0 to 8 of each half hour); one call at a time. No market-data host is asked. A refusal (401, 403,
// 418, 429, 451) stops the run and is never tried another way. The rows are the provider's: keep the folder outside the
// repository and never upload it.
//
//   SITE=... CRON_SECRET=... node scripts/rise1-fetch.mjs closes <dir>     the live export (closes and volume, body version 4)
//   SITE=... CRON_SECRET=... node scripts/rise1-fetch.mjs bars <dir>       the checked reader's bars (open, high, low, close, volume)
//   SITE=... CRON_SECRET=... node scripts/rise1-fetch.mjs papers <dir>       rise7: the stored papers no study has used, by day
//   SITE=... CRON_SECRET=... node scripts/rise1-fetch.mjs days <dir> [late]   earn3: the events by day without a price, on the right clock (or as read before)
//   SITE=... CRON_SECRET=... node scripts/rise1-fetch.mjs one <file> <query>   one answer of a read-only route
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { waitMs } from "./buys2-fetch.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function reader({ site, secret, fetchFn = fetch, now = Date.now, wait = sleep, log = console.log }) {
  if (!site || !secret) throw new Error("SITE and CRON_SECRET are needed");
  const seen = { calls: 0, bytes: 0, ms: 0 };
  const get = async (q) => {
    for (let n = 1; n <= 3; n++) {
      const w = waitMs(now());
      if (w > 0) { log(`outside the window at ${new Date(now()).toISOString()}: waiting ${Math.round(w / 1000)} s`); await wait(w); }
      const t0 = now();
      const res = await fetchFn(`${site}/api/jobs?${q}`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(180_000) }).catch((e) => ({ ok: false, status: String(e?.name ?? e) }));
      seen.calls++;
      if (res.ok) {
        const b = Buffer.from(await res.arrayBuffer());
        seen.bytes += b.length; seen.ms += now() - t0;
        return b;
      }
      log(`${q}: ${res.status} (try ${n})`);
      if ([400, 401, 403, 404, 418, 429, 451].includes(res.status)) break;
      await wait(5_000 * n);
    }
    throw new Error(`${q} failed: the run stops`);
  };
  return { get, seen };
}

/** A file is there whole or not at all. */
const keep = (path, buf) => { writeFileSync(`${path}.part`, buf); renameSync(`${path}.part`, path); };
const open = (buf) => JSON.parse(gunzipSync(buf).toString("utf8"));


async function closes(dir, r) {
  mkdirSync(dir, { recursive: true });
  const st = JSON.parse((await r.get("catalysts5=status")).toString("utf8"));
  keep(`${dir}/status.json`, JSON.stringify(st));
  console.log(`${st.symbols} series in ${st.parts} parts, ${st.barDays} days (${JSON.stringify(st.bySource)})`);
  for (const p of st.plan) {
    const path = `${dir}/c5-${String(p.part).padStart(4, "0")}.json.gz`;
    if (existsSync(path)) {
      // The list grows while the history lands, so a part's edges can move: a kept part counts only when it is this one.
      const k = open(readFileSync(path)).symbols;
      if (k.length && k[0].s === p.from && k.at(-1).s === p.to) continue;
    }
    keep(path, await r.get(`catalysts5=part&part=${p.part}`));
    await sleep(300);
  }
}

async function days(dir, r, late, ask = "catalysts5=days", name = "days") {
  mkdirSync(dir, { recursive: true });
  for (let part = 0, parts = 1; part < parts; part++) {
    const path = `${dir}/${name}-${String(part).padStart(4, "0")}.json.gz`;
    if (!existsSync(path)) { keep(path, await r.get(`${ask}&part=${part}${late ? "&late=1" : ""}`)); await sleep(300); }
    const j = open(readFileSync(path));
    if (j.clock !== (late ? "late" : "right")) throw new Error(`${path} is on the ${j.clock} clock`);
    parts = j.parts;
  }
}

async function bars(dir, r) {
  mkdirSync(dir, { recursive: true });
  const kept = readdirSync(dir).filter((f) => /^bars-\d+\.json\.gz$/.test(f)).sort();
  let after = "", n = kept.length;
  if (kept.length) { const last = open(readFileSync(`${dir}/${kept.at(-1)}`)); if (last.next == null) { console.log("already whole"); return; } after = last.next; }
  for (;;) {
    const buf = await r.get(`rise=bars&after=${encodeURIComponent(after)}`);
    const j = open(buf);
    keep(`${dir}/bars-${String(n++).padStart(4, "0")}.json.gz`, buf);
    if (j.next == null) break;
    after = j.next;
    await sleep(300);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, to, q] = process.argv.slice(2);
  const r = reader({ site: process.env.SITE, secret: process.env.CRON_SECRET });
  if (mode === "closes") await closes(to, r);
  else if (mode === "bars") await bars(to, r);
  else if (mode === "days") await days(to, r, q === "late");
  else if (mode === "papers") await days(to, r, false, "rise=papers", "papers");
  else if (mode === "one") keep(to, await r.get(q));
  else { console.error("usage: rise1-fetch.mjs closes|bars|days|papers <dir> | one <file> <query>"); process.exit(2); }
  console.log(`${new Date().toISOString()} done: ${r.seen.calls} calls, ${(r.seen.bytes / 1e6).toFixed(1)} MB moved, ${(r.seen.ms / 1000).toFixed(0)} s of answers`);
}
