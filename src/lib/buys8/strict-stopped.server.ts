// buys8: grades the strict BUY's lists with companies that stop trading left in (strict-stopped.ts). Runs right after the
// strict record in the learn5-card call of learn1-ratings.yml. Store only. Its notes and kv card hold counts, never a
// return: the returns are read at the registered looks only.
import type { Sql } from "../db.ts";
import { sessionsBetween } from "../nyse-calendar.ts";
import { sessionAfter } from "../signals/forward.ts";
import { dueDay, noPricesNote } from "../audit37/due-day.ts";
import { S1, STRICT_KIND, type StrictDetail } from "../buys1/strict.ts";
import type { Window } from "../buys7/accel.ts";
import * as T from "./strict-stopped.ts";

const asJson = <T0,>(v: unknown): T0 => (typeof v === "string" ? (JSON.parse(v) as T0) : (v as T0));
const day10 = (v: unknown) => String(v).slice(0, 10);

/** buys7's windows, with the kept closes in place of the live store's where the ticker now belongs to another company or its closes are gone. */
export async function twinWindows(sql: Sql, symbols: readonly string[], day: string, h: string): Promise<Map<string, Window>> {
  const { windowsOf } = await import("../buys7/accel.server.ts");
  const { keptCloses } = await import("./stopped.server.ts");
  const out = await windowsOf(sql, symbols, day, h);
  const page = (s: string) => s.replace(/\./g, "-");
  const kept = await keptCloses(sql, [...new Set(symbols.map(page))], day);
  for (const s of symbols) {
    const k = kept.get(page(s)), w = out.get(s);
    if (!k || w?.renamed) continue;
    const closes = k.d.map((d, i): [string, number] => [d, k.c[i]]).filter(([d, c]) => d >= day && c > 0);
    const inside = closes.filter(([d]) => d <= h), live = w?.closes ?? [];
    // The live store still holds the same company's closes at least as far: its own reading stands.
    if (!inside.length || (live.length >= inside.length && inside.every(([d, c]) => live.some(([x, y]) => x === d && Math.abs(y / c - 1) < 0.02)))) continue;
    out.set(s, { closes: inside, adjusted: k.basis === "adjusted", laterThan: closes.at(-1)![0], splits: w?.splits ?? [] });
  }
  return out;
}

export async function gradeTwins(sql: Sql, o: { stored: string | null; until: number; /** The typed list of unplanned closed days; tests pass their own. */ closed?: ReadonlySet<string> }): Promise<{ graded: number; waiting: number; /** Days later closes have passed and that have none. */ shut?: string[] }> {
  const { spyOn } = await import("../screener-forward.server.ts");
  let graded = 0, waiting = 0;
  const shut = new Set<string>();
  if (!o.stored) return { graded, waiting };
  const rows = await sql<{ id: number; slot: string }>`select l.id, l.slot::text as slot from estimates l where l.kind = ${STRICT_KIND} and l.subject = 'stocks'
    and not exists (select 1 from estimates g where g.kind = ${T.TWIN_KIND} and g.subject = 'stocks' and g.slot = l.slot) order by l.slot`;
  for (const row of rows) {
    const day = day10(row.slot), hd = dueDay(sessionAfter(day, S1.h), o.closed); // kpm185: shut without warning on the last day, the next real session, as in the strict record
    if (hd > o.stored || Date.now() > o.until) { waiting++; continue; }
    const [got] = await sql<{ detail: unknown }>`select detail from estimates where id = ${row.id}`;
    const d = asJson<StrictDetail>(got.detail);
    const windows = await twinWindows(sql, [...new Set([...d.names, ...d.base].map((x) => x[0]))], day, hd);
    if (T.twinWaits(T.twinShare(d, hd, windows), sessionsBetween(hd, o.stored))) { waiting++; continue; }
    const spy = await spyOn(sql, [day, hd]);
    const out = T.gradeTwin(d, hd, windows, [spy.get(day) ?? null, spy.get(hd) ?? null]);
    if (!out) { waiting++; if (hd < o.stored && spy.get(hd) == null) shut.add(hd); continue; }
    await sql`insert into estimates (kind, subject, slot, due_at, graded_at, quoted, outcome, detail)
      values (${T.TWIN_KIND}, 'stocks', ${day}, now(), now(), ${out.rule.n}::float8, ${JSON.stringify(out)}::jsonb, ${JSON.stringify({ registerId: T.TWIN_ID, day })}::jsonb) on conflict (kind, subject, slot) do nothing`;
    graded++;
  }
  return { graded, waiting, ...(shut.size ? { shut: [...shut] } : {}) };
}

export async function twinCard(sql: Sql): Promise<T.TwinCard> {
  const [r] = await sql<Record<string, number>>`select count(*)::int as n, coalesce(sum((outcome->'rule'->'counts'->>'stopped')::int), 0)::int as stopped, coalesce(sum((outcome->'rule'->'counts'->>'renamed')::int), 0)::int as renamed,
    coalesce(sum((outcome->'rule'->'counts'->>'left out')::int), 0)::int as left_out, coalesce(sum((outcome->'base'->'counts'->>'stopped')::int), 0)::int as base from estimates where kind = ${T.TWIN_KIND} and subject = 'stocks'`;
  return { registerId: T.TWIN_ID, graded: Number(r?.n ?? 0), stopped: Number(r?.stopped ?? 0), renamed: Number(r?.renamed ?? 0), leftOut: Number(r?.left_out ?? 0), stoppedInBase: Number(r?.base ?? 0) };
}

/** The learn5-card call's step: grade what is due, keep the counts. */
export async function runTwin(sql: Sql): Promise<string> {
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from closes_daily where symbol = 'SPY'`;
  const g = await gradeTwins(sql, { stored: latest?.day ? day10(latest.day) : null, until: Date.now() + 10_000 });
  const card = await twinCard(sql);
  if (card.graded) await sql`insert into kv (key, value, at) values (${T.TWIN_CARD_KEY}, ${JSON.stringify(card)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `strict BUY's forward record with stopped companies graded: graded ${g.graded}, waiting ${g.waiting}${(g.shut ?? []).map((d) => `; ${noPricesNote(d)}`).join("")}`;
}
