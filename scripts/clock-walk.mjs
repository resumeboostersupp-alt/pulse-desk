// The nightly calendar walk (cicd5 4; rules in clock-walk-lib.mjs). CI's nightly job "clock-walk" runs it.
//   node --experimental-strip-types scripts/clock-walk.mjs            tonight's days
//   WALK_ALL=<i>/<n> node ... scripts/clock-walk.mjs                  the i-th of n parts of every day at every hour
// Exits 1 when a test fails twice on the same date; every failure names the test and the date.
import { spawnSync } from "node:child_process";
import { appendFileSync, globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { failedNames, opensDatabase, readsClock, walkPlan } from "./clock-walk-lib.mjs";
import { REMINDERS } from "./clock-ahead-run.mjs";
import { parseShard } from "./test-shard.mjs";

const shim = fileURLToPath(new URL("./clock-ahead.mjs", import.meta.url));
const files = [...globSync("src/**/*.test.ts"), ...globSync("scripts/**/*.test.mjs")].filter((f) => readsClock(readFileSync(f, "utf8"))).sort();
if (files.length < 50) throw new Error(`only ${files.length} tests that read the clock were found: run from the repository's root`);
const heavy = files.filter((f) => opensDatabase(readFileSync(f, "utf8")));
const light = files.filter((f) => !heavy.includes(f));
const part = parseShard(process.env.WALK_ALL);
const plan = walkPlan(Date.now(), { all: !!part }).filter((_, i) => !part || i % part.n === part.i - 1);

/** Runs files at a clock setting; --test-force-exit ends each file with its last test (PGlite holds it 10 s more). */
function run(list, at, concurrency) {
  const env = { ...process.env, CLOCK_AHEAD_DAYS: String((at - Date.now()) / 86_400_000), NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${shim}`.trim() };
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--test", "--test-force-exit", "--test-reporter=tap", `--test-concurrency=${concurrency}`, ...list], { env, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
  return { ok: r.status === 0, text: r.stdout ?? "" };
}

// Past the budget no new date is started: a slow runner leaves the last dates for another night, said in the summary, and
// is never itself a red run.
const BUDGET_MS = 60 * 60_000;
const start = Date.now();
const bad = [];
let done = 0;
for (const p of plan) {
  const t0 = Date.now();
  if (t0 - start > BUDGET_MS) break;
  done++;
  const mine = p.heavy ? heavy : light;
  const first = run(mine, p.at, 8);
  let names = [];
  if (!first.ok) {
    // Once more, alone, for the files that failed: a test slowed by its neighbours is not a date's fault.
    const red = mine.filter((f) => new RegExp(`^not ok \\d+ - .*${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m").test(first.text));
    const again = run(red.length ? red : mine, p.at, 1);
    if (!again.ok) {
      names = failedNames(again.text).filter((n) => !(n in REMINDERS));
      if (names.length || !failedNames(again.text).length) {
        bad.push({ ...p, names: names.length ? names : ["a file that did not load"] });
        console.log(again.text.split("\n").filter((l) => /not ok|error:|expected:|actual:|location:/.test(l)).slice(0, 60).join("\n"));
      }
    }
  }
  console.log(`${new Date(p.at).toISOString().slice(0, 16)}Z ${p.why}, ${mine.length} files${p.heavy ? " with a database" : ""}: ${names.length ? `${names.length} FAILED` : "passes"} (${Math.round((Date.now() - t0) / 1000)} s)`);
}
const lines = bad.length
  ? [`## Calendar walk: tests fail on ${bad.length} of ${done} coming dates`, "", ...bad.flatMap((b) => b.names.map((n) => `- ${new Date(b.at).toISOString().slice(0, 16)}Z (${b.why}): ${n}`))]
  : [`## Calendar walk: ${files.length} test files that read the clock pass: ${light.length} on ${plan.slice(0, done).filter((p) => !p.heavy).length} coming dates, ${heavy.length} with a database on ${plan.slice(0, done).filter((p) => p.heavy).length}`];
if (done < plan.length) lines.push("", `Out of time: ${plan.length - done} later date(s) left for another night (${plan.slice(done).map((p) => p.day).join(", ")}).`);
console.log(`\n${lines.join("\n")}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
// The run's own message names the test, so an alarm that reads the run can too (GitHub keeps it as an annotation).
if (process.env.GITHUB_ACTIONS) for (const n of [...new Set(bad.flatMap((b) => b.names))].slice(0, 9)) console.log(`::error title=Calendar walk::${n}`);
process.exitCode = bad.length ? 1 : 0;
