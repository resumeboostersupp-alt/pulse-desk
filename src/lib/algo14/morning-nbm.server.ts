// algo14: the three kept bulletin copies the morning Weather row may read (register
// 2026-12-28-algo14-weather-morning-bulletin-copy), and the setting aside of the one about to be replaced. Store only.
import type { Sql } from "../db.ts";
import { bp12Params } from "../bp12/nbm-more.ts";
import { keptNbm, type NbmKept } from "../bp5/nbm-centre.ts";
import { bp5NbmOn, storedBoardNbm } from "../bp5/nbm-read.server.ts";
import { morningNbmParams as P, type NbmCopy } from "./morning-nbm.ts";

/** The board copy first, then the other two while bp5's switch is on. A copy that cannot be read is left out; never throws. */
export async function storedNbmCopies(sql: Sql, board: (sql: Sql) => Promise<NbmKept> = storedBoardNbm): Promise<NbmCopy[]> {
  const out: NbmCopy[] = [{ from: "board", kept: await board(sql) }];
  if (!(await bp5NbmOn(sql))) return out;
  const rows = await sql<{ key: string; value: unknown }>`select key, value from kv where key in (${bp12Params.key}, ${P.priorKey})`.catch(() => []);
  for (const [from, key] of [["research", bp12Params.key], ["read before", P.priorKey]] as const) {
    const kept = keptNbm(rows.find((r) => r.key === key)?.value ?? null);
    if (!kept.off) out.push({ from, kept });
  }
  return out;
}

/** Sets the kept board copy aside before the day's read replaces it; a kept value with no bulletin is not a copy. */
export async function keepPrior(sql: Sql, keptValue: unknown): Promise<void> {
  if (keptNbm(keptValue).off) return;
  const value = typeof keptValue === "string" ? keptValue : JSON.stringify(keptValue);
  await sql`insert into kv (key, value, at) values (${P.priorKey}, ${value}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`.catch(() => undefined);
}
