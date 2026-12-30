// algo21: the switch of a judge built in this round (GET /api/jobs?mode=algo21-on|algo21-off&id=<register entry>, cron
// secret, database window). A judge is off until it is switched on: it then counts and says so, and never selects how
// anything settled. Switching one off again leaves an answer it has kept as it is. One kv key.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { ids as algo22 } from "../algo22/ids.ts";
import { ids as algo23 } from "../algo23/ids.ts";
import { CARD_SWITCHES } from "../algo22/weather-yes.ts";
import { quoteTest } from "./btc-quote.ts";

export const SWITCH_KEY = "algo21-judges-on";
/** The entries whose judge has a switch. */
export const SWITCHED: readonly string[] = [quoteTest.registerId, ...Object.values(algo22), ...Object.values(algo23)];
/** algo22: the Weather card's switches, one a test (algo22/weather-yes.server.ts). On, they change a page, so each needs the owner's yes. */
const TAKEN: readonly string[] = [...SWITCHED, ...CARD_SWITCHES];

export async function judgesOn(sql: Sql): Promise<ReadonlySet<string>> {
  const [r] = await sql<{ value: unknown }>`select value from kv where key = ${SWITCH_KEY}`;
  const v = (typeof r?.value === "string" ? JSON.parse(r.value) : r?.value) as { ids?: unknown } | undefined;
  return new Set(Array.isArray(v?.ids) ? v.ids.filter((x): x is string => typeof x === "string") : []);
}
export async function setJudge(sql: Sql, id: string | null, on: boolean) {
  if (!id || !TAKEN.includes(id)) return { ok: false, note: `id must be one of ${TAKEN.join(", ")}` };
  const ids = new Set(await judgesOn(sql));
  if (on) ids.add(id); else ids.delete(id);
  const now = [...ids].sort();
  await sql`insert into kv (key, value, at) values (${SWITCH_KEY}, ${JSON.stringify({ ids: now })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return { ok: true, on: now, note: "a judge that is on reads its test once, at its count or its day, and keeps the answer; a card that is on changes only once its test has passed" };
}
