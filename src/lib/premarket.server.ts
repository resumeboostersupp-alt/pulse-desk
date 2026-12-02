// Collector step and loader for the before-the-open scan (see premarket.ts). One host: data.alpaca.markets, 100 stocks
// a request, about 25 requests a pass, at each collector pass inside the window. A refusal ends the pass; nothing else
// is tried. Each pass replaces the morning's stored scan, so the page shows the newest read.
import { getSql, type Sql } from "@/lib/db";
import { AlpacaRefused, alpacaKeys, fetchStockSnapshots } from "@/lib/outside/alpaca";
import { buildPremarket, inPremarketWindow, PREMARKET_KEY, type LastClose, type PremarketScan } from "@/lib/premarket";

async function lastCloses(sql: Sql): Promise<Map<string, LastClose>> {
  const rows = await sql<{ symbol: string; day: string; close: number; usual: number | null }>`
    select symbol, max(day)::text as day, (array_agg(close order by day desc))[1] as close,
      (array_agg(abs(ln(1 + ret1) / z) order by day desc) filter (where z is not null and z <> 0 and ret1 <> 0 and ret1 > -1))[1] as usual
    from screen_days where day > current_date - 10 group by symbol`;
  return new Map(rows.map((r) => [r.symbol, { close: Number(r.close), day: r.day, usual: r.usual == null ? null : Number(r.usual) }]));
}

export async function collectPremarket(sql: Sql, now: Date = new Date(), fetchImpl: typeof fetch = fetch): Promise<string> {
  if (!inPremarketWindow(now.getTime())) return "premarket: outside 8:00 to 9:30 New York time";
  const keys = alpacaKeys();
  if (!keys) return "premarket: Alpaca is not connected";
  const closes = await lastCloses(sql);
  const symbols = [...closes.keys()].filter((s) => /^[A-Z]{1,5}$/.test(s));
  if (!symbols.length) return "premarket: no stored closes to compare with";
  const quotes: Array<{ id: string; price: number; asOf: number | null }> = [];
  let stopped = "";
  const deadline = Date.now() + 25_000;
  let asked = 0;
  for (let i = 0; i < symbols.length && Date.now() < deadline; i += 100) {
    const batch = symbols.slice(i, i + 100);
    try {
      quotes.push(...(await fetchStockSnapshots(batch, keys, fetchImpl)));
      asked += batch.length;
    } catch (error) {
      if (error instanceof AlpacaRefused) {
        stopped = `, stopped: ${error.message}`;
        break;
      }
      // One failed batch is left out; its stocks are not counted as asked.
    }
  }
  if (!asked) return `premarket: nothing read${stopped}`;
  const scan = buildPremarket(quotes, closes, now.getTime(), asked);
  await sql`insert into kv (key, value, at) values (${PREMARKET_KEY}, ${JSON.stringify(scan)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `premarket: ${scan.rows.length} flagged, ${scan.traded} of ${asked} traded${stopped}`;
}

export async function loadPremarket(): Promise<{ scan: PremarketScan | null; connected: boolean }> {
  const sql = await getSql();
  const [row] = await sql<{ value: PremarketScan }>`select value from kv where key = ${PREMARKET_KEY}`;
  return { scan: row?.value ?? null, connected: alpacaKeys() != null };
}
