// cicd5 1 (2026-12-29): no red code live. Vercel builds every push to main, and main has no ruleset (GitHub's own
// answer for the rules on main was [] that day), so a commit whose tests or safety checks failed could go live. The
// production build now begins here: it asks GitHub, without a key, for the ci-check and ci-safety results of the exact
// commit being built, and stops before anything is built or migrated unless both are green. A stopped build leaves the
// live site as it was. The rules, each tested in release-gate.test.mjs with made-up answers:
//
//   green now                 goes on (the normal release: CI was green on the release branch before main moved;
//                             main's own second run, still going, does not hold it up)
//   red                       stops. The newest finished verdict counts, so a commit that went red later (a test the
//                             calendar broke) is not built again; Promote in Vercel builds nothing and still works
//   red, a re-run going       waits for the re-run
//   still running             waits, up to WAIT_MS
//   no CI at all              stops after NO_CI_MS (a push made with a workflow's own token never starts CI)
//   GitHub slow or down       tries again; then the release tool's mark (below); then waits; then stops
//   GitHub's hourly limit     60 reads an hour for an address without a key, shared with other builds on it: not asked
//                             again before the time GitHub names; the mark at once; stops if the limit outlasts the wait
//   the mark                  the ref refs/ci-green/<commit>, which the release tool pushes once it has read CI green.
//                             Read over git, which that limit does not count. Used only when the checks cannot be read:
//                             a red answer always wins over it
//   emergency                 a line in the commit's own message, "Release-Without-Checks: <today's date> <reason>".
//                             It is in the public history for good, holds for that commit alone, and lapses after a day
//
// Skipped and cancelled runs are no verdict (the nightly run leaves a skipped ci-check on main's newest commit).

export const REPO = "resumeboostersupp-alt/pulse-desk";
export const CHECKS = Object.freeze(["ci-check", "ci-safety"]);
/** GitHub Actions' own app: a check of the same name from any other app counts for nothing. */
export const ACTIONS_APP = "github-actions";
export const MARK_PREFIX = "refs/ci-green/";
export const EMERGENCY = "Release-Without-Checks";
/** CI took 9.7 minutes in the middle and 15.4 at worst over 100 runs; Vercel ends a build at 45 minutes. */
export const WAIT_MS = 25 * 60_000;
/** Two reads each time: 25 minutes of waiting is about 26 reads of the 60 an hour. */
export const POLL_MS = 2 * 60_000;
export const NO_CI_MS = 6 * 60_000;
export const RETRY_MS = Object.freeze([5_000, 15_000]);
export const READ_TIMEOUT_MS = 20_000;
const PAGE = 100;
const MAX_PAGES = 5;

const RED = new Set(["failure", "timed_out", "startup_failure", "action_required", "stale"]);
const isSha = (s) => /^[0-9a-f]{40}$/.test(String(s ?? ""));
const time = (s) => {
  const t = Date.parse(String(s ?? ""));
  return Number.isFinite(t) ? t : null;
};

/** One check's state from GitHub's check runs: "green" | "red" | "waiting" | "absent". */
export function checkState(rows, name, sha) {
  const mine = (Array.isArray(rows) ? rows : []).filter((r) => r && r.name === name && r.app?.slug === ACTIONS_APP && r.head_sha === sha);
  const done = mine
    .filter((r) => r.status === "completed" && (r.conclusion === "success" || RED.has(r.conclusion)))
    .sort((a, b) => (time(b.completed_at) ?? 0) - (time(a.completed_at) ?? 0));
  const going = mine.filter((r) => r.status !== "completed");
  if (!done.length) return going.length ? "waiting" : "absent";
  if (done[0].conclusion === "success") return "green";
  const at = time(done[0].completed_at) ?? 0;
  return going.some((r) => (time(r.started_at) ?? Infinity) >= at) ? "waiting" : "red";
}

/** The emergency line of a commit message: null when there is none, else { ok, reason, why }. */
export function emergencyOf(message, nowMs) {
  const m = new RegExp(`^${EMERGENCY}:[ \\t]*(.*)$`, "m").exec(String(message ?? "").replace(/\r/g, ""));
  if (!m) return null;
  const [, day, reason = ""] = /^(\d{4}-\d{2}-\d{2})\s+(.*)$/.exec(m[1].trim()) ?? [];
  if (!day) return { ok: false, reason: "", why: "it does not begin with today's date (YYYY-MM-DD)" };
  const from = Date.parse(`${day}T00:00:00Z`);
  // The date's own UTC day, and 12 hours either side for a writer's own time zone.
  if (!Number.isFinite(from) || nowMs < from - 12 * 3_600_000 || nowMs >= from + 36 * 3_600_000) return { ok: false, reason: "", why: `it is dated ${day}, and holds for that day only` };
  if (reason.trim().length < 15) return { ok: false, reason: "", why: "it gives no reason (15 letters or more)" };
  return { ok: true, reason: reason.trim().slice(0, 200), why: "" };
}

/** When a refused read may be tried again (ms); Infinity when GitHub does not say. */
export function retryAt(headers, nowMs) {
  const after = Number(headers.get("retry-after") || NaN);
  if (Number.isFinite(after)) return nowMs + after * 1000;
  const reset = Number(headers.get("x-ratelimit-reset") || NaN);
  if (headers.get("x-ratelimit-remaining") === "0" && Number.isFinite(reset)) return reset * 1000 + 5_000;
  return Infinity;
}

/**
 * Decides whether this build may go on. env: the build's environment. io: { fetch, sleep(ms), now(), log(line),
 * mark(sha) -> the commit the mark names, "" when there is none (throws when git cannot say), message() -> the commit's
 * message }. Returns { pass, by, note }. Not covered: a folder uploaded with Vercel's own command-line tool names its
 * last commit even when its files differ from it.
 */
