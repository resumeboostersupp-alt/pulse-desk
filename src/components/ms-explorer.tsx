import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { loadMsxCoverage, loadMsxCsv, loadMsxCsvAllowed, loadMsxExchanges, loadMsxFunds, loadMsxMarkets, loadMsxSearch, loadMsxSeries, loadMsxTicker } from "@/lib/ms-explorer.functions";

// The Marketstack explorer (msx1; owner 2026-12-19: "I need to access all of it in the site"). Sources -> Marketstack
// explorer, and a link from every stock page's "Marketstack facts". Every stored Marketstack figure: the 179,758-ticker
// directory, each listing's whole stored history and events, the exchanges and reference tables, indexes, bonds,
// commodities, fund holdings, and what is stored against what is not yet. Reads the store only.

type Search = NonNullable<Awaited<ReturnType<typeof loadMsxSearch>>>;
type Ticker = NonNullable<Awaited<ReturnType<typeof loadMsxTicker>>>;
type Exchanges = NonNullable<Awaited<ReturnType<typeof loadMsxExchanges>>>;
type Markets = NonNullable<Awaited<ReturnType<typeof loadMsxMarkets>>>;
type Series = NonNullable<Awaited<ReturnType<typeof loadMsxSeries>>>;
type Funds = NonNullable<Awaited<ReturnType<typeof loadMsxFunds>>>;
type Coverage = NonNullable<Awaited<ReturnType<typeof loadMsxCoverage>>>;
type Row = Record<string, string | number | boolean | null | undefined>;
type CsvAsk = { what: string; symbol?: string; mic?: string; kind?: string; id?: string; query?: Record<string, unknown> };

const SUBS = [
  ["search", "Search"],
  ["ticker", "Listing"],
  ["exchanges", "Exchanges"],
  ["markets", "Indexes, bonds, commodities"],
  ["funds", "Funds"],
  ["coverage", "Coverage"],
] as const;
type Sub = (typeof SUBS)[number][0];
const n0 = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("en-US"));
const px = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "–" : Math.abs(n) >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : Math.abs(n) >= 1 ? n.toFixed(2) : n.toPrecision(3));
const btn = "inline-flex min-h-9 items-center rounded-md border border-border px-3 text-xs hover:bg-surface-2";
const on = (yes: boolean) => (yes ? "border-primary text-primary" : "border-border text-muted");

