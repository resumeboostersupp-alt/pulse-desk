// audit26: /api/collect?only=audit26&step=records (read-only, database window only). Selects: the newest squeeze-v1
// records (estimates kind squeeze-watch-day), the stored closes of their scored stocks that session (screen_days, and
// universe_names where its price is for that session), kv cheap-context's chartsFor, and the newest Explosive forward
// days (kv explosive-day:*). Writes nothing.
import type { Sql } from "../db.ts";
import { forwardLines, recordLines, type CloseRow, type ForwardDay, type V1Record } from "./records.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export async function readRecords(sql: Sql, opts: { n?: number } = {}): Promise<Record<string, unknown>> {
  const n = Math.min(30, Math.max(1, Math.floor(opts.n ?? 12)));
  const rows = await sql<{ slot: string; made_at: string; detail: unknown }>`select slot::text as slot, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as made_at, detail from estimates where kind = 'squeeze-watch-day' order by slot desc limit ${n}`;
  const recs: V1Record[] = rows.map((r) => ({ slot: String(r.slot).slice(0, 10), madeAt: r.made_at, detail: asJson<V1Record["detail"]>(r.detail) ?? {} }));
  const pairs = recs.flatMap((r) => (r.detail.scored ?? []).map(([s]) => [s, r.slot] as const));
  const closes: CloseRow[] = [];
  for (let i = 0; i < pairs.length; i += 500) {
    const part = pairs.slice(i, i + 500);
    const got = await sql.query<{ symbol: string; day: string; close: number }>(
      `select t.s as symbol, t.d::text as day, coalesce(sd.close, case when u.price_day = t.d then u.price end) as close
         from unnest($1::text[], $2::date[]) as t(s, d)
         left join screen_days sd on sd.symbol = t.s and sd.day = t.d
         left join universe_names u on u.symbol = t.s
        where coalesce(sd.close, case when u.price_day = t.d then u.price end) is not null`,
      [part.map((p) => p[0]), part.map((p) => p[1])],
    );
    for (const g of got) closes.push({ symbol: g.symbol, day: String(g.day).slice(0, 10), close: Number(g.close) });
  }
  const [cf] = await sql<{ cf: unknown }>`select value->'chartsFor' as cf from kv where key = 'cheap-context'`;
  const [dl] = await sql<{ value: unknown }>`select value from kv where key = 'explosive-days'`;
  const days = (dl ? asJson<string[]>(dl.value) : []).slice(-n);
  const fw = days.length ? await sql<{ value: unknown }>`select value from kv where key = any(${days.map((d) => `explosive-day:${d}`)}::text[])` : [];
  const fwDays = fw.map((r) => asJson<ForwardDay>(r.value)).filter((d) => d && d.day).sort((a, b) => (a.day < b.day ? 1 : -1));
  return {
    ok: true,
    chartsFor: cf?.cf == null ? null : asJson<unknown>(cf.cf),
    squeezeV1: recordLines(recs, closes),
    explosiveForward: forwardLines(fwDays),
    note: "Descriptive (register 2026-12-26-audit26-squeeze-under10-chart-for-session). squeezeV1: each record's rows left out as 'chart not for this session', the Under $10 charts still due when it was written (null before the amendment), and its scored prices against the session's stored close (screen_days, else universe_names when its price is that session's; within 0.1% is the same). explosiveForward: H2/H5 rows whose session had no daily bar in Yahoo's answer (left out of both tallies, never scored on another session).",
  };
}
