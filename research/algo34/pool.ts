// node --experimental-strip-types research/algo34/pool.ts <saved answers of mode=price-after-buy-counts ...>: the entry's decision by kind.
import { readFileSync } from "node:fs";
import { pooled, type Answer } from "../../src/lib/algo34/pool.ts";
console.table(pooled(process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8")) as Answer).filter((a) => a.ok)));
