// algo2 (the learning engine, round 2 of 175; brief item 1): the engine's nightly trigger, as the collector step
// "algo engine" in the house lane (src/lib/jobs/lanes.ts). No workflow file: the Watch job (collect.yml) already calls the
// house lane twice an hour inside the database window. The step does nothing until 00:30Z of a UTC day (after the 00:08Z
// ledger write and its grades), then, once that night: the engine's scan (algo1Run: one algo_nightly row, its proposals and
// track record, only while kv algo-engine is on) and the registered learning rule's shadow update (rule.server.ts), then
// (algo3) the night's closing line value, skeptic and edge block (algo3/engine.server.ts), then (algo4) closing line value
// v2 and the conformal intervals (algo4/engine.server.ts), then (algo5) the missing-input read and the stock records'
// watch (algo5/engine.server.ts), then (algo6) the second stock watch and the idea kinds, then (algo7) the
// counts of the January 2027 looks and each look once when it is due, then (algo8) the same for the later looks of 2027
// and the age of our Weather forecasts, then (algo9) the same for the morning Weather chance, then the health copy kv
// feed:algo-engine (source-watch.ts judges it against a 36-hour max age). Every later ask that night answers
// from one read. It proposes only: nothing here changes a shown chance, pick, page or register entry. Never throws.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import { algoEngineOn, algo1Run } from "../algo1/engine.server.ts";
import { algo2Params as P, learningRule as R } from "./params.ts";
import { ruleRun } from "./rule.server.ts";
import { algo3Store } from "../algo3/engine.server.ts";
import { algo3Params as A3 } from "../algo3/params.ts";
import { algo4Store } from "../algo4/engine.server.ts";
import { algo4Params as A4 } from "../algo4/params.ts";
import { algo5Store } from "../algo5/engine.server.ts";
import { algo5Params as A5 } from "../algo5/params.ts";
import { algo6Store } from "../algo6/engine.server.ts";
import { algo6Params as A6 } from "../algo6/params.ts";
import { algo7Store } from "../algo7/engine.server.ts";
import { algo7Params as A7 } from "../algo7/params.ts";
import { algo8Store } from "../algo8/engine.server.ts";
import { algo8Params as A8 } from "../algo8/params.ts";
import { algo9Store } from "../algo9/engine.server.ts";
import { algo9Params as A9 } from "../algo9/params.ts";

/** Whether the night's run is due at `now`: from minute runAfterMinuteUtc of the UTC day on. */
export const nightDue = (now: number) => (now % 86_400_000) / 60_000 >= P.runAfterMinuteUtc;

