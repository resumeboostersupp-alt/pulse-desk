#!/usr/bin/env node
/**
 * The first step of `npm run build` (cicd5, 2026-12-29): a production build of a commit whose ci-check and ci-safety
 * are not green stops here, before anything is built or migrated. Rules and reasons: release-gate-lib.mjs.
 * What it decided goes to .release-gate.json, which vite.config.ts puts in the build: /api/version then says how the
 * live build was let through ("checks", "mark" or "emergency").
 */
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { MARK_PREFIX, REPO, releaseGate } from "./release-gate-lib.mjs";

const RECORD = new URL("../.release-gate.json", import.meta.url);
const git = (args) => execFileSync("git", args, { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
const tryGit = (args) => {
  try {
    return git(args).trim();
  } catch {
    return "";
  }
};
const say = (line) => console.log(`[release-gate] ${line}`);

rmSync(RECORD, { force: true });
const got = await releaseGate(process.env, {
  fetch: globalThis.fetch,
  sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)),
  now: () => Date.now(),
  log: say,
  mark: (sha) => git(["ls-remote", `https://github.com/${REPO}.git`, `${MARK_PREFIX}${sha}`]).split(/\s/)[0],
  // Vercel cuts a long message short, so the checkout's own copy is read as well.
  message: () => `${process.env.VERCEL_GIT_COMMIT_MESSAGE ?? ""}\n${tryGit(["log", "-1", "--format=%B"])}`,
});
if (!got.pass) {
  console.error(`[release-gate] BUILD REFUSED: ${got.note}`);
  process.exit(1);
}
writeFileSync(RECORD, JSON.stringify({ by: got.by, note: got.by === "emergency" ? got.note : "" }));
say(got.note);