function useLoad<T>(load: () => Promise<T>, key: string): T | null | undefined {
  const [v, setV] = useState<{ key: string; value: T | null } | undefined>(undefined);
  useEffect(() => {
    let live = true;
    load()
      .then((r) => live && setV({ key, value: r }))
      .catch(() => live && setV({ key, value: null }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return v && v.key === key ? v.value : undefined;
}

function readAddress(): { sub: Sub; symbol: string; mic: string } {
  if (typeof window === "undefined") return { sub: "search", symbol: "", mic: "" };
  const p = new URLSearchParams(window.location.search);
  const symbol = (p.get("mx") ?? "").slice(0, 24);
  const sub = (SUBS.find(([k]) => k === p.get("mxv"))?.[0] ?? (symbol ? "ticker" : "search")) as Sub;
  return { sub, symbol, mic: (p.get("mxm") ?? "").slice(0, 8) };
}
function writeAddress(sub: Sub, symbol: string, mic: string) {
  try {
    const u = new URL(window.location.href);
    u.searchParams.set("mxv", sub);
    if (symbol) u.searchParams.set("mx", symbol);
    else u.searchParams.delete("mx");
    if (mic) u.searchParams.set("mxm", mic);
    else u.searchParams.delete("mxm");
    window.history.replaceState(window.history.state, "", u.toString());
  } catch {
    /* the address is a convenience only */
  }
}


// ------------------------------------------------------------------ CSV
let csvGate: Promise<{ ok: boolean; why: string | null } | null> | null = null;
function CsvButton({ ask, label = "CSV" }: { ask: CsvAsk; label?: string }) {
  const fetchCsv = useServerFn(loadMsxCsv);
  const fetchGate = useServerFn(loadMsxCsvAllowed);
  const [gate, setGate] = useState<{ ok: boolean; why: string | null } | null>(null);
  const [state, setState] = useState<{ busy: boolean; note: string | null; next: number | null }>({ busy: false, note: null, next: null });
  useEffect(() => {
    let live = true;
    csvGate ??= fetchGate().catch(() => null);
    csvGate.then((g) => live && setGate(g));
    return () => {
      live = false;
    };
  }, [fetchGate]);
  const get = async (part: number) => {
    setState({ busy: true, note: null, next: null });
    const r = await fetchCsv({ data: { ...ask, part } }).catch(() => null);
    if (!r || !r.ok) return setState({ busy: false, note: r && !r.ok ? r.why : "The file could not be made just now.", next: null });
    const url = URL.createObjectURL(new Blob([r.csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = r.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setState({ busy: false, note: `${n0(r.rows)} rows${r.more ? `; part ${r.part}` : ""}`, next: r.more ? r.part + 1 : null });
  };
  if (gate && !gate.ok) return <span className="text-[11px] text-muted" title={gate.why ?? ""}>CSV: family only</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={btn} disabled={state.busy} onClick={() => get(1)} aria-label={`Download ${label}`}>{state.busy ? "Making…" : label}</button>
      {state.next && <button type="button" className={btn} onClick={() => get(state.next!)}>Part {state.next}</button>}
      {state.note && <span className="text-[11px] text-muted">{state.note}</span>}
    </span>
  );
}

// ------------------------------------------------------------------ tables
function Table({ rows, cols, pageSize = 50, onPick, pick }: { rows: Row[]; cols?: string[]; pageSize?: number; onPick?: (r: Row) => void; pick?: string }) {
  const [page, setPage] = useState(1);
  const keys = useMemo(() => cols ?? [...new Set(rows.slice(0, 50).flatMap((r) => Object.keys(r)))].slice(0, 14), [rows, cols]);
  if (!rows.length) return <p className="text-xs text-muted">Nothing stored yet.</p>;
  const pages = Math.ceil(rows.length / pageSize);
  const p = Math.min(page, pages);
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-muted">{keys.map((k) => <th key={k} className="py-1 pr-3 font-normal">{k}</th>)}</tr>
          </thead>
          <tbody>
            {rows.slice((p - 1) * pageSize, p * pageSize).map((r, i) => (
              <tr key={i} className="border-t border-border">
                {keys.map((k) => (
                  <td key={k} className="py-1 pr-3 font-mono">
                    {onPick && k === pick ? <button type="button" className="text-primary hover:underline" onClick={() => onPick(r)}>{String(r[k] ?? "–")}</button> : typeof r[k] === "number" ? px(r[k] as number) : String(r[k] ?? "–")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && <Pager page={p} pages={pages} total={rows.length} set={setPage} />}
    </div>
  );
}

function Pager({ page, pages, total, set, more }: { page: number; pages: number; total: number; set: (p: number) => void; more?: boolean }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
      <button type="button" className={btn} disabled={page <= 1} onClick={() => set(page - 1)}>Previous</button>
      <span>Page {n0(page)} of {n0(pages)} ({n0(total)}{more ? "+" : ""} rows)</span>
      <button type="button" className={btn} disabled={page >= pages} onClick={() => set(page + 1)}>Next</button>
    </div>
  );
}

function Fields({ row }: { row: Record<string, string | number | boolean | null | undefined> | null | undefined }) {
  const e = Object.entries(row ?? {}).filter(([, v]) => v != null && v !== "");
  if (!e.length) return <p className="text-xs text-muted">Nothing stored.</p>;
  return <dl className="grid grid-cols-1 gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2">{e.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="shrink-0 text-muted">{k}</dt><dd className="truncate font-mono" title={String(v)}>{String(v)}</dd></div>)}</dl>;
}

function Section({ title, hint, children, csv, open }: { title: string; hint?: string; children: ReactNode; csv?: CsvAsk; open?: boolean }) {
  return (
    <Fold summary={title} hint={hint} className="rounded-xl border border-border bg-surface" lazy open={open}>
      <div className="space-y-2 px-4 py-3">
        {csv && <div className="flex justify-end"><CsvButton ask={csv} /></div>}
        {children}
      </div>
    </Fold>
  );
}

// ------------------------------------------------------------------ chart
const RANGES = [["1M", 31], ["6M", 183], ["1Y", 366], ["5Y", 1827], ["10Y", 3653], ["Max", 0]] as const;
function SeriesChart({ points, unit = "close" }: { points: Array<{ t: number; v: number }>; unit?: string }) {
  const [range, setRange] = useState<number>(0);
  const [log, setLog] = useState(true);
  const data = useMemo(() => {
    const last = points.length ? points[points.length - 1].t : 0;
    const from = range ? last - range * 86_400_000 : -Infinity;
    const shown = points.filter((p) => p.t >= from && p.v > 0);
    const step = Math.max(1, Math.ceil(shown.length / 1500));
    return step === 1 ? shown : shown.filter((_, i) => i % step === 0 || i === shown.length - 1);
  }, [points, range]);
  if (!points.length) return <p className="text-xs text-muted">No stored points to draw.</p>;
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  return (
    <div>
      <div className="flex flex-wrap gap-1">
        {RANGES.map(([k, d]) => <button key={k} type="button" className={`min-h-9 rounded-full border px-3 text-xs ${on(range === d)}`} aria-pressed={range === d} onClick={() => setRange(d)}>{k}</button>)}
        <button type="button" className={`min-h-9 rounded-full border px-3 text-xs ${on(log)}`} aria-pressed={log} onClick={() => setLog(!log)}>{log ? "Log scale" : "Linear scale"}</button>
      </div>
      <div className="mt-1 h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} tickFormatter={day} tick={{ fontSize: 10, fill: "var(--color-muted)" }} minTickGap={50} />
            <YAxis dataKey="v" scale={log ? "log" : "linear"} domain={["auto", "auto"]} tick={{ fontSize: 10, fill: "var(--color-muted)" }} width={56} tickFormatter={(v: number) => px(v)} orientation="right" />
            <Tooltip labelFormatter={(t) => day(Number(t))} formatter={(v) => [px(Number(v)), unit]} contentStyle={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", fontSize: 12 }} />
            <Line type="linear" dataKey="v" stroke="var(--color-chart-price)" dot={false} strokeWidth={1.5} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ views
function SearchView({ open, mic = "" }: { open: (symbol: string, mic: string) => void; mic?: string }) {
  const fetchSearch = useServerFn(loadMsxSearch);
  const [form, setForm] = useState({ q: "", mic, country: "", type: "", price: "", history: "", pageSize: 50, page: 1 });
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setForm((f) => (f.q === typed ? f : { ...f, q: typed, page: 1 })), 300);
    return () => clearTimeout(t);
  }, [typed]);
  const query = { q: form.q, mic: form.mic || null, country: form.country || null, type: form.type || null, price: form.price || null, history: form.history || null, page: form.page, pageSize: form.pageSize };
  const s = useLoad<Search | null>(() => fetchSearch({ data: query }), JSON.stringify(query));
  const [last, setLast] = useState<Search | null>(null);
  useEffect(() => {
    if (s) setLast(s);
  }, [s]);
  const r = s ?? last;
  const set = (k: keyof typeof form, v: string | number) => setForm((f) => ({ ...f, [k]: v, page: k === "page" ? Number(v) : 1 }));
  const sel = "min-h-11 rounded-lg border border-border bg-surface px-2 text-sm";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Symbol, name or exchange, e.g. AAPL, shell, XLON" aria-label="Search Marketstack's tickers" className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm sm:w-80" />
        <select aria-label="Exchange" className={sel} value={form.mic} onChange={(e) => set("mic", e.target.value)}>
          <option value="">Every exchange</option>
          {form.mic && !(r?.exchanges ?? []).some((e) => e.mic === form.mic) && <option value={form.mic}>{form.mic}</option>}
          {(r?.exchanges ?? []).filter((e) => e.n > 0).map((e) => <option key={e.mic} value={e.mic}>{e.mic}{e.name ? ` · ${e.name.slice(0, 40)}` : ""} ({n0(e.n)})</option>)}
        </select>
        <select aria-label="Country" className={sel} value={form.country} onChange={(e) => set("country", e.target.value)}>
          <option value="">Every country</option>
          {(r?.countries ?? []).map((c) => <option key={c.code} value={c.code}>{c.code} ({n0(c.n)})</option>)}
        </select>
        <select aria-label="Type" className={sel} value={form.type} onChange={(e) => set("type", e.target.value)}>
          <option value="">Stocks, funds, indexes</option><option value="stock">Stocks</option><option value="etf">Funds (ETF)</option><option value="index">Indexes</option>
        </select>
        <select aria-label="Has a stored price" className={sel} value={form.price} onChange={(e) => set("price", e.target.value)}>
          <option value="">Price or not</option><option value="yes">Has a price</option><option value="no">No price yet</option>
        </select>
        <select aria-label="Has 15-year history" className={sel} value={form.history} onChange={(e) => set("history", e.target.value)}>
          <option value="">History or not</option><option value="yes">Has history</option><option value="no">No history yet</option>
        </select>
      </div>
      {r === undefined ? (
        <p className="text-xs text-muted">Reading the directory…</p>
      ) : !r ? (
        <p className="text-xs text-muted">The store could not be read just now.</p>
      ) : (
        <div className={s === undefined ? "opacity-60" : ""}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted">{n0(r.total)}{r.more ? "+" : ""} of {n0(r.directory)} tickers match. Prices: {r.source}{r.priced ? "" : ` (${r.pricedWhy})`}.</p>
            <CsvButton ask={{ what: "search", query }} />
          </div>
          <div className="mt-1 overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted">{["Symbol", "Name", "Exchange", "Country", "Type", "Close", "Day", "History", "Next asked"].map((h) => <th key={h} className="py-1 pr-3 font-normal">{h}</th>)}</tr>
              </thead>
              <tbody>
                {r.rows.map((x) => (
                  <tr key={`${x.symbol}|${x.mic}`} className="border-t border-border">
                    <td className="py-1 pr-3 font-mono"><button type="button" className="text-primary hover:underline" onClick={() => open(x.symbol, x.mic)}>{x.symbol}</button></td>
                    <td className="max-w-56 truncate py-1 pr-3" title={x.name}>{x.name}</td>
                    <td className="py-1 pr-3 font-mono" title={x.exchange ?? ""}>{x.mic}</td>
                    <td className="py-1 pr-3">{x.country ?? "–"}</td>
                    <td className="py-1 pr-3">{x.type}</td>
                    {/* tabs14: an empty close says why (withheld, or never read) instead of a dash. */}
                    <td className="py-1 pr-3 text-right font-mono">{x.close != null ? px(x.close) : <span className="font-sans text-muted" title={r.priced ? "No end-of-day close stored for this listing yet" : `Prices withheld: ${r.pricedWhy}`}>{r.priced ? "not read" : "withheld"}</span>}</td>
                    <td className="py-1 pr-3 font-mono">{x.closeDay ?? <span className="font-sans text-muted">{r.priced ? "not read" : "withheld"}</span>}</td>
                    <td className="py-1 pr-3">{x.history ?? "not in the work list"}</td>
                    <td className="py-1 pr-3 font-mono">{x.next ?? (x.lane === "free" ? "free source" : x.lane === "none" ? "not asked" : "–")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!r.rows.length && <p className="text-xs text-muted">No ticker matches.</p>}
          <Pager page={r.page} pages={r.pages} total={r.total} more={r.more} set={(p) => set("page", p)} />
          <label className="mt-1 inline-flex items-center gap-2 text-[11px] text-muted">Rows a page
            <select className={sel} value={form.pageSize} onChange={(e) => set("pageSize", Number(e.target.value))}>{[25, 50, 100, 200].map((n) => <option key={n} value={n}>{n}</option>)}</select>
          </label>
        </div>
      )}
    </div>
  );
}

function TickerView({ symbol, mic, open }: { symbol: string; mic: string; open: (symbol: string, mic: string) => void }) {
  const fetchTicker = useServerFn(loadMsxTicker);
  const [typed, setTyped] = useState(symbol);
  useEffect(() => setTyped(symbol), [symbol]);
  const t = useLoad<Ticker | null>(() => (symbol ? fetchTicker({ data: { symbol, mic } }) : Promise.resolve(null)), `${symbol}|${mic}`);
  const go = (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) open(typed.trim().toUpperCase(), ""); }}>
      <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="A symbol, e.g. AAPL or SHEL.XLON" aria-label="Open a listing" className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm sm:w-72" />
      <button type="submit" className={btn}>Open</button>
    </form>
  );
  if (!symbol) return <div className="space-y-2">{go}<p className="text-xs text-muted">Pick a ticker from Search, or type its symbol.</p></div>;
  if (t === undefined) return <div className="space-y-2">{go}<p className="text-xs text-muted">Reading everything stored for {symbol}…</p></div>;
  if (!t) return <div className="space-y-2">{go}<p className="text-xs text-muted">Neither Marketstack's directory nor the work list holds {symbol}.</p></div>;
  const h = t.history;
  const points = h.rows.map((r) => ({ t: Date.parse(`${r.day}T21:00:00Z`), v: r.c }));
  const intradayRows = t.asof.filter((a) => a.series.startsWith("intraday"));
  const otherAsof = t.asof.filter((a) => !a.series.startsWith("intraday"));
  const ask = { symbol: t.symbol, mic: t.ticker?.mic ?? "" };
  return (
    <div className="space-y-3" data-msx-ticker={t.symbol}>
      {go}
      <div>
        <h3 className="text-base font-semibold">{t.symbol} <span className="font-normal text-muted">{t.ticker?.name ?? ""}</span></h3>
        <p className="text-sm">
          {t.latest ? <>Latest stored close <span className="font-mono">{px(t.latest.close)}</span> on {t.latest.day}{t.latest.closeAdj !== t.latest.close ? ` (${px(t.latest.closeAdj)} on today's share basis)` : ""}.</> : t.priced ? "No close stored yet." : `Prices withheld: ${t.pricedWhy}.`}{" "}
          <span className="text-muted">{t.next.text}</span>
        </p>
        <p className="text-[11px] text-muted">Source: {t.source}. Stored as {t.store}.{t.venues.length > 1 ? " Also listed:" : ""} {t.venues.filter((v) => v.mic !== t.ticker?.mic).map((v) => <button key={`${v.symbol}|${v.mic}`} type="button" className="mr-2 text-primary hover:underline" onClick={() => open(v.symbol, v.mic)}>{v.symbol} {v.mic}</button>)}</p>
      </div>
      <Section title="Daily history" hint={`${n0(h.rows.length)} sessions${h.rows.length ? `, ${h.rows[0].day} to ${h.rows[h.rows.length - 1].day}` : ""}${h.dropped.length ? `, ${n0(h.dropped.reduce((n, d) => n + d.sessions, 0))} left out` : ""}`} csv={{ what: "history", ...ask }} open>
        <SeriesChart points={points} />
        <p className="text-[11px] text-muted">Closes on today's share basis (later splits undone; dividends left in).{h.note ? ` ${h.note}` : ""}</p>
        <Fold summary="Every stored session" hint="newest first" className="rounded-lg border border-border" lazy>
          <div className="px-3 py-2">
            <Table rows={h.rows.slice().reverse().map((r) => ({ day: r.day, close: r.raw, "today's basis": r.c, open: r.o, high: r.h, low: r.l, volume: r.v, split: r.sf !== 1 ? r.sf : null, dividend: r.dv || null }))} pageSize={100} />
          </div>
        </Fold>
      </Section>
      <Section title="Listing" hint="every stored field: ticker, exchange, work list, company" csv={{ what: "info", ...ask }}>
        <h4 className="text-xs font-semibold">Ticker (Marketstack's directory)</h4>
        <Fields row={t.ticker} />
        <h4 className="text-xs font-semibold">Exchange</h4>
        <Fields row={t.exchange} />
        <p className="text-xs"><span className="text-muted">Currency:</span> {t.currency ?? "not stored (the directory and exchanges tables keep none; the company information holds it when read)"}</p>
        <h4 className="text-xs font-semibold">Work list</h4>
        <Fields row={t.queue} />
        <h4 className="text-xs font-semibold">Company information{t.info ? ` (read ${t.info.day})` : ""}</h4>
        {t.info ? <Fields row={t.info.row} /> : <p className="text-xs text-muted">Not read yet: it is read the first time the stock page opens, never from here.</p>}
      </Section>
      <Section title="Dividends" hint={`${n0(t.dividends.rows.length)} stored · ${t.dividends.label}`} csv={{ what: "dividends", ...ask }}>
        <p className="text-[11px] text-warn">{t.dividends.label}.</p>
        <Table rows={t.dividends.rows.map((r) => ({ "ex day": r.exDay, amount: r.amount, "pay day": r.payDay, "record day": r.recordDay, "declared day": r.declaredDay, frequency: r.frequency }))} />
      </Section>
      <Section title="Splits" hint={`${n0(t.splits.rows.length)} stored · ${t.splits.label}`} csv={{ what: "splits", ...ask }}>
        <p className="text-[11px] text-warn">{t.splits.label}.</p>
        <Table rows={t.splits.rows.map((r) => ({ day: r.day, ratio: r.ratio, factor: r.factor }))} />
      </Section>
      <Section title="Intraday bars" hint={`${t.intraday.sessions.length} session${t.intraday.sessions.length === 1 ? "" : "s"} kept, ${n0(intradayRows.length)} realtime bars`} csv={{ what: "intraday", ...ask }}>
        {t.intraday.kept.map((k) => <p key={k.key} className="text-xs"><span className="text-muted">{k.key === "ms-bar" ? "Newest bar" : "Newest price"} (kept {k.read?.slice(0, 16).replace("T", " ")} UTC):</span> <span className="font-mono">{Object.entries(k.fields).map(([a, b]) => `${a} ${b}`).join(" · ")}</span></p>)}
        {t.intraday.sessions.map((s) => (
          <Fold key={s.day} summary={`Session ${s.day}`} hint={`${s.bars.length} bars (15-minute, IEX)`} className="rounded-lg border border-border" lazy>
            <div className="px-3 py-2"><Table rows={s.bars.map((b) => ({ time: new Date(b.t).toISOString().slice(11, 16), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }))} /></div>
          </Fold>
        ))}
        <h4 className="text-xs font-semibold">Realtime bars (1-minute, IEX), newest first</h4>
        <Table rows={intradayRows.map((a) => ({ series: a.series, "bar time": a.asOf.slice(0, 16).replace("T", " "), "known at": a.knownAt.slice(0, 16).replace("T", " "), price: a.value, ...(a.extra ?? {}) }))} />
      </Section>
      {otherAsof.length > 0 && (
        <Section title="As-of series" hint={`${n0(otherAsof.length)} rows (marketstack_asof)`} csv={{ what: "asof", ...ask }}>
          <Table rows={otherAsof.map((a) => ({ series: a.series, "as of": a.asOf.slice(0, 16).replace("T", " "), "known at": a.knownAt.slice(0, 16).replace("T", " "), value: a.value }))} />
        </Section>
      )}
      {t.holdings && (
        <Section title="Fund holdings" hint={`${n0(t.holdings.rows.length)} rows, read ${t.holdings.day} · not cross-checked`} csv={{ what: "holdings", ...ask }}>
          <Table rows={t.holdings.rows} pageSize={100} onPick={(r) => r.symbol && open(String(r.symbol), "")} pick="symbol" />
        </Section>
      )}
    </div>
  );
}

function ExchangesView({ open }: { open: (mic: string) => void }) {
  const fetchEx = useServerFn(loadMsxExchanges);
  const e = useLoad<Exchanges | null>(() => fetchEx(), "ex");
  const [find, setFind] = useState("");
  if (e === undefined) return <p className="text-xs text-muted">Reading the exchanges…</p>;
  if (!e) return <p className="text-xs text-muted">The store could not be read just now.</p>;
  const f = find.trim().toLowerCase();
  const rows = f ? e.exchanges.filter((x) => Object.values(x).some((v) => String(v).toLowerCase().includes(f))) : e.exchanges;
  return (
    <div className="space-y-3">
      <Section title="Exchanges" hint={`${n0(e.exchanges.length)} stored, with their ticker counts`} csv={{ what: "exchanges" }} open>
        <input type="search" value={find} onChange={(ev) => setFind(ev.target.value)} placeholder="Filter, e.g. Japan, XTKS" aria-label="Filter exchanges" className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm sm:w-72" />
        <Table rows={rows} cols={["mic", "name", "acronym", "country", "city", "tickers", "status", "website", "seen at"]} pageSize={100} onPick={(r) => open(String(r.mic))} pick="mic" />
        <p className="text-[11px] text-muted">Pick a code to search its tickers.</p>
      </Section>
      <Section title="Time zones" hint={e.timezones ? `${n0(e.timezones.rows.length)} stored, read ${e.timezones.day}` : "not read yet"} csv={{ what: "timezones" }}>
        <Table rows={e.timezones?.rows ?? []} pageSize={100} />
      </Section>
      <Section title="Currencies" hint={e.currencies ? `${n0(e.currencies.rows.length)} stored, read ${e.currencies.day}` : "not read yet"} csv={{ what: "currencies" }}>
        <Table rows={e.currencies?.rows ?? []} pageSize={100} />
      </Section>
    </div>
  );
}

function SeriesView({ kind, id }: { kind: "index" | "bond" | "commodity"; id: string }) {
  const fetchSeries = useServerFn(loadMsxSeries);
  const s = useLoad<Series | null>(() => fetchSeries({ data: { kind, id } }), `${kind}|${id}`);
  if (s === undefined) return <p className="text-xs text-muted">Reading {id}…</p>;
  if (!s) return <p className="text-xs text-muted">The store could not be read just now.</p>;
  const hist = s.history.map((r) => ({ t: Date.parse(String(r.date ?? r.datetime ?? "")), v: Number(r.price ?? r.commodity_price ?? r.close ?? NaN) })).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v)).sort((a, b) => a.t - b.t);
  const points = s.series.length >= 2 ? s.series.map((r) => ({ t: Date.parse(r.asOf), v: r.value })) : hist;
  return (
    <div className="space-y-2 rounded-lg border border-border px-3 py-2">
      <div className="flex items-center justify-between"><h4 className="text-xs font-semibold">{id}: {n0(s.series.length)} stored reads{s.history.length ? `, ${n0(s.history.length)} history rows` : ""}</h4><CsvButton ask={{ what: "series", kind, id }} /></div>
      <SeriesChart points={points} unit={kind === "bond" ? "yield %" : kind === "index" ? "level" : "price"} />
      <Table rows={s.series.slice().reverse().map((r) => ({ "as of": r.asOf.slice(0, 16).replace("T", " "), "known at": r.knownAt.slice(0, 16).replace("T", " "), value: r.value, ...(r.extra ?? {}) }))} />
      {s.history.length > 0 && (
        <Fold summary="Stored yearly history" hint={`${n0(s.history.length)} rows`} className="rounded-lg border border-border" lazy>
          <div className="px-3 py-2"><div className="flex justify-end"><CsvButton ask={{ what: "history-years", id }} /></div><Table rows={s.history} pageSize={100} /></div>
        </Fold>
      )}
    </div>
  );
}

function MarketsList({ kind, title }: { kind: "index" | "bond" | "commodity"; title: string }) {
  const fetchMarkets = useServerFn(loadMsxMarkets);
  const m = useLoad<Markets | null>(() => fetchMarkets({ data: { kind } }), kind);
  const [pick, setPick] = useState<string | null>(null);
  return (
    <Section title={title} hint={m ? `${m.rows.length} stored · ${m.source}` : undefined} csv={{ what: "markets", kind }} open={kind === "index"}>
      {m === undefined ? <p className="text-xs text-muted">Reading…</p> : !m ? <p className="text-xs text-muted">The store could not be read just now.</p> : (
        <>
          <Table rows={m.rows.map((r) => ({ name: r.id, ...r.fields, "read": r.read, "series reads": r.series?.n ?? 0, "series from": r.series?.first?.slice(0, 10) ?? null, ...(kind === "commodity" ? { "history years": r.historyYears.join(" ") || null } : {}) }))} onPick={(r) => setPick(String(r.name))} pick="name" />
          <p className="text-[11px] text-muted">Pick a name for its whole stored series.</p>
          {pick && <SeriesView kind={kind} id={pick} />}
        </>
      )}
    </Section>
  );
}

function FundsView({ open }: { open: (symbol: string) => void }) {
  const fetchFunds = useServerFn(loadMsxFunds);
  const f = useLoad<Funds | null>(() => fetchFunds(), "funds");
  if (f === undefined) return <p className="text-xs text-muted">Reading the funds…</p>;
  if (!f) return <p className="text-xs text-muted">The store could not be read just now.</p>;
  return (
    <div className="space-y-3">
      <Section title="Funds with stored holdings" hint={`${f.held.length} funds · ${f.source}`} open>
        <Table rows={f.held.map((h) => ({ fund: h.id, read: h.read, holdings: h.holdings }))} onPick={(r) => open(String(r.fund))} pick="fund" />
        <p className="text-[11px] text-muted">Pick a fund for its holdings on its listing page.</p>
      </Section>
      <Section title="Marketstack's fund list" hint={f.list ? `${n0(f.list.rows.length)} funds, read ${f.list.day}` : "not read yet"} csv={{ what: "funds" }}>
        <Table rows={f.list?.rows ?? []} pageSize={100} />
      </Section>
    </div>
  );
}

function CoverageView() {
  const fetchCov = useServerFn(loadMsxCoverage);
  const c = useLoad<Coverage | null>(() => fetchCov(), "cov");
  if (c === undefined) return <p className="text-xs text-muted">Counting what is stored…</p>;
  if (!c) return <p className="text-xs text-muted">The store could not be read just now.</p>;
  const d = c.directory;
  const w = c.workList;
  const lane = { daily: "Every session", rotation: `In turn, every ${c.every} sessions`, free: "Priced by a free source (not asked)", left: "Left the work list (not asked)" } as const;
  return (
    <div className="space-y-3">
      <p className="text-sm">
        Marketstack's directory: {n0(d.tickers)} tickers ({n0(d.withEod)} with end-of-day rows at Marketstack, {n0(d.withIntraday)} with intraday). The work list asks about {n0(w.total)} listings and {n0(w.priced)} have a stored price; {n0(d.notInWorkList)} directory tickers with end-of-day rows are not in it yet.
      </p>
      {c.pace && <p className="text-xs text-muted">{c.pace.text}</p>}
      <Section title="By lane" hint="how often each listing is asked" open>
        <Table rows={w.lanes.map((l) => ({ lane: lane[l.lane], listings: l.n, "with a price": l.priced, "without": l.n - l.priced }))} />
      </Section>
      <Section title="15-year history" hint={c.pace ? `${n0(c.pace.historyDone)} of ${n0(c.pace.historyOf)} read; about ${n0(c.pace.historyTickersADay)} a day${c.pace.historyDay ? `, done about ${c.pace.historyDay}` : ""}` : undefined} open>
        <Table rows={w.history.map((h) => ({ state: h.status, listings: h.n, US: h.us, foreign: h.world }))} />
      </Section>
      <Section title="The rotation's next dates" hint={`${c.rotation.length} dates · last finished session ${c.target}`} csv={{ what: "coverage" }}>
        <Table rows={c.rotation.map((r) => ({ "next asked for": r.day, listings: r.n }))} />
        <p className="text-[11px] text-muted">Each listing's own date is on its page and in Search's last column.</p>
      </Section>
      <Section title="Other stores" hint={`${c.misc.length} kinds`}>
        <Table rows={c.misc.map((m) => ({ kind: m.kind, names: m.ids, reads: m.reads, newest: m.last }))} />
      </Section>
      <p className="text-[11px] text-muted">Counted {c.at.slice(0, 16).replace("T", " ")} UTC; kept half an hour.</p>
    </div>
  );
}

/** Sources -> Marketstack explorer. */
export function MarketstackExplorer() {
  const [nav, setNav] = useState<{ sub: Sub; symbol: string; mic: string; micFilter: string }>(() => ({ ...readAddress(), micFilter: "" }));
  useEffect(() => writeAddress(nav.sub, nav.symbol, nav.mic), [nav.sub, nav.symbol, nav.mic]);
  const openTicker = (symbol: string, mic: string) => setNav((n) => ({ ...n, sub: "ticker", symbol, mic }));
  return (
    <section id="ms-explorer" className="scroll-mt-28 space-y-3 rounded-xl border border-border bg-surface px-5 py-4">
      <div>
        <h2 className="text-lg font-semibold">Marketstack explorer</h2>
        <p className="mt-1 text-sm text-muted">Everything stored from Marketstack, read from the site's own store (no new request is made from here).</p>
      </div>
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Explorer views">
        {SUBS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={nav.sub === k} className={`min-h-9 rounded-full border px-3 text-xs ${on(nav.sub === k)}`} onClick={() => setNav((n) => ({ ...n, sub: k }))}>{label}{k === "ticker" && nav.symbol ? `: ${nav.symbol}` : ""}</button>)}
      </div>
      {nav.sub === "search" && <SearchView key={nav.micFilter} mic={nav.micFilter} open={openTicker} />}
      {nav.sub === "ticker" && <TickerView symbol={nav.symbol} mic={nav.mic} open={openTicker} />}
      {nav.sub === "exchanges" && <ExchangesView open={(mic) => setNav((n) => ({ ...n, sub: "search", micFilter: mic }))} />}
      {nav.sub === "markets" && (
        <div className="space-y-3">
          <MarketsList kind="index" title="Indexes" />
          <MarketsList kind="bond" title="Government bonds (10-year yields)" />
          <MarketsList kind="commodity" title="Commodities" />
        </div>
      )}
      {nav.sub === "funds" && <FundsView open={(s) => openTicker(s, "")} />}
      {nav.sub === "coverage" && <CoverageView />}
    </section>
  );
}
