// weak2 (W4): the "page fn <hash>" names on health's network block. No network: the table is built from this checkout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { functionId, nameOf, namedCallers, nameTable, serverFnsIn } from "./fn-names.mjs";

test("the build's id rule: sha256 of '<file>--<variable>_createServerFn_handler'", () => {
  // Read off the deployed health answer of 2026-12-23 08:02Z: these five callers, named by the rule.
  assert.equal(functionId("src/lib/odds.functions.ts", "loadEconomy").slice(0, 12), "8bebcaa47b97");
  assert.equal(functionId("src/lib/model.functions.ts", "loadConnections").slice(0, 12), "e665bc8bc0fc");
  assert.equal(functionId("src/lib/macro.functions.ts", "loadMacro").slice(0, 12), "9a8035e4b653");
  assert.equal(functionId("src/lib/price-consensus.functions.ts", "loadPriceCheck").slice(0, 12), "adcccfcb7ba7");
  assert.equal(functionId("src/lib/macro-markets.functions.ts", "loadMacroView").slice(0, 12), "92e7ce01bea3");
});

test("server functions found in sources; a caller label or bare prefix is named; anything else is null", () => {
  assert.deepEqual(serverFnsIn([["src/a.ts", "export const loadA = createServerFn({ method: 'GET' })\nlet b = 1;\nconst loadB=createServerFn()"]]), [["src/a.ts", "loadA"], ["src/a.ts", "loadB"]]);
  const table = new Map([[functionId("src/a.ts", "loadA"), { file: "src/a.ts", name: "loadA" }]]);
  const id = functionId("src/a.ts", "loadA").slice(0, 12);
  assert.deepEqual(nameOf(table, `page fn ${id}`), { file: "src/a.ts", name: "loadA" });
  assert.deepEqual(nameOf(table, id), { file: "src/a.ts", name: "loadA" });
  assert.equal(nameOf(table, "tick"), null);
  assert.equal(nameOf(table, "page fn 000000000000"), null);
  const rows = namedCallers({ network: { hosts: [{ host: "api.eia.gov", callersDay: [{ caller: `page fn ${id}`, requests: 30, refusals: 30 }, { caller: "tick", requests: 30, refusals: 30 }] }] } }, table);
  assert.deepEqual(rows.map((r) => r.fn), ["src/a.ts loadA", null]);
});

test("this checkout: the economy page's function is the one behind api.eia.gov's page caller", () => {
  const table = nameTable();
  assert.ok(table.size > 100, `only ${table.size} server functions found`);
  assert.deepEqual(nameOf(table, "page fn 8bebcaa47b97"), { file: "src/lib/odds.functions.ts", name: "loadEconomy" });
});
