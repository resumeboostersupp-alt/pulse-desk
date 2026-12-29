// Collector step "chance record" (models5 stage A; rules in chance-record.ts). Store only: no outside host is asked.
// Reads the graded rows of the swing ranking ('swing2-top20-day'), revenue growth ('revgrowth-est'), the range
// record's weekly stock row ('m5-stock-ranges-day': the drawer's hit5 and dd5), Bitcoin 15 minutes ('btc15') and the
// stored quotes of the exchange's own 15-minute Bitcoin market, scores each by its registered rule, and keeps the result
// in kv "m5-chance-record". At most once an hour. Never throws past its own note.
import { neweyWestT } from "./harness.ts";
import type { ForwardRow } from "./chance-table.ts";
import { BTC_EXCHANGE_ID, CHANCE_TABLE_ID, FORWARD_FROM, HORIZONS_ID, asTable, isUpQuestion, readChance, scoreBtc, scoreExchange, type BtcPair, type BtcRow, type ChanceRecord } from "./chance-record.ts";
import { STOCK_DAY_KIND, type StockDayOutcome } from "./range-record.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const CHANCE_RECORD_KEY = "m5-chance-record";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const nw = (xs: number[], lag: number): { mean: number; t: number } => { const r = neweyWestT(xs, lag); return { mean: r.mean, t: r.t != null && Number.isFinite(r.t) ? r.t : 0 }; };

async function kvGet<T>(sql: Sql, key: string): Promise<{ value: T; at: string } | null> {
  const [row] = await sql<{ value: unknown; at: string }>`select value, at::text as at from kv where key = ${key}`;
  return row ? { value: asJson<T>(row.value), at: row.at } : null;
}

type Rec2 = { day: string; rows: Array<[string, 0 | 1, number, number, number, string, number, number]> };
type Out2 = { trades: Array<[string, 0 | 1, string, string, "T" | "S" | "W", number, number]> };

/** S: every written stock's chance and whether the target came before the stop, sessions after the entry. */
async function swingRows(sql: Sql): Promise<ForwardRow[]> {
  const from = FORWARD_FROM[CHANCE_TABLE_ID].slice(0, 10);
  const recs = await sql<{ slot: string; detail: unknown; outcome: unknown }>`select slot, detail, outcome from estimates where kind = 'swing2-top20-day' and graded_at is not null and slot > ${from} order by slot`;
  const out: ForwardRow[] = [];
  for (const r of recs) {
    const d = asJson<Rec2>(r.detail), o = asJson<Out2 | null>(r.outcome);
    if (!o?.trades) continue;
    const how = new Map(o.trades.map((t) => [t[0], t[4]]));
    for (const row of d.rows ?? []) {
      const h = how.get(row[0]);
      if (h == null || !(row[2] >= 0 && row[2] <= 1)) continue;
      out.push({ unit: r.slot, issued: row[2], y: h === "T" ? 1 : 0 });
    }
  }
  return out;
}

/** G: revenue growth, written after the entry; the unit is the month the outcome was graded (the filing's month). */
async function growthRows(sql: Sql): Promise<ForwardRow[]> {
  const rows = await sql<{ quoted: number | null; outcome: unknown }>`select quoted, outcome from estimates where kind = 'revgrowth-est' and graded_at is not null and made_at >= ${FORWARD_FROM[CHANCE_TABLE_ID]}::timestamptz`;
  const out: ForwardRow[] = [];
  for (const r of rows) {
    const o = asJson<{ grew?: 0 | 1; gradedOn?: string } | null>(r.outcome);
    if (o?.grew == null || r.quoted == null || !(r.quoted >= 0 && r.quoted <= 1)) continue;
    out.push({ unit: String(o.gradedOn ?? "").slice(0, 7), issued: Number(r.quoted), y: o.grew });
  }
  return out;
}

