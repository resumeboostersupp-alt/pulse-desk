// algo21 item 6: which of the 16 overlapping tests have had their last look, from the kept answers (kv). One small read,
// names only: no figure of an answer is selected. A failed read ends nothing.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { januaryLooks } from "../algo7/params.ts";
import { endedOf } from "./stops.ts";

export async function endedTests(sql: Sql): Promise<Set<string>> {
  try {
    const rows = await sql<{ key: string }>`select key from kv where key like ${`${januaryLooks.keyPrefix}%`}`;
    return endedOf(new Set(rows.map((r) => r.key.slice(januaryLooks.keyPrefix.length).replace(/:\d+$/, "").replace(/#.*$/, ""))));
  } catch {
    return new Set();
  }
}
