// The bet stance scoring run (sentiment4; .github/workflows/sentiment-score.yml). Runs on the Actions machine only:
//   1. waits for the site's database window (the first 10 minutes of each half hour, tick-window.ts);
//   2. asks the site for the pairs the current model has not scored (GET /api/jobs?sentiment=pending), which also
//      stamps first-seen links and refreshes every covered event's mood;
//   3. runs the model on them (scripts/sentiment4_nli.py score) on this machine's CPU;
//   4. sends the probabilities back in batches of 400 (POST /api/jobs?sentiment=store), waiting for the next window if
//      the first has closed.
// Needs CRON_SECRET (the repository secret every job uses). Never prints it.
//   node scripts/sentiment4-score.mjs
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const BASE = process.env.SITE_BASE ?? "https://pulse-desk-kappa-two.vercel.app";
const SECRET = process.env.CRON_SECRET ?? "";
const LIMIT = Number(process.env.SENTIMENT_LIMIT ?? 2000);
const BATCH = 400;
const auth = { authorization: `Bearer ${SECRET}` };
const log = (s) => {
  console.log(s);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${s}\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Milliseconds until the window is open with at least `needMin` minutes of it left (0 when it is now). */
export function waitForWindow(now, needMin = 3) {
  const d = new Date(now);
  const m = d.getUTCMinutes() % 30;
  const s = d.getUTCSeconds();
  if (m <= 9 - needMin) return 0;
  return ((30 - m) * 60 - s + 20) * 1000;
}

async function inWindow(needMin) {
  const w = waitForWindow(Date.now(), needMin);
  if (w > 0) {
    console.log(`waiting ${Math.round(w / 1000)} s for the database window`);
    await sleep(w);
  }
}

async function main() {
  if (!SECRET) {
    log("CRON_SECRET is not set for this repository; nothing to score.");
    process.exit(1);
  }
  await inWindow(4);
  const res = await fetch(`${BASE}/api/jobs?sentiment=pending&limit=${LIMIT}`, { headers: auth, signal: AbortSignal.timeout(280_000) });
  const pending = await res.json().catch(() => null);
  if (!res.ok || !pending?.ok) {
    log(`The site did not give the pending pairs (HTTP ${res.status}): ${pending?.why ?? pending?.error ?? "no answer"}`);
    process.exit(1);
  }
  log(`# Bet stance scoring\n\n${pending.events} covered events read; ${pending.stamped} new story links stamped; ${pending.moods} moods refreshed; ${pending.marks} forward marks written; ${pending.pairs.length} pairs to score of ${pending.waiting} waiting (model ${pending.model}).`);
  log(`By category: ${Object.entries(pending.byCategory).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}.`);
  if (!pending.pairs.length) return;
  writeFileSync("pending.json", JSON.stringify(pending.pairs));
  const t0 = Date.now();
  let failed = 0;
  try {
    execFileSync("python", ["scripts/sentiment4_nli.py", "score", "pending.json", "scores.json", pending.revision ? `${pending.modelId}@${pending.revision}` : pending.modelId], { stdio: "inherit" });
  } catch {
    failed = pending.pairs.length;
  }
  const ms = Date.now() - t0;
  const out = failed ? null : JSON.parse(readFileSync("scores.json", "utf8")).models[0];
  const run = `${process.env.GITHUB_RUN_ID ?? "local"}-${process.env.GITHUB_RUN_ATTEMPT ?? "1"}`;
  const keys = out ? Object.keys(out.rows) : [];
  let written = 0;
  for (let i = 0; i < Math.max(1, keys.length); i += BATCH) {
    await inWindow(1);
    const rows = Object.fromEntries(keys.slice(i, i + BATCH).map((k) => [k, out.rows[k]]));
    const body = { run, model: pending.modelId, revision: out?.revision ?? "0000000", ms: i === 0 ? ms : 0, failed: i === 0 ? failed : 0, rows };
    const r = await fetch(`${BASE}/api/jobs?sentiment=store`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
    const a = await r.json().catch(() => null);
    if (!r.ok || !a?.ok) {
      log(`A batch was not stored (HTTP ${r.status}): ${a?.why ?? a?.error ?? "no answer"}`);
      process.exit(1);
    }
    written += a.written;
  }
  log(`Scored ${keys.length} pairs in ${Math.round(ms / 1000)} s (${out?.pairsPerSecond ?? "-"} a second, revision ${String(out?.revision ?? "").slice(0, 12)}, licence ${out?.license ?? "?"}); ${written} new stance rows stored${failed ? `; the model run FAILED for ${failed}` : ""}.`);
  if (failed) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
