// audit27: /api/collect?only=audit27&step=weather (read-only, database window only; register
// 2026-12-26-audit27-weather-trace). Selects the Weather rows of the ledger (estimates kind crowd, group Weather, made
// in the last &days= days, default 30, at most 60), the stored board (kv page:weather), its kept inputs (kv
// weather-board-inputs) and the Record page's own Weather pair (ledger-sql.ts crowdPaired). Writes nothing.
import type { Sql } from "../db.ts";
import { crowdPaired } from "../ledger-sql.ts";
import { boardCheck, gradeCheck, ledgerFits, scorePair, type BoardCity, type BoardInputs, type LedgerRow } from "./weather-trace.ts";

const asJson = <T,>(v: unknown): T | null => {
  if (typeof v !== "string") return (v ?? null) as T | null;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
};
const numOrNull = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export async function readWeatherTrace(sql: Sql, opts: { days?: number } = {}): Promise<Record<string, unknown>> {
  const days = Math.min(60, Math.max(1, Math.floor(opts.days ?? 30)));
  const raw = await sql.query<{ subject: string; made_at: string; quoted: number | null; title: string | null; label: string | null; ours: string | null; ours_raw: string | null; corrected_by: string | null; hit: boolean | null; value: string | null; graded: boolean }>(
    `select subject, to_char(made_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as made_at, quoted::float8 as quoted,
       detail->>'title' as title, detail->>'label' as label, detail->>'ours' as ours, detail->>'oursRaw' as ours_raw,
       detail->>'correctedBy' as corrected_by, hit, outcome->>'value' as value, graded_at is not null as graded
     from estimates where kind = 'crowd' and detail->>'group' = 'Weather' and made_at > now() - make_interval(days => $1::int)
     order by made_at, id`,
    [days],
  );
  const rows: LedgerRow[] = raw.map((r) => ({ subject: r.subject, madeAt: r.made_at, title: r.title ?? "", label: r.label ?? "", quoted: numOrNull(r.quoted), ours: numOrNull(r.ours), oursRaw: numOrNull(r.ours_raw), correctedBy: r.corrected_by ?? null, hit: r.hit ?? null, value: numOrNull(r.value), graded: !!r.graded }));
  const kv = await sql.query<{ key: string; value: unknown; at: string }>(`select key, value, to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at from kv where key = any($1::text[])`, [["page:weather", "weather-board-inputs"]]);
  const page = asJson<{ data?: BoardCity[] } | BoardCity[]>(kv.find((r) => r.key === "page:weather")?.value);
  const cities = Array.isArray(page) ? page : Array.isArray(page?.data) ? page!.data! : [];
  const inputs = asJson<BoardInputs>(kv.find((r) => r.key === "weather-board-inputs")?.value);
  const fits = ledgerFits(rows);
  const shown = (await crowdPaired(sql)).find((p) => p.group === "Weather") ?? null;
  return {
    ok: true,
    days,
    ledger: { ...fits, fits: undefined, firstWrite: rows[0]?.madeAt ?? null, lastWrite: rows.at(-1)?.madeAt ?? null },
    grading: gradeCheck(rows),
    score: { ...scorePair(rows), shown, note: "shown is the Record page's pair over every scored row ever written (Climate rows counted as Weather); all and lastWrite are this read's window, Weather rows only." },
    board: { storedAt: kv.find((r) => r.key === "page:weather")?.at ?? null, inputsAt: kv.find((r) => r.key === "weather-board-inputs")?.at ?? null, ...boardCheck(cities, inputs) },
    note: "Descriptive (register 2026-12-26-audit27-weather-trace). ledger: each write's city-day rows re-derived from one ensemble (spread 2.5) and one centre and spread solved from the rows themselves; agree within 0.0005. grading: hit against the settled reading and the row's range. board: the stored board against its kept inputs, only where their read times match.",
  };
}