/** H: the drawer's hit5 and dd5 from the weekly stock rows. */
async function horizonRows(sql: Sql): Promise<{ h5: ForwardRow[]; d5: ForwardRow[] }> {
  const rows = await sql<{ slot: string; outcome: unknown }>`select slot, outcome from estimates where kind = ${STOCK_DAY_KIND} and subject = 'stocks' and graded_at is not null and made_at >= ${FORWARD_FROM[HORIZONS_ID]}::timestamptz order by slot`;
  const h5: ForwardRow[] = [], d5: ForwardRow[] = [];
  for (const r of rows) {
    const o = asJson<StockDayOutcome>(r.outcome);
    for (const [, p5, up, pd, down] of o.chances ?? []) {
      if (p5 != null) h5.push({ unit: r.slot, issued: p5, y: up });
      if (pd != null) d5.push({ unit: r.slot, issued: pd, y: down });
    }
  }
  return { h5, d5 };
}

async function btcRows(sql: Sql): Promise<BtcRow[]> {
  const rows = await sql<{ slot: string; made: string; detail: unknown; outcome: unknown }>`select slot, made_at::text as made, detail, outcome from estimates where kind = 'btc15' and hit is not null order by made_at`;
  return rows.map((r) => {
    const d = asJson<{ pAbove?: number; price?: number; line?: number }>(r.detail);
    const o = asJson<{ above?: boolean; inRange?: boolean }>(r.outcome);
    return { slot: r.slot, madeAt: new Date(r.made).toISOString(), pAbove: Number(d.pAbove), price: Number(d.price), line: Number(d.line), above: o.above === true, inRange: typeof o.inRange === "boolean" ? o.inRange : null };
  });
}

/** Pairs each forward btc15 row with a stored quote of the exchange's own market for the same window (no request). */
async function exchangePairs(sql: Sql): Promise<{ pairs: BtcPair[]; leftOut: Record<string, number> }> {
  const leftOut: Record<string, number> = { "no stored market for the window": 0, "no stored quote within 120 seconds": 0, "not an up question": 0, "no stored result": 0 };
  const rows = await sql<{ slot: string; made: string; detail: unknown; outcome: unknown }>`select slot, made_at::text as made, detail, outcome from estimates where kind = 'btc15' and made_at >= ${FORWARD_FROM[BTC_EXCHANGE_ID]}::timestamptz and graded_at is not null order by made_at limit 20000`;
  if (!rows.length) return { pairs: [], leftOut };
  const markets = await sql<{ id: string; event: string; outcome: string; closes: string; yes: boolean | null }>`
    select b.id, b.event, b.outcome, b.closes_at::text as closes, r.yes
    from bets b left join bet_results r on r.venue = b.venue and r.id = b.id
    where b.venue = 'kalshi' and b.id like 'KXBTC15M-%' and b.closes_at >= ${FORWARD_FROM[BTC_EXCHANGE_ID]}::timestamptz`;
  const byClose = new Map<number, (typeof markets)[number][]>();
  for (const m of markets) { const k = Date.parse(m.closes); byClose.set(k, [...(byClose.get(k) ?? []), m]); }
  const pairs: BtcPair[] = [];
  for (const r of rows) {
    const list = byClose.get(Date.parse(r.slot)) ?? [];
    if (!list.length) { leftOut["no stored market for the window"]++; continue; }
    const up = list.find((m) => isUpQuestion(m.outcome, m.event));
    if (!up) { leftOut["not an up question"]++; continue; }
    if (up.yes == null) { leftOut["no stored result"]++; continue; }
    const made = new Date(r.made).toISOString();
    // Only the stored list's own snaps (src 'list'): the hot job's extra reads (betsnext2, migration 0126) came after
    // this record was registered and are left out so its pairing reads the same stream as before.
    const [q] = await sql<{ price: number | null; bid: number | null; ask: number | null; gap: number }>`
      select price, bid, ask, abs(extract(epoch from (at - ${made}::timestamptz))) as gap from (
        select at, price, bid, ask from bet_snaps where venue = 'kalshi' and id = ${up.id} and src = 'list'
        union all select at, null::float8 as price, bid, ask from bet_ticks where venue = 'kalshi' and id = ${up.id}
      ) s order by abs(extract(epoch from (at - ${made}::timestamptz))) limit 1`;
    const quote = q && Number(q.gap) <= 120 ? (q.bid != null && q.ask != null ? (Number(q.bid) + Number(q.ask)) / 2 : q.price != null ? Number(q.price) : null) : null;
    if (quote == null || !(quote >= 0 && quote <= 1)) { leftOut["no stored quote within 120 seconds"]++; continue; }
    const d = asJson<{ pAbove?: number }>(r.detail), o = asJson<{ above?: boolean }>(r.outcome);
    pairs.push({ slot: r.slot, pAbove: Number(d.pAbove), quote, yes: up.yes, siteAbove: typeof o.above === "boolean" ? o.above : null });
  }
  return { pairs, leftOut };
}

