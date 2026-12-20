// The integrator's release steps (cicd4, 2026-12-20), as one tested routine; scripts/ship.mjs runs it. Before this the
// steps lived in a shell script on the integrator's Mac. In order:
//   1. push the release commit to builder/integrator (force: it is the integrator's own branch);
//   2. wait for CI on that exact commit (found by head sha), then require it green;
//   3. refuse while a Live check is running (wait for it, up to a limit) and refuse if main has moved since the start;
//   4. push the commit to main (never forced: a push that is not a fast-forward is refused by git itself);
//   5. wait until the site's /api/version serves the commit;
//   6. check that each listed page answers HTTP 200.
// Only git, gh and curl, through the `run` function given (tests give a fake). No secret is read or sent.
// GitHub allowance: one CI status read every 3 minutes, one Live check read every 2, as the integrator's rules say.

export const REPO = "resumeboostersupp-alt/pulse-desk";
export const SITE = "https://pulse-desk-kappa-two.vercel.app";
export const PAGES = Object.freeze(["/", "/?tab=today", "/?tab=undervalued", "/?tab=deals", "/?tab=buy", "/?tab=cheap"]);
export const LIMITS = Object.freeze({
  findRunTries: 20, // CI run by head sha: 20 reads, one a minute, after a first wait of 150 s
  findRunEveryMs: 60_000,
  firstWaitMs: 150_000,
  ciEveryMs: 180_000, // CI status: one read every 3 minutes
  ciMaxMs: 45 * 60_000,
  liveEveryMs: 120_000,
  liveMaxMs: 60 * 60_000,
  versionTries: 40, // /api/version: 40 reads, one every 30 s
  versionEveryMs: 30_000,
});

export class ShipRefused extends Error {}

/** Whether the build the site reports is the commit (a full or short id either way, at least 7 characters). */
export function servesBuild(build, sha) {
  const b = String(build ?? "").trim().toLowerCase();
  const s = String(sha ?? "").trim().toLowerCase();
  if (b.length < 7 || s.length < 7) return false;
  return b.startsWith(s.slice(0, Math.min(b.length, s.length))) || s.startsWith(b);
}

/** The /api/version body's build, or null when it is not JSON with a build. */
export function buildOf(body) {
  try {
    const b = JSON.parse(String(body ?? ""))?.build;
    return typeof b === "string" && b ? b : null;
  } catch {
    return null;
  }
}

/** A page list from "--pages /,/?tab=x": each must be a path on the site (starts with "/", no spaces). */
export function parsePages(arg) {
  if (arg == null || arg === "") return [...PAGES];
  const list = String(arg).split(",").map((p) => p.trim()).filter(Boolean);
  for (const p of list) if (!/^\/[^\s]*$/.test(p)) throw new ShipRefused(`not a page path: ${p}`);
  return list;
}

/**
 * Runs the release. ctx: { sha, run(cmd, args) -> stdout (throws on a non-zero exit), sleep(ms), log(line), pages,
 * limits, repo, site, dryRun }. With dryRun it reads everything and pushes nothing (steps 1 and 4 are logged only, and
 * the wait for CI looks for a run that already exists). Returns { ciRun, live } or throws ShipRefused with the reason.
 */
