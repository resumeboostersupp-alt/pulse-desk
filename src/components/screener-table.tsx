import { useEffect, useMemo, useState } from "react";
import { LiveQuote } from "@/components/ui/live-quote";
import { TiltChip } from "@/components/tilt-chip";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { useAfterHoursMap } from "@/components/after-hours";
import { useSqueezeMap } from "@/components/squeeze-watch";
import { useDriversMap } from "@/components/drivers-panel";
import { useCatalystIndex } from "@/components/catalysts";
import { catalystsFor, chipText, nextCatalyst, recordOfLite } from "@/lib/catalysts";
import { MISSING_WHY } from "@/lib/squeeze";
import type { Found, ScreenerResult } from "@/lib/screener.functions";
import { loadStockExtras, type StockExtras } from "@/lib/daily-tabs.functions";
import {
  DASH, FLAG_WORDS, NO_FILTERS, PRESETS_KEY, SCREEN_CSV_HEADER, UNTESTED, parsePresets, passesScreen, screenCsvRow, sessionsTo, sortScreen, toCsv,
  type ScreenFilters, type ScreenFlag, type ScreenLine, type ScreenPreset, type ScreenSortKey,
} from "@/lib/daily-tabs";

// The Screener's one table: every flagged stock of the newest scan with the newer fields other tabs compute (after-hours
// move, squeeze score, drivers agreement, days to cover, cash pile, financials freshness, next company event), filters,
// presets kept in this browser and a CSV of what is shown. Display only: the flags and their tested record are unchanged.

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const signed = (x: number | null | undefined, d = 1) => (num(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(d)}%` : DASH);
const tone = (x: number | null | undefined) => (!num(x) ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");
const FLAGS: ScreenFlag[] = ["surge", "plunge", "high63", "low63"];

const COLS: Array<{ key: ScreenSortKey; label: string; title: string }> = [
  { key: "symbol", label: "Stock", title: "Symbol, name and the scan's flags" },
  { key: "ret1", label: "Day", title: "Move at the scanned close (stored scan)" },
  { key: "z", label: "× usual", title: "Day move in units of the stock's usual daily move" },
  { key: "ret20", label: "20d", title: "20-session move (stored scan)" },
  { key: "ahMove", label: "After hours", title: "Extended-hours move since the close (after-hours collector, Yahoo). Only stocks on its lists." },
  { key: "squeezeScore", label: "Squeeze", title: `Squeeze watch setup score; only Explosive and Under $10 stocks are scored. ${UNTESTED}` },
  { key: "driversAgree", label: "Drivers", title: `Independent drivers agreeing (drivers strip); only Explosive and Under $10 stocks. ${UNTESTED}` },
  { key: "dtc", label: "Days to cover", title: "FINRA short interest over average daily volume, newest settled date" },
  { key: "pilePct", label: "Cash pile", title: "Cash plus short-term investments against the prior quarter (Nasdaq figures the site stores)" },
  { key: "catalystIn", label: "Next event", title: "The stock's next company event (catalysts index), in sessions" },
];

function savePresets(list: ScreenPreset[]) {
  try {
    window.localStorage.setItem(PRESETS_KEY, JSON.stringify(list));
  } catch { /* storage can be off */ }
}

export function ScreenerTable({ result, onOpen }: { result: ScreenerResult; onOpen: (market: Found) => void }) {
  const board = result.board;
  const ah = useAfterHoursMap();
  const squeeze = useSqueezeMap();
  const dx = useDriversMap("explosive");
  const du = useDriversMap("under10");
  const cat = useCatalystIndex();
  const fetchExtras = useServerFn(loadStockExtras);
  const symbols = useMemo(() => (board?.rows ?? []).map((r) => r.symbol).sort().slice(0, 300), [board]);
  const key = symbols.join(",");
  const [extras, setExtras] = useState<StockExtras | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    fetchExtras({ data: { symbols: key.split(",") } }).then((x) => live && setExtras(x)).catch(() => live && setExtras({ rows: {}, at: new Date().toISOString() }));
    return () => {
      live = false;
    };
  }, [fetchExtras, key]);

  const lines = useMemo<ScreenLine[]>(() => {
    const idx = cat?.index ?? null;
    return (board?.rows ?? []).map((r) => {
      const m = result.names[r.symbol];
      const a = ah?.get(r.symbol) ?? null;
      const q = squeeze?.get(r.symbol) ?? null;
      const d = dx?.get(r.symbol) ?? du?.get(r.symbol) ?? null;
      const x = extras?.rows[r.symbol] ?? null;
      const lite = idx?.recs[r.symbol];
      const next = idx && lite ? nextCatalyst(catalystsFor({ from: idx.day, rec: recordOfLite(r.symbol, lite), days: 30, includeMarket: false })) : null;
      return {
        symbol: r.symbol,
        name: m?.n ?? r.symbol,
        sector: m?.sec ?? "",
        cap: m?.cap ?? 0,
        close: r.close,
        ret1: r.ret1,
        ret5: num(r.ret5) ? r.ret5 : null,
        ret20: num(r.ret20) ? r.ret20 : null,
        z: r.z,
        flags: FLAGS.filter((f) => r[f]),
        ahMove: a ? a.move : null,
        squeezeScore: q?.score ?? null,
        squeezeWatch: q ? q.watch : null,
        stagePoints: q?.points ?? null,
        driversAgree: d ? Math.max(d.bull, d.bear) : null,
        driversDir: d ? d.direction : null,
        dtc: x?.dtc ?? null,
        dtcDate: x?.dtcDate ?? null,
        pile: x?.pile ?? null,
        pilePct: x?.pilePct ?? null,
        quarterEnd: x?.quarterEnd ?? null,
        finStale: x ? (x.quarterEnd ? x.newerReported != null : null) : null,
        catalystIn: next && idx ? sessionsTo(idx.day, next.date) : null,
        catalystText: next && idx ? chipText(next, idx.day) : null,
      };
    });
  }, [board, result.names, ah, squeeze, dx, du, extras, cat]);

  const [filters, setFilters] = useState<ScreenFilters>(NO_FILTERS);
  const [sort, setSort] = useState<{ key: ScreenSortKey; dir: 1 | -1 }>({ key: "symbol", dir: 1 });
  const [presets, setPresets] = useState<ScreenPreset[]>([]);
  const [name, setName] = useState("");
  useEffect(() => {
    try {
      setPresets(parsePresets(window.localStorage.getItem(PRESETS_KEY)));
    } catch { /* storage can be off */ }
  }, []);
  const shown = useMemo(() => sortScreen(lines.filter((l) => passesScreen(l, filters)), sort.key, sort.dir), [lines, filters, sort]);
  const set = <K extends keyof ScreenFilters>(k: K, v: ScreenFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const numberIn = (v: string, scale = 1) => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v) / scale);

  const download = () => {
    const blob = new Blob([toCsv(SCREEN_CSV_HEADER, shown.map(screenCsvRow))], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `screener-${board?.day ?? "scan"}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!board?.day) return null;
  const coverage = {
    ah: lines.filter((l) => l.ahMove != null).length,
    squeeze: lines.filter((l) => l.squeezeScore != null).length,
    drivers: lines.filter((l) => l.driversAgree != null).length,
    dtc: lines.filter((l) => l.dtc != null).length,
    pile: lines.filter((l) => l.pile != null).length,
    cat: lines.filter((l) => l.catalystIn != null).length,
  };
  const inputCls = "min-h-9 w-20 rounded-md border border-border bg-surface px-2 text-xs";
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Every flagged stock, with the newer fields</h2>
          <span className="font-mono text-xs text-muted">{shown.length} of {lines.length} · close of {board.day}</span>
        </div>
        <p className="mt-1 text-xs text-muted">
          Filled for this scan: after-hours {coverage.ah}, squeeze {coverage.squeeze}, drivers {coverage.drivers}, days to cover {coverage.dtc}, cash pile {coverage.pile}, next event {coverage.cat} of {lines.length}. Stored figures read {extras ? new Date(extras.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : DASH}. Float: {DASH} ({MISSING_WHY.siFloat})
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Filters">
          <select aria-label="Flag" value={filters.flag} onChange={(e) => set("flag", e.target.value as ScreenFilters["flag"])} className="min-h-9 rounded-md border border-border bg-surface px-2">
            <option value="any">Any flag</option>
            {FLAGS.map((f) => <option key={f} value={f}>{FLAG_WORDS[f]}</option>)}
          </select>
          <label className="inline-flex items-center gap-1">AH move ≥ <input aria-label="After-hours move at least, percent" inputMode="decimal" className={inputCls} placeholder="%" value={filters.minAh == null ? "" : String(+(filters.minAh * 100).toFixed(2))} onChange={(e) => set("minAh", numberIn(e.target.value, 100))} /></label>
          <label className="inline-flex items-center gap-1">DTC ≥ <input aria-label="Days to cover at least" inputMode="decimal" className={inputCls} value={filters.minDtc ?? ""} onChange={(e) => set("minDtc", numberIn(e.target.value))} /></label>
          <label className="inline-flex items-center gap-1">Drivers agree ≥ <input aria-label="Drivers agreeing at least" inputMode="numeric" className={inputCls} value={filters.minAgree ?? ""} onChange={(e) => set("minAgree", numberIn(e.target.value))} /></label>
          <label className="inline-flex items-center gap-1">Event within <input aria-label="Company event within sessions" inputMode="numeric" className={inputCls} value={filters.catalystWithin ?? ""} onChange={(e) => set("catalystWithin", numberIn(e.target.value))} /> sessions</label>
          {([["pileGrowing", "Cash pile growing"], ["squeezeOnly", "On squeeze watch"], ["freshFinancials", "Financials current"]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-pressed={filters[k]} onClick={() => set(k, !filters[k])} className={`min-h-9 rounded-full border px-3 ${filters[k] ? "border-primary text-primary" : "border-border text-muted"}`}>{label}</button>
          ))}
          <button type="button" onClick={() => setFilters(NO_FILTERS)} className="min-h-9 rounded-full border border-border px-3 text-muted">Clear</button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          {presets.map((p) => (
            <span key={p.name} className="inline-flex items-center rounded-full border border-border">
              <button type="button" onClick={() => setFilters(p.filters)} className="min-h-9 px-3">{p.name}</button>
              <button type="button" aria-label={`Delete preset ${p.name}`} onClick={() => { const next = presets.filter((x) => x.name !== p.name); setPresets(next); savePresets(next); }} className="min-h-9 px-2 text-muted">×</button>
            </span>
          ))}
          <input aria-label="Preset name" placeholder="Preset name" value={name} onChange={(e) => setName(e.target.value)} className="min-h-9 w-32 rounded-md border border-border bg-surface px-2" />
          <button type="button" disabled={!name.trim()} onClick={() => { const next = [...presets.filter((p) => p.name !== name.trim()), { name: name.trim().slice(0, 40), filters }].slice(-20); setPresets(next); savePresets(next); setName(""); }} className="min-h-9 rounded-full border border-border px-3 disabled:opacity-50">Save filters</button>
          <button type="button" onClick={download} disabled={!shown.length} className="min-h-9 rounded-full border border-primary/50 px-3 text-primary disabled:opacity-50">CSV of these {shown.length}</button>
        </div>
        <Fold summary="What each column is" hint="sources and gaps" className="mt-2" inset>
          <ul className="space-y-0.5 text-xs text-muted">
            {COLS.map((c) => <li key={c.key}><strong className="text-fg">{c.label}</strong>: {c.title}.</li>)}
            <li>A {DASH} means the figure is not stored for that stock (most $1B+ stocks are not on the squeeze or drivers lists). Presets are kept in this browser only. Nothing here is advice; these fields are context and none of them is used in the flags' tested record.</li>
          </ul>
        </Fold>
      </div>
      <div className="max-h-[32rem] overflow-auto">
        <table className="w-full min-w-[56rem] text-xs">
          <thead className="sticky top-0 bg-surface">
            <tr className="border-b border-border text-left text-muted">
              {COLS.map((c) => (
                <th key={c.key} scope="col" className="px-2 py-2 font-medium" title={c.title}>
                  <button type="button" className="min-h-8 hover:text-fg" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : c.key === "symbol" || c.key === "catalystIn" ? 1 : -1 }))}>
                    {c.label}{sort.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border font-mono">
            {shown.slice(0, 300).map((l) => (
              <tr key={l.symbol} className="hover:bg-surface-2">
                <td className="px-2 py-1.5 font-sans">
                  <button type="button" className="text-left" onClick={() => onOpen(result.names[l.symbol] ?? { s: l.symbol, n: l.symbol, sec: "", ind: "", cap: 0 })}>
                    <span className="font-mono">{l.symbol}</span> <span className="text-muted">{l.name.slice(0, 28)}</span>
                    <span className="block text-[10px] text-muted">{l.flags.map((f) => FLAG_WORDS[f]).join(" · ")}</span>
                  </button>
                  {/* The price now, from the shared stream, once it has a tick for a row on screen (the scan's figures stay as of its close). */}
                  <LiveQuote id={l.symbol} kind="equity" prefix="$" className="mt-0.5 text-[10px]" />
                  <TiltChip symbol={l.symbol} className="mt-0.5" />
                </td>
                <td className={`px-2 ${tone(l.ret1)}`}>{signed(l.ret1)}</td>
                <td className="px-2">{num(l.z) ? `${Math.abs(l.z).toFixed(1)}×` : DASH}</td>
                <td className={`px-2 ${tone(l.ret20)}`}>{signed(l.ret20, 0)}</td>
                <td className={`px-2 ${tone(l.ahMove)}`}>{signed(l.ahMove)}</td>
                <td className="px-2">{num(l.squeezeScore) ? `${l.squeezeScore.toFixed(1)}${l.squeezeWatch ? " watch" : ""}` : DASH}</td>
                <td className={`px-2 ${l.driversDir === "bullish" ? "text-up" : l.driversDir === "bearish" ? "text-down" : ""}`}>{l.driversAgree != null ? `${l.driversAgree} ${l.driversDir ?? ""}` : DASH}</td>
                <td className="px-2" title={l.dtcDate ? `FINRA, settled ${l.dtcDate}` : undefined}>{num(l.dtc) ? l.dtc.toFixed(1) : DASH}</td>
                <td className={`px-2 ${l.pile === "growing" ? "text-up" : l.pile === "shrinking" ? "text-down" : ""}`} title={l.quarterEnd ? `Quarter to ${l.quarterEnd}${l.finStale ? "; a newer report is known, not read yet" : ""}` : undefined}>
                  {l.pile ? `${l.pile === "growing" ? "▲" : l.pile === "shrinking" ? "▼" : "▶"} ${signed(l.pilePct, 0)}` : DASH}
                  {l.finStale ? <span className="ml-1 text-[10px] text-down">stale</span> : null}
                </td>
                <td className="px-2 font-sans" title={l.catalystText ?? undefined}>{l.catalystText ?? DASH}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="px-4 py-6 text-sm text-muted">{lines.length ? "No flagged stock passes these filters." : `No stock was flagged at the ${board.day} close.`}</p>}
        {shown.length > 300 && <p className="px-4 py-2 text-xs text-muted">Showing 300 of {shown.length}; the CSV has all of them.</p>}
      </div>
    </section>
  );
}
