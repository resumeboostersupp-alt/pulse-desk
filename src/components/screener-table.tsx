import { useEffect, useMemo, useRef, useState } from "react";
import { noEventWithin } from "@/lib/gap-words";
import { LiveQuote } from "@/components/ui/live-quote";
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
import { EXTRAS_CAP, cashWords, extrasToFetch, flagCounts, flagHistory, flagHistoryWords, shortWords, signalsWords, whatHappened } from "@/lib/screener-plain";
// toneOfText (bug sweep 3): colour read from the figure as written, so "0.0%" is never green or red.
import { fmtSignedPct, toneOfText } from "@/components/ui/format";
import { SignalCellView, useSignalCells } from "@/components/signals-today";
import {
  NO_COLUMN_FILTERS, PHONE_COL_KEY, PHONE_EXTRA, PHONE_FIRST, PHONE_PAGE, PRESET_DAYS_KEY, columnFiltersOn, parsePresetColumns, parsePresetDays, passesColumns, phoneColumnOf, presetChange, rememberPresetDay,
  type ColumnFilters, type PhoneExtra, type PresetDays,
} from "@/lib/screener-columns";

// The Screener's one table: every flagged stock of the newest scan with the newer fields other tabs compute (after-hours
// move, squeeze score, drivers agreement, days to cover, cash pile, financials freshness, next company event), filters,
// presets kept in this browser and a CSV of what is shown. Display only: the flags and their tested record are unchanged.

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const signed = (x: number | null | undefined, d = 1) => fmtSignedPct(x, d, DASH);
const FLAGS: ScreenFlag[] = ["surge", "plunge", "high63", "low63"];

/** Plain names for a flag, as a person would say it. */
const FLAG_PLAIN: Record<ScreenFlag, string> = { surge: "Big up day", plunge: "Big down day", high63: "3-month high", low63: "3-month low" };

type ColKey = ScreenSortKey;
const COLS: Array<{ key: ColKey; label: string; title: string; need?: "ah" | "squeeze" | "drivers" }> = [
  { key: "symbol", label: "Stock and what happened", title: "The stock, its live price when the stream has one, and what the scan saw at the close" },
  { key: "ret1", label: "Today", title: "Change on the scanned day, close to close" },
  { key: "ret20", label: "Past month", title: "Change over the last 20 trading days" },
  { key: "driversAgree", label: "Other signals", title: `What the site's other readings lean (the Drivers strip): only stocks on the Explosive and Under $10 lists are scored. None of these readings has passed a test on its own, so this is not a call. ${UNTESTED}`, need: "drivers" },
  { key: "ahMove", label: "After hours", title: "Move since the close in extended trading (only stocks on the after-hours lists)", need: "ah" },
  { key: "squeezeScore", label: "Squeeze setup", title: `Squeeze watch setup score, only Explosive and Under $10 stocks. ${UNTESTED}`, need: "squeeze" },
  { key: "dtc", label: "Short sellers", title: "Days it would take short sellers to buy back their shares at normal volume (FINRA short interest over average daily volume, newest settled date). 10 days or more means many short bets" },
  { key: "pilePct", label: "Company cash", title: "Cash plus short-term investments against the quarter before (Nasdaq figures the site stores)" },
  { key: "catalystIn", label: "Next event", title: "The company's next known event, such as earnings, in trading days" },
];

// tabs18: a preset keeps its column filters beside its filters (screener-columns.ts reads them back by name).
type SavedPreset = ScreenPreset & { columns?: ColumnFilters };
function savePresets(list: SavedPreset[]) {
  try {
    window.localStorage.setItem(PRESETS_KEY, JSON.stringify(list));
  } catch { /* storage can be off */ }
}
const store = {
  get: (k: string) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      window.localStorage.setItem(k, v);
    } catch { /* storage can be off */ }
  },
};

