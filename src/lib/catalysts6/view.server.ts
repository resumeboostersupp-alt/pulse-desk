// catalysts6: what the Catalysts calendar view adds from the stores (no outside request; pure parts in calendar6.ts).
//   moreEvents   earnings beyond the list pages' 45 days and for listings outside their coverage (the stored Alpha
//                Vantage calendar), ex-dividend days (Marketstack declared, gated; else the Dividends tab's estimate),
//                splits Marketstack has dated ahead (gated), IPOs and lock-up ends (the "catalysts6 ipos" tables).
//   enrich       each upcoming row's company filing links, and for earnings the stock's own past results days with
//                the two-session move SIZE around each (sec_filings 8-K item 2.02 + closes_daily).
import type { Sql } from "../db.ts";
import { addDays, nextSession, previousSession } from "../nyse-calendar.ts";
import type { RawEvent, UpcomingRow } from "../catalysts5/calendar.ts";
import { dividendEvents, earningsFromStore, filingLinks, ipoEvents, pastMoves, type FilingRef, type Link, type PastMoves, type DividendEstimate } from "./calendar6.ts";

const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayStr = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

export type MoreCounts = {
  earningsExtra: number; avThrough: string | null; avReadAt: string | null;
  divDeclared: number; divEstimated: number; divHeld: number; divWhy: string | null; divEstReadAt: string | null;
  splitsAhead: number; splitsHeld: number;
  ipoLockups: number; ipoMayPrice: number; ipoThrough: string | null; ipoReadAt: string | null; ipoFilers: number;
};

/** Site spelling of a stored Marketstack symbol (BRK.B -> BRK-B when the site lists it so). */
const siteSymbol = (ms: string, listed: (s: string) => boolean) => (listed(ms) ? ms : listed(ms.replace(/\./g, "-")) ? ms.replace(/\./g, "-") : ms);

export async function moreEvents(sql: Sql, a: { today: string; until: string; have: RawEvent[]; listed: (s: string) => boolean }): Promise<{ events: RawEvent[]; counts: MoreCounts }> {
  const { CALENDAR_KEY } = await import("../catalysts.server.ts");
  const events: RawEvent[] = [];
  // earnings: the whole stored calendar
  const [cal] = await sql<{ value: unknown }>`select value from kv where key = ${CALENDAR_KEY}`.catch(() => []);
  const store = cal ? asJson<{ source?: string; readAt?: string; days: Record<string, { at: string; ok: boolean; rows: Array<[string, "b" | "a" | "-", string | null, number | null]> }> }>(cal.value) : null;
  const dated = new Set(a.have.filter((e) => e.kind === "earnings").map((e) => e.symbol));
  const earn = earningsFromStore(store, a.today, a.until, dated, a.listed);
  events.push(...earn);
  const avThrough = store ? Object.keys(store.days).filter((d) => store.days[d].ok).sort().pop() ?? null : null;
  // ex-dividend
  const { marketstackShown } = await import("../marketstack.server.ts");
  const divGate = await marketstackShown(sql, "dividend").catch(() => ({ shown: false, why: "Marketstack's state was not read" }));
  const declared = (await sql<{ symbol: string; ex_day: unknown; amount: number | null; pay_day: unknown; declared_day: unknown }>`select symbol, ex_day, amount, pay_day, declared_day from marketstack_dividends_once where repeat_of is null and ex_day >= ${a.today}::date and ex_day <= ${a.until}::date`.catch(() => []))
    .map((r) => ({ symbol: siteSymbol(r.symbol.toUpperCase(), a.listed), exDay: dayStr(r.ex_day), amount: r.amount == null ? null : Number(r.amount), payDay: r.pay_day ? dayStr(r.pay_day) : null, declaredDay: r.declared_day ? dayStr(r.declared_day) : null }));
  const [dv] = await sql<{ value: unknown; at: unknown }>`select value, at from kv where key = 'dividends-view'`.catch(() => []);
  const divView = dv ? asJson<{ rows?: DividendEstimate[] }>(dv.value) : null;
  const already = new Set(a.have.filter((e) => e.kind === "ex-dividend").map((e) => e.symbol));
  const div = dividendEvents({ declared: declared.filter((d) => !already.has(d.symbol)), declaredShown: divGate.shown, estimates: (divView?.rows ?? []).filter((r) => !already.has(r.s.toUpperCase())), today: a.today, until: a.until });
  events.push(...div.events);
  // splits Marketstack has dated ahead
  const splitGate = await marketstackShown(sql, "split").catch(() => ({ shown: false, why: null }));
  const splits = await sql<{ symbol: string; day: unknown; ratio: string }>`select symbol, day, ratio from marketstack_splits where day >= ${a.today}::date and day <= ${a.until}::date`.catch(() => []);
  const haveSplit = new Set(a.have.filter((e) => e.kind === "split").map((e) => e.symbol));
  let splitsAhead = 0;
  if (splitGate.shown) for (const r of splits) {
    const s = siteSymbol(r.symbol.toUpperCase(), a.listed);
    if (haveSplit.has(s)) continue;
    haveSplit.add(s);
    splitsAhead++;
    events.push({ date: dayStr(r.day), symbol: s, kind: "split", title: r.ratio, confidence: "declared", source: "Marketstack splits, end of day", url: null });
  }
  // IPOs and lock-ups
  const { loadIpoCompanies } = await import("./ipos.server.ts");
  const ipo = await loadIpoCompanies(sql, a.today).catch(() => null);
  const lockSyms = new Set(a.have.filter((e) => e.kind === "lockup").map((e) => e.symbol));
  const ipoEv = ipoEvents(ipo?.rows ?? [], a.today, a.until).filter((e) => !(e.kind === "lockup" && lockSyms.has(e.symbol)));
  events.push(...ipoEv);
  return {
    events,
    counts: {
      earningsExtra: earn.length, avThrough, avReadAt: store?.readAt ?? null,
      divDeclared: div.events.filter((e) => e.confidence === "declared").length, divEstimated: div.events.filter((e) => e.confidence === "estimated").length, divHeld: div.heldBack, divWhy: divGate.why, divEstReadAt: dv ? dayStr(dv.at instanceof Date ? dv.at.toISOString() : dv.at) : null,
      splitsAhead, splitsHeld: splitGate.shown ? 0 : splits.length,
      ipoLockups: ipoEv.filter((e) => e.kind === "lockup").length, ipoMayPrice: ipoEv.filter((e) => e.kind === "ipo").length, ipoThrough: ipo?.through ?? null, ipoReadAt: ipo?.readAt ?? null, ipoFilers: ipo?.filers ?? 0,
    },
  };
}

