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
import { addFact, addFiling, commit, decisionsOf, headerOf, newCompany, parseNum, parseSub } from "../src/lib/revgrowth-fsds.ts";
import { REVGROWTH_IDS, entryLine, scorePanel } from "../src/lib/revgrowth-score.ts";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = process.env.PULSE_CACHE ?? at("../data/cache/");
const DIR = `${CACHE}fsds/`;
const OUT = process.env.REVGROWTH_OUT ?? at("../src/lib/revgrowth-results.ts");
const HOST = "https://www.sec.gov/files/dera/data/financial-statement-data-sets/";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const onRunner = () => process.env.GITHUB_ACTIONS === "true" || !!process.env.VERCEL;

/** 2012q1 .. the newest calendar quarter that has ended. */
export function fileNames(today = new Date()) {
  const out = [];
  const y1 = today.getUTCFullYear();
  const q1 = Math.floor(today.getUTCMonth() / 3); // quarters fully ended this year
  for (let y = 2012; y <= y1; y++) for (let q = 1; q <= 4; q++) if (y < y1 || q <= q1) out.push(`${y}q${q}`);
  return out;
}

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
  const companies = new Map();
  const files = [];
  const missing = existsSync(`${DIR}missing.json`) ? JSON.parse(readFileSync(`${DIR}missing.json`, "utf8")) : [];
  let panelEnd = "";
  for (const name of fileNames()) {
    const zip = `${DIR}${name}.zip`;
    if (!existsSync(zip)) {
      if (!missing.includes(name)) missing.push(name);
      continue;
    }
    const byAdsh = new Map();
    let header = null;
    for await (const line of linesOf(zip, "sub.txt")) {
      if (!header) { header = headerOf(line); continue; }
      const f = parseSub(header, line);
      if (!f) continue;
      const c = companies.get(f.cik) ?? companies.set(f.cik, newCompany(f.cik, f.name)).get(f.cik);
      c.name = f.name;
      addFiling(c, f);
      byAdsh.set(f.adsh, c);
      if (f.accepted > panelEnd) panelEnd = f.accepted;
    }
    if (!header || !header.has("adsh") || !header.has("accepted") || !header.has("form") || !header.has("period")) throw new Error(`${name}: sub.txt does not have the expected columns (adsh, form, period, accepted)`);
    let nh = null;
    let kept = 0;
    for await (const line of linesOf(zip, "num.txt")) {
      if (!nh) { nh = headerOf(line); continue; }
      const f = parseNum(nh, line, (a) => byAdsh.has(a));
      if (!f) continue;
      addFact(byAdsh.get(f.adsh), f);
      kept++;
    }
    if (!nh || !["adsh", "tag", "version", "ddate", "qtrs", "uom", "value"].every((k) => nh.has(k))) throw new Error(`${name}: num.txt does not have the expected columns`);
    for (const c of new Set(byAdsh.values())) commit(c);
    files.push(name);
    log(`${name}: ${byAdsh.size} filings, ${kept} facts kept, ${companies.size} companies so far`);
  }
  if (!files.length) throw new Error("no data-set file is on disk; run the fetch stage on the runner first");
  const rows = [];
  let stopped = 0;
  let withRows = 0;
  const endMs = Date.parse(panelEnd);
  for (const c of companies.values()) {
    const r = decisionsOf(c, panelEnd);
    if (!r.length) continue;
    withRows++;
    let newest = "";
    for (const f of c.filings.values()) if ((f.form === "10-Q" || f.form === "10-K") && f.period > newest) newest = f.period;
    if (newest && endMs - Date.parse(`${newest}T00:00:00Z`) > 485 * 86_400_000) stopped++;
    for (const x of r) rows.push(x);
  }
  log(`${rows.length} decisions from ${withRows} companies (${stopped} stopped filing); files ${files[0]}..${files[files.length - 1]}; missing ${missing.join(", ") || "none"}`);
  return { rows, files, missing, companies: withRows, stopped, panelEnd };
}

const round = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : v);
const tidy = (o) => JSON.parse(JSON.stringify(o, (_k, v) => (typeof v === "number" ? (Number.isFinite(v) ? round(v) : null) : v)));

async function score() {
  guard();
  if (existsSync(OUT) && /status: "scored"|"status": "scored"/.test(readFileSync(OUT, "utf8"))) {
    log("already judged (src/lib/revgrowth-results.ts says scored); judged once, not recomputed");
    return;
  }
  const b = await build();
  const scoredAt = new Date().toISOString();
  const s = scorePanel(b.rows, scoredAt);
  const lines = { a: entryLine("a", s), b: entryLine("b", s), c: entryLine("c", s), d: entryLine("d", s) };
  const results = {
    family: "revgrowth-2026-12-08",
    status: "scored",
    scoredAt,
    headline: `Scored on ${s.counts.ok.toLocaleString("en-US")} company-quarters from ${b.companies.toLocaleString("en-US")} SEC filers (${b.stopped.toLocaleString("en-US")} of them later stopped filing), ${b.files[0]} to ${b.files[b.files.length - 1]}. Keeps growing: ${s.entries.a.all.verdict} (small filers: ${s.entries.a.small.verdict}).`,
    coverage: { files: b.files, missingFiles: b.missing, companies: b.companies, stoppedFiling: b.stopped, decisions: s.counts.decisions, ok: s.counts.ok, lumpy: s.counts.lumpy, small: s.counts.small, firstDecision: s.counts.firstDecision, lastDecision: s.counts.lastDecision },
    scored: s,
  };
  const text = `// GENERATED by scripts/backtest-revgrowth.mjs (register family revgrowth-2026-12-08). Do not edit by hand.
// Scored ${scoredAt} on the SEC's Financial Statement Data Sets (${b.files[0]} to ${b.files[b.files.length - 1]}), read on the runner.
import type { EntryLine, RevgrowthResults } from "./revgrowth-score.ts";

export const revgrowthResults = ${JSON.stringify(tidy(results), null, 1)} as unknown as RevgrowthResults;

export const revgrowthA: EntryLine = ${JSON.stringify(lines.a)};
export const revgrowthB: EntryLine = ${JSON.stringify(lines.b)};
export const revgrowthC: EntryLine = ${JSON.stringify(lines.c)};
export const revgrowthD: EntryLine = ${JSON.stringify(lines.d)};
`;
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
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
