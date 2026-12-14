// chartCatalysts(symbol, from, to): every dated event the site ALREADY holds for one asset, for the chart's
// "Catalysts" filter (owner 2026-12-09). Store reads only: the whole read runs inside withoutOutside(), so a source
// that tried an outside request would be refused and counted, never sent. Each source is one small function over one
// store; a source that fails or finds nothing leaves its chip disabled with the reason in plain words.
//
// Slot for catalysts3 (queued): its event table becomes one more EventSource in SOURCES, writing the same ChartEvent
// shape (and a studyId once its typical-move study is registered). Nothing else here needs to change.
//
// What each stored record covers is said on the chip ("covers"), because most stores are short or partial: the
// newest 8-K only, the newest 12 Form 4 filings, 60 days of halts, six short-interest reports, 180 days of headlines.
import { identify } from "./catalyst-id/identify.ts";
import { chipWord, TYPE_WORD, type CatalystType } from "./catalyst-id/types.ts";
import type { Sql } from "./db.ts";
import { kvGet, secSymbol } from "./company-fundamentals.server.ts";
import { withoutOutside } from "./no-outside.ts";
import { addDays, newYorkNow } from "./nyse-calendar.ts";
import { catalystsFor, macroCatalysts, marketCatalysts, recordOfLite, sectorCatalysts, type CatalystKind, type CompanyRecord } from "./catalysts.ts";
import { coinCatalysts } from "./coin-catalysts.ts";
import { COIN_KIND_GROUP, GROUPS, NO_DATA_REASON, STOCK_KIND_GROUP, eventOfCatalyst, eventOfCoinCatalyst, groupsFor, mergeEvents, type CatalystAsset, type CatalystGroup, type ChartCatalystsLoad, type ChartEvent, type GroupStatus } from "./chart-catalysts.ts";

export type SourceCtx = { sql: Sql; symbol: string; kind: CatalystAsset; from: string; to: string; day: string; now: number };
export type SourceNote = { reason?: string; covers?: string };
export type SourceOut = { events: ChartEvent[]; notes?: Partial<Record<CatalystGroup, SourceNote>> };
export type EventSource = { name: string; kinds: readonly CatalystAsset[]; read: (ctx: SourceCtx) => Promise<SourceOut> };

const DAY_MS = 86_400_000;
const inside = (d: string | null | undefined, c: SourceCtx): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= c.from && d <= c.to;
const nyDay = (iso: string | number): string => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const nyMinutes = (iso: string | number): number => {
  const [h, m] = new Date(iso).toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false }).split(":").map(Number);
  return (h % 24) * 60 + m;
};
const daysBetween = (a: string, b: string) => Math.max(0, Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY_MS));
const shares = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : n.toFixed(0));
const usd = (n: number) => `$${Math.abs(n) >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(0)}K` : n.toFixed(0)}`;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

// ------------------------------------------------------------------ calendars (tables and rules in code; the catalysts-next store)

/** Rule and table days over a long window: the builders look one or two years ahead of `from`, so they are asked year by year. */
function overYears<T extends { date: string; kind: string }>(c: SourceCtx, build: (from: string, days: number) => T[]): T[] {
  const seen = new Map<string, T>();
  for (let y = Number(c.from.slice(0, 4)); y <= Number(c.to.slice(0, 4)); y++) {
    const a = y === Number(c.from.slice(0, 4)) ? c.from : `${y}-01-01`;
    const b = y === Number(c.to.slice(0, 4)) ? c.to : `${y}-12-31`;
    for (const x of build(a, daysBetween(a, b))) seen.set(`${x.kind}:${x.date}:${(x as { title?: string }).title ?? ""}`, x);
  }
  return [...seen.values()];
}

const MACRO_COVERS = "Fed decisions from 2026 on and the CPI and jobs dates in the site's hand-entered table (2026-12 onward); earlier dates are not stored";

const calendarSource: EventSource = {
  name: "catalyst calendar",
  kinds: ["equity"],
  read: async (c) => {
    const { loadCatalystIndex } = await import("./catalysts.server.ts");
    const idx = await loadCatalystIndex(c.sql, c.now);
    const rec = recordOfLite(c.symbol, idx.recs[c.symbol]);
    const ahead = c.to > idx.day ? catalystsFor({ from: idx.day, rec, macro: idx.releases, fda: idx.fda, tag: idx.tags?.[c.symbol] ?? null, size: idx.sizes?.[c.symbol] ?? null, days: daysBetween(idx.day, c.to) }) : [];
    const past = [...overYears({ ...c, to: idx.day < c.to ? idx.day : c.to }, (f, d) => macroCatalysts(f, d)), ...overYears({ ...c, to: idx.day < c.to ? idx.day : c.to }, (f, d) => marketCatalysts(f, d))];
    const events = [...ahead, ...past].flatMap((x) => (STOCK_KIND_GROUP[x.kind] && inside(x.date, c) ? [eventOfCatalyst(x, STOCK_KIND_GROUP[x.kind] as CatalystGroup)] : []));
    const read = idx.read.includes(c.symbol);
    return {
      events,
      notes: {
        earnings: { reason: read ? `No earnings date for ${c.symbol} in the stored calendar's next 45 days, and no past report is stored.` : `No earnings dates read yet for ${c.symbol} (queued: the calendar reads the listed stocks in turn).` },
        fda: { reason: `No FDA advisory meeting is stored for ${c.symbol}'s sector, no FDA headline is stored for it, and no per-company decision (PDUFA) or trial-status history is stored.`, covers: "FDA advisory committee meetings ahead (sector-wide, for drug, device and tobacco names) and stored FDA headlines; no per-company decision dates or trial-status history are stored" },
        index: { covers: "index rebalance days by the published rules (market-wide), listing changes since 2026-12-08 and stored rating headlines; no per-stock index add or drop history is stored" },
        macro: { covers: MACRO_COVERS, reason: "No Fed, CPI or jobs day falls in the loaded window (the tables start in 2026)." },
      },
    };
  },
};

// ------------------------------------------------------------------ past earnings (stored surprise tables)

type Surprise = { fiscalQuarter: string; reported: string; eps: number; consensus: number; surprisePct: number | null };

const earningsSource: EventSource = {
  name: "past earnings",
  kinds: ["equity"],
  read: async (c) => {
    const [outlook, reported, rec] = await Promise.all([
      kvGet<{ quarters?: Surprise[] }>(c.sql, `earnings-outlook:${c.symbol}`),
      kvGet<Record<string, [string, string]>>(c.sql, "earnings-reported"),
      kvGet<CompanyRecord>(c.sql, `catalysts:${c.symbol}`),
    ]);
    const events: ChartEvent[] = [];
    const caveat = "The report's time of day is not stored for past reports: an after-close report shows its reaction in the next session.";
    for (const q of outlook?.quarters ?? []) {
      if (!inside(q.reported, c)) continue;
      const s = q.surprisePct;
      events.push({
        id: `earnings:${q.reported}`, group: "earnings", type: "earnings", date: q.reported, time: null,
        title: `Reported ${q.fiscalQuarter}: EPS ${q.eps} against a consensus of ${q.consensus}${s == null ? "" : ` (${s >= 0 ? "beat" : "miss"} by ${Math.abs(s).toFixed(1)}%)`}`,
        detail: caveat, source: "Nasdaq earnings surprise table (the stored copy)", url: `https://www.nasdaq.com/market-activity/stocks/${c.symbol.toLowerCase()}/earnings`, own: true, sign: s == null ? null : s > 0 ? 1 : s < 0 ? -1 : 0,
      });
    }
    const last = [reported?.[c.symbol] ? { date: reported[c.symbol][0], fq: reported[c.symbol][1] } : null, rec?.lastReported ?? null];
    for (const l of last) {
      if (!l || !inside(l.date, c)) continue;
      events.push({ id: `earnings:${l.date}`, group: "earnings", type: "earnings", date: l.date, time: null, title: `Reported${l.fq ? ` ${l.fq}` : ""} (figures not stored)`, detail: caveat, source: "The site's record of the newest report", url: null, own: true, sign: null });
    }
    return { events, notes: { earnings: { covers: "the next date from the calendar; past reports only as far as stored (the last four quarters' surprises for stocks someone has opened, else the newest report day)" } } };
  },
};