export type Enriched = { past: PastMoves | null; links: Link[] };

/** Filing links for every row's company, and past results moves for earnings rows. At most 4,000 companies. */
export async function enrich(sql: Sql, rows: readonly UpcomingRow[], today: string): Promise<Map<string, Enriched>> {
  const out = new Map<string, Enriched>();
  const symbols = [...new Set(rows.map((r) => r.symbol).filter((s) => /^[A-Z][A-Z0-9.-]{0,9}$/.test(s)))].slice(0, 4000);
  if (!symbols.length) return out;
  const since = addDays(today, -1000);
  const filings = await sql<{ s: string; cik: string; form: string; items: string; filed: unknown; accession: string; primary_doc: string }>`
    select upper(i.value) as s, f.cik, f.form, f.items, f.filed, f.accession, f.primary_doc from sec_filings f
    join securities sc on sc.cik = f.cik and sc.kind in ('s', 'a') join security_ids i on i.security_id = sc.security_id and i.scheme = 'yahoo' and i.valid_to is null
    where upper(i.value) = any(${symbols}::text[]) and f.filed >= ${since}::date
      and ((f.form like '8-K%' and f.items like '%2.02%') or f.form in ('10-Q', '10-K', '20-F', '40-F'))`.catch(() => []);
  const bySym = new Map<string, { cik: string; list: FilingRef[] }>();
  for (const f of filings) {
    const e = bySym.get(f.s) ?? { cik: f.cik, list: [] };
    e.list.push({ form: f.form, items: f.items ?? "", filed: dayStr(f.filed), accession: f.accession, primary_doc: f.primary_doc ?? "" });
    bySym.set(f.s, e);
  }
  const earnSyms = new Set(rows.filter((r) => r.kind === "earnings").map((r) => r.symbol));
  const reportDays = new Map<string, string[]>();
  const pairs: Array<{ s: string; d: string }> = [];
  for (const [s, e] of bySym) {
    if (!earnSyms.has(s)) continue;
    const days = [...new Set(e.list.filter((f) => /^8-K/.test(f.form) && /(^|,)\s*2\.02/.test(f.items)).map((f) => f.filed))].sort().reverse().slice(0, 12);
    reportDays.set(s, days);
    for (const d of days) pairs.push({ s, d: previousSession(d) }, { s, d: nextSession(d) });
  }
  const closes = new Map<string, Array<{ day: string; close: number }>>();
  for (let i = 0; i < pairs.length; i += 20_000) {
    const part = pairs.slice(i, i + 20_000);
    const got = await sql<{ symbol: string; day: string; close: number }>`
      select c.symbol, c.day::text as day, c.close * c.adj_factor as close from closes_daily c
      join jsonb_to_recordset(${JSON.stringify(part)}::jsonb) as p(s text, d text) on c.symbol = p.s and c.day = p.d::date`.catch(() => []);
    for (const r of got) closes.set(r.symbol, [...(closes.get(r.symbol) ?? []), { day: String(r.day).slice(0, 10), close: Number(r.close) }]);
  }
  for (const s of symbols) {
    const e = bySym.get(s);
    const days = reportDays.get(s);
    out.set(s, { past: earnSyms.has(s) ? pastMoves(days ?? [], closes.get(s) ?? []) : null, links: filingLinks(e?.cik ?? null, e?.list ?? []) });
  }
  return out;
}
