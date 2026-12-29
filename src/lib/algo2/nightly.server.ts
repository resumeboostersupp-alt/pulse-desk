// algo2 (the learning engine, round 2 of 175; brief item 1): the engine's nightly trigger, as the collector step
// "algo engine" in the house lane (src/lib/jobs/lanes.ts). No workflow file: the Watch job (collect.yml) already calls the
// house lane twice an hour inside the database window. The step does nothing until 00:30Z of a UTC day (after the 00:08Z
// ledger write and its grades), then, once that night: the engine's scan (algo1Run: one algo_nightly row, its proposals and
// track record, only while kv algo-engine is on) and the registered learning rule's shadow update (rule.server.ts), then
// (algo3) the night's closing line value, skeptic and edge block (algo3/engine.server.ts), then (algo4) closing line value
// v2 and the conformal intervals (algo4/engine.server.ts), then (algo5) the missing-input read and the stock records'
// watch (algo5/engine.server.ts), then (algo6) the second stock watch and the idea kinds, then (algo7) the
// counts of the January 2027 looks and each look once when it is due, then (algo8) the same for the later looks of 2027
// and the age of our Weather forecasts, then (algo9) the same for the morning Weather chance, then (algo11) the same for the entries that had no judge, then the health copy kv
// feed:algo-engine (source-watch.ts judges it against a 36-hour max age). Every later ask that night answers
// from three small reads. algo10: the blocks are one list, and a night's shared reads are made once and handed on
// (algo10/night.server.ts). It proposes only: nothing here changes a shown chance, pick, page or register entry. Never throws.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { algoEngineOn, algo1Run } from "../algo1/engine.server.ts";
import { nightRow, openNight, type Night, type Stored } from "../algo10/night.server.ts";
import { algo2Params as P, learningRule as R } from "./params.ts";
import { ruleRun } from "./rule.server.ts";
import { endedTests } from "../algo21/stops.server.ts";
import { algo3Store } from "../algo3/engine.server.ts";
import { algo4Store } from "../algo4/engine.server.ts";
import { algo5Store } from "../algo5/engine.server.ts";
import { algo6Store } from "../algo6/engine.server.ts";
import { algo7Store } from "../algo7/engine.server.ts";
import { algo8Store } from "../algo8/engine.server.ts";
import { algo9Store } from "../algo9/engine.server.ts";
import { algo11Store } from "../algo11/engine.server.ts";

/** The night's blocks in order. A block's name is its key in the night's row (algo_nightly.summary). */
export const NIGHT_BLOCKS: ReadonlyArray<readonly [key: string, store: (sql: Sql, now: number, open: Night) => Promise<Stored>]> = [
  ["algo3", algo3Store], ["algo4", algo4Store], ["algo5", algo5Store], ["algo6", algo6Store], ["algo7", algo7Store], ["algo8", algo8Store], ["algo9", algo9Store], ["algo11", algo11Store],
];

/** Whether the night's run is due at `now`: from minute runAfterMinuteUtc of the UTC day on. */
export const nightDue = (now: number) => (now % 86_400_000) / 60_000 >= P.runAfterMinuteUtc;

export async function heartbeat(sql: Sql, now: number, night: string, note: string) {
  const value = { at: new Date(now).toISOString(), every: 86_400_000, night, note: note.slice(0, 300) };
  await sql`insert into kv (key, value, at) values (${P.heartbeatKey}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** The collector step. Its note never holds a failure word unless the engine, the rule or a block threw. */
export async function runAlgoNightly(sql: Sql, now: number = Date.now()): Promise<string> {
  if (!nightDue(now)) return `algo engine: nothing due until 00:${String(P.runAfterMinuteUtc).padStart(2, "0")}Z`;
  const why = (e: unknown, letters: number) => (e instanceof Error ? e.message.slice(0, letters) : "unknown");
  try {
    if (!(await algoEngineOn(sql))) return "algo engine waits: the switch is off (mode=algo-engine-on)";
    const n = await openNight(sql, now);
    const [r] = await sql<{ n: number }>`select count(*)::int as n from algo_rule_weights where night = ${n.night}::date and version = ${R.version}`;
    // algo21: the rule is one of the overlapping tests that end at their next look; it learns nothing more after it.
    const ruleRan = Number(r?.n ?? 0) >= R.groups.length, ruleEnded = !ruleRan && (await endedTests(sql)).has(R.registerId), ruleDone = ruleRan || ruleEnded;
    if (n.row && ruleDone && NIGHT_BLOCKS.every(([key]) => n.row!.blocks.has(key))) return `algo engine: done today (night ${n.night})`;
    const said: string[] = [];
    let failed = false;
    if (n.row) said.push("scan already stored");
    else {
      const scan = await algo1Run(sql, now, n.reads);
      said.push("tries" in scan ? `${scan.tries} tries, ${scan.proposals} proposals, ${scan.flags} flags` : "scan already stored");
      n.row = await nightRow(sql, n.night);
    }
    if (ruleDone) said.push(ruleEnded ? "rule ended at its look" : "rule already updated tonight");
    else try {
      const u = await ruleRun(sql, now);
      said.push(`rule ${Object.entries(u.wrote).map(([g, w]) => `${g} ${w.update ? "updated" : "kept"}, ${w.blends} blends`).join("; ")}`);
    } catch (e) {
      failed = true;
      said.push(`rule shadow failed: ${why(e, 120)}`);
    }
    // One block that fails is said and tried again at the next ask; the others still run.
    for (const [key, store] of NIGHT_BLOCKS) {
      if (n.row?.blocks.has(key)) said.push(`${key} block stored`);
      else try {
        said.push((await store(sql, now, n)).note);
      } catch (e) {
        failed = true;
        said.push(`${key} block failed: ${why(e, 120)}`);
      }
    }
    const note = `algo engine night ${n.night}: ${said.join("; ")}`;
    if (!failed) await heartbeat(sql, now, n.night, note);
    return note;
  } catch (e) {
    return `algo engine failed: ${why(e, 160)}`;
  }
}
