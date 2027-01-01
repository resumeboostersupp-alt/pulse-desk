// sent8: the short readings for the pages, out of the lines the site already works out. No outside host, nothing written.
import type { Sql } from "../db.ts";
import { readSwitch } from "../history/switches.ts";
import { buildLines, pageLines } from "../sent4/lines.server.ts";
import { buildSaid, pageSaid } from "../sent7/said.server.ts";
import { noneSaid, oneLines, restOf, usualSaid, type OneLine } from "./one.ts";

/** Null while its switch, or the one of the lines it rests on, is off. A line that is off elsewhere is not in it. */
export async function pageOne(sql: Sql, now: number = Date.now()): Promise<OneLine[] | null> {
  if (!(await readSwitch(sql, "one-reading"))) return null;
  const lines = await pageLines(sql, now);
  return lines ? oneLines(lines, (await pageSaid(sql, now))?.managers ?? [], now) : null;
}
/** What the page would say with the other switches as they stand, whether or not this one is on. */
export async function dryOne(sql: Sql, now: number = Date.now()) {
  const on = { oneReading: await readSwitch(sql, "one-reading"), fearLines: await readSwitch(sql, "fear-lines"), moodDaysLines: await readSwitch(sql, "mood-days-lines"), saidLines: await readSwitch(sql, "said-lines"), managersSurvey: await readSwitch(sql, "managers-survey") };
  const { lines } = await buildLines(sql, now, on.moodDaysLines), managers = on.saidLines ? (await buildSaid(sql, now)).managers : [];
  const all = oneLines(lines, managers, now), odd = all.filter((l) => l.state === "unusual");
  return { on, unusual: odd.map((l) => ({ id: l.id, said: l.said, rest: restOf(l) })), usual: usualSaid(all), none: noneSaid(all) };
}
