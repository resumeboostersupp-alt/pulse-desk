// Scores the catalysts5 explosion study (research/register.json 2026-12-14-catalysts5-explosion-precursors-history,
// 2026-12-14-catalysts5-setup-lift-history and their two addenda). Meant for GitHub Actions
// (.github/workflows/catalysts5-study.yml), NEVER the builders' Mac:
//
//   SITE=<deployed site> CRON_SECRET=... node --experimental-strip-types scripts/catalysts5-study.mjs fetch <dir>
//   node --max-old-space-size=12000 --experimental-strip-types scripts/catalysts5-study.mjs score <dir>
//
// fetch pages /api/jobs?catalysts5=status|part (the deployed stores; no outside host). score reads the parts, adds the
// shipped House trades history (purchases by disclosure day), runs src/lib/catalysts5/study.ts (imported, not copied)
// and writes src/lib/catalysts5/study-results.ts with the register hash, the parts' content hash and the commit.
// The parts are raw store rows: never upload them anywhere (Marketstack and Tiingo licences; public repository).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ADDENDUM_ID, PRECURSORS_ID, SETUP_ID, runStudy } from "../src/lib/catalysts5/study.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const [mode, dirArg] = process.argv.slice(2);
const DIR = (dirArg ?? "catalysts5-parts").replace(/\/?$/, "/");
const OUT = process.env.CATALYSTS5_OUT ?? at("../src/lib/catalysts5/study-results.ts");
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const dayOf = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const ONSET_ADDENDUM_ID = "2026-12-14-catalysts5-onset-day-addendum";
const DATA_ADDENDUM_ID = "2026-12-14-catalysts5-data-addendum";

async function fetchParts() {
  const site = process.env.SITE;
  const secret = process.env.CRON_SECRET;
  if (!site || !secret) throw new Error("SITE and CRON_SECRET are needed");
  mkdirSync(DIR, { recursive: true });
  const get = async (q) => {
    for (let tryNo = 1; tryNo <= 3; tryNo++) {
      const res = await fetch(`${site}/api/jobs?${q}`, { headers: { Authorization: `Bearer ${secret}` } });
      if (res.ok) return res;
      log(`${q}: ${res.status} (try ${tryNo})`);
      if (res.status === 401 || res.status === 404) break;
      await new Promise((r) => setTimeout(r, 5000 * tryNo));
    }
    throw new Error(`${q} failed`);
  };
  const status = await (await get("catalysts5=status")).json();
  writeFileSync(`${DIR}status.json`, JSON.stringify(status, null, 1));
  log(`${status.symbols} symbols in ${status.parts} parts (${JSON.stringify(status.bySource)}); stores ${JSON.stringify(status.stores)}`);
  for (let p = 0; p < status.parts; p++) {
    const buf = Buffer.from(await (await get(`catalysts5=part&part=${p}`)).arrayBuffer());
    writeFileSync(`${DIR}part-${String(p).padStart(4, "0")}.json.gz`, buf);
    log(`part ${p + 1}/${status.parts}: ${(buf.length / 1e6).toFixed(2)} MB`);
  }
}

async function score() {
  const files = readdirSync(DIR).filter((f) => /^part-\d+\.json\.gz$/.test(f)).sort();
  if (!files.length) throw new Error(`no parts in ${DIR}`);
  const hash = createHash("sha256");
  const symbols = [];
  let fomc = [];
  for (const f of files) {
    const buf = readFileSync(DIR + f);
    hash.update(buf);
    const j = JSON.parse(gunzipSync(buf).toString("utf8"));
    fomc = j.fomc ?? fomc;
    for (const x of j.symbols) {
      const order = x.d.map((_, i) => i).sort((a, b) => x.d[a] - x.d[b]);
      symbols.push({
        s: x.s, src: x.src, ind: x.ind ?? null,
        d: order.map((i) => dayOf(x.d[i])), c: order.map((i) => x.c[i]), v: x.v ? order.map((i) => x.v[i]) : null, sf: x.sf ? order.map((i) => x.sf[i]) : null,
        ev: (x.ev ?? []).map(([d, t]) => [dayOf(d), t]), f4: (x.f4 ?? []).map(dayOf), si: (x.si ?? []).map(([d, v]) => [dayOf(d), v]),
      });
    }
  }
  // House purchases by disclosure day (shipped history, 2022 on)
  const { congressHistory } = await import("../src/lib/congress-history-data.ts");
  const { historyRecords } = await import("../src/lib/congress-history.ts");
  const bySym = new Map(symbols.map((x) => [x.s, x]));
  let congress = 0;
  for (const r of historyRecords(congressHistory)) {
    if (r.tx !== "buy" || r.asset_type !== "stock" || !r.ticker) continue;
    const x = bySym.get(r.ticker.toUpperCase());
    if (!x) continue;
    x.ev.push([r.filing_date, "congress-buy"]);
    congress++;
  }
  const spySym = bySym.get("SPY");
  const spy = spySym ? { d: spySym.d, c: spySym.c } : null;
  log(`${symbols.length} series, ${congress} House purchases matched, SPY ${spy ? spy.d.length : "missing"}`);
  const register = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  const entries = [PRECURSORS_ID, SETUP_ID, ADDENDUM_ID, ONSET_ADDENDUM_ID, DATA_ADDENDUM_ID].map((id) => register.find((e) => e.id === id));
  if (entries.some((e) => !e)) throw new Error("a register entry is missing; refusing to score");
  const registerHash = createHash("sha256").update(JSON.stringify(entries)).digest("hex");
  const results = runStudy({ symbols: symbols.filter((x) => x.s !== "SPY"), spy, fomc: fomc.map(dayOf) }, (m) => log(m));
  let commit = null;
  try {
    commit = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  } catch {
    commit = null;
  }
  const out = { ...results, ranAt: new Date().toISOString(), commit, registerHash, dataHash: hash.digest("hex"), parts: files.length, congressMatched: congress };
  writeFileSync(OUT, `// Generated by scripts/catalysts5-study.mjs in GitHub Actions (catalysts5-study.yml). Do not edit by hand.\nimport type { StoredStudy } from "./study-view.ts";\n\nexport const catalysts5Study: StoredStudy = ${JSON.stringify(out, null, 1)};\n`);
  for (const t of results.types) log(`${t.type}: n ${t.n}, hits ${t.hits}, lift ${t.lift?.toFixed(2) ?? "-"} -> ${t.verdict}`);
  for (const t of results.setup) log(`${t.reading}/${t.population}: with ${t.nWith}, ratio ${t.ratio?.toFixed(2) ?? "-"} -> ${t.verdict}`);
  log(`wrote ${OUT}`);
}

if (mode === "fetch") await fetchParts();
else if (mode === "score") await score();
else {
  console.error("usage: catalysts5-study.mjs fetch|score <dir>");
  process.exit(2);
}