export async function buildChanceRecord(sql: Sql, now = Date.now()): Promise<ChanceRecord> {
  const notes: string[] = [];
  const safe = async <T,>(name: string, p: Promise<T>, d: T): Promise<T> => p.catch((e) => { notes.push(`${name} could not be read: ${e instanceof Error ? e.message : String(e)}`); return d; });
  const [{ sw2Ensemble, sw2Horizons }, { revgrowthResults }] = await Promise.all([import("./swing2-results.ts"), import("./revgrowth-results.ts")]);
  const arm = (id: string) => (sw2Horizons.arms as Array<{ id: string; calibration?: Array<{ n: number; meanP: number; rate: number }> }>).find((a) => a.id === id)?.calibration ?? [];
  const [s, g, h, btc, ex, quote] = await Promise.all([
    safe("the swing record", swingRows(sql), []),
    safe("the revenue-growth record", growthRows(sql), []),
    safe("the weekly stock rows", horizonRows(sql), { h5: [], d5: [] }),
    safe("the Bitcoin record", btcRows(sql), []),
    safe("the exchange's stored quotes", exchangePairs(sql), { pairs: [], leftOut: {} }),
    // algo21: the row's own stored quote. A count until its one read; then the answer that read kept.
    safe("the Bitcoin quote test", (async () => {
      const [{ readQuoteLine }, { verdictFor }] = await Promise.all([import("./algo21/btc-quote.server.ts"), import("./test-ledger.ts")]);
      return readQuoteLine(sql, async () => (await verdictFor("2026-12-26-bp4-btc15-exchange-quote-forward", [])).verdict);
    })(), null),
  ]);
  const chances = [
    readChance("S", asTable(sw2Ensemble.calibration), s, nw),
    readChance("G", asTable(revgrowthResults.scored?.entries.a.all.deciles ?? []), g, nw),
    readChance("H5", asTable(arm("hit5")), h.h5, nw),
    readChance("D5", asTable(arm("dd5")), h.d5, nw),
  ];
  return {
    at: new Date(now).toISOString(),
    chances,
    notRunnable: [{ registerId: CHANCE_TABLE_ID, part: "H (the drawer's +5% and -5% chances)", why: "The swing record stores neither the drawer's horizon chances nor their outcomes, so this part cannot run as written; it stays not yet run. The two chances are read under 2026-12-13-m5-drawer-horizons-forward." }],
    btc: scoreBtc(btc, nw),
    exchange: scoreExchange(ex.pairs, ex.leftOut, nw),
    quote,
    notes,
  };
}

export async function readChanceRecord(sql: Sql): Promise<ChanceRecord | null> {
  return (await kvGet<ChanceRecord>(sql, CHANCE_RECORD_KEY))?.value ?? null;
}

/** The collector step. At most once an hour. */
export async function runChanceRecord(sql: Sql, now = Date.now()): Promise<string> {
  try {
    const kept = await kvGet<ChanceRecord>(sql, CHANCE_RECORD_KEY);
    if (kept && now - Date.parse(kept.value.at) < 3600_000) return "chance record: kept in the last hour";
    const rec = await buildChanceRecord(sql, now);
    await sql`insert into kv (key, value, at) values (${CHANCE_RECORD_KEY}, ${JSON.stringify(rec)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    return `chance record: ${rec.chances.map((c) => `${c.id} ${c.forward.n}`).join(", ")}; btc ${rec.btc.n}; exchange pairs ${rec.exchange.paired}${rec.notes.length ? `; ${rec.notes.length} not read` : ""}`;
  } catch (e) {
    return `chance record failed: ${e instanceof Error ? e.message : String(e)}`;
  }
}
