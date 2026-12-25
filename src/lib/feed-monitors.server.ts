// Gathers the feed monitors' inputs from the store (feed-monitors.ts) and keeps the report in kv "feed-monitors".
// Store only: no outside request. Run by the feeds lane's warm step after each warm pass.
import { MONITOR_KEY, runMonitors, SHAPE_ROWS_SQL, type MonitorInputs, type MonitorReport, type ShapeRow } from "./feed-monitors.ts";
import { CONTENT_RULES, CONTENT_SQL, type ContentRow } from "./pipeline8/content-age.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const asObj = (v: unknown): unknown => (typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

async function kept(sql: Sql, key: string): Promise<{ at: number | null; data: unknown } | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${key}`;
  const v = asObj(row?.value) as { at?: unknown; data?: unknown } | null;
  return v ? { at: num(v.at), data: v.data ?? null } : null;
}

export async function collectFeedMonitors(sql: Sql, now: number = Date.now()): Promise<MonitorReport> {
  const shapes = await sql.query<ShapeRow>(SHAPE_ROWS_SQL);
  const prev = (asObj((await sql<{ value: unknown }>`select value from kv where key = ${MONITOR_KEY}`)[0]?.value) as MonitorReport | null) ?? null;
  const tsy = (await kept(sql, "feed:macro-tsy-curve"))?.data as MonitorInputs["treasury"];
  const macro = asObj((await sql<{ value: unknown }>`select value from kv where key = 'macro-readings'`)[0]?.value) as { rows?: Array<{ id: string; value: number; date: string }> } | null;
  const dgs = macro?.rows?.find((r) => r.id === "DGS10");
  const t10y2y = macro?.rows?.find((r) => r.id === "T10Y2Y");
  const kraken = await kept(sql, "feed:kraken-futures");
  // e2e1: BTC is stored under its Yahoo symbol (collectPrices); the Coinbase forms are kept for a row from before.
  // e2e2: the stored price nearest in time to Kraken's read, not the newest one. Kraken's copy is read hourly and the
  // prices lane on its own cadence, so the newest price could sit past the hour's limit from Kraken's read, and then
  // the check was left out without a word.
  type Btc = { price: number; at: string; symbol: string };
  const kAt = kraken?.at ?? null;
  const [cb] = await (kAt != null
    ? sql<Btc>`select price, at::text as at, symbol from price_points where symbol in ('BTC-USD', 'BTC-USD@coinbase', 'BTC@coinbase') and at between to_timestamp(${kAt / 1000 - 86_400}) and to_timestamp(${kAt / 1000 + 86_400}) order by abs(extract(epoch from at) - ${kAt / 1000}) limit 1`
    : sql<Btc>`select price, at::text as at, symbol from price_points where symbol in ('BTC-USD', 'BTC-USD@coinbase', 'BTC@coinbase') order by at desc limit 1`).catch(() => [] as Btc[]);
  const perp = ((kraken?.data as { perps?: Array<{ coin: string; mark: number | null }> } | null)?.perps ?? []).find((p) => p.coin === "BTC");
  const deribit = (await kept(sql, "feed:deribit-oi-days"))?.data;
  const bfx = (await kept(sql, "feed:bitfinex-oi-days"))?.data as { BTC?: Array<{ day: string; coins: number }> } | null;
  const kp = ((await kept(sql, "hazards:swpc-kp"))?.data as { latest?: { kp?: number } | null } | null)?.latest?.kp ?? null;
  const content = await sql.query<ContentRow>(CONTENT_SQL, [CONTENT_RULES.map((r) => r.key), CONTENT_RULES.map((r) => r.path)]).catch(() => []);
  const report = runMonitors({
    content,
    now,
    shapes,
    previousShapes: prev?.shapes ?? {},
    treasury: tsy && typeof tsy === "object" ? tsy : null,
    fredDgs10: dgs && Number.isFinite(dgs.value) ? { date: dgs.date, value: dgs.value } : null,
    fredT10y2y: t10y2y && Number.isFinite(t10y2y.value) ? { date: t10y2y.date, value: t10y2y.value } : null,
    coinbaseBtc: cb && Number.isFinite(Number(cb.price)) ? { at: Date.parse(cb.at), price: Number(cb.price), from: String(cb.symbol).endsWith("@coinbase") ? "Coinbase" : "the site's stored price (Yahoo)" } : null,
    krakenBtc: perp?.mark != null && kraken?.at ? { at: kraken.at, mark: perp.mark } : null,
    deribitOi: Array.isArray(deribit) ? (deribit as MonitorInputs["deribitOi"]) : [],
    bitfinexOi: Array.isArray(bfx?.BTC) ? bfx!.BTC! : [],
    kp: num(kp),
  });
  await sql`insert into kv (key, value, at) values (${MONITOR_KEY}, ${JSON.stringify(report)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return report;
}

/** The last stored report (store only). */
export async function loadFeedMonitors(sql: Sql): Promise<MonitorReport | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${MONITOR_KEY}`;
  const r = asObj(row?.value) as MonitorReport | null;
  return r && Array.isArray(r.findings) ? r : null;
}
