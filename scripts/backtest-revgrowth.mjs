// "Will revenue growth continue?": the history tests, registered 2026-12-08 in research/register.json before this
// script existed (family revgrowth-2026-12-08):
//   2026-12-08-revgrowth-a-keeps-growing-history       next quarter above the same quarter a year earlier
//   2026-12-08-revgrowth-b-keeps-pace-history          keeps at least half its growth rate
//   2026-12-08-revgrowth-c-next-quarter-range-history  next quarter's growth with an 80% range
//   2026-12-08-revgrowth-d-year-ahead-history          four-quarter revenue higher a year on
// Writes src/lib/revgrowth-results.ts (the verdicts, the base-rate table and the fitted model the cards read).
//
// RUNNER ONLY. The history is the SEC's Financial Statement Data Sets on www.sec.gov. sec.gov is never contacted from
// a builder's machine (owner decision D1): the fetch stage refuses to start unless it is running on GitHub Actions or
// the deployed server, and unless the declared SEC contact is set (src/lib/outside/sec-contact.ts). One file at a
// time, a pause between files; a 403 or 429 stops the run at once and nothing is retried or routed elsewhere.
//
//   node --experimental-strip-types --max-old-space-size=6000 scripts/backtest-revgrowth.mjs fetch   (runner)
//   node --experimental-strip-types --max-old-space-size=6000 scripts/backtest-revgrowth.mjs score   (reads the files fetched)
//   node --experimental-strip-types scripts/backtest-revgrowth.mjs all
//   node --experimental-strip-types --max-old-space-size=6000 scripts/backtest-revgrowth.mjs score-rows <dir>
//
// SINCE 2026-12-09 the history is gathered on the DEPLOYED SERVER, where the SEC contact is set (the runner has none):
// src/lib/revgrowth-history.server.ts reads the same files through the same parser and scores once with the same
// scorePanel (research/revgrowth-design.md section 9). `score-rows` scores, here, the decision rows that step kept,
// for the case where the server cannot finish scoring inside its time limit. fetch/score/all stay for a machine that
// has the contact.
//
// Every rule is in the register entries, research/revgrowth-design.md and src/lib/revgrowth*.ts (imported, never
// copied). Choices the entries left to the script, fixed here before any file was read:
// - Files: 2012q1 to the newest quarter that has ended; a file the SEC has not published yet (404) is listed as
//   missing and the run goes on with what there is.
// - A filing's facts are folded in file by file, oldest first (a file holds one calendar quarter's filings).
// - "Stopped filing": a company whose newest 10-Q/10-K period is more than 485 days before the newest acceptance time.
// - Judged once: when the results file already says "scored", this script prints that and changes nothing.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { secHeaders } from "../src/lib/outside/sec-contact.ts";
import { gunzipSync } from "node:zlib";
import { fileNames, foldFile, mergeRows, newPanel, panelRows, rowsFromJson, scoreAndWrite } from "../src/lib/revgrowth-history.ts";
import { REVGROWTH_IDS } from "../src/lib/revgrowth-score.ts";

export { fileNames };

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const DIR = `${CACHE}fsds/`;
const OUT = process.env.REVGROWTH_OUT ?? at("../src/lib/revgrowth-results.ts");
const HOST = "https://www.sec.gov/files/dera/data/financial-statement-data-sets/";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const onRunner = () => process.env.GITHUB_ACTIONS === "true" || !!process.env.VERCEL;

function guard() {
  const reg = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries;
  mkdirSync(DIR, { recursive: true });
  for (const id of [REVGROWTH_IDS.a, REVGROWTH_IDS.b, REVGROWTH_IDS.c, REVGROWTH_IDS.d]) {
    const e = reg.find((x) => x.id === id);
    if (!e) throw new Error(`register entry ${id} is missing`);
    const hash = createHash("sha256").update(JSON.stringify(e)).digest("hex");
    const f = `${DIR}register-hash-${id}.json`;
    if (existsSync(f)) {
      const stored = JSON.parse(readFileSync(f, "utf8"));
      if (stored.hash !== hash) throw new Error(`register entry ${id} changed since the first run (${stored.at}); refusing to score`);
    } else writeFileSync(f, JSON.stringify({ hash, at: new Date().toISOString() }));
  }
}