// ------------------------------------------------------------------ SEC filings the deployed reader kept

/** The 8-K items a reader most often meets, in plain words (sec.gov's Form 8-K item list). */
export const ITEM_WORDS: Record<string, string> = {
  "1.01": "material agreement signed", "1.02": "material agreement ended", "1.03": "bankruptcy or receivership", "2.01": "acquisition or sale completed",
  "2.02": "results of operations", "2.03": "new debt or obligation", "2.04": "debt repayment triggered early", "2.05": "restructuring costs", "2.06": "impairment",
  "3.01": "listing rule notice or delisting", "3.02": "unregistered sale of shares", "3.03": "change to holders' rights", "4.01": "auditor change", "4.02": "earlier statements should not be relied on",
  "5.01": "change in control", "5.02": "director or officer change", "5.03": "charter or bylaw change", "5.07": "shareholder vote results", "7.01": "Regulation FD disclosure", "8.01": "other events", "9.01": "exhibits",
};
export const itemWords = (items: readonly string[]): string => {
  const named = items.filter((i) => i !== "9.01").map((i) => `${i} ${ITEM_WORDS[i] ?? "(item)"}`);
  return named.length ? named.join("; ") : "items not listed";
};

type FilingRef = { form: string; date: string; url: string | null };
type FilingsDigest = { lastEightK: (FilingRef & { items: string[] }) | null; listingNotice: FilingRef | null; offerings: FilingRef[] };
type Pt = [end: string, filed: string, val: number];

const filingsSource: EventSource = {
  name: "SEC filings",
  kinds: ["equity"],
  read: async (c) => {
    const sec = secSymbol(c.symbol);
    const [ctxRow] = await c.sql<{ part: unknown }>`select value->'symbols'->${c.symbol}->'filings' as part from kv where key = 'cheap-context'`;
    const digest = ctxRow?.part ? (asJson<{ at?: number; data?: FilingsDigest | null }>(ctxRow.part)?.data ?? null) : null;
    const history = sec ? await kvGet<{ facts?: Record<string, Pt[]> | null }>(c.sql, `sec-history:${sec}`) : null;
    const fundamentals = sec ? await kvGet<{ filed?: string | null; filedEnd?: string | null }>(c.sql, `sec-fundamentals:${sec}`) : null;
    const events: ChartEvent[] = [];
    const k = digest?.lastEightK;
    if (k && inside(k.date, c)) events.push({ id: `8-K:${k.date}`, group: "filings", type: `8-K ${k.items.filter((i) => i !== "9.01").join(", ")}`.trim(), date: k.date, title: `8-K filed: ${itemWords(k.items)}`, detail: "The newest 8-K the reader kept; earlier ones are not stored.", source: "SEC EDGAR, via the site's stored filing digest", url: k.url, own: true, sign: null });
    const n = digest?.listingNotice;
    if (n && inside(n.date, c) && n.date !== k?.date) events.push({ id: `8-K:${n.date}`, group: "filings", type: "8-K 3.01", date: n.date, title: `8-K filed: 3.01 ${ITEM_WORDS["3.01"]}`, source: "SEC EDGAR, via the site's stored filing digest", url: n.url, own: true, sign: null });
    for (const o of digest?.offerings ?? []) if (inside(o.date, c)) events.push({ id: `offering:${o.date}:${o.form}`, group: "shares", type: `offering ${o.form}`, date: o.date, title: `Offering filing: ${o.form}`, detail: "A registration or prospectus form; filing one does not by itself mean shares were sold that day.", source: "SEC EDGAR, via the site's stored filing digest", url: o.url, own: true, sign: null });
    // 10-Q / 10-K days: the first filing day of each fiscal period in the stored company facts.
    const filedOn = new Map<string, string>();
    for (const series of Object.values(history?.facts ?? {})) for (const p of series ?? []) if (Array.isArray(p) && inside(p[1], c) && (!filedOn.has(p[1]) || p[0] > (filedOn.get(p[1]) as string))) filedOn.set(p[1], p[0]);
    if (fundamentals?.filed && inside(fundamentals.filed, c) && !filedOn.has(fundamentals.filed)) filedOn.set(fundamentals.filed, fundamentals.filedEnd ?? "");
    for (const [filed, end] of filedOn) events.push({ id: `periodic:${filed}`, group: "filings", type: "10-Q/10-K", date: filed, title: `Quarterly or annual report filed${end ? ` for the period ending ${end}` : ""}`, detail: "The first filing that reported this period's figures (10-Q, 10-K, 20-F or 40-F).", source: "SEC company facts, the stored copy", url: null, own: true, sign: null });
    return {
      events,
      notes: {
        filings: { reason: `No filings read yet for ${c.symbol} (queued: the SEC reader keeps filings for the tracked lists first).`, covers: "the newest 8-K with its items (tracked Under $10 stocks) and each 10-Q/10-K's first filing day from the stored company facts; older 8-Ks are not stored" },
        shares: { covers: "splits found in the stored closes or listed in the loaded price series, the next split and lock-up from the calendar, offering forms filed in the last year (tracked Under $10 stocks) and stored offering or buyback headlines; no ATM-use or dilution timeline is stored yet" },
      },
    };
  },
};

// ------------------------------------------------------------------ splits found in the stored closes, and listing changes

const adjustmentsSource: EventSource = {
  name: "price adjustments and listing changes",
  kinds: ["equity"],
  read: async (c) => {
    const { adjustmentsFor } = await import("./price-adjustments.server.ts");
    const events: ChartEvent[] = [];
    for (const a of await adjustmentsFor(c.sql, [c.symbol])) {
      if (!inside(a.effective, c)) continue;
      events.push({ id: `split:${a.effective}`, group: "shares", type: a.factor < 1 ? "split" : "reverse-split", date: a.effective, title: `${a.factor < 1 ? "Split" : "Reverse split"} ${a.ratio} took effect`, detail: `Earlier closes are multiplied by ${a.factor} to stand on today's share count.`, source: `The site's price adjustments (${a.source})`, url: null, own: true, sign: null });
    }
    const rows = await c.sql<{ day: unknown; event: string; detail: unknown }>`select day, event, detail from listing_events where symbol = ${c.symbol} order by day`;
    for (const r of rows) {
      const day = typeof r.day === "string" ? r.day.slice(0, 10) : new Date(r.day as Date).toISOString().slice(0, 10);
      if (!inside(day, c)) continue;
      const d = asJson<Record<string, unknown>>(r.detail) ?? {};
      const words = r.event === "listed" ? "Listed" : r.event === "delisted" ? "Delisted" : r.event === "ticker-change" ? `Ticker changed${d.from && d.to ? ` from ${String(d.from)} to ${String(d.to)}` : ""}` : r.event === "renamed" ? "Company renamed" : "Moved exchange";
      events.push({ id: `listing:${day}:${r.event}`, group: "index", type: `listing ${r.event}`, date: day, title: `${words} (US listing master)`, source: "Nasdaq Trader symbol files, the site's stored day-to-day changes", url: null, own: true, sign: null });
    }
    return { events };
  },
};

