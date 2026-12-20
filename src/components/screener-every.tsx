// The Screener's "Every stock" view (screener2, 2026-12-20; owner: "can you add all the stocks we have in the stock
// screener"). Every US listing the site holds a close for, a page at a time from the server (screener_rows), each row
// with the day of its close, so an OTC name priced weeks ago says so. Store only; the rules are in screener-every.ts.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadEveryStock } from "@/lib/screener-every.functions";
import { BAND_LABEL, EXCHANGE_NAME, KIND_LABEL, LIQUIDITY_LABEL, type EveryQuery, type SortId } from "@/lib/screener-every";
import type { EveryPage, EveryRow } from "@/lib/screener-every.server";
import { REASON_WORDS, INDICATOR_JUDGED_BY } from "@/lib/signals/asset-signal";
import { VerdictBadge } from "@/components/signal-card";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";
import { Fold } from "@/components/ui/fold";

const DASH = "–";
const n = (x: number | null | undefined) => (x == null ? DASH : x.toLocaleString("en-US"));
const SORTS: ReadonlyArray<[SortId, string]> = [["size", "Largest"], ["signal", "BUY first"], ["z", "× usual move"], ["d1", "Day move"], ["d5", "5 days"], ["d20", "20 days"], ["volume", "Volume × usual"], ["dollars", "Most traded"]];
const price = (x: number | null) => (x == null ? DASH : x >= 1 ? `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${x.toPrecision(3)}`);
const dollars = (x: number | null) => (x == null ? null : x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${(x / 1e3).toFixed(0)}k` : `$${x.toFixed(0)}`);
const capText = (cap: number | null) => (cap == null ? null : cap >= 1000 ? `$${(cap / 1000).toFixed(cap >= 10_000 ? 0 : 1)}B` : `$${cap.toFixed(0)}M`);
const SOURCE_WORDS: Record<string, string> = {
  scan: "nightly scan", "yahoo-scan": "nightly scan", "yahoo-wide": "Yahoo daily read", marketstack: "Marketstack",
  // stage B: rows the completeness check added from another store, named by that store.
  "store:universe": "every-stock store", "store:scan": "nightly scan", "store:closesDaily": "daily closes", "store:dayQuotes": "nightly scan",
  "store:wideScan": "wider scan", "store:marketstackEod": "Marketstack", "store:marketstackHistory": "Marketstack history", "store:marketstackTickers": "Marketstack", "store:pricePoints": "board price",
};

type Filters = Pick<EveryQuery, "band" | "exchange" | "kind" | "fresh" | "reading" | "liquidity" | "sort"> & { minPrice: string; maxPrice: string };
const START: Filters = { band: "", exchange: "", kind: "", fresh: "today", reading: "", liquidity: "", sort: "size", minPrice: "", maxPrice: "" };

function Select<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: ReadonlyArray<[T, string]> }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={label} className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm">
      {options.map(([id, text]) => (
        <option key={id || "all"} value={id}>
          {text}
        </option>
      ))}
    </select>
  );
}

function Row({ row, last, onOpen }: { row: EveryRow; last: string; onOpen: (symbol: string, name: string) => void }) {
  const buy = row.verdict === 1 || row.verdict === 2;
  const thin = row.liquidity === "thin" || row.liquidity === "very-thin";
  const stale = row.day != null && row.day < last;
  const dv = dollars(row.dollarVol);
  return (
    <li>
      <button type="button" onClick={() => onOpen(row.symbol, row.name)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 px-4 py-2 text-left hover:bg-surface-2" data-every-row={row.symbol}>
        <span className="min-w-0">
          <span className="font-mono text-sm">{row.symbol}</span>
          <span className="ml-2 inline-block max-w-full truncate align-bottom text-xs text-muted">{row.name}</span>
          <span className="block text-xs text-muted">
            {EXCHANGE_NAME[row.exchange] ?? row.exchange}
            {capText(row.cap) ? ` · ${capText(row.cap)}` : ""}
            {row.kind !== "stock" ? ` · ${KIND_LABEL[row.kind]}` : ""}
            {stale ? (
              <span className="text-down">{` · close of ${row.day}, ${row.behind ?? "?"} session${row.behind === 1 ? "" : "s"} old`}</span>
            ) : (
              ` · ${SOURCE_WORDS[row.source ?? ""] ?? "stored"}`
            )}
          </span>
          {row.why && <span className="block text-[11px] text-muted">{row.why}</span>}
        </span>
        <span className="max-w-[12rem] text-right font-mono text-xs sm:max-w-[22rem]">
          <span className="text-sm">{price(row.close)}</span> <span className={toneOfText(fmtSignedPct(row.ret1, 1))}>{fmtSignedPct(row.ret1, 1)}</span>
          <span className="mt-0.5 flex flex-wrap justify-end gap-1 text-[11px] text-muted">
            {row.z != null && <span className="rounded border border-border px-1">{Math.abs(row.z).toFixed(1)}× move</span>}
            {row.relVol != null && <span className="rounded border border-primary/40 px-1 text-primary">{row.relVol.toFixed(1)}× volume</span>}
            {row.ret5 != null && <span className="rounded border border-border px-1">5d {fmtSignedPct(row.ret5, 0)}</span>}
            {row.ret20 != null && <span className="rounded border border-border px-1">20d {fmtSignedPct(row.ret20, 0)}</span>}
            {row.high63 && <span className="rounded border border-border px-1">3-month high</span>}
            {row.low63 && <span className="rounded border border-border px-1">3-month low</span>}
            {dv && (
              <span className={`rounded border px-1 ${thin ? "border-down/50 text-down" : "border-border"}`} title={row.liquidity ? `${LIQUIDITY_LABEL[row.liquidity]} (${row.dvBasis === "usual" ? "median of the stored sessions" : row.dvBasis === "marketstack" ? "Marketstack's last session" : "one stored session"})` : undefined}>
                {dv}/day{thin ? " · thin" : ""}
              </span>
            )}
            {row.verdict != null && (
              <span className={buy && thin ? "opacity-60" : ""} title={buy && thin ? "A BUY on a thinly traded stock: a small order can move its price a long way, so it is shown muted and ranked under every BUY on a liquid stock." : undefined}>
                <VerdictBadge size="sm" buy={buy} strength={buy ? (row.verdict === 2 ? "strong" : "weak") : null} reason={buy ? "" : REASON_WORDS[row.verdict] ?? ""} sell={row.verdict === -1} />
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

export function EveryStock({ onOpen }: { onOpen: (symbol: string, name: string) => void }) {
  const fetchPage = useServerFn(loadEveryStock);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [f, setF] = useState<Filters>(START);
  const [page, setPage] = useState(1);
  const [view, setView] = useState<EveryPage | { unavailable: string } | null>(null);
  const [loading, setLoading] = useState(false);
  // tabs10: a list's "screener" link (/?tab=screener&v=every&q=SYMBOL&fresh=any) opens this view on that stock's row.
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const asked = (u.get("q") ?? "").trim().slice(0, 40);
    if (!asked) return;
    setText(asked);
    setQ(asked);
    const fresh = u.get("fresh");
    if (fresh === "any" || fresh === "week" || fresh === "older" || fresh === "today") setF((x) => ({ ...x, fresh }));
  }, []);
  const set = (patch: Partial<Filters>) => {
    setF((x) => ({ ...x, ...patch }));
    setPage(1);
  };
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [text]);
  useEffect(() => {
    let stale = false;
    setLoading(true);
    fetchPage({ data: { ...f, q, page, pageSize: 50, minPrice: f.minPrice || null, maxPrice: f.maxPrice || null } })
      .then((next) => !stale && setView(next))
      .catch(() => !stale && setView({ unavailable: "The list could not be reached just now." }))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, f, page]);
  const ok = view && "rows" in view ? view : null;
  const c = ok?.counts ?? null;
  return (
    <section className="rounded-xl border border-border bg-surface" data-every-stock>
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">
          {c ? `${n(c.rows)} US stocks and listings with a price · ${n(c.today)} closed ${c.day} · ${n(c.measuredToday)} measured that day` : "Every US stock with a stored price"}
        </h2>
        {c && (
          <p className="mt-1 text-xs text-muted">
            {n(c.readToday)} read by the BUY rule that day: {n(c.buyToday)} BUY{c.thinBuyToday ? `, of which ${n(c.thinBuyToday)} trade under $1M a day (shown muted)` : ""}. {n(c.week - c.today)} more closed earlier this week and {n(c.older)} longer ago: they are under &quot;This week&quot; and &quot;Older&quot;, never mixed into the last session.
          </p>
        )}
        {ok?.record && (
          <p className="mt-1 text-xs text-muted" data-every-record>
            {ok.record}
          </p>
        )}
        <Fold summary="How this list works" hint="what is in it, how each figure is measured, what BUY means here" className="mt-2" inset>
          <p className="text-xs text-muted">
            Every US listing (US exchanges and US OTC markets) the site holds a close for: the $1B+ nightly scan, the wider scan of every other listed common stock and ADR, and every listing the whole-universe step prices each session (Yahoo&apos;s daily read; Marketstack in rotation for what Yahoo does not carry{ok?.everySessions ? `, about every ${ok.everySessions} sessions` : ""}). Each row is measured on its own stored closes only, as of its own close: the day move, 5 and 20 sessions, × usual move and 3-month highs and lows with the nightly scan&apos;s arithmetic (64 closes needed), volume × usual (20 sessions of stored volume), and BUY / NOT A BUY with the Signal card&apos;s rule (210 closes and SPY&apos;s 3 months needed). A stock outside the $1B+ scan is read with the same rule; the rule is not tested yet (judged by {INDICATOR_JUDGED_BY}), on any stock. A row that cannot be measured says why. Dollars a day is the median of the stored sessions&apos; close × volume (one session until five are stored); under $1M a day is marked thin, and a BUY there is shown muted and ranked below every BUY on a liquid stock: a small order can move such a price a long way. Size is the company value from the site&apos;s two stock lists ($1B+ and $100M+) when they were built; a listing on neither is under &quot;Under $100M or not known&quot;. Not advice.
          </p>
        </Fold>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-[minmax(0,1fr)_repeat(6,auto)_5rem_5rem]">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Symbol or name" aria-label="Search every stock" className="col-span-2 min-h-11 w-full rounded-md border border-border bg-bg px-3 py-2 text-sm sm:col-span-4 lg:col-span-1" />
          <Select label="Close" value={f.fresh} onChange={(v) => set({ fresh: v })} options={[["today", ok ? `Closed ${ok.last}` : "Last session"], ["week", "This week"], ["older", "Older closes"], ["any", "Any close"]]} />
          <Select label="Size" value={f.band} onChange={(v) => set({ band: v })} options={[["", "Every size"], ...(Object.entries(BAND_LABEL) as Array<[EveryQuery["band"], string]>)]} />
          <Select label="Exchange" value={f.exchange} onChange={(v) => set({ exchange: v })} options={[["", "Every exchange"], ["nyse", "NYSE"], ["nasdaq", "Nasdaq"], ["american", "NYSE American"], ["arca", "NYSE Arca"], ["cboe", "Cboe"], ["otc", "OTC"], ["other", "Other US"]]} />
          <Select label="Type" value={f.kind} onChange={(v) => set({ kind: v })} options={[["", "Stocks and ADRs"], ["stock", "Stocks"], ["adr", "ADRs"], ["fund", "Funds"], ["other", "Preferreds, warrants, units"], ["all", "Everything listed"]]} />
          <Select label="Reading" value={f.reading} onChange={(v) => set({ reading: v })} options={[["", "Any reading"], ["yes", "Has a BUY / NOT A BUY reading"], ["buy", "BUY only"]]} />
          <Select label="Trading" value={f.liquidity} onChange={(v) => set({ liquidity: v })} options={[["", "Any trading"], ["liquid", "$1M or more a day"], ["thin", "Thin (under $1M)"], ["very-thin", "Very thin (under $100k)"]]} />
          <input value={f.minPrice} onChange={(e) => set({ minPrice: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" placeholder="Min $" aria-label="Lowest price" className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm" />
          <input value={f.maxPrice} onChange={(e) => set({ maxPrice: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" placeholder="Max $" aria-label="Highest price" className="min-h-11 rounded-md border border-border bg-bg px-2 text-sm" />
        </div>
        <div className="mt-2 flex gap-1.5 overflow-x-auto" role="group" aria-label="Order the list by">
          {SORTS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => set({ sort: id })} aria-pressed={f.sort === id} className={`min-h-9 shrink-0 rounded-full border px-3 text-xs ${f.sort === id ? "border-primary text-primary" : "border-border text-muted"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {view && "unavailable" in view && <p className="px-4 py-4 text-sm text-muted">The list could not be read: {view.unavailable}</p>}
      {!view && <p className="px-4 py-4 text-sm text-muted">Loading every stock…</p>}
      {ok && ok.total === 0 && <p className="px-4 py-4 text-sm text-muted">{c ? "No stock matches these filters." : "The list is not built yet: it is built after the next whole-universe pass."}</p>}
      {ok && ok.rows.length > 0 && (
        <>
          <p className="px-4 pt-2 text-xs text-muted">
            {n(ok.total)} match · page {ok.page} of {n(ok.pages)}
          </p>
          <ul className={`divide-y divide-border ${loading ? "opacity-60" : ""}`}>
            {ok.rows.map((row) => (
              <Row key={row.symbol} row={row} last={ok.last} onOpen={onOpen} />
            ))}
          </ul>
          <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2">
            <button type="button" disabled={ok.page <= 1} onClick={() => setPage(ok.page - 1)} className="min-h-9 rounded-md border border-border px-3 text-xs disabled:opacity-40">
              Previous
            </button>
            <span className="text-xs text-muted">
              Page {ok.page} of {n(ok.pages)}
            </span>
            <button type="button" disabled={ok.page >= ok.pages} onClick={() => setPage(ok.page + 1)} className="min-h-9 rounded-md border border-border px-3 text-xs disabled:opacity-40">
              Next
            </button>
          </div>
        </>
      )}
    </section>
  );
}
