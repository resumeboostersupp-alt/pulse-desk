import test from "node:test";
import assert from "node:assert/strict";
import { applyEnvAliases } from "./env-alias.ts";

test("a key saved under the owner's own name is copied to the name the readers use", () => {
  const env: Record<string, string | undefined> = { Fred_Saintlouis_Key: " abc12345 ", EIA_API_KEY: "proper", EIA_API_Key: "other" };
  applyEnvAliases(env);
  assert.equal(env.FRED_API_KEY, "abc12345");
  assert.equal(env.EIA_API_KEY, "proper", "the proper name wins");
  assert.equal(env.BEA_API_KEY, undefined);
});