// ------------------------------------------------------------------ insiders (Form 4) and congress

type Form4Txn = { date: string | null; code: string; shares: number | null; price: number | null };
type Form4Kept = { cik: string | null; refs?: Array<{ accession: string; filed: string; doc: string }>; docs?: Record<string, { owners?: Array<{ name: string }>; transactions?: Form4Txn[] } | null> };
type TradeTuple = [who: string, role: string, tradeDay: string, kind: string, shares: number, price: number | null, firstSeen: string];

const insiderSource: EventSource = {
  name: "insiders and congress",
  kinds: ["equity"],
  read: async (c) => {
    const events: ChartEvent[] = [];
    const sec = secSymbol(c.symbol);
    const kept = sec ? await kvGet<Form4Kept>(c.sql, `sec-form4:${sec}`) : null;
    const byDay = new Map<string, { n: number; owners: Set<string>; buy: number; sell: number; url: string | null }>();
    for (const r of kept?.refs ?? []) {
      if (!inside(r.filed, c)) continue;
      const cur = byDay.get(r.filed) ?? { n: 0, owners: new Set<string>(), buy: 0, sell: 0, url: null };
      cur.n++;
      const doc = kept?.docs?.[r.accession];
      for (const o of doc?.owners ?? []) cur.owners.add(o.name);
      for (const t of doc?.transactions ?? []) {
        if (t.code === "P" && t.shares) cur.buy += t.shares;
        if (t.code === "S" && t.shares) cur.sell += t.shares;
      }
      cur.url ??= kept?.cik ? `https://www.sec.gov/Archives/edgar/data/${Number(kept.cik)}/${r.accession.replace(/-/g, "")}/${r.doc}` : null;
      byDay.set(r.filed, cur);
    }
    for (const [day, v] of byDay) {
      const trades = [v.buy ? `open-market buys of ${shares(v.buy)} shares` : null, v.sell ? `open-market sales of ${shares(v.sell)} shares` : null].filter(Boolean).join(", ");
      events.push({
        id: `form-4:${day}`, group: "insiders", type: v.n >= 2 ? "form-4 cluster" : "form-4", date: day,
        title: `${v.n} Form 4 filing${v.n === 1 ? "" : "s"}${v.owners.size ? ` (${[...v.owners].slice(0, 3).join(", ")}${v.owners.size > 3 ? ", …" : ""})` : ""}${trades ? `: ${trades}` : ": no open-market buy or sale read (awards, exercises or tax withholding)"}`,
        detail: "The filing day; the trades themselves may be up to two business days earlier.", source: "SEC Form 4, the stored copies", url: v.url, own: true, sign: v.buy && !v.sell ? 1 : v.sell && !v.buy ? -1 : null,
      });
    }
    const rows = await c.sql<{ t: unknown }>`select jsonb_array_elements(detail->'newTrades') as t from estimates where kind = 'analyst-insider' and subject = ${c.symbol} and jsonb_typeof(detail->'newTrades') = 'array'`.catch(() => []);
    const tradesByDay = new Map<string, TradeTuple[]>();
    for (const r of rows) {
      const t = asJson<TradeTuple>(r.t);
      if (Array.isArray(t) && inside(t[2], c)) tradesByDay.set(t[2], [...(tradesByDay.get(t[2]) ?? []), t]);
    }
    for (const [day, list] of tradesByDay) {
      if (byDay.has(day)) continue;
      const buys = list.filter((t) => /buy|purchase/i.test(t[3])).length;
      const sells = list.filter((t) => /sell|sale/i.test(t[3])).length;
      events.push({ id: `insider-trade:${day}`, group: "insiders", type: "insider trade", date: day, title: `Insider trade${list.length === 1 ? "" : "s"}: ${list.slice(0, 3).map((t) => `${t[0]} (${t[1]}) ${t[3].toLowerCase()} ${shares(t[4])} shares`).join("; ")}${list.length > 3 ? "; …" : ""}`, detail: "The trade day as the insider table lists it.", source: "Nasdaq insider activity, the site's stored daily snapshots", url: null, own: true, sign: buys && !sells ? 1 : sells && !buys ? -1 : null });
    }
    // Politicians: one flag per disclosure day (the day the public learned of the trades).
    try {
      const { loadCongressStockFrom } = await import("./congress-trades.server.ts");
      const stock = await loadCongressStockFrom(c.sql, c.symbol, c.now);
      const byDisclosed = new Map<string, typeof stock.rows>();
      for (const r of stock.rows) if (inside(r.disclosed, c) && (r.tx === "buy" || /^sale/.test(r.tx) || /sell|sale/i.test(r.tx))) byDisclosed.set(r.disclosed, [...(byDisclosed.get(r.disclosed) ?? []), r]);
      for (const [day, list] of byDisclosed) {
        const buys = list.filter((r) => r.tx === "buy").length;
        const sells = list.length - buys;
        events.push({
          id: `congress:${day}`, group: "insiders", type: "congress disclosure", date: day,
          title: `${list.length} politician trade${list.length === 1 ? "" : "s"} disclosed: ${list.slice(0, 3).map((r) => `${r.member} (${r.party || "–"}) ${r.tx === "buy" ? "bought" : "sold"} ${r.amount}${r.txDate ? `, traded ${r.txDate}` : ""}`).join("; ")}${list.length > 3 ? "; …" : ""}`,
          detail: "Drawn on the disclosure day, when the trade became public; the trade itself was earlier.", source: "House financial disclosures, the site's store and shipped record", url: null, own: true, sign: buys && !sells ? 1 : sells && !buys ? -1 : null,
        });
      }
    } catch {
      /* the congress store did not answer: the chip then rests on the Form 4 side alone */
    }
    return { events, notes: { insiders: { reason: `No Form 4 filing is stored for ${c.symbol} yet (kept for stocks that were opened or tracked) and no disclosed politician trade names it.`, covers: "the newest 12 Form 4 filings (stocks that were opened or tracked), daily insider snapshots for the watched names, and House trade disclosures since 2022 (the Senate is not read)" } } };
  },
};

// ------------------------------------------------------------------ halts, awards, short interest

const haltsSource: EventSource = {
  name: "halts",
  kinds: ["equity"],
  read: async (c) => {
    const { reasonWords, HALT_KEEP_DAYS } = await import("./halts.ts");
    const spellings = [...new Set([c.symbol, c.symbol.replace(/-/g, "."), c.symbol.replace(/\./g, "-"), c.symbol.replace(/[-.]/g, "/")])];
    const rows = await c.sql<{ detail: unknown }>`select detail from estimates where kind = 'halt' and subject = any(${spellings}::text[]) order by slot`;
    const events: ChartEvent[] = [];
    for (const r of rows) {
      const h = asJson<{ key: string; code: string; haltDate: string; haltTime: string; resumption?: { tradeTime: string | null; quoteTime: string | null } | null }>(r.detail);
      if (!h || !inside(h.haltDate, c)) continue;
      const back = h.resumption?.tradeTime ?? h.resumption?.quoteTime ?? null;
      events.push({ id: `halt:${h.haltDate}T${h.haltTime}`, group: "halts", type: `halt ${h.code}`, date: h.haltDate, time: `${h.haltTime.slice(0, 5)} ET`, title: `Trading halted (${h.code}): ${reasonWords(h.code)}`, detail: back ? `Restart posted for ${back.slice(0, 5)} ET.` : "No restart time had been posted when the feed was last read.", source: "Nasdaq Trader trade-halt feed, the site's stored rows", url: "https://www.nasdaqtrader.com/trader.aspx?id=TradeHalts", own: true, sign: null });
    }
    return { events, notes: { halts: { reason: `No halt of ${c.symbol} is stored (the store keeps the last ${HALT_KEEP_DAYS} days of the exchange feed).`, covers: `the last ${HALT_KEEP_DAYS} days of the exchange halt feed` } } };
  },
};