export async function releaseGate(env, io) {
  if (!env.VERCEL) return { pass: true, by: "not-a-release", note: "not a Vercel build: nothing to check." };
  const target = String(env.VERCEL_ENV ?? "").trim();
  if (target && target !== "production") return { pass: true, by: "not-a-release", note: `a ${target} build never goes live or migrates: nothing to check.` };
  const stop = (by, note) => ({ pass: false, by, note });
  if (!target) return stop("unknown-build", "a Vercel build without VERCEL_ENV: cannot tell production from a preview.");
  const sha = String(env.VERCEL_GIT_COMMIT_SHA ?? "").trim().toLowerCase();
  if (!isSha(sha)) return stop("unknown-commit", "this build does not name its commit, so its checks cannot be found (a folder uploaded by hand?). Push the commit to main instead.");

  const short = sha.slice(0, 8);
  const emergency = emergencyOf(io.message(), io.now());
  if (emergency?.ok) return { pass: true, by: "emergency", note: `released WITHOUT its checks, by the commit's own ${EMERGENCY} line: ${emergency.reason}` };
  if (emergency) io.log(`the commit's ${EMERGENCY} line is not used: ${emergency.why}.`);

  const start = io.now();
  const deadline = start + WAIT_MS;
  const state = Object.fromEntries(CHECKS.map((c) => [c, "absent"]));
  let blockedUntil = 0;
  let reads = 0;

  /** One check's rows: { rows } or { fault } (sets blockedUntil when GitHub refuses). */
  const read = async (name) => {
    const rows = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const url = `https://api.github.com/repos/${REPO}/commits/${sha}/check-runs?check_name=${name}&filter=all&per_page=${PAGE}&page=${page}`;
      let body = null;
      let fault = "";
      for (let i = 0; i <= RETRY_MS.length && !body; i++) {
        if (i) await io.sleep(RETRY_MS[i - 1]);
        try {
          reads++;
          const r = await io.fetch(url, { headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "pulse-desk-release-gate" }, signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
          const left = r.headers.get("x-ratelimit-remaining");
          if (left != null) io.log(`${name}: GitHub answered ${r.status}, ${left} reads left this hour for this address`);
          if (r.status === 403 || r.status === 429) {
            blockedUntil = retryAt(r.headers, io.now());
            return { fault: `GitHub refused the read (${r.status}${left === "0" ? ", the hourly limit of this address is used up" : ""})` };
          }
          // GitHub does not know the commit (yet): no check of it exists.
          if (r.status === 404 || r.status === 422) return { rows: [] };
          if (!r.ok) fault = `GitHub answered ${r.status}`;
          else {
            const j = await r.json();
            if (Array.isArray(j?.check_runs)) body = j;
            else fault = "GitHub's answer holds no list of checks";
          }
        } catch (e) {
          fault = `GitHub could not be read (${e?.name === "TimeoutError" ? "no answer in time" : String(e?.cause?.code ?? e?.name ?? "error")})`;
        }
      }
      if (!body) return { fault };
      rows.push(...body.check_runs);
      if (body.check_runs.length < PAGE || rows.length >= Number(body.total_count)) return { rows };
    }
    return { rows };
  };

  const marked = async () => {
    for (let i = 0; i <= RETRY_MS.length; i++) {
      if (i) await io.sleep(RETRY_MS[i - 1]);
      try {
        return (await io.mark(sha)) === sha;
      } catch {
        io.log("the release tool's mark could not be read");
      }
    }
    return false;
  };

  const way = `Nothing was built or migrated; the live site is unchanged. To release: make ci-check and ci-safety green on ${short} (GitHub, Actions, Re-run failed jobs), then Redeploy. To go back to an earlier build: Promote it in Vercel, which builds nothing. docs/OWNER-RUNBOOK.md, "A build was refused".`;
  for (;;) {
    let fault = "";
    for (const c of CHECKS) {
      if (state[c] === "green") continue;
      const got = await read(c);
      if (got.fault) {
        fault = got.fault;
        break;
      }
      state[c] = checkState(got.rows, c, sha);
      if (state[c] === "red") return stop("red", `${c} FAILED on ${short}. ${way}`);
    }
    if (CHECKS.every((c) => state[c] === "green")) return { pass: true, by: "checks", note: `${CHECKS.join(" and ")} are green on ${short} (${reads} reads).` };
    const waited = io.now() - start;
    if (fault) {
      io.log(`${fault}; looking for the release tool's mark`);
      if (await marked()) return { pass: true, by: "mark", note: `${fault}; the release tool marked ${short} after reading its checks green.` };
      if (blockedUntil > deadline) return stop("unreadable", `${fault}, and ${short} has no mark from the release tool. ${way}`);
    } else {
      io.log(`${CHECKS.map((c) => `${c}: ${state[c]}`).join("; ")} after ${Math.round(waited / 60_000)} min`);
      if (waited >= NO_CI_MS && CHECKS.every((c) => state[c] === "absent")) return stop("no-ci", `no CI has run on ${short} (a push made by a workflow's own token starts none). ${way}`);
    }
    const next = Math.max(io.now() + POLL_MS, blockedUntil);
    if (next > deadline) return stop(fault ? "unreadable" : "unfinished", `${fault || `the checks on ${short} did not finish`} within ${Math.round(WAIT_MS / 60_000)} minutes (${CHECKS.map((c) => `${c}: ${state[c]}`).join("; ")}). ${way}`);
    await io.sleep(next - io.now());
  }
}