export async function heartbeat(sql: Sql, now: number, night: string, note: string) {
  const value = { at: new Date(now).toISOString(), every: 86_400_000, night, note: note.slice(0, 300) };
  await sql`insert into kv (key, value, at) values (${P.heartbeatKey}, ${JSON.stringify(value)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
}

/** The collector step. Its note never holds a failure word unless the engine or the rule threw. */
export async function runAlgoNightly(sql: Sql, now: number = Date.now()): Promise<string> {
  const night = new Date(now).toISOString().slice(0, 10);
  if (!nightDue(now)) return `algo engine: nothing due until 00:${String(P.runAfterMinuteUtc).padStart(2, "0")}Z`;
  try {
    if (!(await algoEngineOn(sql))) return "algo engine waits: the switch is off (mode=algo-engine-on)";
    const [scanDone] = await sql<{ n: number }>`select count(*)::int as n from algo_nightly where night = ${night}::date`;
    // Before migration 0356 runs the rule's table is missing: the scan still runs and the note says why the rule waits.
    const ruleDone = await sql<{ n: number }>`select count(*)::int as n from algo_rule_weights where night = ${night}::date and version = ${R.version}`.then((r) => Number(r[0]?.n ?? 0), () => null);
    // algo3: the night's CLV, skeptic and edge block is stored inside the night's own row (summary->'algo3').
    const a3Done = await sql<{ has: boolean }>`select (summary -> ${A3.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`.then((r) => r[0]?.has === true, () => false);
    // algo4: closing line value v2 and the conformal intervals, stored the same way (summary->'algo4').
    const a4Done = await sql<{ has: boolean }>`select (summary -> ${A4.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`.then((r) => r[0]?.has === true, () => false);
    // algo5: the missing-input read and the stock records, stored the same way (summary->'algo5').
    const a5Done = await sql<{ has: boolean }>`select (summary -> ${A5.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`.then((r) => r[0]?.has === true, () => false);
    // algo6: buys7's record, impossible company figures and the idea kinds, stored the same way (summary->'algo6').
    const a6Done = await sql<{ has: boolean }>`select (summary -> ${A6.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`.then((r) => r[0]?.has === true, () => false);
    // algo7: the counts of the January 2027 looks, stored the same way (summary->'algo7').
    const a7Done = await sql<{ has: boolean }>`select (summary -> ${A7.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`.then((r) => r[0]?.has === true, () => false);
    // algo8: the counts of the later 2027 looks and the age of our Weather forecasts, stored the same way (summary->'algo8').
    const a8Done = await sql<{ has: boolean }>`select (summary -> ${A8.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`.then((r) => r[0]?.has === true, () => false);
    const a9Done = await sql<{ has: boolean }>`select (summary -> ${A9.summaryKey}) is not null as has from algo_nightly where night = ${night}::date`.then((r) => r[0]?.has === true, () => false);
    if (Number(scanDone?.n ?? 0) >= 1 && (ruleDone == null || ruleDone >= R.groups.length) && a3Done && a4Done && a5Done && a6Done && a7Done && a8Done && a9Done) return `algo engine: done today (night ${night})${ruleDone == null ? "; the rule waits for migration 0356" : ""}`;
    const scan = await algo1Run(sql, now);
    let rule = ruleDone != null && ruleDone >= R.groups.length ? "rule already updated tonight" : "the rule waits for migration 0356";
    // algo3: a night whose scan and rule are stored but whose algo3 block is not re-runs only the block.
    if (ruleDone != null && ruleDone < R.groups.length) try {
      const r = await ruleRun(sql, now);
      rule = `rule ${Object.entries(r.wrote).map(([g, w]) => `${g} ${w.update ? "updated" : "kept"}, ${w.blends} blends`).join("; ")}`;
    } catch (e) {
      rule = `rule shadow failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
    }
    let a3 = "algo3 block stored";
    if (!a3Done) try {
      a3 = (await algo3Store(sql, now)).note;
    } catch (e) {
      a3 = `algo3 block failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
    }
    let a4 = "algo4 block stored";
    if (!a4Done) try {
      a4 = (await algo4Store(sql, now)).note;
    } catch (e) {
      a4 = `algo4 block failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
    }
    let a5 = "algo5 block stored";
    if (!a5Done) try {
      a5 = (await algo5Store(sql, now)).note;
    } catch (e) {
      a5 = `algo5 block failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
    }
    let a6 = "algo6 block stored";
    if (!a6Done) try {
      a6 = (await algo6Store(sql, now)).note;
    } catch (e) {
      a6 = `algo6 block failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
    }
    let a7 = "algo7 block stored";
    if (!a7Done) try {
      a7 = (await algo7Store(sql, now)).note;
    } catch (e) {
      a7 = `algo7 block failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
    }
    let a8 = "algo8 block stored";
    if (!a8Done) try {
      a8 = (await algo8Store(sql, now)).note;
    } catch (e) {
      a8 = `algo8 block failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
    }
    let a9 = "algo9 block stored";
    if (!a9Done) try {
      a9 = (await algo9Store(sql, now)).note;
    } catch (e) {
      a9 = `algo9 block failed: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`;
    }
    const note = `algo engine night ${night}: ${"tries" in scan ? `${scan.tries} tries, ${scan.proposals} proposals, ${scan.flags} flags` : "scan already stored"}; ${rule}; ${a3}; ${a4}; ${a5}; ${a6}; ${a7}; ${a8}; ${a9}`;
    if (!rule.includes("failed") && !a3.includes("failed") && !a4.includes("failed") && !a5.includes("failed") && !a6.includes("failed") && !a7.includes("failed") && !a8.includes("failed") && !a9.includes("failed")) await heartbeat(sql, now, night, note);
    return note;
  } catch (e) {
    return `algo engine failed: ${e instanceof Error ? e.message.slice(0, 160) : "unknown"}`;
  }
}
