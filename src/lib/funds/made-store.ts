// Test-only (fund2): a made-up store with one or two made-up quarters in it, as the reader's job leaves it. No request, no clock.
import type { Sql } from "../db.ts";
import { setSwitch } from "../history/switches.ts";
import { migratedDb } from "../test-pglite.ts";
import { memberOf } from "./tables.ts";
import { directoryOf } from "./zip.ts";
import * as F from "./store.server.ts";

const script = (name: string) => import(new URL(`../../../scripts/${name}`, import.meta.url).href);
export type MadeReport = { acc: string; cik: string; form: string; quarter: string; filed: string; rows: Array<{ n: string; sh: number; val: number; pc?: number; prn?: boolean }> };
export type MadeMarket = { quarters: string[]; sets: MadeReport[][]; truth: { split: { i: number }; child: string; parent: string; twin: string; noEarlier: string; noLater: string; wrongUnit: string; renamed: { from: number; to: number } } };
/** only: 1 for the later quarter alone. */
export async function madeStore({ seed = 5, managers = 60, stocks = 120, only }: { seed?: number; managers?: number; stocks?: number; only?: 1 }): Promise<{ sql: Sql; market: MadeMarket }> {
  const { madeWorld, tablesOf, zipOf } = await script("fund1-made.mjs"), { readSet, shape } = await script("fund-holdings.mjs"), sql = await migratedDb(), market: MadeMarket = madeWorld({ seed, managers, stocks });
  await setSwitch(sql, "fund-holdings", true);
  for (const k of only == null ? [1, 0] : [only]) {
    const quarter = market.quarters[k], zip: Buffer = zipOf(tablesOf(market.sets[k])), dir = directoryOf(zip.subarray(-65_536), zip.length)!;
    if (!memberOf(dir.entries.map((e) => e.name), "lines")) throw new Error("the made-up set is not whole");
    const s = await F.readState(sql), state = { ...s, plan: { quarter, set: "", url: "", total: zip.length, dir, pieces: [] } };
    await sql`insert into kv (key, value, at) values (${F.STATE_KEY}, ${JSON.stringify(state)}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
    const { set } = await readSet(quarter, dir.entries, [{ from: 0, bytes: zip }]), made = shape(set), { reports, lines } = made.build(await F.storeStocks(sql, quarter, made.stocks));
    await F.storeReports(sql, quarter, reports); await F.storeStockLines(sql, quarter, lines);
    const end = await F.finish(sql, quarter, { reports: reports.length, stockLines: lines.length });
    if (!("usable" in end) || !end.usable) throw new Error("the made-up quarter was not stored whole");
  }
  return { sql, market };
}
