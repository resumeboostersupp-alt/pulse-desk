// algo11: the one route of looks (GET /api/jobs?mode=looks[&dry=1][&id=<register entry>], cron secret, database window).
// Every look an engine route reads goes through here: algo7's (January), algo8's (the shadows and their family), algo9's
// (the morning chance), the eight this round gave a judge, and the older entries judged once in February and March. The
// older mode names answer their own part of it. Before a look's day, or while its rows are short, counts only; a due look
// is read once and kept; dry=1 writes nothing and reads no settlement.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Gate } from "../algo7/looks.ts";
import { algo7Looks, readLooks, type Counts, type LookOpts } from "../algo7/looks.server.ts";
import { algo8Looks } from "../algo8/looks.server.ts";
import { algo9Looks } from "../algo9/looks.server.ts";
import { eightJudges, type EightCounts } from "./eight.server.ts";
import { olderJudges, type OlderDeps } from "./older.server.ts";
import { readOnce } from "./once.server.ts";

const NOTE = "Counts only until a look is due; a due look is read once and kept. Next step: save this answer and run scripts/algo7-look.mjs <file>; it gives the row or the verdict to commit.";
export type AnyLook = { registerId: string; part?: string; counts: Counts & Partial<EightCounts>; gate: Gate; look: { date: string; cell: { rows: number } } | null };

/** This round's part: the eight and the older ones. */
export async function algo11Looks(sql: Sql, now: number = Date.now(), opts: LookOpts & OlderDeps = {}) {
  const eight = eightJudges(sql, now);
  const { today, entries } = await readLooks(sql, eight.looks, now, opts);
  const judged = await readOnce(sql, [...eight.once, ...olderJudges(sql, now, opts)], now, opts);
  return { ok: true, dry: opts.dry === true, today, entries: [...entries, ...judged] as Array<(typeof entries)[number] | (typeof judged)[number]>, note: NOTE };
}

export const LOOK_ROUTES = { "algo7-looks": algo7Looks, "algo8-looks": algo8Looks, "algo9-looks": algo9Looks } as const;
export type LookRoute = keyof typeof LOOK_ROUTES | "looks";
export const isLookRoute = (mode: string): mode is LookRoute => mode === "looks" || Object.hasOwn(LOOK_ROUTES, mode);

/** Every look, by date. A part that fails is named and the others still answer. */
export async function allLooks(sql: Sql, now: number = Date.now(), opts: LookOpts & OlderDeps = {}) {
  const entries: AnyLook[] = [], failed: string[] = [];
  let family: unknown = null;
  for (const [name, read] of [...Object.entries(LOOK_ROUTES), ["algo11", algo11Looks]] as Array<[string, typeof algo11Looks]>) {
    try {
      const r = await read(sql, now, opts);
      entries.push(...(r.entries as AnyLook[]));
      if ("family" in r) family = r.family;
    } catch (e) {
      failed.push(`${name}: ${e instanceof Error ? e.message.slice(0, 200) : "unknown"}`);
    }
  }
  entries.sort((a, b) => ((a.gate.date ?? "9") < (b.gate.date ?? "9") ? -1 : (a.gate.date ?? "9") > (b.gate.date ?? "9") ? 1 : 0));
  return { ok: failed.length === 0, dry: opts.dry === true, today: new Date(now).toISOString().slice(0, 10), ...(failed.length ? { failed } : {}), entries, family: opts.only ? null : family, note: NOTE };
}

/** What a look route answers: the whole, or an older name's own part. */
export const answerLooks = (sql: Sql, mode: LookRoute, now: number, opts: LookOpts & OlderDeps) => (mode === "looks" ? allLooks(sql, now, opts) : LOOK_ROUTES[mode](sql, now, opts));
