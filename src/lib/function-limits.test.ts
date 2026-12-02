import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "./function-limits.ts";

test("no budget can plan past the host's limit for one function", () => {
  assert.equal(L.FUNCTION_MAX_MS, L.FUNCTION_MAX_SECONDS * 1000);
  assert.ok(L.TICK_MS + L.FUNCTION_SAFETY_MS <= L.FUNCTION_MAX_MS);
  assert.ok(L.BETS_RUN_MS <= L.TICK_MS);
  // The exchanges' steps and the forward record's reading, all run back to back at their full shares, fit in one run.
  const steps = L.BETS_SHARES.refresh + L.BETS_SHARES.grade + L.BETS_SHARES.gaps + L.OUTSIDE_RUN_MS;
  assert.ok(steps <= L.BETS_RUN_MS, `${steps} > ${L.BETS_RUN_MS}`);
  assert.ok(L.BETS_SHARES.gradeFloor <= L.BETS_SHARES.grade);
  // Vercel Hobby: 300 s with Fluid compute, 60 s without; anything else is refused at deploy.
  assert.ok(L.FUNCTION_MAX_SECONDS === 300 || L.FUNCTION_MAX_SECONDS <= 60);
});

test("the build reads the same constant, and Fluid compute is switched on when the limit is over 60 s", () => {
  const root = new URL("../../", import.meta.url);
  const vite = readFileSync(new URL("vite.config.ts", root), "utf8");
  assert.match(vite, /import \{ FUNCTION_MAX_SECONDS \} from "\.\/src\/lib\/function-limits"/);
  assert.match(vite, /maxDuration: FUNCTION_MAX_SECONDS/);
  const vercel = JSON.parse(readFileSync(new URL("vercel.json", root), "utf8"));
  if (L.FUNCTION_MAX_SECONDS > 60) assert.equal(vercel.fluid, true);
  // No per-route limit in vercel.json that could disagree with the build's.
  assert.equal(vercel.functions, undefined);
});