const awardsSource: EventSource = {
  name: "government awards",
  kinds: ["equity"],
  read: async (c) => {
    // The feed cache stores { at, data } (feed-cache.server.ts Store<T>): the awards are under `data`. Reading the top
    // level found nothing on the live site, so this layer never showed an award (found by catalysts4, 2026-12-12).
    type Awards = Record<string, Array<{ id: string; recipient: string; amount: number | null; agency: string; date: string | null; description: string; link: string }>>;
    const raw = await kvGet<{ data?: { byTicker?: Awards } | null; byTicker?: Awards }>(c.sql, "strategic:usaspending");
    const store = { byTicker: raw?.data?.byTicker ?? raw?.byTicker };
    const events: ChartEvent[] = [];
    for (const a of store?.byTicker?.[c.symbol] ?? []) {
      if (!inside(a.date, c)) continue;
      events.push({ id: `award:${a.id}`, group: "contracts", type: "government award", date: a.date, title: `Government award${a.amount != null ? ` of ${usd(a.amount)}` : ""} from ${a.agency || "a federal agency"} to ${a.recipient}`, detail: a.description ? a.description.slice(0, 200) : null, source: "USAspending.gov, the site's stored awards", url: a.link || null, own: true, sign: null });
    }
    return { events, notes: { contracts: { reason: `No government award or contract headline is stored for ${c.symbol} (awards are matched by recipient name for the strategic-materials list only).`, covers: "USAspending awards for the strategic-materials list and stored contract headlines (180 days)" } } };
  },
};

type SiRow = [number, number | null, number | null, number | null, number, string];

const shortSource: EventSource = {
  name: "short interest",
  kinds: ["equity"],
  read: async (c) => {
    const { SI_INDEX_KEY, siDateKey } = await import("./short-interest.ts");
    const index = await kvGet<{ dates?: Array<{ date: string }> }>(c.sql, SI_INDEX_KEY);
    const keys = (index?.dates ?? []).map((d) => siDateKey(d.date));
    const sym = c.symbol.replace(/[./ ]/g, "-");
    const rows = keys.length ? await c.sql<{ key: string; row: unknown }>`select key, value->${sym} as row from kv where key = any(${keys}::text[])` : [];
    const events: ChartEvent[] = [];
    for (const r of rows) {
      const row = r.row == null ? null : asJson<SiRow>(r.row);
      if (!Array.isArray(row)) continue;
      const settle = r.key.slice(-10);
      const seen = row[4] ? nyDay(row[4] * 1000) : settle;
      if (!inside(seen, c)) continue;
      const chg = row[1] ? row[0] / row[1] - 1 : null;
      events.push({ id: `short:${settle}`, group: "short", type: "short interest report", date: seen, title: `Short interest for the ${settle} settlement: ${shares(row[0])} shares${chg == null ? "" : ` (${chg >= 0 ? "up" : "down"} ${Math.abs(chg * 100).toFixed(1)}% on the report before)`}${row[3] != null ? `, ${row[3].toFixed(1)} days to cover` : ""}`, detail: `Drawn on the day this site first read the report (${seen}); FINRA publishes several business days after settlement.`, source: "FINRA consolidated short interest, the stored reports", url: "https://www.finra.org/finra-data/browse-catalog/equity-short-interest/data", own: true, sign: null });
    }
    return { events, notes: { short: { reason: keys.length ? `None of the ${keys.length} stored FINRA reports lists ${c.symbol}.` : "No short interest report is stored yet.", covers: "the last six FINRA settlement dates (about three months)" } } };
  },
};

// ------------------------------------------------------------------ stored headlines and coverage spikes (stocks and coins)

const NEWS_GROUP: Record<string, CatalystGroup> = { earnings: "earnings", guidance: "earnings", offering: "shares", buyback: "shares", fda: "fda", contract: "contracts", rating: "index" };
const NEWS_WORD: Record<string, string> = { earnings: "earnings", guidance: "guidance", contract: "contract", fda: "FDA", mna: "merger or acquisition", offering: "offering", buyback: "buyback", legal: "legal", exec: "executive change", partnership: "partnership", launch: "launch", rating: "analyst rating" };

type NewsRowLite = { kinds: string[]; at: unknown; title: string; snippet?: string | null; url: string; source: string };
/** Which chart chip a typed catalyst sits on when the older word rules gave the headline no kind. */
const ID_GROUP: Partial<Record<CatalystType, CatalystGroup>> = { earnings: "earnings", guidance: "earnings", offering: "shares", reverse_split: "shares", payout: "shares", fda: "fda", trial: "fda", abroad: "fda", contract: "contracts", index: "index", rating: "index" };
const idWord = (k: string) => (k.startsWith("id:") ? TYPE_WORD[k.slice(3) as CatalystType]?.toLowerCase() : undefined);