export async function ship(ctx) {
  const { run, sleep, log } = ctx;
  const L = { ...LIMITS, ...(ctx.limits ?? {}) };
  const repo = ctx.repo ?? REPO;
  const site = (ctx.site ?? SITE).replace(/\/+$/, "");
  const pages = ctx.pages ?? [...PAGES];
  const sha = run("git", ["rev-parse", "--verify", `${ctx.sha}^{commit}`]).trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new ShipRefused(`not a commit: ${ctx.sha}`);
  run("git", ["fetch", "-q", "origin"]);
  const base = run("git", ["rev-parse", "refs/remotes/origin/main"]).trim();
  // A release must carry main: otherwise pushing it to main would not be a fast-forward (git refuses) and CI judged
  // a commit that is not what main would become.
  try {
    run("git", ["merge-base", "--is-ancestor", base, sha]);
  } catch {
    throw new ShipRefused(`the release ${sha.slice(0, 8)} does not contain main (${base.slice(0, 8)}): rebase it onto main first`);
  }
  log(`release ${sha.slice(0, 8)} on main ${base.slice(0, 8)}`);

  // 1. builder/integrator
  if (ctx.dryRun) log(`dry run: would push ${sha.slice(0, 8)} to builder/integrator`);
  else run("git", ["push", "-q", "-f", "origin", `${sha}:refs/heads/builder/integrator`]);

  // 2. CI on this commit
  if (!ctx.dryRun) await sleep(L.firstWaitMs);
  let ciRun = null;
  for (let i = 0; i < L.findRunTries && !ciRun; i++) {
    const out = run("gh", ["run", "list", "-R", repo, "-w", "CI", "-L", "30", "--json", "databaseId,headSha,headBranch,event", "-q", `[.[] | select(.headSha == "${sha}")][0].databaseId // ""`]).trim();
    if (/^\d+$/.test(out)) ciRun = out;
    else if (i + 1 < L.findRunTries) await sleep(L.findRunEveryMs);
  }
  if (!ciRun) throw new ShipRefused(`no CI run found for ${sha.slice(0, 8)} after ${L.findRunTries} reads`);
  log(`CI run ${ciRun}`);
  let state = "";
  for (let waited = 0; ; waited += L.ciEveryMs) {
    state = run("gh", ["run", "view", ciRun, "-R", repo, "--json", "status,conclusion", "-q", '.status + " " + .conclusion']).trim();
    if (state.startsWith("completed")) break;
    if (waited >= L.ciMaxMs) throw new ShipRefused(`CI run ${ciRun} still ${state} after ${Math.round(L.ciMaxMs / 60_000)} minutes`);
    await sleep(L.ciEveryMs);
  }
  if (state !== "completed success") {
    const jobs = run("gh", ["run", "view", ciRun, "-R", repo, "--json", "jobs", "-q", '.jobs[] | .name + " " + .conclusion']).trim();
    throw new ShipRefused(`CI is not green (${state}):\n${jobs}`);
  }
  log("CI green");

  // 3. no Live check running; main not moved
  for (let waited = 0; ; waited += L.liveEveryMs) {
    const busy = run("gh", ["run", "list", "-R", repo, "-w", "live-check.yml", "-L", "5", "--json", "databaseId,status", "-q", '[.[] | select(.status != "completed")] | length']).trim();
    if (busy === "0") break;
    if (waited >= L.liveMaxMs) throw new ShipRefused(`a Live check is still running after ${Math.round(L.liveMaxMs / 60_000)} minutes`);
    log("a Live check is running: waiting");
    await sleep(L.liveEveryMs);
  }
  run("git", ["fetch", "-q", "origin"]);
  const now = run("git", ["rev-parse", "refs/remotes/origin/main"]).trim();
  if (now !== base) throw new ShipRefused(`main moved (${base.slice(0, 8)} -> ${now.slice(0, 8)}) while CI ran: rebase and ship again`);

  // 4. main (a fast-forward, never forced)
  if (ctx.dryRun) {
    log(`dry run: would push ${sha.slice(0, 8)} to main`);
    return { ciRun, live: null, dryRun: true };
  }
  run("git", ["push", "-q", "origin", `${sha}:refs/heads/main`]);
  log(`main ${sha.slice(0, 8)}`);

  // 5. the site serves it
  let build = null;
  for (let i = 0; i < L.versionTries; i++) {
    let body = "";
    try {
      body = run("curl", ["-s", "--max-time", "20", `${site}/api/version`]);
    } catch {
      body = "";
    }
    build = buildOf(body);
    if (servesBuild(build, sha)) break;
    if (i + 1 < L.versionTries) await sleep(L.versionEveryMs);
  }
  if (!servesBuild(build, sha)) throw new ShipRefused(`the site still serves ${build ?? "nothing readable"} after ${L.versionTries} reads (main has ${sha.slice(0, 8)})`);
  log(`live ${sha.slice(0, 8)}`);

  // 6. the pages answer 200
  const bad = [];
  for (const p of pages) {
    let code = "000";
    try {
      code = run("curl", ["-s", "-o", "/dev/null", "--max-time", "60", "-w", "%{http_code}", `${site}${p}`]).trim();
    } catch {
      code = "000";
    }
    log(`${p} ${code}`);
    if (code !== "200") bad.push(`${p} ${code}`);
  }
  if (bad.length) throw new ShipRefused(`live, but ${bad.length} page${bad.length === 1 ? "" : "s"} did not answer 200: ${bad.join(", ")}`);
  return { ciRun, live: sha };
}
