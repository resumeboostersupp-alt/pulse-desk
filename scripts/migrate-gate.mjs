// Whether a build may migrate the live database (cicd2 1, CI/CD audit 2 item 2, 2026-12-20).
// `npm run build` ends with scripts/migrate.mjs, and Vercel runs that build for every branch it deploys. Before this,
// the only test was "is DATABASE_URL set", so a preview of any branch (vercel/*, fix/*, a typo of builder/) applied
// its migrations to the live database from code CI had not judged. Now only a production build migrates; a preview
// skips with a note; a Vercel build that cannot say which it is fails, so the build stops and the live deploy stays.
// Off Vercel (a person on their own machine), MIGRATE=1 is the explicit ask.
//   node --test scripts/migrate-gate.test.mjs

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ run: true, note: string } | { run: false, exit: 0 | 1, note: string }}
 */
export function migrateDecision(env) {
  if (!env.DATABASE_URL) {
    return { run: false, exit: 0, note: "DATABASE_URL not set — skipping (the PGLite fallback migrates itself)." };
  }
  if (env.VERCEL) {
    const target = String(env.VERCEL_ENV ?? "").trim();
    if (target === "production") return { run: true, note: "production build — applying pending migrations." };
    if (!target) {
      return {
        run: false,
        exit: 1,
        note: "a Vercel build without VERCEL_ENV: cannot tell production from a preview, so nothing is applied and the build stops (turn on the project's system environment variables).",
      };
    }
    return { run: false, exit: 0, note: `a ${target} build (branch ${env.VERCEL_GIT_COMMIT_REF || "unknown"}) never migrates the live database — skipping.` };
  }
  if (env.MIGRATE === "1") return { run: true, note: "MIGRATE=1 off Vercel — applying pending migrations." };
  return { run: false, exit: 0, note: "not a Vercel production build and MIGRATE=1 not set — skipping." };
}