const newsSource: EventSource = {
  name: "stored headlines and coverage spikes",
  kinds: ["equity", "crypto"],
  read: async (c) => {
    const coin = c.kind === "crypto";
    const tag = coin ? c.symbol.replace(/[-/]?(USD|USDT|USDC)$/, "").replace(/^X:/, "") : c.symbol;
    if (!/^[A-Z0-9.-]{1,12}$/.test(tag)) return { events: [] };
    const since = `${c.from}T00:00:00Z`;
    const rows = coin
      ? await c.sql<NewsRowLite>`select kinds, coalesce(published, fetched) as at, title, snippet, url, source from news_items where coins @> array[${tag}]::text[] and cardinality(kinds) > 0 and coalesce(published, fetched) > ${since}::timestamptz order by coalesce(published, fetched) desc limit 400`
      : await c.sql<NewsRowLite>`select kinds, coalesce(published, fetched) as at, title, snippet, url, source from news_items where tickers @> array[${tag}]::text[] and coalesce(published, fetched) > ${since}::timestamptz order by coalesce(published, fetched) desc limit 400`;
    type Bucket = { day: string; group: CatalystGroup; kinds: Set<string>; items: Array<{ title: string; url: string; source: string }>; allLate: boolean; ids: Map<string, string> };
    const buckets = new Map<string, Bucket>();
    for (const r of rows) {
      const at = new Date(r.at as string).getTime();
      if (!Number.isFinite(at)) continue;
      const day = coin ? new Date(at).toISOString().slice(0, 10) : nyDay(at);
      if (!inside(day, c)) continue;
      const late = !coin && nyMinutes(at) >= 16 * 60;
      // The typed identifier's reading of the same headline (catalysts4): shown beside the older word-rule kinds. A
      // law-firm notice is not an event of the company's, and a headline with neither reading is left off the chart.
      const id = coin ? null : identify({ kind: "news", id: r.url, title: r.title, snippet: r.snippet ?? "", source: r.source, lane: "press", at: null, tickers: [tag] });
      const typed = id && id.type !== "solicitation" ? id : null;
      const kinds = (r.kinds ?? []).length ? r.kinds : typed ? [`id:${typed.type}`] : [];
      for (const k of kinds) {
        const group = coin ? "news" : (NEWS_GROUP[k] ?? (typed ? ID_GROUP[typed.type] : undefined) ?? "news");
        const key = `${group}:${day}`;
        const b = buckets.get(key) ?? { day, group, kinds: new Set<string>(), items: [], allLate: true, ids: new Map<string, string>() };
        b.kinds.add(k);
        if (typed) b.ids.set(chipWord(typed), typed.matched[typed.matched.length - 1].text);
        if (!b.items.some((i) => i.title === r.title)) b.items.push({ title: r.title, url: r.url, source: r.source });
        b.allLate = b.allLate && late;
        buckets.set(key, b);
      }
    }
    const events: ChartEvent[] = [...buckets.values()].map((b) => ({
      id: `headline:${b.group}:${b.day}`, group: b.group, type: `headline: ${[...b.kinds].map((k) => NEWS_WORD[k] ?? idWord(k) ?? k).join(", ")}`, date: b.day, afterClose: b.allLate,
      title: `${b.items.length} stored headline${b.items.length === 1 ? "" : "s"} (${[...b.kinds].map((k) => NEWS_WORD[k] ?? idWord(k) ?? k).join(", ")}): ${b.items[b.items.length - 1].title.slice(0, 140)}`,
      detail: [b.items.length > 1 ? `Also: ${b.items.slice(0, -1).slice(0, 2).map((i) => i.title.slice(0, 110)).join(" | ")}` : null, b.ids.size ? `Identified as: ${[...b.ids].map(([word, text]) => `${word} (matched "${text}")`).join("; ")}.` : null, "Tagged by word rules; a headline's kind is a label, not a checked fact.", b.allLate ? "Published after the close: the reaction is measured on the next session." : null].filter(Boolean).join(" "),
      source: `${[...new Set(b.items.map((i) => i.source))].slice(0, 3).join(", ")} (the site's stored news)`, url: b.items[b.items.length - 1].url || null, own: true, sign: null,
    }));
    if (!coin) {
      const spikes = await c.sql<{ slot: string; s: unknown }>`select e.slot, s.value as s from estimates e, jsonb_array_elements(e.detail->'spikes') s where e.kind = 'coverage-spike-day' and e.slot >= ${c.from} and s.value->>'symbol' = ${c.symbol}`.catch(() => []);
      for (const r of spikes) {
        const day = String(r.slot).slice(0, 10);
        const s = asJson<{ z: number; n24: number }>(r.s);
        if (!inside(day, c)) continue;
        const heads = await c.sql<{ title: string; url: string }>`select title, url from news_items where tickers @> array[${c.symbol}]::text[] and coalesce(published, fetched) >= ${`${addDays(day, -1)}T00:00:00Z`}::timestamptz and coalesce(published, fetched) < ${`${addDays(day, 1)}T00:00:00Z`}::timestamptz order by coalesce(published, fetched) desc limit 3`.catch(() => []);
        events.push({ id: `spike:${day}`, group: "news", type: "coverage spike", date: day, title: `Coverage spike: ${s.n24} stories in 24 hours, ${s.z.toFixed(1)} standard deviations above its usual count`, detail: heads.length ? `Headlines: ${heads.map((h) => h.title.slice(0, 110)).join(" | ")}` : "No headline from that day is still stored.", source: "The site's stored news coverage counts", url: heads[0]?.url ?? null, own: true, sign: null });
      }
    } else {
      const store = await kvGet<{ day?: string; spikes?: Array<{ subject: string; n24: number; z: number }> }>(c.sql, "coverage-spikes");
      const s = store?.spikes?.find((x) => x.subject === `c:${tag}`);
      if (s && inside(store?.day, c)) events.push({ id: `spike:${store?.day}`, group: "news", type: "coverage spike", date: store?.day as string, title: `Coverage spike: ${s.n24} stories in 24 hours, ${s.z.toFixed(1)} standard deviations above its usual count`, source: "The site's stored news coverage counts", url: null, own: true, sign: null });
    }
    return { events, notes: { news: { reason: `No coverage spike and no event-tagged headline is stored for ${tag} (headlines are kept 180 days).`, covers: coin ? "event-tagged headlines kept 180 days and the current coverage spike (no spike history is stored for coins)" : "coverage spike days since the count began (2026-12) and event-tagged headlines kept 180 days" } } };
  },
};

// ------------------------------------------------------------------ coins

export const coinOfSymbol = (symbol: string) => symbol.toUpperCase().replace(/[-/]?(USD|USDT|USDC)$/, "").replace(/^X:/, "");

const coinCalendarSource: EventSource = {
  name: "coin catalyst table",
  kinds: ["crypto"],
  read: async (c) => {
    const coin = coinOfSymbol(c.symbol);
    const list = overYears(c, (f, d) => coinCatalysts(coin, f, { days: d }));
    const events = list.flatMap((x): ChartEvent[] => {
      const group = COIN_KIND_GROUP[x.kind];
      if (!group || !inside(x.date, c)) return [];
      return [eventOfCoinCatalyst(x, group)];
    });
    const listed = coin === "BTC" || coin === "ETH";
    return {
      events,
      notes: {
        network: { reason: `No dated network upgrade for ${coin} is in the site's hand-entered table (checked for BTC, ETH and SOL only).`, covers: "the hand-entered, cited upgrade table (BTC, ETH, SOL) and the halving estimate" },
        expiries: { reason: `Deribit quarterly and CME expiries are drawn for BTC and ETH only.`, covers: listed ? "Deribit and CME expiry days by rule" : undefined },
        macro: { covers: MACRO_COVERS, reason: "No Fed, CPI or jobs day falls in the loaded window (the tables start in 2026)." },
      },
    };
  },
};

/** Days a daily series stood at least `k` standard deviations from the mean of its own prior `look` days (at least `min`). Pure. */
export function extremeDays(series: ReadonlyArray<readonly [string, number]>, look = 90, min = 30, k = 2): Array<{ day: string; value: number; z: number; n: number }> {
  const out: Array<{ day: string; value: number; z: number; n: number }> = [];
  for (let i = min; i < series.length; i++) {
    const win = series.slice(Math.max(0, i - look), i).map((r) => r[1]);
    const mean = win.reduce((a, b) => a + b, 0) / win.length;
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / win.length);
    if (!(sd > 0)) continue;
    const z = (series[i][1] - mean) / sd;
    if (Math.abs(z) >= k) out.push({ day: series[i][0], value: series[i][1], z, n: win.length });
  }
  return out;
}

const fundingSource: EventSource = {
  name: "funding extremes",
  kinds: ["crypto"],
  read: async (c) => {
    const coin = coinOfSymbol(c.symbol);
    let series: Array<[string, number]> = [];
    let source = "";
    if (coin === "BTC" || coin === "ETH") {
      const { readSeries } = await import("./store/pit.server.ts");
      series = await readSeries(c.sql, `deribit:${coin}-PERPETUAL:funding-8h-1d`, { at: new Date(c.now).toISOString() });
      source = "Deribit perpetual funding, the site's stored daily means";
    }
    if (series.length < 31) {
      const feed = await kvGet<{ data?: { funding?: Array<{ t: number; rate: number }> } | null }>(c.sql, `feed:coin-history:${coin}`);
      const byDay = new Map<string, number[]>();
      for (const f of feed?.data?.funding ?? []) if (Number.isFinite(f.rate)) byDay.set(new Date(f.t).toISOString().slice(0, 10), [...(byDay.get(new Date(f.t).toISOString().slice(0, 10)) ?? []), f.rate]);
      const okx = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, v]): [string, number] => [d, v.reduce((a, b) => a + b, 0) / v.length]);
      if (okx.length > series.length) {
        series = okx;
        source = "OKX perpetual funding, the site's stored copy";
      }
    }
    const events = extremeDays(series).flatMap((x): ChartEvent[] =>
      inside(x.day, c) ? [{ id: `funding:${x.day}`, group: "funding", type: x.z > 0 ? "funding high" : "funding low", date: x.day, title: `Funding ${(x.value * 100).toFixed(4)}% per 8 hours, ${Math.abs(x.z).toFixed(1)} standard deviations ${x.z > 0 ? "above" : "below"} its prior ${x.n} days`, detail: x.z > 0 ? "Longs were paying shorts more than usual." : "Funding was unusually low or negative: shorts paying, or longs paying far less.", source, url: null, own: true, sign: null }] : [],
    );
    return { events, notes: { funding: { reason: series.length < 31 ? `Only ${series.length} day${series.length === 1 ? "" : "s"} of funding ${series.length === 1 ? "is" : "are"} stored for ${coin}; an extreme needs 30 earlier days to compare with.` : `No stored funding day for ${coin} stood two standard deviations from its prior 90 days.`, covers: `${series.length} stored days of perpetual funding; an extreme is a day two standard deviations from its own prior 90 days` } } };
  },
};

