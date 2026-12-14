// One paced read of Nasdaq's public earnings-surprise page for the 600 largest companies in the site's
// stock list (register 2026-12-02-earnings-beat). One request every 1.5 seconds; stops for good at the
// first refusal (403, 429 or a challenge page) and keeps what was read. Writes data/cache/earnings-surprise.json.
// Re-running resumes from the file unless it recorded a refusal.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { refuseAtStart } from "./refused-guard.mjs";
// dataaudit9 stage B: api.nasdaq.com is on the refused list (scope everywhere): stop before any request.
refuseAtStart(["api.nasdaq.com"], "fetch-earnings-surprise.mjs");

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const OUT = at("../data/cache/earnings-surprise.json");
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)", Accept: "application/json" };
const N = 600;

const { universe } = await import(at("../src/lib/universe-data.ts"));
const symbols = universe.markets.slice(0, N).map((m) => m.s);
const state = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { startedAt: new Date().toISOString(), refusal: null, rows: {} };
if (state.refusal) { console.log(`refused earlier (${state.refusal}); not reading again`); process.exit(0); }
const save = () => writeFileSync(OUT, JSON.stringify(state));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const s of symbols) {
  if (s in state.rows) continue;
  let res;
  try {
    res = await fetch(`https://api.nasdaq.com/api/company/${encodeURIComponent(s)}/earnings-surprise`, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  } catch (e) {
    state.rows[s] = { error: String(e?.message ?? e).slice(0, 80) };
    save(); await sleep(1500); continue;
  }
  if (res.status === 403 || res.status === 429) { state.refusal = `HTTP ${res.status} at ${s}`; save(); break; }
  const text = await res.text();
  let j = null;
  try { j = JSON.parse(text); } catch { /* not JSON */ }
  if (!j) {
    if (/<html/i.test(text)) { state.refusal = `challenge page at ${s}`; save(); break; }
    state.rows[s] = { error: `HTTP ${res.status}, not JSON` };
  } else {
    const rows = j?.data?.earningsSurpriseTable?.rows ?? null;
    state.rows[s] = rows ? { readAt: new Date().toISOString(), rows } : { error: "no table" };
  }
  save();
  await sleep(1500);
}
state.finishedAt = new Date().toISOString();
save();
const got = Object.values(state.rows).filter((r) => r.rows).length;
console.log(`read ${Object.keys(state.rows).length} of ${symbols.length}; ${got} with a table; refusal: ${state.refusal ?? "none"}`);