async function fetchAll() {
  if (!onRunner()) throw new Error("fetch runs only on the GitHub Actions runner or the deployed server: sec.gov is never contacted from a builder's machine");
  const headers = secHeaders("application/zip");
  if (!headers) throw new Error("SEC_CONTACT is not set (or holds no email address): the SEC asks automated readers to declare a contact, so nothing is requested");
  mkdirSync(DIR, { recursive: true });
  const missing = [];
  for (const name of fileNames()) {
    const file = `${DIR}${name}.zip`;
    if (existsSync(file) && statSync(file).size > 1_000_000) continue;
    const res = await fetch(`${HOST}${name}.zip`, { headers, signal: AbortSignal.timeout(600_000) });
    if (res.status === 403 || res.status === 429) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`The SEC turned the request down (${res.status}) at ${name}; stopped. Nothing is retried.`);
    }
    if (res.status !== 200 || !res.body) {
      await res.body?.cancel().catch(() => undefined);
      log(`${name}: not published (${res.status})`);
      missing.push(name);
      await sleep(1000);
      continue;
    }
    await pipeline(Readable.fromWeb(res.body), createWriteStream(`${file}.part`));
    renameSync(`${file}.part`, file);
    log(`${name}: ${(statSync(file).size / 1e6).toFixed(0)} MB`);
    await sleep(1000);
  }
  writeFileSync(`${DIR}missing.json`, JSON.stringify(missing));
  return missing;
}

/** Lines of one member of a zip, through the system's unzip (no dependency to install). */
async function* linesOf(zip, member) {
  const child = spawn("unzip", ["-p", zip, member], { stdio: ["ignore", "pipe", "ignore"] });
  const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
  for await (const line of rl) yield line;
}

async function build() {
  const panel = newPanel();
  const missing = existsSync(`${DIR}missing.json`) ? JSON.parse(readFileSync(`${DIR}missing.json`, "utf8")) : [];
  for (const name of fileNames()) {
    const zip = `${DIR}${name}.zip`;
    if (!existsSync(zip)) {
      if (!missing.includes(name)) missing.push(name);
      continue;
    }
    // The fold itself is src/lib/revgrowth-history.ts foldFile (moved there unchanged, so the deployed server's step
    // and this script run the same statements).
    const f = await foldFile(panel, name, linesOf(zip, "sub.txt"), linesOf(zip, "num.txt"));
    log(`${name}: ${f.filings} filings, ${f.kept} facts kept, ${panel.companies.size} companies so far`);
  }
  const files = panel.files;
  if (!files.length) throw new Error("no data-set file is on disk; run the fetch stage on the runner first");
  const r = panelRows(panel);
  log(`${r.rows.length} decisions from ${r.companies} companies (${r.stopped} stopped filing); files ${files[0]}..${files[files.length - 1]}; missing ${missing.join(", ") || "none"}`);
  return { rows: r.rows, files, missing, companies: r.companies, stopped: r.stopped, panelEnd: panel.panelEnd };
}

/**
 * The decision rows the deployed server worked out and kept (src/lib/revgrowth-history.server.ts), downloaded from
 * the site into a directory: state.json (/api/jobs?revgrowth=status) and rows-<N>.json.gz (/api/jobs?revgrowth=rows).
 * Used only when the server could not finish the scoring inside its own time limit; no SEC host is contacted.
 */
function stored(dir) {
  const state = JSON.parse(readFileSync(`${dir}/state.json`, "utf8")).state;
  if (!state || state.stage !== "ready") throw new Error(`the server's history is not ready to score (stage ${state?.stage ?? "unknown"})`);
  const groups = [];
  for (let part = 0; part < state.parts; part++) groups.push(rowsFromJson(gunzipSync(readFileSync(`${dir}/rows-${part}.json.gz`)).toString("utf8")));
  const m = mergeRows(groups);
  const files = state.files.filter((f) => state.done[f]);
  log(`${m.rows.length} decisions from ${m.companies} companies (${m.stopped} stopped filing), worked out on the deployed server; files ${files[0]}..${files[files.length - 1]}; missing ${state.missing.join(", ") || "none"}`);
  return { rows: m.rows, files, missing: state.missing, companies: m.companies, stopped: m.stopped };
}

async function score(fromDir) {
  guard();
  if (existsSync(OUT) && /status: "scored"|"status": "scored"/.test(readFileSync(OUT, "utf8"))) {
    log("already judged (src/lib/revgrowth-results.ts says scored); judged once, not recomputed");
    return;
  }
  const b = fromDir ? stored(fromDir) : await build();
  const scoredAt = new Date().toISOString();
  const { text, lines, scored: s } = scoreAndWrite(b, scoredAt, fromDir ? "on the deployed server (scored on the runner)" : "on the runner");
  writeFileSync(OUT, text);
  for (const k of ["a", "b", "c", "d"]) log(lines[k].headline);
  log(`attrition: ${s.attrition.rows} rows (${((s.attrition.share ?? 0) * 100).toFixed(1)}%; small filers ${((s.attrition.smallShare ?? 0) * 100).toFixed(1)}%); with attrition as did-not-grow: ${s.attrition.aAsFailure?.verdict ?? "–"}`);
  log(`wrote ${OUT}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const stage = process.argv[2] ?? "all";
  try {
    if (stage === "fetch" || stage === "all") await fetchAll();
    if (stage === "score" || stage === "all") await score();
    if (stage === "score-rows") await score(process.argv[3] ?? "revgrowth-rows");
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