/** The largest net-flow days: at least twice the median absolute flow of the stored days (ten or more needed). Pure. */
export function bigFlowDays(days: ReadonlyArray<{ date: string; net: number }>): Array<{ date: string; net: number; times: number }> {
  const abs = days.map((d) => Math.abs(d.net)).filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (abs.length < 10) return [];
  const median = abs.length % 2 ? abs[(abs.length - 1) / 2] : (abs[abs.length / 2 - 1] + abs[abs.length / 2]) / 2;
  if (!(median > 0)) return [];
  return days.filter((d) => Math.abs(d.net) >= 2 * median).map((d) => ({ date: d.date, net: d.net, times: Math.abs(d.net) / median }));
}

const etfSource: EventSource = {
  name: "ETF flows",
  kinds: ["crypto"],
  read: async (c) => {
    const coin = coinOfSymbol(c.symbol);
    if (coin !== "BTC") return { events: [], notes: { etf: { reason: "US spot ETF flows are stored for Bitcoin only." } } };
    const feed = await kvGet<{ data?: { days?: Array<{ date: string; net: number }> } | null }>(c.sql, "feed:tftc-etf-flows");
    const days = feed?.data?.days ?? [];
    const events = bigFlowDays(days).flatMap((d): ChartEvent[] => (inside(d.date, c) ? [{ id: `etf:${d.date}`, group: "etf", type: d.net >= 0 ? "ETF inflow" : "ETF outflow", date: d.date, title: `US spot Bitcoin ETFs: net ${d.net >= 0 ? "inflow" : "outflow"} of ${usd(Math.abs(d.net))}, ${d.times.toFixed(1)} times the median day of the stored ${days.length}`, source: "TFTC ETF flows (CC BY 4.0), the site's stored copy", url: null, own: true, sign: d.net >= 0 ? 1 : -1 }] : []));
    return { events, notes: { etf: { reason: days.length < 10 ? `Only ${days.length} ETF flow days are stored; ten are needed to say which were large.` : "No stored ETF flow day was twice the median day.", covers: `the newest ${days.length} US spot Bitcoin ETF flow days (the store keeps 30)` } } };
  },
};

// ------------------------------------------------------------------ futures, commodities, currencies

type Commodity = { id: string; name: string; group: string; yahoo: string; cftc: string | null };
async function commodityOf(symbol: string): Promise<Commodity | null> {
  const { COMMODITIES } = await import("./outside/commodities.ts");
  const s = symbol.toUpperCase();
  return (COMMODITIES as readonly Commodity[]).find((x) => x.yahoo === s || x.id === s || x.yahoo === `${s}=F`) ?? null;
}

const inventorySource: EventSource = {
  name: "inventory reports",
  kinds: ["futures"],
  read: async (c) => {
    const com = await commodityOf(c.symbol);
    const want: CatalystKind | null = !com ? null : com.id === "NG" ? "eia-gas" : com.group === "Energy" ? "eia-petroleum" : com.group === "Grains & oilseeds" ? "wasde" : null;
    if (!want) return { events: [], notes: { inventory: { reason: com ? `No scheduled inventory report is tied to ${com.name} in the site's calendar (EIA covers oil, fuels and gas; USDA's WASDE covers grains and oilseeds).` : `${c.symbol} is not one of the site's commodity futures, so no inventory report is tied to it.` } } };
    const list = overYears(c, (f, d) => sectorCatalysts(want === "wasde" ? "farm" : "energy", f, d)).filter((x) => x.kind === want);
    return { events: list.flatMap((x) => (inside(x.date, c) ? [{ ...eventOfCatalyst(x, "inventory"), own: true }] : [])), notes: { inventory: { covers: want === "wasde" ? "USDA WASDE days from the 2026 schedule in the site's table" : "EIA weekly report days by the agency's usual rule (holiday weeks move a day); the figures themselves are on the Commodities tab" } } };
  },
};

const FX_AREA: Record<string, { area: string; bank: string }> = { USD: { area: "US", bank: "Federal Reserve" }, EUR: { area: "XM", bank: "European Central Bank" }, JPY: { area: "JP", bank: "Bank of Japan" }, GBP: { area: "GB", bank: "Bank of England" }, CHF: { area: "CH", bank: "Swiss National Bank" }, CAD: { area: "CA", bank: "Bank of Canada" }, AUD: { area: "AU", bank: "Reserve Bank of Australia" }, NZD: { area: "NZ", bank: "Reserve Bank of New Zealand" }, SEK: { area: "SE", bank: "Riksbank" }, NOK: { area: "NO", bank: "Norges Bank" } };
/** The currencies behind a symbol: "EURUSD=X" -> EUR, USD; "JPY=X" -> USD, JPY; a dollar-priced future -> USD. */
export function currenciesOf(symbol: string, kind: CatalystAsset): string[] {
  const s = symbol.toUpperCase().replace(/=X$/, "");
  if (kind !== "fx") return ["USD"];
  if (/^[A-Z]{6}$/.test(s)) return [s.slice(0, 3), s.slice(3)];
  if (/^[A-Z]{3}$/.test(s)) return ["USD", s];
  return ["USD"];
}

const banksSource: EventSource = {
  name: "central banks",
  kinds: ["futures", "fx"],
  read: async (c) => {
    const ccys = currenciesOf(c.symbol, c.kind).filter((x) => FX_AREA[x]);
    const events: ChartEvent[] = [];
    if (ccys.includes("USD")) for (const m of overYears(c, (f, d) => macroCatalysts(f, d)).filter((x) => x.kind === "fomc")) if (inside(m.date, c)) events.push({ ...eventOfCatalyst(m, "banks"), id: `fomc:${m.date}`, own: true });
    if (ccys.includes("GBP")) {
      const { MPC_DATES } = await import("./outside/ois-curves.ts");
      for (const d of MPC_DATES) if (inside(d, c)) events.push({ id: `boe:${d}`, group: "banks", type: "boe", date: d, time: "12:00 PM London", title: "Bank of England rate decision", detail: "scheduled", source: "Bank of England MPC dates (the site's table, 2026 and 2027)", url: "https://www.bankofengland.co.uk/monetary-policy/upcoming-mpc-dates", own: true, sign: null });
    }
    // Rate changes read from the stored BIS policy-rate series: a day whose stored rate differs from the reading before it.
    const { readSeries } = await import("./store/pit.server.ts");
    for (const ccy of ccys) {
      const rows = await readSeries(c.sql, `bis:${FX_AREA[ccy].area}:policy-rate-1d`, { at: new Date(c.now).toISOString() }).catch(() => []);
      for (let i = 1; i < rows.length; i++) {
        if (rows[i][1] === rows[i - 1][1] || !inside(rows[i][0], c)) continue;
        const up = rows[i][1] > rows[i - 1][1];
        events.push({ id: `rate:${ccy}:${rows[i][0]}`, group: "banks", type: "policy rate change", date: rows[i][0], title: `${FX_AREA[ccy].bank} policy rate ${up ? "raised" : "cut"} from ${rows[i - 1][1]}% to ${rows[i][1]}%`, detail: "Read from the stored BIS policy-rate series: the first stored day on the new rate, which can trail the decision by up to a week.", source: "BIS central bank policy rates, the site's stored series", url: null, own: true, sign: up ? 1 : -1 });
      }
    }
    const missing = ccys.filter((x) => x !== "USD" && x !== "GBP").map((x) => FX_AREA[x].bank);
    return { events, notes: { banks: { reason: `No central-bank decision for ${ccys.join(" or ") || c.symbol} is stored in the loaded window.`, covers: `Fed decisions from 2026 on${ccys.includes("GBP") ? ", Bank of England dates for 2026 and 2027" : ""} and policy-rate changes found in the stored BIS series${missing.length ? `; no meeting calendar is stored for the ${missing.join(" or the ")}` : ""}` } } };
  },
};

