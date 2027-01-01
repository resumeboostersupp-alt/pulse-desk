// algo11: the one route of looks (GET /api/jobs?mode=looks[&dry=1][&id=<register entry>], cron secret, database window).
// Every look an engine route reads goes through here: algo7's (January), algo8's (the shadows and their family), algo9's
// (the morning chance), the eight this round gave a judge, and the older entries judged once in February and March, and algo12's (03-01 to 04-07). The
// older mode names answer their own part of it. Before a look's day, or while its rows are short, counts only; a due look
// is read once and kept; dry=1 writes nothing and reads no settlement.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Gate } from "../algo7/looks.ts";
import { algo7Looks, readLooks, type Counts, type LookOpts } from "../algo7/looks.server.ts";
import { algo8Looks } from "../algo8/looks.server.ts";
import { algo9Looks } from "../algo9/looks.server.ts";
import { algo12Judges } from "../algo12/judges.server.ts";
import { uncalledJudges } from "../algo12/uncalled.server.ts";
import { designOf } from "../bp7/sequential.ts";
import { eightJudges } from "./eight.server.ts";
import { quoteJudge } from "../algo21/btc-quote.server.ts";
import { algo22More } from "../algo22/more.server.ts";
import { algo22Judges } from "../algo22/judges.server.ts";
import { algo23Judges } from "../algo23/judges.server.ts";
import { scoreJudges } from "../algo29/judge.server.ts";
import { coinJudge } from "../kpm158/judge.server.ts";
import { nbaJudge } from "../card7/judge.server.ts";
import { weatherJudge } from "../card13/judge.server.ts";
import { buysJudge } from "../card5/judge.server.ts";
import { shareJudges } from "../kpm193/judge.server.ts";
import { nflJudge } from "../card8/judge.server.ts";
import { mlbJudge } from "../card10/judge.server.ts";
import { cardJudges } from "../kpm157/judge.server.ts";
import { lineJudge } from "../kpm166/judge.server.ts";
import { explosiveJudges } from "../audit37/explosive-judge.server.ts";
import { companionJudge } from "../audit38/companion-judge.server.ts";
import { percentileJudge } from "../audit38/percentiles-judge.server.ts";
import { filingsForwardJudges } from "../filings/forward-judge.server.ts";
import { newsJudges } from "../audit34/news-judge.server.ts";
import { mediaJudges } from "../audit35/media-judge.server.ts";
import { crowdJudges } from "../audit36/crowd-judge.server.ts";
import { recordJudges } from "../audit36/records-judge.server.ts";
import { stockJudges } from "../audit36/stocks-judge.server.ts";
import { dayOfJudges } from "../wx2/day-of-judge.server.ts";
import { marksCount } from "../wx2/marks-count.server.ts";
import { olderJudges, type OlderDeps } from "./older.server.ts";
import { readOnce, UNREAD } from "./once.server.ts";

const NOTE = "Counts only until a look is due; a due look is read once and kept. Next step: save this answer and run scripts/algo7-look.mjs <file>; it gives the row or the verdict to commit.";
export type AnyLook = { registerId: string; part?: string; counts: Counts; gate: Gate; look: { date: string; cell: { rows: number } } | null };

/** This round's part: the eight and the older ones. `withinDays` (the night's step): only looks that near, or that may open early, so far-off entries cost no read. */
export async function algo11Looks(sql: Sql, now: number = Date.now(), opts: LookOpts & OlderDeps & { withinDays?: number } = {}) {
  const eight = eightJudges(sql, now), until = opts.withinDays == null ? "9" : new Date(now + opts.withinDays * 86_400_000).toISOString().slice(0, 10);
  const { today, entries } = await readLooks(sql, [...eight.looks, coinJudge(sql), lineJudge(sql)].filter((l) => designOf(l.entry).checkpoints[0].date <= until), now, opts);
  const judged = await readOnce(sql, [...eight.once, ...olderJudges(sql, now, opts), ...algo12Judges(sql, now), ...uncalledJudges(sql, now), quoteJudge(sql, now), buysJudge(sql, now), ...shareJudges(sql, now), ...algo22Judges(sql, now), ...algo22More(sql, now), ...algo23Judges(sql, now), ...filingsForwardJudges(sql, now), ...newsJudges(sql), ...mediaJudges(sql), ...stockJudges(sql, now), ...crowdJudges(sql), ...recordJudges(sql), ...explosiveJudges(sql, now), ...percentileJudge(sql), ...companionJudge(sql), ...scoreJudges(sql, now), ...nbaJudge(sql, now), ...nflJudge(sql, now), ...mlbJudge(sql, now), ...weatherJudge(sql, now), ...dayOfJudges(sql), ...marksCount(sql, now, opts.dry === true), ...cardJudges(sql, now)].filter((e) => e.date <= until || e.early), now, opts);
  return { ok: true, dry: opts.dry === true, today, entries: [...entries, ...judged] as Array<(typeof entries)[number] | (typeof judged)[number]>, note: NOTE };
}

export const LOOK_ROUTES = { "algo7-looks": algo7Looks, "algo8-looks": algo8Looks, "algo9-looks": algo9Looks } as const;
/** Every part, under the name that reads it. */
type Reader = (sql: Sql, now?: number, opts?: LookOpts & OlderDeps) => Promise<{ entries: readonly AnyLook[]; family?: unknown }>;
export const LOOK_PARTS: ReadonlyArray<readonly [route: string, read: Reader]> = [["algo7-looks", algo7Looks], ["algo8-looks", algo8Looks], ["algo9-looks", algo9Looks], ["looks", algo11Looks]];
export type LookRoute = keyof typeof LOOK_ROUTES | "looks";
export const isLookRoute = (mode: string): mode is LookRoute => mode === "looks" || Object.hasOwn(LOOK_ROUTES, mode);

/** Every look, by date. A part that fails is named and the others still answer. */
export async function allLooks(sql: Sql, now: number = Date.now(), opts: LookOpts & OlderDeps = {}) {
  const entries: AnyLook[] = [], failed: string[] = [];
  let family: unknown = null;
  for (const [name, read] of LOOK_PARTS) {
    try {
      const r = await read(sql, now, opts);
      entries.push(...r.entries);
      failed.push(...new Set(r.entries.filter((e) => e.gate.why.startsWith(UNREAD)).map((e) => `${e.registerId} ${e.gate.why}`)));
      if (r.family !== undefined) family = r.family;
    } catch (e) {
      failed.push(`${name}: ${e instanceof Error ? e.message.slice(0, 200) : "unknown"}`);
    }
  }
  entries.sort((a, b) => ((a.gate.date ?? "9") < (b.gate.date ?? "9") ? -1 : (a.gate.date ?? "9") > (b.gate.date ?? "9") ? 1 : 0));
  return { ok: failed.length === 0, dry: opts.dry === true, today: new Date(now).toISOString().slice(0, 10), ...(failed.length ? { failed } : {}), entries, family: opts.only ? null : family, note: NOTE };
}

/** What a look route answers: the whole, or an older name's own part. */
export const answerLooks = (sql: Sql, mode: LookRoute, now: number, opts: LookOpts & OlderDeps) => (mode === "looks" ? allLooks(sql, now, opts) : LOOK_ROUTES[mode](sql, now, opts));
