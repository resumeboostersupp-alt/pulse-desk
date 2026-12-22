// ratings6: the job of 2026-12-22-ratings6-lag-short-forward (/api/jobs?mode=ratings6-lag-short-grade, write window
// only; dry=1 writes nothing). Store only: it reads the likely-laggard lists the learn2 job wrote (estimates kind
// learn2-laggard-list) and closes_daily, and writes one row per graded list (estimates kind ratings6-lag-short, on
// conflict nothing), the record in kv ratings6-lag-short-record, and the judgement once when due.
import type { Sql } from "../db.ts";
import { sessionAfter } from "../signals/forward.ts";
import { LIST_KIND } from "../learn/laggard.ts";
import * as L from "./lag-short.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
type Detail = { day: string; rows?: L.ListRow[]; placebo?: L.ListRow[]; skipped?: boolean };

export async function runLagShortGrade(sql: Sql, opts: { now?: Date; dry?: boolean; budgetMs?: number } = {}): Promise<{ ok: true; dry: boolean; graded: number; waiting: number; lists: number; record: L.ShortRecord; judged: string | null; note: string }> {
  const now = opts.now ?? new Date();
  const until = Date.now() + (opts.budgetMs ?? 30_000);
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const stored = latest?.day ? String(latest.day).slice(0, 10) : null;
  const lists = await sql<{ slot: string; detail: unknown }>`select slot, detail from estimates where kind = ${LIST_KIND} and subject = 'stocks' order by slot`;
  const done = new Set((await sql<{ slot: string }>`select slot from estimates where kind = ${L.LS.kind} and subject = 'stocks'`).map((r) => r.slot));
  let graded = 0, waiting = 0;
  const fresh: L.ShortOutcome[] = [];
  for (const row of lists) {
    const d = asJson<Detail>(row.detail);
    if (d.skipped || !d.rows || done.has(row.slot)) continue;
    const h = sessionAfter(d.day, L.LS.horizon);
    if (!stored || h > stored) { waiting++; continue; }
    if (Date.now() > until) break;
    const symbols = [...new Set([...d.rows.map((r) => r[0]), ...(d.placebo ?? []).map((r) => r[0]), "SPY"])];
    const at0 = await sql<{ symbol: string; c: number }>`select symbol, close * adj_factor as c from closes_daily where symbol = any(${symbols}::text[]) and day = ${d.day}::date`;
    const at1 = await sql<{ symbol: string; c: number }>`select distinct on (symbol) symbol, close * adj_factor as c from closes_daily where symbol = any(${symbols}::text[]) and day > ${d.day}::date and day <= ${h}::date order by symbol, day desc`;
    const [spyEnd] = await sql<{ c: number }>`select close * adj_factor as c from closes_daily where symbol = 'SPY' and day = ${h}::date`;
    const by = new Map<string, [number | null, number | null]>(symbols.map((s) => [s, [null, null]]));
    for (const r of at0) by.get(r.symbol)![0] = Number(r.c);
    for (const r of at1) by.get(r.symbol)![1] = Number(r.c);
    const spy0 = by.get("SPY")?.[0];
    if (!spyEnd || !(spy0 != null && spy0 > 0)) { waiting++; continue; }
    const out = L.gradeShort(d.day, d.rows, d.placebo ?? [], by, [spy0, Number(spyEnd.c)]);
    fresh.push(out);
    if (!opts.dry) await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit, outcome)
      values (${L.LS.kind}, ${"stocks"}, ${d.day}, ${new Date(Date.parse(`${h}T21:00:00Z`)).toISOString()}::timestamptz, ${out.labelled}::float8, ${JSON.stringify({ registerId: L.LS.registerId, day: d.day, parent: LIST_KIND })}::jsonb, now(), ${out.S == null ? null : out.S > 0}, ${JSON.stringify(out)}::jsonb)
      on conflict (kind, subject, slot) do nothing`;
    graded++;
  }
  const kept = (await sql<{ outcome: unknown }>`select outcome from estimates where kind = ${L.LS.kind} and subject = 'stocks' order by slot`).map((r) => asJson<L.ShortOutcome>(r.outcome));
  const all = opts.dry ? [...kept, ...fresh] : kept;
  const record = L.shortRecord(all);
  let judged: string | null = null;
  if (!opts.dry) {
    await sql`insert into kv (key, value, at) values (${L.LS.recordKey}, ${JSON.stringify({ ...record, at: now.toISOString(), waiting })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    const today = now.toISOString().slice(0, 10);
    const [have] = await sql<{ value: unknown }>`select value from kv where key = ${L.LS.verdictKey}`;
    if (!have && L.isDue(today, record.lists)) {
      const j = L.judgeShort(all, today);
      await sql`insert into kv (key, value, at) values (${L.LS.verdictKey}, ${JSON.stringify(j)}::jsonb, now()) on conflict (key) do nothing`;
      judged = j.verdict;
    }
  }
  return { ok: true, dry: !!opts.dry, graded, waiting, lists: lists.length, record, judged, note: `likely-laggard short: ${graded} list(s) ${opts.dry ? "would be graded" : "graded"}, ${waiting} waiting, ${record.lists} graded in all${judged ? `; judged once: ${judged}` : ""}` };
}
