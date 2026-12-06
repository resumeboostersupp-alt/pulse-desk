import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { PriceAt } from "@/components/ui/price-at";
import { AfterHoursChip, useAfterHoursMap } from "@/components/after-hours";
import { SqueezeChips, useSqueezeMap } from "@/components/squeeze-watch";
import { DriversStrip, useDriversMap } from "@/components/drivers-panel";
import { useCatalystIndex } from "@/components/catalysts";
import { catalystsFor, chipText, nextCatalyst, recordOfLite } from "@/lib/catalysts";
import { loadLines, type TrendLine } from "@/lib/lines.functions";
import { loadStockExtras, type StockExtras } from "@/lib/daily-tabs.functions";
import type { Quote, Series } from "@/lib/market.functions";
import { ALERTS_KEY, ALERTS_OFF, DASH, UNTESTED, alertHits, parseAlerts, sessionsTo, sortGlance, toLineOf, weekMove, type GlanceAlerts, type GlanceRow, type GlanceSortKey } from "@/lib/daily-tabs";

// Holdings at a glance: one sortable row per holding with the latest price and its session state, the day and week
// move, the distance to its ten-month line, the next company event, the squeeze / drivers / after-hours chips where
// those tabs score the stock, and the cash pile trend. Every figure comes from what the site already reads; nothing
// reads the owner's brokerage account. Alerts are the visitor's own rules, off by default, kept in this browser.

