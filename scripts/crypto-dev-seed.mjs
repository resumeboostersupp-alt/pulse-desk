// One-time fill of the Crypto tab's developer table (7 Dec 2026; owner: "There isn't enough data here, fix this ...
// I want accurate data for everything"). Reads every repository part and npm package the collector reads, with the
// collector's own reader and parsers, and writes src/lib/crypto-dev-seed.ts. The site uses each part only where its
// store has nothing newer (crypto-dev.server.ts withSeed); the collector's rotation then refreshes everything.
//
// Run from the owner's machine with a GitHub token in GH_TOKEN (read-only public data; the token is sent only to
// api.github.com and never written anywhere):
//   GH_TOKEN=$(gh auth token) node --experimental-strip-types scripts/crypto-dev-seed.mjs
import { writeFileSync } from "node:fs";
import { readPart } from "../src/lib/crypto-dev.server.ts";
import * as V from "../src/lib/crypto-dev.ts";
import { ALL_NPM, ALL_REPOS } from "../src/lib/crypto-repos.ts";

const token = process.env.GH_TOKEN;
if (!token) throw new Error("GH_TOKEN is not set");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// GitHub allows 30 searches a minute with a token: one every 2.5 seconds, never faster.
let lastSearch = 0;
const authed = async (url, init = {}) => {
  if (/\/search\//.test(url)) {
    const gap = lastSearch + 2500 - Date.now();
    if (gap > 0) await wait(gap);
    lastSearch = Date.now();
  }
  return fetch(url, new URL(url).host === "api.github.com" ? { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } } : init);
};
const PARTS = ["meta", "weeks", "commits", "contributors", "search", "releases"];

// Start from the last file, so a part that fails this time keeps the last figures (each part carries its own read time).
let store = { repos: {}, npm: {} };
try {
  const prev = (await import("../src/lib/crypto-dev-seed.ts")).cryptoDevSeed;
  if (prev && typeof prev === "object") store = { repos: prev.repos ?? {}, npm: prev.npm ?? {} };
} catch {}
for (const repo of Object.keys(store.repos)) if (!ALL_REPOS.includes(repo)) delete store.repos[repo];
const problems = [];
let refusedOnce = false;
for (const repo of ALL_REPOS) {
  for (const part of PARTS) {
    let got = null;
    for (let i = 0; i < 8; i++) {
      try {
        got = await readPart(authed, store, repo, part, Date.now(), Date.now() + 120_000);
      } catch (e) {
        // A refusal (403/429): wait out GitHub's minute once; a second refusal stops the whole read.
        if (refusedOnce) throw e;
        refusedOnce = true;
        console.log(`GitHub answered ${e.status} on ${repo} ${part}; waiting 70 seconds once`);
        await wait(70_000);
        got = await readPart(authed, store, repo, part, Date.now(), Date.now() + 120_000);
      }
      if (!got.pending) break;
      await wait(8000); // GitHub was still counting (202)
    }
    if (!got?.ok) problems.push(`${repo} ${part}${got?.pending ? " (still counting)" : ""}`);
  }
  const r = store.repos[repo];
  delete r.pending;
  console.log(repo, r.commits?.v.c84 ?? "-", "commits,", r.commits?.v.people.length ?? "-", "people", r.missing ? "MISSING" : "");
}
let npmRefused = false;
for (const pkg of ALL_NPM) {
  if (npmRefused) { problems.push(`npm ${pkg} (not asked after a refusal)`); continue; }
  await wait(1500); // npm's download counts answer 429 to quick bursts
  const now = Date.now();
  const res = await fetch(V.npmRangeUrl(pkg, now));
  const v = res.status === 200 ? V.parseNpmRange(await res.json()) : null;
  if (v) store.npm[pkg] = { at: new Date(now).toISOString(), v };
  else problems.push(`npm ${pkg} (${res.status})`);
  if (res.status === 429 || res.status === 403) npmRefused = true;
}
const out = `// Written by scripts/crypto-dev-seed.mjs on ${new Date().toISOString()}: GitHub's and npm's answers for every repository and
// package in crypto-repos.ts, read once with the collector's own reader. Used only where the store has nothing newer.
export const cryptoDevSeed: unknown = JSON.parse(${JSON.stringify(JSON.stringify(store))});
`;
writeFileSync(new URL("../src/lib/crypto-dev-seed.ts", import.meta.url), out);
console.log(`wrote ${Object.keys(store.repos).length} repositories, ${Object.keys(store.npm).length} packages; ${problems.length} not read: ${problems.join("; ") || "none"}`);