/** Weeks a weekly series stood at the highest or lowest of its own prior `look` readings (at least `min`). Pure. */
export function rangeExtremes(series: ReadonlyArray<readonly [string, number]>, look = 156, min = 52): Array<{ day: string; value: number; high: boolean; n: number }> {
  const out: Array<{ day: string; value: number; high: boolean; n: number }> = [];
  for (let i = min; i < series.length; i++) {
    const win = series.slice(Math.max(0, i - look), i).map((r) => r[1]);
    const v = series[i][1];
    if (v > Math.max(...win)) out.push({ day: series[i][0], value: v, high: true, n: win.length });
    else if (v < Math.min(...win)) out.push({ day: series[i][0], value: v, high: false, n: win.length });
  }
  return out;
}

const cotSource: EventSource = {
  name: "COT extremes",
  kinds: ["futures", "fx"],
  read: async (c) => {
    const com = c.kind === "futures" ? await commodityOf(c.symbol) : null;
    if (!com?.cftc) return { events: [], notes: { cot: { reason: c.kind === "fx" ? "No trader-positioning (COT) series is stored for currencies; the store holds commodity futures only." : `No trader-positioning (COT) series is stored for ${c.symbol}.` } } };
    const { readSeries } = await import("./store/pit.server.ts");
    const { cftcSeries } = await import("./store/features.ts");
    const series = await readSeries(c.sql, cftcSeries(com.cftc, "prod-net"), { at: new Date(c.now).toISOString() });
    const events = rangeExtremes(series).flatMap((x): ChartEvent[] => (inside(x.day, c) ? [{ id: `cot:${x.day}`, group: "cot", type: x.high ? "COT high" : "COT low", date: x.day, title: `Producers' net position in ${com.name} at its ${x.high ? "highest" : "lowest"} in ${x.n} weeks: ${x.value >= 0 ? "+" : "−"}${shares(Math.abs(x.value))} contracts`, detail: "The report's Tuesday; the CFTC publishes it the Friday after, so the market learned it three days later.", source: "CFTC Commitments of Traders, the site's stored weekly series", url: "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm", own: true, sign: null }] : []));
    return { events, notes: { cot: { reason: series.length < 53 ? `Only ${series.length} weekly positioning readings are stored for ${com.name}; an extreme needs a year of earlier weeks.` : `No stored week for ${com.name} set a new high or low of its prior three years.`, covers: `${series.length} stored weekly readings of producers' net position; an extreme is a new high or low of the prior three years (at least one)` } } };
  },
};

type ShockItem = { title: string; outlet: string; url: string; at: string; day: string; ids: string[] };

const supplySource: EventSource = {
  name: "supply headlines",
  kinds: ["futures"],
  read: async (c) => {
    const com = await commodityOf(c.symbol);
    if (!com) return { events: [], notes: { supply: { reason: `${c.symbol} is not one of the site's commodity futures; supply headlines are stored for those only.` } } };
    const [row] = await c.sql<{ items: unknown }>`select value->'items' as items from kv where key = 'supply-shock-store'`;
    const items = (row?.items ? asJson<ShockItem[]>(row.items) : []).filter((i) => Array.isArray(i.ids) && i.ids.includes(com.id));
    const byDay = new Map<string, ShockItem[]>();
    for (const i of items) if (inside(i.day, c)) byDay.set(i.day, [...(byDay.get(i.day) ?? []), i]);
    const events = [...byDay.entries()].map(([day, list]): ChartEvent => ({ id: `supply:${day}`, group: "supply", type: "supply headline", date: day, title: `${list.length} supply headline${list.length === 1 ? "" : "s"}: ${list[0].title.slice(0, 140)}`, detail: list.length > 1 ? `Also: ${list.slice(1, 3).map((i) => i.title.slice(0, 110)).join(" | ")}` : null, source: `${[...new Set(list.map((i) => i.outlet))].slice(0, 3).join(", ")} (the site's stored supply-shock headlines)`, url: list[0].url || null, own: true, sign: null }));
    return { events, notes: { supply: { reason: `No supply headline is stored for ${com.name} (headlines are kept 21 days).`, covers: "supply-shock headlines kept 21 days (including any stored OPEC headline); no OPEC meeting calendar or chokepoint disruption log is stored" } } };
  },
};

// ------------------------------------------------------------------ the site's own lists (charts-d)

/**
 * Days the site's lists named this stock, from their own forward records (estimates) and the stored deal filings
 * (small_deals). Per-stock kinds are read by subject; the per-session kinds only where their list contains the
 * symbol (jsonb containment), so a day's whole panel is never sent. Each mark carries the list's tested status.
 */
const signalsSource: EventSource = {
  name: "site lists",
  kinds: ["equity"],
  read: async (c) => {
    const S = await import("./stock-signals.ts");
    const [{ picksEngineResults }, { swingHistory }] = await Promise.all([import("./picks-engine-results.ts"), import("./swing-results.ts")]);
    const own = await c.sql<{ kind: string; subject: string; slot: string; made_at: string | null; detail: unknown }>`select kind, subject, slot, made_at::text as made_at, detail from estimates where subject = ${c.symbol} and kind in (${S.SIGNAL_KINDS.picksBuy}, ${S.SIGNAL_KINDS.picksAvoid}, ${S.SIGNAL_KINDS.exploder}) and made_at >= ${c.from}::date and made_at < (${c.to}::date + 1) order by made_at limit 2000`;
    const probe = JSON.stringify([[c.symbol]]);
    const days = await c.sql<{ kind: string; slot: string; list: unknown }>`select kind, slot, case when kind = ${S.SIGNAL_KINDS.swing} then detail->'rows' else detail->'arm' end as list from estimates where kind in (${S.SIGNAL_KINDS.swing}, ${S.SIGNAL_KINDS.board}) and slot >= ${c.from} and slot <= ${c.to} and ((kind = ${S.SIGNAL_KINDS.swing} and detail->'rows' @> ${probe}::jsonb) or (kind = ${S.SIGNAL_KINDS.board} and detail->'arm' @> ${probe}::jsonb)) order by slot limit 2000`;
    const deals = await c.sql<{ accession: string; filed: string; form: string; cls: string; confidence: string | null; counterparty: string | null }>`select accession, filed::text as filed, form, cls, confidence, counterparty from small_deals where symbol = ${c.symbol} and filed >= ${c.from}::date and filed <= ${c.to}::date order by filed limit 500`;
    const status = S.signalStatus({ picksBuy: picksEngineResults.verdicts?.buy ?? null, picksAvoid: picksEngineResults.verdicts?.avoid ?? null, swing: swingHistory.verdict ?? null });
    const rows = [
      ...own.map((r) => ({ kind: r.kind, subject: r.subject, slot: r.slot, madeAt: r.made_at ? nyDay(r.made_at) : null, detail: r.detail })),
      ...days.map((r) => ({ kind: r.kind, subject: "day", slot: r.slot, madeAt: null, list: typeof r.list === "string" ? JSON.parse(r.list) : r.list })),
    ];
    const events = S.signalMarks(c.symbol, rows, deals, status).map((m): ChartEvent => ({ id: m.id, group: "signals", type: m.type, date: m.date, time: null, title: m.title, detail: m.detail, source: m.source, url: null, own: true, sign: null }));
    return {
      events,
      notes: { signals: { covers: "Picks (monthly), Swing setups, the exploder score and the Explosive board (daily), each from the day its record began, and stored 8-K deal filings; a mark is the day a list named the stock, not a reason to buy", reason: `No site list has named ${c.symbol} in the loaded window, and no deal filing is stored for it.` } },
    };
  },
};

