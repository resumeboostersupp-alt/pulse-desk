// Measures a cold read of the widened board (no cache), by kind and whole, and how many rows each read priced.
// Run: node --experimental-strip-types scripts/measure-board-load.mjs [kind]
import { aliasImports } from "../src/lib/test-pglite.ts";

aliasImports();
const m = await import("../src/lib/market.functions.ts");
const { priceAge } = await import("../src/lib/feed-freshness.ts");
const kinds = process.argv[2] ? [process.argv[2]] : ["equity", "futures", "fx", "crypto"];
for (const kind of kinds) {
  const items = m.wideBoardItems(kind === "all" ? null : kind);
  const t0 = Date.now();
  const rows = await m.quoteWide(items);
  const ms = Date.now() - t0;
  const now = Date.now();
  const states = {};
  for (const r of rows) {
    const s = priceAge(r.asOf, r.kind, now, r.symbol).state;
    states[s] = (states[s] ?? 0) + 1;
  }
  const missing = items.filter((i) => !rows.some((r) => r.id === i.id)).map((i) => i.id);
  const late = rows.filter((r) => priceAge(r.asOf, r.kind, now, r.symbol).state === "late").map((r) => `${r.id} ${Math.round((now - r.asOf) / 60000)}m`);
  console.log(JSON.stringify({ late: late.slice(0, 20), kind, items: items.length, priced: rows.length, ms, states, missing: missing.slice(0, 40), missingCount: missing.length }));
}