export function ScreenerTable({ result, onOpen }: { result: ScreenerResult; onOpen: (market: Found) => void }) {
  const board = result.board;
  const ah = useAfterHoursMap();
  const squeeze = useSqueezeMap();
  const dx = useDriversMap("explosive");
  const du = useDriversMap("under10");
  const cat = useCatalystIndex();
  const fetchExtras = useServerFn(loadStockExtras);
  // Company cash and short-sale figures, asked for the rows on screen and kept as they come (extrasToFetch): one
  // request per new set of shown rows; `answered` says which rows were asked and came back, so a gap can say why.
  const [extras, setExtras] = useState<(StockExtras & { answered: ReadonlySet<string> }) | null>(null);
  const asked = useRef<{ day: string | null; set: Set<string> }>({ day: null, set: new Set() });
  if (asked.current.day !== (board?.day ?? null)) asked.current = { day: board?.day ?? null, set: new Set() };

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
  const [sort, setSort] = useState<{ key: ScreenSortKey; dir: 1 | -1 }>({ key: "z", dir: -1 });
  const [presets, setPresets] = useState<SavedPreset[]>([]);
  const [name, setName] = useState("");
  // tabs18: filters on the columns ScreenFilters has none for (the stock, Today, Past month), the phone's chosen column,
  // and each preset's members on the scan days this browser saw (for new today / dropped today).
  const [columns, setColumns] = useState<ColumnFilters>(NO_COLUMN_FILTERS);
  const [phoneCol, setPhoneCol] = useState<PhoneExtra>("ret20");
  const [phoneMax, setPhoneMax] = useState(PHONE_FIRST);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [presetDays, setPresetDays] = useState<PresetDays>({});
  useEffect(() => {
    const text = store.get(PRESETS_KEY);
    const cols = parsePresetColumns(text);
    setPresets(parsePresets(text).map((p) => (cols[p.name] ? { ...p, columns: cols[p.name] } : p)));
    setPhoneCol(phoneColumnOf(store.get(PHONE_COL_KEY)));
    setPresetDays(parsePresetDays(store.get(PRESET_DAYS_KEY)));
  }, []);
  const shown = useMemo(() => sortScreen(lines.filter((l) => passesScreen(l, filters) && passesColumns(l, columns)), sort.key, sort.dir), [lines, filters, columns, sort]);
  // Each preset's list on this scan, against the newest earlier scan day this browser kept for it.
  const presetLists = useMemo(() => presets.map((p) => ({ name: p.name, members: lines.filter((l) => passesScreen(l, p.filters) && passesColumns(l, p.columns ?? NO_COLUMN_FILTERS)).map((l) => l.symbol) })), [presets, lines]);
  const presetChanges = useMemo(() => (board?.day ? presetLists.map((p) => ({ ...p, change: presetChange(presetDays, p.name, board.day as string, p.members) })) : []), [presetLists, presetDays, board?.day]);
  // Written once the table's own figures are in (the company cash and short-sale figures come a moment later).
  const listsKey = presetLists.map((p) => `${p.name}:${p.members.join(" ")}`).join("|");
  useEffect(() => {
    const day = board?.day;
    if (!day || !extras || !presetLists.length) return;
    let next = parsePresetDays(store.get(PRESET_DAYS_KEY));
    for (const p of presetLists) next = rememberPresetDay(next, presetLists.map((x) => x.name), p.name, day, p.members);
    store.set(PRESET_DAYS_KEY, JSON.stringify(next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.day, listsKey, !!extras]);
  const phoneRows = shown.slice(0, phoneMax);
  const signals = useSignalCells(phoneRows.map((l) => l.symbol));
  const want = extrasToFetch((board?.rows ?? []).map((r) => r.symbol), shown.slice(0, EXTRAS_CAP).map((l) => l.symbol), asked.current.set).join(",");
  useEffect(() => {
    if (!want) return;
    const list = want.split(",");
    for (const s of list) asked.current.set.add(s);
    const day = asked.current.day;
    const keep = (rows: StockExtras["rows"], at: string) =>
      setExtras((prev) => (asked.current.day !== day ? prev : { rows: { ...(prev?.rows ?? {}), ...rows }, at, answered: new Set([...(prev?.answered ?? []), ...list]) }));
    fetchExtras({ data: { symbols: list } })
      .then((x) => keep(x.rows, x.at))
      .catch(() => {
        // Not answered: let these rows be asked again on the next change.
        for (const s of list) asked.current.set.delete(s);
      });
  }, [fetchExtras, want]);
  const set = <K extends keyof ScreenFilters>(k: K, v: ScreenFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const setCol = <K extends keyof ColumnFilters>(k: K, v: ColumnFilters[K]) => setColumns((f) => ({ ...f, [k]: v }));
  const numberIn = (v: string, scale = 1) => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v) / scale);
  const pctText = (x: number | null) => (x == null ? "" : String(+(x * 100).toFixed(2)));

  const download = () => {
    const blob = new Blob([toCsv(SCREEN_CSV_HEADER, shown.map(screenCsvRow))], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `screener-${board?.day ?? "scan"}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const small = "min-h-8 w-16 rounded-md border border-border bg-surface px-1.5 text-[11px]";
  const toggle = (on: boolean, label: string, flip: () => void) => (
    <button type="button" aria-pressed={on} onClick={flip} className={`min-h-8 rounded-full border px-2 text-[11px] ${on ? "border-primary text-primary" : "border-border text-muted"}`}>{label}</button>
  );
  const columnFilter = (k: ColKey) =>
    k === "symbol" ? <input aria-label="Filter: stock or name contains" placeholder="symbol or name" className={`${small} w-32`} value={columns.text} onChange={(e) => setCol("text", e.target.value.slice(0, 40))} />
    : k === "ret1" ? <input aria-label="Filter: today's move at least, percent" placeholder="≥ %" inputMode="decimal" className={small} value={pctText(columns.ret1Min)} onChange={(e) => setCol("ret1Min", numberIn(e.target.value, 100))} />
    : k === "ret20" ? <input aria-label="Filter: past month's move at least, percent" placeholder="≥ %" inputMode="decimal" className={small} value={pctText(columns.ret20Min)} onChange={(e) => setCol("ret20Min", numberIn(e.target.value, 100))} />
    : k === "driversAgree" ? <input aria-label="Filter: signals agreeing at least" placeholder="≥ n" inputMode="numeric" className={small} value={filters.minAgree ?? ""} onChange={(e) => set("minAgree", numberIn(e.target.value))} />
    : k === "ahMove" ? <input aria-label="Filter: after-hours move at least, percent" placeholder="≥ %" inputMode="decimal" className={small} value={pctText(filters.minAh)} onChange={(e) => set("minAh", numberIn(e.target.value, 100))} />
    : k === "squeezeScore" ? toggle(filters.squeezeOnly, "watch only", () => set("squeezeOnly", !filters.squeezeOnly))
    : k === "dtc" ? <input aria-label="Filter: days to cover at least" placeholder="≥ days" inputMode="decimal" className={small} value={filters.minDtc ?? ""} onChange={(e) => set("minDtc", numberIn(e.target.value))} />
    : k === "pilePct" ? toggle(filters.pileGrowing, "growing", () => set("pileGrowing", !filters.pileGrowing))
    : k === "catalystIn" ? <input aria-label="Filter: company event within trading days" placeholder="≤ days" inputMode="numeric" className={small} value={filters.catalystWithin ?? ""} onChange={(e) => set("catalystWithin", numberIn(e.target.value))} />
    : null;

  // tabs18: one column's figure as plain words, for the phone cards (the table draws its own cells below).
  const cellText = (l: ScreenLine, k: ColKey): string => {
    if (k === "ret1") return signed(l.ret1);
    if (k === "ret20") return signed(l.ret20, 0);
    if (k === "driversAgree") return signalsWords(l).text;
    if (k === "ahMove") return l.ahMove == null ? "not on the after-hours lists" : signed(l.ahMove);
    if (k === "squeezeScore") return num(l.squeezeScore) ? `${l.squeezeScore.toFixed(1)}${l.squeezeWatch ? " watch" : ""}` : "not on the squeeze watch";
    if (k === "dtc") return l.dtc == null && extras?.answered.has(l.symbol) ? (l.dtcDate ? "no normal volume to divide by" : "not in the FINRA short-interest file read") : shortWords(l.dtc).text;
    if (k === "pilePct") return l.pile == null && extras?.answered.has(l.symbol) ? (l.quarterEnd ? "no cash figure for the quarter before to compare" : "no company figures stored") : cashWords(l.pile, l.pilePct);
    if (k === "catalystIn") return l.catalystText ?? (cat?.index?.recs[l.symbol] ? noEventWithin(30) : cat?.index?.read.includes(l.symbol) ? "none found" : cat?.index ? "calendar not read" : DASH);
    return l.symbol;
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
  const counts = flagCounts(lines);
  const cols = COLS.filter((c) => !c.need || coverage[c.need] > 0);
  const hidden = COLS.filter((c) => c.need && coverage[c.need] === 0).map((c) => c.label.toLowerCase());
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Stocks that made an unusual move: will they go up or down next?</h2>
          <span className="font-mono text-xs text-muted">{shown.length} of {lines.length} · close of {board.day}</span>
        </div>
        <div className="mt-2 rounded-lg border border-border bg-surface-2 p-3 text-sm">
          <p>
            <strong>Short answer: these flags can't tell you.</strong> We tested each kind on five years of prices. Afterwards the stock was higher a week later about as often as any stock on any day. Read each row as <em>what just happened</em>, not <em>what happens next</em>.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Show one kind of flag">
            {FLAGS.map((f) => {
              const h = flagHistory(f);
              const on = filters.flag === f;
              return (
                <button key={f} type="button" aria-pressed={on} onClick={() => set("flag", on ? "any" : f)} className={`min-h-9 rounded-lg border px-2.5 py-1 text-left text-xs ${on ? "border-primary" : "border-border"}`} title={h ? `${h.cases.toLocaleString("en-US")} past cases; tested result: ${h.verdict}. Click to show only these.` : undefined}>
                  <span className="font-medium">{FLAG_PLAIN[f]}</span> <span className="text-muted">({counts[f]} today)</span>
                  {h && <span className="block text-[11px] text-muted">{flagHistoryWords(h)}</span>}
                </button>
              );
            })}
          </div>
        </div>
        <Fold summary="Filter, save or download" hint="narrow the list" className="mt-2" inset>
          <div className="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Filters">
            <select aria-label="Flag" value={filters.flag} onChange={(e) => set("flag", e.target.value as ScreenFilters["flag"])} className="min-h-9 rounded-md border border-border bg-surface px-2">
              <option value="any">Any kind of move</option>
              {FLAGS.map((f) => <option key={f} value={f}>{FLAG_PLAIN[f]}</option>)}
            </select>
            <label className="inline-flex items-center gap-1">Moved after hours by at least <input aria-label="After-hours move at least, percent" inputMode="decimal" className={inputCls} placeholder="%" value={filters.minAh == null ? "" : String(+(filters.minAh * 100).toFixed(2))} onChange={(e) => set("minAh", numberIn(e.target.value, 100))} /></label>
            <label className="inline-flex items-center gap-1">Short sellers need at least <input aria-label="Days to cover at least" inputMode="decimal" className={inputCls} value={filters.minDtc ?? ""} onChange={(e) => set("minDtc", numberIn(e.target.value))} /> days</label>
            <label className="inline-flex items-center gap-1">At least <input aria-label="Signals agreeing at least" inputMode="numeric" className={inputCls} value={filters.minAgree ?? ""} onChange={(e) => set("minAgree", numberIn(e.target.value))} /> signals agree</label>
            <label className="inline-flex items-center gap-1">Company event within <input aria-label="Company event within trading days" inputMode="numeric" className={inputCls} value={filters.catalystWithin ?? ""} onChange={(e) => set("catalystWithin", numberIn(e.target.value))} /> trading days</label>
            {([["pileGrowing", "Company cash growing"], ["squeezeOnly", "On squeeze watch"], ["freshFinancials", "Latest report on file"]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={filters[k]} onClick={() => set(k, !filters[k])} className={`min-h-9 rounded-full border px-3 ${filters[k] ? "border-primary text-primary" : "border-border text-muted"}`}>{label}</button>
            ))}
            <label className="inline-flex items-center gap-1">Stock or name has <input aria-label="Stock or name contains" className="min-h-9 w-24 rounded-md border border-border bg-surface px-2 text-xs" value={columns.text} onChange={(e) => setCol("text", e.target.value.slice(0, 40))} /></label>
            <label className="inline-flex items-center gap-1">Today from <input aria-label="Today's move at least, percent" inputMode="decimal" className={inputCls} placeholder="%" value={pctText(columns.ret1Min)} onChange={(e) => setCol("ret1Min", numberIn(e.target.value, 100))} /> to <input aria-label="Today's move at most, percent" inputMode="decimal" className={inputCls} placeholder="%" value={pctText(columns.ret1Max)} onChange={(e) => setCol("ret1Max", numberIn(e.target.value, 100))} /></label>
            <label className="inline-flex items-center gap-1">Past month from <input aria-label="Past month's move at least, percent" inputMode="decimal" className={inputCls} placeholder="%" value={pctText(columns.ret20Min)} onChange={(e) => setCol("ret20Min", numberIn(e.target.value, 100))} /> to <input aria-label="Past month's move at most, percent" inputMode="decimal" className={inputCls} placeholder="%" value={pctText(columns.ret20Max)} onChange={(e) => setCol("ret20Max", numberIn(e.target.value, 100))} /></label>
            <button type="button" onClick={() => { setFilters(NO_FILTERS); setColumns(NO_COLUMN_FILTERS); }} className="min-h-9 rounded-full border border-border px-3 text-muted">Clear</button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            {presets.map((p) => (
              <span key={p.name} className="inline-flex items-center rounded-full border border-border">
                <button type="button" onClick={() => { setFilters(p.filters); setColumns(p.columns ?? NO_COLUMN_FILTERS); }} className="min-h-9 px-3">{p.name}</button>
                <button type="button" aria-label={`Delete preset ${p.name}`} onClick={() => { const next = presets.filter((x) => x.name !== p.name); setPresets(next); savePresets(next); }} className="min-h-9 px-2 text-muted">×</button>
              </span>
            ))}
            <input aria-label="Preset name" placeholder="Name these filters" value={name} onChange={(e) => setName(e.target.value)} className="min-h-9 w-36 rounded-md border border-border bg-surface px-2" />
            <button type="button" disabled={!name.trim()} onClick={() => { const next = [...presets.filter((p) => p.name !== name.trim()), { name: name.trim().slice(0, 40), filters, columns }].slice(-20); setPresets(next); savePresets(next); setName(""); }} className="min-h-9 rounded-full border border-border px-3 disabled:opacity-50">Save filters</button>
            <button type="button" onClick={download} disabled={!shown.length} className="min-h-9 rounded-full border border-primary/50 px-3 text-primary disabled:opacity-50">Download these {shown.length} (CSV)</button>
          </div>
        </Fold>
        <Fold summary="What each column means" hint="and where it comes from" className="mt-2" inset>
          <ul className="space-y-0.5 text-xs text-muted">
            {COLS.map((c) => <li key={c.key}><strong className="text-fg">{c.label}</strong>: {c.title}.</li>)}
            <li>
              Filled in for this scan: other signals {coverage.drivers}, after hours {coverage.ah}, squeeze {coverage.squeeze}, short sellers {coverage.dtc}, company cash {coverage.pile}, next event {coverage.cat}, of {lines.length}.{hidden.length ? ` Hidden because no stock has it today: ${hidden.join(", ")}.` : ""} Stored figures read {extras ? new Date(extras.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : DASH}. Float: {DASH} ({MISSING_WHY.siFloat})
            </li>
            <li>A {DASH} means the figure is not stored for that stock (most $1B+ stocks are not on the squeeze or signals lists). Filters are kept in this browser only. Nothing here is advice.</li>
          </ul>
        </Fold>
      </div>
      {presetChanges.length ? (
        // tabs18: each saved preset's list on this scan, and what is new or gone since the last scan day this browser kept.
        <ul className="space-y-0.5 border-b border-border px-4 py-2 text-xs" aria-label="Your presets on this scan" data-preset-changes>
          {presetChanges.map((p) => (
            <li key={p.name}>
              <button type="button" className="font-medium underline decoration-border-strong underline-offset-2" onClick={() => { const q = presets.find((x) => x.name === p.name); if (q) { setFilters(q.filters); setColumns(q.columns ?? NO_COLUMN_FILTERS); } }}>{p.name}</button>
              <span className="text-muted">: {p.members.length} today</span>
              {p.change.basis ? (
                <>
                  <span className={p.change.added.length ? "text-up" : "text-muted"} title={p.change.added.join(", ") || undefined}> · {p.change.added.length} new{p.change.added.length ? ` (${p.change.added.slice(0, 6).join(", ")}${p.change.added.length > 6 ? ", …" : ""})` : ""}</span>
                  <span className={p.change.dropped.length ? "text-down" : "text-muted"} title={p.change.dropped.join(", ") || undefined}> · {p.change.dropped.length} dropped{p.change.dropped.length ? ` (${p.change.dropped.slice(0, 6).join(", ")}${p.change.dropped.length > 6 ? ", …" : ""})` : ""}</span>
                  <span className="text-muted"> since the {p.change.basis} scan</span>
                </>
              ) : (
                <span className="text-muted"> · new and dropped show from the next scan this browser sees</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {/* tabs18: on a phone each stock is one card (symbol, price, today's change, its reading and one column you pick);
          the other columns fold under "More". The table is for wider screens. */}
      <div className="sm:hidden" data-screener-phone>
        <label className="flex items-center gap-2 px-4 py-2 text-xs text-muted">
          Also show
          <select aria-label="Column shown on each card" value={phoneCol} onChange={(e) => { const v = e.target.value as PhoneExtra; setPhoneCol(v); store.set(PHONE_COL_KEY, v); }} className="min-h-9 rounded-md border border-border bg-surface px-2 text-fg">
            {PHONE_EXTRA.filter((k) => cols.some((c) => c.key === k)).map((k) => <option key={k} value={k}>{COLS.find((c) => c.key === k)?.label ?? k}</option>)}
          </select>
          {columnFiltersOn(columns) ? <span>· {columnFiltersOn(columns)} column filter{columnFiltersOn(columns) === 1 ? "" : "s"} on</span> : null}
        </label>
        <ul className="divide-y divide-border">
          {phoneRows.map((l) => {
            const open = openRow === l.symbol;
            return (
              <li key={l.symbol} className="px-4 py-2" data-phone-row={l.symbol}>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
                  <button type="button" className="min-w-0 truncate text-left" onClick={() => onOpen(result.names[l.symbol] ?? { s: l.symbol, n: l.symbol, sec: "", ind: "", cap: 0 })} title="Open the chart">
                    <span className="font-mono text-sm font-semibold">{l.symbol}</span> <span className="text-xs text-muted">{l.name.slice(0, 28)}</span>
                  </button>
                  <span className="text-right font-mono text-sm">${l.close.toFixed(l.close < 10 ? 3 : 2)} <span className={toneOfText(signed(l.ret1), "")}>{signed(l.ret1)}</span></span>
                  <span className="mt-0.5 min-w-0 text-xs"><SignalCellView cell={signals.cells.get(l.symbol)} notRead={signals.notRead.get(l.symbol) ?? null} /></span>
                  <span className="mt-0.5 text-right text-xs"><span className="text-muted">{COLS.find((c) => c.key === phoneCol)?.label}: </span>{cellText(l, phoneCol)}</span>
                </div>
                <button type="button" aria-expanded={open} onClick={() => setOpenRow(open ? null : l.symbol)} className="mt-1 min-h-11 min-w-11 text-[11px] text-muted underline decoration-border-strong underline-offset-2">{open ? "Less" : "More"}</button>
                {open ? (
                  <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
                    <dt className="col-span-2 text-muted">{whatHappened(l)}</dt>
                    {cols.filter((c) => c.key !== "symbol" && c.key !== "ret1" && c.key !== phoneCol).map((c) => (
                      <div key={c.key} className="contents"><dt className="text-muted">{c.label}</dt><dd>{cellText(l, c.key)}</dd></div>
                    ))}
                  </dl>
                ) : null}
              </li>
            );
          })}
        </ul>
        {shown.length > phoneRows.length ? <button type="button" onClick={() => setPhoneMax((n) => n + PHONE_PAGE)} className="m-4 min-h-11 rounded-lg border border-border px-4 text-sm">Show {Math.min(PHONE_PAGE, shown.length - phoneRows.length)} more of {shown.length - phoneRows.length}</button> : null}
      </div>
      <div className="hidden max-h-[32rem] overflow-auto sm:block">
        <table className="w-full min-w-[48rem] text-xs">
          <thead className="sticky top-0 bg-surface">
            <tr className="border-b border-border text-left text-muted">
              {cols.map((c) => (
                <th key={c.key} scope="col" className="px-2 py-2 font-medium" title={c.title}>
                  <button type="button" className="min-h-8 hover:text-fg" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : c.key === "symbol" || c.key === "catalystIn" ? 1 : -1 }))}>
                    {c.label}{sort.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                  </button>
                </th>
              ))}
            </tr>
            {/* tabs18: a filter under every column, on the rows already loaded (the fold above has the same and more). */}
            <tr className="border-b border-border text-left" data-column-filters>
              {cols.map((c) => (
                <th key={c.key} scope="col" className="px-2 pb-1.5 font-normal">{columnFilter(c.key)}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border font-mono">
            {shown.slice(0, 300).map((l) => {
              const sig = signalsWords(l);
              const sh = shortWords(l.dtc);
              const show = (k: "ah" | "squeeze" | "drivers") => coverage[k] > 0;
              return (
                <tr key={l.symbol} className="hover:bg-surface-2 align-top">
                  <td className="max-w-[26rem] px-2 py-1.5 font-sans">
                    <button type="button" className="text-left" onClick={() => onOpen(result.names[l.symbol] ?? { s: l.symbol, n: l.symbol, sec: "", ind: "", cap: 0 })} title="Open the chart">
                      <span className="font-mono font-semibold">{l.symbol}</span> <span className="text-muted">{l.name.slice(0, 32)}</span>
                    </button>
                    <span className="block text-[11px]">{whatHappened(l)}</span>
                    {/* The price now, from the shared stream, once it has a tick for a row on screen (the scan's figures stay as of its close). */}
                    <LiveQuote id={l.symbol} kind="equity" prefix="$" className="mt-0.5 text-[10px]" />
                  </td>
                  <td className={`px-2 py-1.5 ${toneOfText(signed(l.ret1), "")}`}>{signed(l.ret1)}</td>
                  <td className={`px-2 py-1.5 ${toneOfText(signed(l.ret20, 0), "")}`}>{signed(l.ret20, 0)}</td>
                  {show("drivers") && <td className={`px-2 py-1.5 font-sans ${sig.dir === "up" ? "text-up" : sig.dir === "down" ? "text-down" : "text-muted"}`} title="The site's other readings; none has passed a test, so this is not a call.">{sig.text}</td>}
                  {show("ah") && <td className={`px-2 py-1.5 ${toneOfText(signed(l.ahMove), "")}`}>{l.ahMove == null ? <span className="font-sans text-xs text-muted">not on the after-hours lists</span> : signed(l.ahMove)}</td>}
                  {show("squeeze") && <td className="px-2 py-1.5">{num(l.squeezeScore) ? `${l.squeezeScore.toFixed(1)}${l.squeezeWatch ? " watch" : ""}` : <span className="font-sans text-xs text-muted">not on the squeeze watch</span>}</td>}
                  <td className={`px-2 py-1.5 font-sans ${sh.heavy ? "text-warn" : ""}`} title={l.dtcDate ? `FINRA, settled ${l.dtcDate}` : undefined}>{l.dtc == null && extras?.answered.has(l.symbol) ? <span className="text-xs text-muted">{l.dtcDate ? "no normal volume to divide by" : "not in the FINRA short-interest file read"}</span> : sh.text}</td>
                  <td className={`px-2 py-1.5 font-sans ${l.pile === "growing" ? "text-up" : l.pile === "shrinking" ? "text-down" : ""}`} title={l.quarterEnd ? `Quarter to ${l.quarterEnd} against the one before${l.finStale ? "; a newer report is out and not read yet" : ""}` : undefined}>
                    {l.pile == null && extras?.answered.has(l.symbol) ? <span className="text-xs text-muted">{l.quarterEnd ? "no cash figure for the quarter before to compare" : "no company figures stored"}</span> : cashWords(l.pile, l.pilePct)}
                    {l.finStale ? <span className="ml-1 text-[10px] text-down">older report</span> : null}
                  </td>
                  <td className="px-2 py-1.5 font-sans" title={l.catalystText ?? undefined}>{l.catalystText ?? (cat?.index?.recs[l.symbol] ? <span className="text-xs text-muted">{noEventWithin(30)}</span> : cat?.index?.read.includes(l.symbol) ? <span className="text-xs text-muted" title="The events calendar read this company and stored no upcoming event for it.">none found</span> : cat?.index ? <span className="text-xs text-muted" title="The events calendar reads the site's listed companies a few at a time; this one has not been read, so no event is known either way.">calendar not read</span> : DASH)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length > 300 && <p className="px-4 py-2 text-xs text-muted">Showing 300 of {shown.length}; the CSV has all of them.</p>}
      </div>
      {!shown.length && <p className="px-4 py-6 text-sm text-muted">{lines.length ? "No stock matches these filters." : `No stock made an unusual move at the ${board.day} close.`}</p>}
    </section>
  );
}
