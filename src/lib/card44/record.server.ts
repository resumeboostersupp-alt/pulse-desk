// card37 to card41: the record of the made-up $100, a kind at a time. Before a kind's own day it is a count of cards and a date: no
// statement asks for anything else. From that day on it is what the kind's judge wrote when it read the results once
// (kpm157/judge.server.ts through algo11/once.server.ts), copied from the kept answer and never worked out again here. So this file
// never reads how a bet ended, on no day.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { algo11Params } from "../algo11/params.ts";
import type { KeptOnce } from "../algo11/once.server.ts";
import type { Sql } from "../db.ts";
import { hasColumn } from "../game-start.server.ts";
import { readSwitch } from "../kpm156/reading.server.ts";
import { CURVE_PART, GROUPS, type Group } from "./ids.ts";
import { cardCounts, FIND_SWITCH, type CardCount } from "./keep.server.ts";
import type { KindSaid, PartSaid, RecordLine } from "./words.ts";

type Curve = { start: number; end: number; worstFall: number; points: Array<[string, number]>; oneDollarOnEach: number };
type Also = { rows: number; left: Record<string, number>; cameTrue: number | null; meanCost: number | null; everyCard?: Curve };
const json = <T,>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;
const keyOf = (entry: string, part: string) => `${algo11Params.keyPrefix}${entry}#${part}:0`;
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

/** A kind's kept answers in the shape of the page; null until every part of it is written. */
export function saidOf(g: Group, looks: ReadonlyMap<string, KeptOnce>): KindSaid | null {
  const k = GROUPS.find((x) => x.id === g)!, all = k.parts.map((p) => ({ p, look: looks.get(p.part) }));
  const curve = (looks.get(CURVE_PART[g])?.also as Also | undefined)?.everyCard;
  if (all.some((x) => !x.look) || !curve) return null;
  const parts = all.map(({ p, look }): PartSaid & { left: number } => {
    const a = look!.also as Also, v = look!.cell.own?.verdict, left = sum(a.left);
    return { name: p.name, verdict: v === "PASSES" ? "passed" : v === "DID NOT PASS" ? "did not pass" : "too few", counted: a.rows - left, came: a.cameTrue, needed: a.meanCost, left };
  });
  // The judge keeps the money at the end of each day; the day it was gone is the first that ends at nothing or below.
  return { readOn: all[0].look!.date, end: curve.end, worstFall: curve.worstFall, goneOn: curve.points.find(([, m]) => m <= 0)?.[0] ?? null, oneDollar: curve.oneDollarOnEach, points: curve.points, counted: parts.reduce((n, p) => n + p.counted, 0), left: parts.reduce((n, p) => n + p.left, 0), parts: parts.map(({ left: _, ...p }) => p) };
}

/** Every kind in order of its day. Null while the switch is off. */
export async function recordView(sql: Sql, now = Date.now()): Promise<RecordLine[] | null> {
  if (!(await readSwitch(sql, FIND_SWITCH)).on || !(await hasColumn(sql, "card_kept", "turns"))) return null;
  // The judges' day is a UTC day, as algo11/once.server.ts takes it.
  const today = new Date(now).toISOString().slice(0, 10), counts = await cardCounts(sql), due = GROUPS.filter((k) => k.parts[0].on <= today);
  const keys = due.flatMap((k) => k.parts.map((p) => ({ part: p.part, key: keyOf(k.entry, p.part) })));
  const rows = keys.length ? ((await sql.query(`select key, value from kv where key = any($1::text[])`, [keys.map((x) => x.key)])) as Array<{ key: string; value: unknown }>) : [];
  const part = new Map(keys.map((x) => [x.key, x.part])), looks = new Map(rows.map((r) => [part.get(r.key)!, json<KeptOnce>(r.value)]));
  return GROUPS.map((k): RecordLine => {
    const g = k.id as Group, c: CardCount = counts[g] ?? { cards: 0, late: 0 }, said = due.includes(k) ? saidOf(g, looks) : null;
    return { id: g, name: k.name, on: k.parts[0].on, cards: c.cards, late: c.late, due: due.includes(k) && !said, said };
  });
}
