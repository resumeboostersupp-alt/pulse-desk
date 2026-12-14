// A short address for an index (/s/^GSPC, or /s/%5EGSPC as a browser sends it) answered 307 to itself forever: the
// router re-encodes "^" before src/routes/s.$sym.tsx runs. Vercel's own redirect sends it on before the app is asked
// (debugall B1, 2026-12-13). Verified only after a deploy: curl -sI <site>/s/%5EGSPC must answer one redirect to
// /?tab=markets&s=%5EGSPC&k=futures (an index files as kindOfSymbol says; dataaudit2 W2), not 307 to /s/^GSPC.
//   node --test scripts/vercel-redirects.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));

test("/s/ addresses that start with ^ or %5E go to the market page before the app sees them", () => {
  const r = (config.redirects ?? []).find((x) => String(x.source).startsWith("/s/"));
  assert.ok(r, "a /s/ redirect is listed");
  const re = new RegExp(`^${r.source.replace(/\(\?<[^>]+>/g, "(")}$`);
  for (const path of ["/s/^GSPC", "/s/%5EGSPC", "/s/%5eVIX"]) {
    const m = re.exec(path);
    assert.ok(m, `${path} matches`);
    assert.equal(r.destination.replace("$2", m[2]), `/?tab=markets&s=%5E${path.replace(/^\/s\/(\^|%5[Ee])/, "")}&k=futures`);
  }
  for (const path of ["/s/AAPL", "/s/BTC-USD", "/s/CL=F"]) assert.equal(re.exec(path), null, `${path} is left to the app`);
  assert.equal(r.permanent, false, "a temporary redirect, so it can be taken back");
});

test("the collector's cron entries are unchanged", () => {
  assert.deepEqual(config.crons.map((c) => c.path), ["/api/collect", "/api/collect"]);
});
