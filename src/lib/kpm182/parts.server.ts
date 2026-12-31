// kpm182: a count over every stored rule, taken in parts. As one statement over two whole tables it gave no answer in 100 s on 2026-12-31.
// Each call reads on by the table's own key for some seconds, keeps where it stands in one kv row, and says whether it is done; the next
// call goes on from there. A part cut off is read again whole, so nothing is counted twice or left out.
import type { Sql } from "../db.ts";

export const PARTS = {
  /** No new part is begun after this; a part still unanswered at `leaveMs` is left, and read again at the next call. */
  budgetMs: 12_000, leaveMs: 17_000,
  first: 500, least: 100, most: 4000,
  /** A part over `slowMs` halves the next one, a part under `quickMs` doubles it. */
  slowMs: 3000, quickMs: 1000,
  /** A finished count is given again for this long; one left unfinished for longer than `oldMs` is begun again. */
  keepMs: 60 * 60_000, oldMs: 2 * 60 * 60_000,
  examples: 25,
} as const;
export type Tallied = Record<string, unknown> & { venue: string; kind: string };
export type Example = { venue: string; id: string; more: unknown; at: string };
export type Part = { read: number; last: { venue: string; id: string } | null; rows: Tallied[]; examples: Example[] };
export type Progress = { v: 1; startedAt: string; lastAt: string; done: boolean; from: { venue: string; id: string }; size: number; rulesRead: number; parts: number; ms: number; slowestPartMs: number; rows: Tallied[]; examples: Example[] };

/** Two tallies as one: numbers add up by site and kind. */
export function addUp(a: readonly Tallied[], b: readonly Tallied[]): Tallied[] {
  const by = new Map(a.map((r) => [`${r.venue}|${r.kind}`, { ...r }]));
  for (const r of b) {
    const k = `${r.venue}|${r.kind}`, had = by.get(k);
    by.set(k, had ? { ...had, ...Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === "number").map(([n, v]) => [n, Number(had[n] ?? 0) + (v as number)])) } : { ...r });
  }
  return [...by.values()].sort((x, y) => x.venue.localeCompare(y.venue) || Number(y.stored) - Number(x.stored) || x.kind.localeCompare(y.kind));
}
const newest = (a: readonly Example[], b: readonly Example[]) => [...a, ...b].sort((x, y) => y.at.localeCompare(x.at) || x.id.localeCompare(y.id)).slice(0, PARTS.examples);

export async function keptCount(sql: Sql, key: string): Promise<Progress | null> {
  const [r] = (await sql.query(`select value from kv where key = $1`, [key])) as Array<{ value: unknown }>, v = (typeof r?.value === "string" ? JSON.parse(r.value) : r?.value) as Progress | undefined;
  return v?.v === 1 ? v : null;
}
type Opts = { fresh?: boolean; clock?: () => number; /** Tests only. */ size?: number };
export async function countOn(sql: Sql, key: string, part: (from: Progress["from"], limit: number) => Promise<Part>, opts: Opts = {}): Promise<{ progress: Progress; failed: string | null }> {
  const clock = opts.clock ?? Date.now, t0 = clock(), had = opts.fresh ? null : await keptCount(sql, key).catch(() => null), age = had ? t0 - Date.parse(had.lastAt) : NaN;
  if (had?.done && age >= 0 && age < PARTS.keepMs) return { progress: had, failed: null };
  let p: Progress = had && !had.done && age >= 0 && age < PARTS.oldMs ? had : { v: 1, startedAt: new Date(t0).toISOString(), lastAt: new Date(t0).toISOString(), done: false, from: { venue: "", id: "" }, size: opts.size ?? PARTS.first, rulesRead: 0, parts: 0, ms: 0, slowestPartMs: 0, rows: [], examples: [] };
  let failed: string | null = null;
  while (!p.done && clock() - t0 < PARTS.budgetMs) {
    const began = clock();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const got = await Promise.race([part(p.from, p.size), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`a part of ${p.size} rules took too long and is read again at the next call`)), Math.max(1000, PARTS.leaveMs - (began - t0))); })]);
      const ms = clock() - began, size = opts.size ?? Math.max(PARTS.least, Math.min(PARTS.most, ms > PARTS.slowMs ? Math.floor(p.size / 2) : ms < PARTS.quickMs ? p.size * 2 : p.size));
      p = { ...p, lastAt: new Date(clock()).toISOString(), done: got.read < p.size, from: got.last ?? p.from, size, rulesRead: p.rulesRead + got.read, parts: p.parts + 1, ms: p.ms + ms, slowestPartMs: Math.max(p.slowestPartMs, ms), rows: addUp(p.rows, got.rows), examples: newest(p.examples, got.examples) };
    } catch (e) {
      failed = String(e instanceof Error ? e.message : e).slice(0, 200);
      p = { ...p, size: Math.max(PARTS.least, Math.floor(p.size / 2)) };
      break;
    } finally {
      clearTimeout(timer);
    }
  }
  await sql.query(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`, [key, JSON.stringify(p)]).catch((e: unknown) => { failed ??= `where the count stands could not be kept: ${String(e).slice(0, 120)}`; });
  return { progress: p, failed };
}