const macroSource: EventSource = {
  name: "macro calendar",
  kinds: ["futures", "fx", "bet"],
  read: async (c) => ({
    events: overYears(c, (f, d) => macroCatalysts(f, d)).flatMap((x) => ((x.kind === "fomc" || x.kind === "cpi" || x.kind === "jobs") && inside(x.date, c) ? [eventOfCatalyst(x, "macro")] : [])),
    notes: { macro: { covers: MACRO_COVERS, reason: "No Fed, CPI or jobs day falls in the loaded window (the tables start in 2026)." } },
  }),
};

// ------------------------------------------------------------------ bets (the symbol is `${venue}:${eventId}`)

type ShownArticle = { title: string; outlet: string; url: string; at: string; tier?: string };

const betSource: EventSource = {
  name: "bet media and releases",
  kinds: ["bet"],
  read: async (c) => {
    const cut = c.symbol.indexOf(":");
    const venue = cut > 0 ? c.symbol.slice(0, cut).toLowerCase() : "";
    const eventId = cut > 0 ? c.symbol.slice(cut + 1) : "";
    if (!venue || !eventId) return { events: [], notes: { betnews: { reason: "This chart was opened without the event's id, so no matched news can be read." } } };
    // The key is the event's id, or one of its outcomes' ids (bet_mark_events maps an outcome to its event).
    const [row] = await c.sql<{ read: unknown }>`select m.read from bet_media m where lower(m.venue) = ${venue} and (m.event_id = ${eventId} or upper(m.event_id) = ${eventId.toUpperCase()} or m.event_id in (select e.event_id from bet_mark_events e where lower(e.venue) = ${venue} and e.id = ${eventId})) limit 1`.catch(() => []);
    const read = row?.read ? asJson<{ shown?: ShownArticle[]; more?: ShownArticle[] }>(row.read) : null;
    const byDay = new Map<string, ShownArticle[]>();
    for (const a of [...(read?.shown ?? []), ...(read?.more ?? [])]) {
      const day = Number.isFinite(Date.parse(a.at)) ? new Date(a.at).toISOString().slice(0, 10) : null;
      if (inside(day, c)) byDay.set(day, [...(byDay.get(day) ?? []), a]);
    }
    const events = [...byDay.entries()].map(([day, list]): ChartEvent => ({ id: `betnews:${day}`, group: "betnews", type: "matched article", date: day, title: `${list.length} matched article${list.length === 1 ? "" : "s"}: ${list[0].title.slice(0, 140)}`, detail: list.length > 1 ? `Also: ${list.slice(1, 3).map((a) => a.title.slice(0, 110)).join(" | ")}` : null, source: `${[...new Set(list.map((a) => a.outlet))].slice(0, 3).join(", ")} (matched by the site's bet-media reader)`, url: list[0].url || null, own: true, sign: null }));
    return { events, notes: { betnews: { reason: "No reliable coverage of this event is stored (the bet-media reader matched no article in the last 14 days).", covers: "articles the bet-media reader matched to this event (UTC days)" }, releases: { reason: "No release date is stored against this question; the Fed, CPI and jobs days are under Macro." } } };
  },
};

// ------------------------------------------------------------------ the loader

/** Every source, in the order their notes win. catalysts3's event table joins here as one more entry. */
export const SOURCES: readonly EventSource[] = [calendarSource, earningsSource, filingsSource, adjustmentsSource, insiderSource, haltsSource, awardsSource, shortSource, newsSource, signalsSource, coinCalendarSource, fundingSource, etfSource, inventorySource, banksSource, cotSource, supplySource, macroSource, betSource];

/** Groups the browser fills from data the chart already holds (the bars and the loaded price series), never the server. */
const CLIENT_GROUPS = new Set<CatalystGroup>(["bigmove", "dividends"]);

export function normSymbol(symbol: string, kind: CatalystAsset): string {
  const s = String(symbol ?? "").trim().slice(0, 80);
  return kind === "bet" ? s : s.toUpperCase();
}

export type ChartCatalystsOpts = { kind?: CatalystAsset; now?: number; sources?: readonly EventSource[] };

/**
 * One asset's stored events between two days (YYYY-MM-DD, inclusive), with a status per chip. No outside request is
 * made: every source reads the database only, and the fetch guard refuses (and counts) anything else.
 */
export async function chartCatalysts(sql: Sql, symbolIn: string, from: string, to: string, opts: ChartCatalystsOpts = {}): Promise<ChartCatalystsLoad> {
  const kind = opts.kind ?? "equity";
  const now = opts.now ?? Date.now();
  const symbol = normSymbol(symbolIn, kind);
  const day = newYorkNow(now).day;
  const ctx: SourceCtx = { sql, symbol, kind, from, to, day, now };
  const sources = (opts.sources ?? SOURCES).filter((s) => s.kinds.includes(kind));
  const guarded = await withoutOutside(() => Promise.all(sources.map((s) => s.read(ctx).then((out) => ({ out, failed: null as string | null }), (e: unknown) => ({ out: { events: [] } as SourceOut, failed: `${s.name}: ${e instanceof Error ? e.message : "read failed"}` })))));
  const results = guarded.ok ? guarded.value : [];
  const events = mergeEvents(...results.map((r) => r.out.events)).filter((e) => groupsFor(kind).includes(e.group));
  const counts = new Map<CatalystGroup, number>();
  for (const e of events) counts.set(e.group, (counts.get(e.group) ?? 0) + 1);
  const failed = results.map((r) => r.failed).filter((x): x is string => !!x);
  const groups: GroupStatus[] = groupsFor(kind).filter((g) => !CLIENT_GROUPS.has(g)).map((group) => {
    const notes = results.map((r) => r.out.notes?.[group]).filter((n): n is SourceNote => !!n);
    const count = counts.get(group) ?? 0;
    const covers = notes.map((n) => n.covers).filter(Boolean).join("; ") || null;
    const reason = count > 0 ? null : (notes.find((n) => n.reason)?.reason ?? NO_DATA_REASON[group] ?? `No ${GROUPS[group].label.toLowerCase()} are stored for ${symbol}.`);
    return { group, count, reason, covers };
  });
  return { symbol, kind, from, to, day, asOf: new Date(now).toISOString(), events, groups, outsideRefused: guarded.refused, unavailable: !guarded.ok ? (guarded.error instanceof Error ? guarded.error.message : "The stored events could not be read.") : failed.length === sources.length && sources.length ? failed[0] : null };
}