type HoldingLike = { id: string; symbol: string; name: string; kind: string; paid: number };
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const signed = (x: number | null | undefined, d = 1) => (num(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(d)}%` : DASH);
const tone = (x: number | null | undefined) => (!num(x) ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");
const price = (x: number | null | undefined) => (!num(x) ? DASH : x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 0 }) : x >= 1 ? x.toFixed(2) : x.toPrecision(3));
const kindOf = (k: string): "equity" | "crypto" | "fx" | "futures" => (k === "crypto" || k === "fx" || k === "futures" ? k : "equity");

const COLS: Array<{ key: GlanceSortKey; label: string; title: string }> = [
  { key: "symbol", label: "Holding", title: "Symbol and name" },
  { key: "day", label: "Day", title: "Change on the day (the board's quote)" },
  { key: "week", label: "Week", title: "Last price against the close five daily bars earlier (Yahoo daily bars the cards already read)" },
  { key: "toLine", label: "To its line", title: "Price against its ten-month average of finished month-end closes (Yahoo monthly closes)" },
  { key: "gain", label: "Since paid", title: "Price against the price you typed" },
  { key: "catalystIn", label: "Next event", title: "The next company event on the catalysts calendar, in sessions" },
];

export function HoldingsGlance({ holdings, board, series }: { holdings: HoldingLike[]; board: Quote[]; series: Record<string, Series> }) {
  const fetchLines = useServerFn(loadLines);
  const fetchExtras = useServerFn(loadStockExtras);
  const [lines, setLines] = useState<Record<string, TrendLine> | null>(null);
  const [extras, setExtras] = useState<StockExtras | null>(null);
  const ids = holdings.map((h) => h.id).join("|");
  const stocks = holdings.filter((h) => h.kind === "equity").map((h) => h.symbol.toUpperCase()).sort().join(",");
  useEffect(() => {
    if (!ids) return;
    let live = true;
    fetchLines({ data: { ids: ids.split("|") } }).then((rows) => live && setLines(Object.fromEntries(rows.map((r) => [r.id, r])))).catch(() => live && setLines({}));
    return () => {
      live = false;
    };
  }, [fetchLines, ids]);
  useEffect(() => {
    if (!stocks) return;
    let live = true;
    fetchExtras({ data: { symbols: stocks.split(",") } }).then((x) => live && setExtras(x)).catch(() => live && setExtras(null));
    return () => {
      live = false;
    };
  }, [fetchExtras, stocks]);
  const ah = useAfterHoursMap();
  const squeeze = useSqueezeMap();
  const dx = useDriversMap("explosive");
  const du = useDriversMap("under10");
  const cat = useCatalystIndex();

  const rows = useMemo<GlanceRow[]>(() => {
    const idx = cat?.index ?? null;
    return holdings.map((h) => {
      const q = board.find((x) => x.id === h.id);
      const bars = series[h.id]?.bars ?? null;
      const live = q && num(q.price) && q.price > 0 ? q.price : null;
      const last = live ?? (bars?.length ? bars[bars.length - 1].c : null);
      const asOf = live != null ? (num(q?.asOf) ? (q!.asOf as number) : null) : (bars?.length ? bars[bars.length - 1].t : null);
      const line = lines?.[h.id]?.line ?? null;
      const lite = h.kind === "equity" ? idx?.recs[h.symbol.toUpperCase()] : undefined;
      const next = idx && lite ? nextCatalyst(catalystsFor({ from: idx.day, rec: recordOfLite(h.symbol, lite), days: 30, includeMarket: false })) : null;
      return {
        id: h.id,
        symbol: h.symbol,
        name: h.name,
        kind: h.kind,
        price: last,
        asOf,
        day: live != null && q && num(q.change) ? q.change : null,
        week: weekMove(bars?.map((b) => b.c) ?? null, last),
        toLine: toLineOf(last, line),
        line,
        gain: num(last) && h.paid > 0 ? last / h.paid - 1 : null,
        catalystIn: next && idx ? sessionsTo(idx.day, next.date) : null,
        catalystText: next && idx ? chipText(next, idx.day) : null,
      };
    });
  }, [holdings, board, series, lines, cat]);

  const [sort, setSort] = useState<{ key: GlanceSortKey; dir: 1 | -1 }>({ key: "symbol", dir: 1 });
  const shown = sortGlance(rows, sort.key, sort.dir);
  const [alerts, setAlerts] = useState<GlanceAlerts>(ALERTS_OFF);
  useEffect(() => {
    try {
      setAlerts(parseAlerts(window.localStorage.getItem(ALERTS_KEY)));
    } catch { /* storage can be off */ }
  }, []);
  const saveAlerts = (a: GlanceAlerts) => {
    setAlerts(a);
    try {
      window.localStorage.setItem(ALERTS_KEY, JSON.stringify(a));
    } catch { /* storage can be off */ }
  };
  const hits = alertHits(rows, alerts);

  if (!holdings.length) return null;
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3 sm:px-5">
        <h2 className="text-lg font-semibold">At a glance</h2>
        <p className="mt-1 text-xs text-muted">Facts beside each holding from what the site already reads. Tap a heading to sort. {UNTESTED}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-xs">
          <thead>
            <tr className="border-b border-border text-left text-muted">
              {COLS.map((c) => (
                <th key={c.key} scope="col" className="px-2 py-2 font-medium first:pl-4" title={c.title}>
                  <button type="button" className="min-h-8 hover:text-fg" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : c.key === "symbol" || c.key === "catalystIn" ? 1 : -1 }))}>
                    {c.label}{sort.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map((r) => {
              const x = extras?.rows[r.symbol.toUpperCase()];
              const stock = r.kind === "equity";
              return (
                <tr key={r.id} className="align-top">
                  <td className="py-1.5 pl-4 pr-2">
                    <span className="font-mono">{r.symbol}</span> <span className="text-muted">{r.name.slice(0, 24)}</span>
                    <span className="block font-mono">{price(r.price)} <PriceAt asOf={r.asOf} kind={kindOf(r.kind)} symbol={r.id} className="text-[10px]" /></span>
                    {stock && (
                      <>
                        <AfterHoursChip symbol={r.symbol} map={ah} />
                        {squeeze?.has(r.symbol.toUpperCase()) ? <SqueezeChips symbol={r.symbol} map={squeeze} /> : null}
                        {dx?.has(r.symbol.toUpperCase()) ? <DriversStrip symbol={r.symbol} map={dx} /> : du?.has(r.symbol.toUpperCase()) ? <DriversStrip symbol={r.symbol} map={du} /> : null}
                        <span className={`block text-[10px] ${x?.pile === "growing" ? "text-up" : x?.pile === "shrinking" ? "text-down" : "text-muted"}`} title={x?.pileEnd ? `Nasdaq quarterly balance sheet, quarter to ${x.pileEnd}` : "No stored company figures for this stock"}>
                          cash pile {x?.pile ? `${x.pile === "growing" ? "▲" : x.pile === "shrinking" ? "▼" : "▶"} ${signed(x.pilePct, 0)} vs prior qtr${x.newerReported ? " (a newer quarter is reported, not read yet)" : ""}` : DASH}
                        </span>
                      </>
                    )}
                  </td>
                  <td className={`px-2 py-1.5 font-mono ${tone(r.day)}`}>{signed(r.day)}</td>
                  <td className={`px-2 py-1.5 font-mono ${tone(r.week)}`}>{signed(r.week)}</td>
                  <td className={`px-2 py-1.5 font-mono ${tone(r.toLine)}`} title={r.line ? `Ten-month line ${price(r.line)}` : lines ? "Under ten finished months of history, or no monthly closes read" : "Loading"}>{signed(r.toLine)}</td>
                  <td className={`px-2 py-1.5 font-mono ${tone(r.gain)}`}>{signed(r.gain)}</td>
                  <td className="px-2 py-1.5">{r.catalystText ?? (stock ? DASH : "not a company")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="border-t border-border px-4 py-3 sm:px-5">
        <Fold summary={`Alerts ${alerts.on ? "on" : "off"}`} hint="your own rules, kept in this browser" inset>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button type="button" aria-pressed={alerts.on} onClick={() => saveAlerts({ ...alerts, on: !alerts.on })} className={`min-h-9 rounded-full border px-3 ${alerts.on ? "border-primary text-primary" : "border-border text-muted"}`}>{alerts.on ? "Alerts on" : "Alerts off"}</button>
            <label className="inline-flex items-center gap-1"><input type="checkbox" checked={alerts.belowLine} onChange={(e) => saveAlerts({ ...alerts, belowLine: e.target.checked })} /> below its ten-month line</label>
            <label className="inline-flex items-center gap-1">day move ≥ <input inputMode="decimal" aria-label="Day move at least, percent" className="min-h-9 w-16 rounded-md border border-border bg-surface px-2" value={alerts.dayMove == null ? "" : String(+(alerts.dayMove * 100).toFixed(2))} onChange={(e) => saveAlerts({ ...alerts, dayMove: e.target.value.trim() === "" ? null : Number(e.target.value) / 100 })} />%</label>
            <label className="inline-flex items-center gap-1">company event within <input inputMode="numeric" aria-label="Company event within sessions" className="min-h-9 w-14 rounded-md border border-border bg-surface px-2" value={alerts.catalystWithin ?? ""} onChange={(e) => saveAlerts({ ...alerts, catalystWithin: e.target.value.trim() === "" ? null : Number(e.target.value) })} /> sessions</label>
          </div>
          {alerts.on ? (
            hits.length ? <ul className="mt-2 space-y-0.5 text-xs">{hits.map((h, i) => <li key={i}>{h.text}</li>)}</ul> : <p className="mt-2 text-xs text-muted">{DASH} Nothing matches your rules right now.</p>
          ) : (
            <p className="mt-2 text-xs text-muted">Off by default. When on, this list shows which holdings meet your rules while the page is open. Facts, not advice.</p>
          )}
        </Fold>
      </div>
    </section>
  );
}
