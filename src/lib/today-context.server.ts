// Read for the two Today's 10 context columns (u10explode2 stage b). Store only: the small_deals table the "small
// deals" step fills and the stored tightest-Bollinger view. At most 60 symbols a call.
import type { Sql } from "./db.ts";
import { BB_VIEW_KEY, type BbView } from "./bb-squeeze.ts";
import { listOf } from "./smalldeals/deals-view.ts";
import type { DealClass } from "./smalldeals/classify.ts";
import { DEAL_DAYS, bbPlaces, type Context, type ContextView, type DealFact } from "./today-context.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
type DealDb = { symbol: string; filed: string; cls: string; confidence: string; form: string };

export async function readTodayContext(sql: Sql, symbols: readonly string[], now: Date = new Date()): Promise<ContextView> {
  const syms = [...new Set(symbols.map((s) => String(s).trim().toUpperCase()).filter((s) => /^[A-Z0-9.-]{1,12}$/.test(s)))].slice(0, 60);
  const since = new Date(now.getTime() - DEAL_DAYS * 86_400_000).toISOString().slice(0, 10);
  const deals: DealDb[] = syms.length
    ? await sql<DealDb>`
        select symbol, filed::text as filed, cls, confidence, form from small_deals
        where symbol = any(${syms}::text[]) and filed >= ${since}::date order by filed desc, accession`
    : [];
  const [bbRow] = await sql<{ value: unknown }>`select value from kv where key = ${BB_VIEW_KEY}`;
  const bb = bbRow ? asJson<BbView>(bbRow.value) : null;
  const places = bbPlaces(bb);
  const rows: Record<string, Context> = {};
  for (const s of syms) rows[s] = { deals: [], bb: places.get(s) ?? null };
  for (const d of deals) {
    const cls = d.cls as DealClass;
    const fact: DealFact = { filed: String(d.filed).slice(0, 10), cls, list: listOf(cls), confidence: d.confidence === "firm" ? "firm" : "possible", form: d.form };
    rows[d.symbol]?.deals.push(fact);
  }
  return { day: now.toISOString().slice(0, 10), bbDay: bb?.day ?? null, bbKept: bb?.rows.length ?? 0, rows };
}
