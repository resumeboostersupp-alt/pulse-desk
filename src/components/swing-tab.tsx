import { testedOn } from "@/lib/sig24/tested-on";
import { LaggardMark } from "@/components/laggard-mark";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { SignalCellView, StockBuyState, useSignalCells } from "@/components/signals-today";
import { tradeResultWord } from "@/lib/gap-words";
import { View } from "@/components/ui/page-views";
import { CatalystChips, CatalystOverlay, CatalystTable, useCatalystFilter } from "@/components/chart-catalysts";
import { noonOf } from "@/lib/chart-catalysts";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { summedRun } from "@/lib/display-text";
import { Section } from "@/components/ui/section";
import { Pill } from "@/components/ui/pill";
import { NOW_HEADER_TITLE, NowCell } from "@/components/ui/now-cell";
import { EmptyState, ErrorState, ReadFailed, Skeleton } from "@/components/ui/states";
import { CsvButton } from "@/components/ui/csv-button";
import { CopyNote, useStoredRead } from "@/components/ui/stored-copy";
import { useUrlState, useUrlText } from "@/components/ui/use-url-state";
import { TestLink, TickerLink } from "@/components/ui/site-link";
import { fmtPrice, fmtSigned, fmtSignedPct } from "@/components/ui/format";
import { loadSwing, loadSwingFor, type SwingAnswer } from "@/lib/swing.functions";
import { RiskFold, Swing2Families, Swing2Record, Swing2Top, Swing2Track } from "@/components/swing2-panel";
import { BbSqueeze } from "@/components/bb-squeeze";
import { ENSEMBLE_FORWARD_ID, ENSEMBLE_ID } from "@/lib/swing2";
import { linesOf, narrowNote } from "@/lib/swing2-lines";
import type { SwingFor } from "@/lib/swing.server";
import { swingHistory } from "@/lib/swing-results";
import { SWING_TRADED } from "@/lib/tests3/traded";
import { FAMILIES, RULES, familyOf, type FamilyId } from "@/lib/swing-rules";
import {
  FAM_FILTER,
  FORWARD_ID,
  HISTORY_ID,
  LIQ_FILTER,
  PRICE_FILTER,
  STOP_FILTER,
  afterCostLine,
  applyFilters,
  familyStatus,
  regimeLine,
  sectorWeak,
  stopDistance,
  summaryLine,
  type Candidate,
  type FamilyTally,
  type HistoryFamily,
  clearlyBehindSpy,
} from "@/lib/swing";

/**
 * Swing setups (swing round, 2026-12-08; owner: "an enterprise grade level tab on potential swing trades"). Multi-day
 * setups from five written-down rule families, each with its tested record after costs. Nothing here is a pick: a
 * family's candidates move out of "Watching (untested)" only when its history test and its forward record both pass,
 * and no row says up or down until then. Reference stop and target are descriptive levels (owner D5), not orders.
 */

type HistRow = HistoryFamily & { name: string; rule: string; hold: number; halves: Array<{ trades: number; nw: { t: number | null } | null; meanExcess: number | null }>; random: { mean: number | null; pRandom: number | null }; pBH: number | null; earningsShare: number | null };
// nwMean: the full sample's mean of weekly means (the statistic the random draws are compared on), so the family and its
// random baseline are shown on the same footing (math audit 3: the per-trade mean beside the weekly-mean baseline
// made gap-and-hold look worse than random when the test found it better).
const HIST = (swingHistory.families as unknown as Array<HistRow & { full: { nw?: { mean: number | null } | null } }>).map((h) => ({ ...h, nwMean: h.full.nw?.mean ?? null }));
const histOf = (id: string) => HIST.find((h) => h.id === id);
const money = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(0)}M` : `$${Math.round(x / 1e3)}K`);
const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}%`);
const signed = (x: number | null | undefined, d = 2) => fmtSignedPct(x ?? null, d);
// R multiples through the shared formatter: a value that rounds to zero is "0.00R", never "−0.00R" (math audit 3).
const rFmt = (x: number | null | undefined) => fmtSigned(x, 2, "R");
/** Price digits for a whole row from its entry price, so a stop of 19.21 and a target of 27.01 are written alike. */
const rowDigits = (entry: number) => (Math.abs(entry) < 20 ? 4 : 2);
/** A t statistic with the true minus, no "−0.0". */
const tFmt = (t: number | null | undefined) => fmtSigned(t, 1, "", "–").replace(/^\+/, "");

type ColId = "setup" | "day" | "entry" | "stop" | "target" | "rr" | "atr" | "dv" | "earn" | "sector" | "hit" | "avgR" | "worst" | "test";
const COLS: ReadonlyArray<{ id: ColId; label: string; numeric?: boolean; phone?: boolean; title?: string }> = [
  { id: "setup", label: "Setup", phone: true },
  { id: "day", label: "Trigger" },
  { id: "entry", label: "Entry ref.", numeric: true, phone: true, title: "The last close. The tested trade enters at the next close." },
  { id: "stop", label: "Ref. stop", numeric: true, phone: true, title: "2 ATR under the entry: a descriptive level, not an order" },
  { id: "target", label: "Ref. target", numeric: true, title: "3 ATR over the entry: a descriptive level, not an order" },
  { id: "rr", label: "Reward:risk", numeric: true, title: "Target distance over stop distance (fixed at 1.5 for every setup in the register)" },
  { id: "atr", label: "ATR", numeric: true, title: "Average true range: the simple mean of the last 14 true ranges (not Wilder's smoothing)" },
  { id: "dv", label: "$ volume", numeric: true, title: "Mean close x volume, 20 sessions" },
  { id: "earn", label: "Earnings in window" },
  { id: "sector", label: "Sector" },
  { id: "hit", label: "Family hit rate", numeric: true, title: "Share of the family's past trades with a gain after costs" },
  { id: "avgR", label: "Family avg R", numeric: true, title: "The family's mean R per past trade after costs" },
  { id: "worst", label: "Worst run (n)", numeric: true, title: "The family's worst run: the deepest fall in the running sum of each week's average trade return minus SPY's, after costs (a sum of returns over SPY, not an account, so it can pass −100%), with its number of past trades" },
  { id: "test", label: "Test" },
];
const DEFAULT_COLS: ColId[] = ["setup", "day", "entry", "stop", "target", "atr", "dv", "earn", "sector", "hit", "avgR", "worst", "test"];
const COLS_KEY = "pulse-desk-swing-cols";

type SortKey = "s" | ColId;

function sortValue(c: Candidate, k: SortKey): number | string {
  const h = histOf(c.fam);
  switch (k) {
    case "s": return c.s;
    case "setup": return c.fam;
    case "day": return c.day;
    case "entry": return c.close;
    case "stop": return stopDistance(c);
    case "target": return c.target / c.close;
    case "rr": return c.rr;
    case "atr": return c.atr / c.close;
    case "dv": return c.dv;
    case "earn": return c.earn ?? (c.earnRead ? "~" : "~~");
    case "sector": return c.sec;
    case "hit": return h?.full.winRate ?? -1;
    case "avgR": return h?.full.meanNetR ?? -99;
    case "worst": return h?.full.worstFall ?? -99;
    case "test": return c.fam;
  }
}

function cellOf(c: Candidate, k: ColId): ReactNode {
  const h = histOf(c.fam);
  switch (k) {
    case "setup": return familyOf(c.fam)?.name ?? c.fam;
    case "day": return c.day;
    case "entry": return fmtPrice(c.close, rowDigits(c.close));
    case "stop": return <span>{fmtPrice(c.stop, rowDigits(c.close))} <span className="text-muted">({pct(stopDistance(c), 1)})</span></span>;
    case "target": return fmtPrice(c.target, rowDigits(c.close));
    case "rr": return `${c.rr.toFixed(1)}`;
    case "atr": return <span>{c.atr.toFixed(c.atr < 1 ? 3 : 2)} <span className="text-muted">({pct(c.atr / c.close)})</span>{linesOf(c)?.narrow ? <span className="block text-xs text-warn" title={narrowNote(linesOf(c)!) ?? undefined}>narrow range</span> : null}</span>;
    case "dv": return money(c.dv);
    case "earn": return c.earn ? <span className="text-warn">⚠ {c.earn}</span> : c.earnRead ? "none on file" : <span className="text-muted">not read</span>;
    case "sector": return c.sec || "–";
    case "hit": return pct(h?.full.winRate);
    case "avgR": return rFmt(h?.full.meanNetR);
    case "worst": return h ? `${summedRun(signed(h.full.worstFall, 0), h.full.worstFall)} (${h.full.trades.toLocaleString("en-US")})` : "–";
    case "test": return <TestLink id={HISTORY_ID}>history</TestLink>;
  }
}

function useColumns(): [ColId[], (id: ColId) => void] {
  const [cols, setCols] = useState<ColId[]>(DEFAULT_COLS);
  useEffect(() => {
    try {
      const raw = JSON.parse(window.localStorage.getItem(COLS_KEY) ?? "null");
      if (Array.isArray(raw)) setCols(COLS.map((c) => c.id).filter((id) => raw.includes(id)));
    } catch {
      /* the default columns */
    }
  }, []);
  const toggle = (id: ColId) =>
    setCols((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : COLS.map((c) => c.id).filter((x) => x === id || cur.includes(x));
      try {
        window.localStorage.setItem(COLS_KEY, JSON.stringify(next));
      } catch {
        /* kept for this visit only */
      }
      return next;
    });
  return [cols, toggle];
}

function Select<T extends string>({ label, value, options, onChange, names }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; names?: Partial<Record<T, string>> }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)} className="min-h-9 rounded-md border border-border bg-surface px-2 text-xs text-fg">
        {options.map((o) => (
          <option key={o} value={o}>{names?.[o] ?? o}</option>
        ))}
      </select>
    </label>
  );
}

function CandidatesTable({ rows, onOpen }: { rows: Candidate[]; onOpen: (c: Candidate) => void }) {
  const [cols, toggle] = useColumns();
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "dv", dir: -1 });
  const body = useRef<HTMLTableSectionElement>(null);
  const sorted = useMemo(() => {
    const out = [...rows];
    out.sort((a, b) => {
      const x = sortValue(a, sort.k);
      const y = sortValue(b, sort.k);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
    return out;
  }, [rows, sort]);
  const shown = COLS.filter((c) => cols.includes(c.id));
  // tabs11: each candidate's one BUY or NOT A BUY (the Screener's reading); a setup firing is not a reading.
  const read = useSignalCells(rows.map((c) => c.s));
  const head = (k: SortKey, label: string, numeric?: boolean, title?: string) => {
    const on = sort.k === k;
    return (
      <th key={k} scope="col" aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className={numeric ? "text-right" : ""} title={title}>
        <button type="button" className={`dt-sort ${on ? "text-fg" : ""}`} onClick={() => setSort((cur) => ({ k, dir: cur.k === k ? ((-cur.dir) as 1 | -1) : numeric ? -1 : 1 }))}>
          {label}
          <span aria-hidden="true" className={`dt-caret ${on ? "opacity-100" : "opacity-0"}`}>{on && sort.dir === 1 ? "▲" : "▼"}</span>
        </button>
      </th>
    );
  };
  // Up and down move between rows; Enter or Space opens the row; Home and End jump to the ends.
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, c: Candidate) => {
    const list = Array.from(body.current?.querySelectorAll<HTMLTableRowElement>("tr[data-row]") ?? []);
    const i = list.indexOf(e.currentTarget);
    const go = (j: number) => {
      e.preventDefault();
      list[Math.max(0, Math.min(list.length - 1, j))]?.focus();
    };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(list.length - 1);
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(c);
    }
  };
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Fold summary="Columns" hint={`${shown.length + 3} of ${COLS.length + 3} shown`} className="rounded-md border border-border">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {COLS.map((c) => (
              <label key={c.id} className="flex min-h-9 items-center gap-1.5 text-xs">
                <input type="checkbox" checked={cols.includes(c.id)} onChange={() => toggle(c.id)} />
                {c.label}
              </label>
            ))}
          </div>
        </Fold>
        <CsvButton
          name="swing-setups"
          header={["symbol", "name", "setup", "trigger", "entry_ref", "ref_stop", "ref_target", "r_multiple", "atr", "dollar_volume_20d", "earnings_in_window", "sector", "family_hit_rate", "family_avg_net_r", "family_verdict"]}
          rows={sorted.map((c) => [c.s, c.n, familyOf(c.fam)?.name ?? c.fam, c.day, c.close, Math.round(c.stop * 100) / 100, Math.round(c.target * 100) / 100, c.rr, Math.round(c.atr * 100) / 100, Math.round(c.dv), c.earn ?? "", c.sec, histOf(c.fam)?.full.winRate ?? "", histOf(c.fam)?.full.meanNetR ?? "", histOf(c.fam)?.verdict ?? ""])}
        />
        <p className="text-xs text-muted">Arrow keys move between rows; Enter opens one.</p>
      </div>
      <StockBuyState read={read} className="mb-2" />
      <div className="dt-scroll overflow-auto rounded-lg border border-border" style={{ maxHeight: "70vh" }}>
        <table className="dt">
          <caption className="sr-only">Swing setup candidates (watching, untested)</caption>
          <thead>
            <tr>
              {head("s", "Ticker")}
              <th scope="col" title="The stock's one BUY or NOT A BUY after the last stored close: the same reading as its Screener row">Signal</th>
              <th scope="col" className="text-right" title={`${NOW_HEADER_TITLE} The reference entry is the stored close.`}>Now</th>
              {shown.map((c) => head(c.id, c.label, c.numeric, c.title))}
            </tr>
          </thead>
          <tbody ref={body}>
            {sorted.map((c) => (
              <tr key={`${c.s}-${c.fam}`} data-row="" tabIndex={0} onClick={(e) => !(e.target as HTMLElement).closest("a") && onOpen(c)} onKeyDown={(e) => onKey(e, c)} className="cursor-pointer focus:bg-primary/10 focus:outline-none">
                <td>
                  <TickerLink symbol={c.s} name={c.n} />
                  <span className="ml-1.5 hidden text-xs text-muted sm:inline">{c.n.length > 22 ? `${c.n.slice(0, 21)}…` : c.n}</span>
                  <LaggardMark symbol={c.s} />
                </td>
                <td className="whitespace-nowrap"><SignalCellView cell={read.cells.get(c.s)} notRead={read.notRead.get(c.s)} /></td>
                <td className="num whitespace-nowrap text-right"><NowCell id={c.s} /></td>
                {shown.map((col) => (
                  <td key={col.id} className={`${col.numeric ? "num text-right" : ""} ${col.phone ? "" : "max-sm:!hidden"} whitespace-nowrap`}>
                    {cellOf(c, col.id)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * The last 90 stored closes with the setup drawn on: reference entry, stop and target. Its catalysts filter (owner
 * 2026-12-09) reads the same stored events as the market page's chart; the two moves are measured on these closes.
 */
function SetupChart({ data, c }: { data: SwingFor; c: Candidate }) {
  const xs = data.closes;
  const bars = useMemo(() => data.days.map((d, i) => ({ t: noonOf(d), c: data.closes[i] })), [data]);
  const filter = useCatalystFilter({ kind: "equity", symbol: c.s, bars });
  const first = bars[0]?.t ?? 0;
  const drawn = useMemo(() => filter.shown.filter((r) => !r.future && r.t >= first), [filter.shown, first]);
  const listed = useMemo(() => filter.shown.filter((r) => r.future || r.t >= first), [filter.shown, first]);
  const place = useMemo(() => new Map(bars.map((b, i) => [b.t, i])), [bars]);
  if (xs.length < 2) return <p className="text-sm text-muted">No stored closes for this stock yet.</p>;
  const W = 560;
  const H = 200;
  const pad = 6;
  const lo = Math.min(...xs, c.stop) * 0.99;
  const hi = Math.max(...xs, c.target) * 1.01;
  const y = (v: number) => pad + (H - 2 * pad) * (1 - (v - lo) / (hi - lo));
  const x = (i: number) => pad + ((W - 2 * pad - 70) * i) / (xs.length - 1);
  const line = (v: number, cls: string, label: string) => (
    <g>
      <line x1={pad} x2={W - 70} y1={y(v)} y2={y(v)} className={cls} strokeDasharray="4 3" strokeWidth={1} />
      <text x={W - 66} y={y(v) + 4} className="fill-current text-[10px]">{label} {fmtPrice(v)}</text>
    </g>
  );
  // A flag sits over its day's close: the close's place across the drawing, as a share of its width.
  const xFrac = (r: { t: number }) => {
    const i = place.get(r.t);
    return i == null ? null : x(i) / W;
  };
  return (
    <div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full text-muted" role="img" aria-label={`${c.s}: last ${xs.length} closes with the reference entry ${fmtPrice(c.close)}, stop ${fmtPrice(c.stop)} and target ${fmtPrice(c.target)}`}>
          <polyline fill="none" className="stroke-fg" strokeWidth={1.5} points={xs.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} />
          {line(c.target, "stroke-up", "target")}
          {line(c.close, "stroke-primary", "entry")}
          {line(c.stop, "stroke-down", "stop")}
        </svg>
        <CatalystOverlay rows={drawn} xFrac={xFrac} />
      </div>
      <CatalystChips filter={filter} inWindow={listed.length} className="mt-2" note="Events after the last close are listed in the table below, not drawn." />
      <CatalystTable rows={listed} symbol={c.s} windowWords={`${xs.length} stored closes and what is ahead`} className="mt-2" />
    </div>
  );
}

type PastFile = { stocks: Record<string, Array<[string, string, string, string, number | null, number | null]>> };
const pastCache = new Map<string, Promise<PastFile | null>>();
function pastFor(symbol: string): Promise<PastFile | null> {
  const letter = /^[A-Z]/.test(symbol) ? symbol[0] : "_";
  if (!pastCache.has(letter)) pastCache.set(letter, fetch(`/swing-past/${letter}.json`).then((r) => (r.ok ? (r.json() as Promise<PastFile>) : null)).catch(() => null));
  return pastCache.get(letter)!;
}

function Drawer({ c, sectors, median20, onClose }: { c: Candidate; sectors: Record<string, number>; median20: number | null; onClose: () => void }) {
  const ask = useServerFn(loadSwingFor);
  const [data, setData] = useState<SwingFor | null | "loading">("loading");
  const [past, setPast] = useState<PastFile["stocks"][string] | null | "loading">("loading");
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let alive = true;
    setData("loading");
    setPast("loading");
    ask({ data: { symbol: c.s } }).then((d) => alive && setData(d)).catch(() => alive && setData(null));
    pastFor(c.s).then((f) => alive && setPast(f?.stocks[c.s] ?? [])).catch(() => alive && setPast(null));
    closeRef.current?.focus();
    return () => {
      alive = false;
    };
  }, [c.s, c.fam, ask]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const fam = familyOf(c.fam);
  const h = histOf(c.fam);
  const sw = sectorWeak(sectors, c.sec, median20);
  const same = past && past !== "loading" ? past.filter((p) => p[0] === c.fam) : [];
  const other = past && past !== "loading" ? past.filter((p) => p[0] !== c.fam) : [];
  return (
    <div role="dialog" aria-modal="true" aria-label={`${c.s}: ${fam?.name}`} className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div className="h-full w-full max-w-xl overflow-y-auto border-l border-border bg-bg p-4 shadow-xl sm:p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold"><TickerLink symbol={c.s} name={c.n} /> <span className="text-sm font-normal text-muted">{c.n}</span><LaggardMark symbol={c.s} /></h2>
            <p className="text-sm text-muted">{fam?.name} · triggered at the close of {c.day} · hold {fam?.hold} sessions</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="min-h-9 rounded-md border border-border px-3 text-sm hover:border-primary">Close</button>
        </div>
        <p className="mb-3 rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted">
          Watching, untested: this family showed no edge after costs on history ({h ? afterCostLine(h).replace(/\.$/, "") : "not run"}). The levels below are reference levels that describe the tested rule, not orders, and nothing here says which way the stock will go. <span data-tested-on="swing">{testedOn("swing").short}</span>
        </p>
        <h3 className="t-h3 mb-1">The setup</h3>
        {data === "loading" ? <Skeleton variant="chart" label="Loading the chart" /> : data ? <SetupChart data={data} c={c} /> : <p className="text-sm text-muted">The stored closes could not be read.</p>}
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-muted">Entry ref. (last close)</dt><dd className="num">{fmtPrice(c.close)}</dd></div>
          <div><dt className="text-xs text-muted">Ref. stop (2 ATR)</dt><dd className="num">{fmtPrice(c.stop)}</dd></div>
          <div><dt className="text-xs text-muted">Ref. target (3 ATR)</dt><dd className="num">{fmtPrice(c.target)}</dd></div>
          <div><dt className="text-xs text-muted">ATR (14, simple mean)</dt><dd className="num">{c.atr.toFixed(c.atr < 1 ? 3 : 2)}</dd></div>
        </dl>
        <h3 className="t-h3 mb-1 mt-4">What triggered it</h3>
        <p className="text-sm">{c.why}.</p>
        <p className="text-xs text-muted">Rule: {fam?.rule}. Liquid names only ($5 or more, {money(RULES.minDollarVolume)} a day); this one trades {money(c.dv)} a day.</p>
        <h3 className="t-h3 mb-1 mt-4">Risks on file</h3>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{c.earn ? <span className="text-warn">Earnings on {c.earn}, inside the holding window: a report can move the stock past either level in one session.</span> : c.earnRead ? "No earnings date on file inside the holding window." : "The earnings date was not read for this stock, so a report inside the window cannot be ruled out."}</li>
          <li>{data && data !== "loading" && data.shortInterest?.pctOut != null ? `Short interest ${pct(data.shortInterest.pctOut)} of shares out (FINRA, settled ${data.shortInterest.date ?? "–"}).` : "Short interest: not on file for this stock."}</li>
          <li>{sw.move == null ? "Sector move not read." : sw.weak ? `Sector weakness: ${c.sec} stocks' median 20-session move is ${signed(sw.move, 1)}, against ${signed(median20, 1)} for all scanned stocks.` : `${c.sec || "Sector"}: median 20-session move ${signed(sw.move, 1)} (all scanned stocks ${signed(median20, 1)}).`}</li>
          <li>Stops here are checked on closes, as in the test: a gap can carry a stock well past its stop before any close.</li>
        </ul>
        <h3 className="t-h3 mb-1 mt-4">Similar past setups in {c.s}</h3>
        {past === "loading" ? <Skeleton rows={3} label="Loading past setups" /> : past == null ? <p className="text-sm text-muted">The past-trades file could not be read.</p> : same.length ? (
          <table className="dt">
            <thead><tr><th scope="col">Signal</th><th scope="col">Ended</th><th scope="col">How</th><th scope="col" className="text-right">Net R</th><th scope="col" className="text-right">vs SPY</th></tr></thead>
            <tbody>
              {same.map((p) => (
                <tr key={p[1]}><td>{p[1]}</td><td>{p[2]}</td><td>{p[3] === "T" ? "target" : p[3] === "S" ? "stop" : "window end"}</td><td className="num text-right">{rFmt(p[4])}</td><td className="num text-right">{signed(p[5], 1)}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <p className="text-sm text-muted">No past {fam?.name.toLowerCase()} trade in {c.s} in the history (signals since {swingHistory.data.from}).</p>}
        {other.length > 0 && <p className="mt-1 text-xs text-muted">{other.length} trade{other.length === 1 ? "" : "s"} of other families in {c.s} on file.</p>}
        <p className="mt-1 text-xs text-muted">Up to five most recent per family, from the history test (<TestLink id={HISTORY_ID} />), after a 0.5% round trip. A handful of trades in one name says little.</p>
      </div>
    </div>
  );
}

function FamiliesTable({ tally }: { tally: FamilyTally[] | null }) {
  return (
    <div className="overflow-x-auto">
      <table className="dt">
        <caption className="sr-only">Each setup family's tested record</caption>
        <thead>
          <tr>
            <th scope="col">Family</th>
            <th scope="col">Standing</th>
            <th scope="col" className="text-right">Past trades</th>
            <th scope="col" className="text-right">Hit rate</th>
            <th scope="col" className="text-right">Avg net R</th>
            <th scope="col" className="text-right" title="Mean net return minus SPY's over the same days, per trade">vs SPY after costs</th>
            <th scope="col" className="text-right" title="The test's own comparison: the mean over weeks of each week's average excess over SPY, this family vs the same trades in randomly chosen liquid stocks on the same dates">Weekly mean vs random</th>
            <th scope="col" className="text-right" title="Newey-West t on weekly cohorts, first half / second half">t (halves)</th>
            <th scope="col" className="text-right" title="The deepest fall in the running sum of each week's average trade return minus SPY's, after costs. A sum of returns over SPY, not an account balance, so it can pass −100%.">Worst run</th>
            <th scope="col" className="text-right">Forward record</th>
          </tr>
        </thead>
        <tbody>
          {FAMILIES.map((f) => {
            const h = histOf(f.id);
            const fw = tally?.find((x) => x.id === f.id);
            const st = familyStatus(h, fw);
            return (
              <tr key={f.id}>
                <td className="min-w-72">
                  <span className="font-medium">{f.name}</span>
                  <span className="block text-xs text-muted">{f.rule}; hold {f.hold} sessions</span>
                </td>
                <td className="whitespace-nowrap"><Pill tone={st.tone === "pass" ? "up" : st.tone === "fail" ? "down" : "muted"} dot>{st.label}</Pill></td>
                <td className="num text-right">{h ? h.full.trades.toLocaleString("en-US") : "–"}</td>
                <td className="num text-right">{pct(h?.full.winRate)}</td>
                <td className="num text-right">{rFmt(h?.full.meanNetR)}</td>
                <td className="num text-right">{signed(h?.full.meanExcess, 2)}</td>
                <td className="num text-right whitespace-nowrap">{h ? `${signed(h.nwMean, 2)} vs ${signed(h.random.mean, 2)}` : "–"}</td>
                <td className="num text-right">{h ? h.halves.map((x) => tFmt(x.nw?.t)).join(" / ") : "–"}</td>
                <td className="num text-right">{summedRun(signed(h?.full.worstFall, 0), h?.full.worstFall)}</td>
                <td className="num text-right whitespace-nowrap">{fw ? `${fw.graded} graded, ${fw.open} open${fw.meanNetR != null ? `; ${rFmt(fw.meanNetR)}` : ""}` : "not started"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function SwingTab() {
  const ask = useServerFn(loadSwing);
  const { value, copyAt, loading, failed } = useStoredRead<SwingAnswer>("swing", () => ask(), (v) => !v.unavailable);
  const [fam, setFam] = useUrlState("fam", FAM_FILTER, "any");
  const [sec, setSec] = useUrlText("sector");
  const [price, setPrice] = useUrlState("price", PRICE_FILTER, "any");
  const [liq, setLiq] = useUrlState("liq", LIQ_FILTER, "any");
  const [stop, setStop] = useUrlState("stop", STOP_FILTER, "any");
  const [open, setOpen] = useState<Candidate | null>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const view = value?.view ?? null;
  const all = useMemo(() => view?.candidates ?? [], [view]);
  const rows = useMemo(() => applyFilters(all, { fam, sec, price, liq, stop }), [all, fam, sec, price, liq, stop]);
  const sectors = useMemo(() => [...new Set(all.map((c) => c.sec).filter(Boolean))].sort(), [all]);
  const passedFams = FAMILIES.filter((f) => familyStatus(histOf(f.id), value?.tally?.families.find((x) => x.id === f.id)).passed).map((f) => f.id as FamilyId);
  const passedRows = rows.filter((c) => passedFams.includes(c.fam));
  const untested = rows.filter((c) => !passedFams.includes(c.fam));
  // Setups clearly behind SPY in their own test are folded away, unless the reader picks one in the filter.
  const behind = FAMILIES.filter((f) => !passedFams.includes(f.id) && clearlyBehindSpy(histOf(f.id)));
  const isBehind = (c: Candidate) => fam === "any" && behind.some((f) => f.id === c.fam);
  const watchRows = untested.filter((c) => !isBehind(c));
  const behindRows = untested.filter(isBehind);
  const openRow = (c: Candidate) => {
    lastFocus.current = document.activeElement as HTMLElement | null;
    setOpen(c);
  };
  const close = () => {
    setOpen(null);
    lastFocus.current?.focus?.();
  };
  const firstLoad = loading && !value;
  return (
    <div className="space-y-4">
      {/* Swing round 2: the KPI row and the one ranking from all engines, above everything else. */}
      <View k="ranking"><Swing2Top oldFamiliesFiring={new Set(all.map((c) => c.fam)).size} /></View>
      {/* The top line: how many fired, in which families, the backdrop, as of when; and the plain verdict. */}
      <View k="setups">
      <section className="card p-4" aria-live="polite">
        {firstLoad ? (
          <Skeleton rows={2} label="Loading today's swing setups" />
        ) : (
          <>
            <p className="text-base font-medium">{summaryLine(view)}</p>
            <p className="mt-1 text-sm text-muted">
              Market: {view ? regimeLine(view.regime) : "not read yet"}.{view?.builtAt ? <> As of <span suppressHydrationWarning>{new Date(view.builtAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>.</> : null}
            </p>
          </>
        )}
        <p className="mt-3 rounded-md border border-warn/40 bg-warn/5 px-3 py-2 text-sm">
          <strong>No swing setup has shown an edge after costs.</strong> On four years of trades (signals {swingHistory.data.from} to {swingHistory.data.cutoff}), none of the five families beat SPY after a 0.5% round trip ({swingHistory.families.map((f) => `${f.name.toLowerCase()} ${signed(f.full.meanExcess, 2)} a trade`).join("; ")}). They are setups to watch, not picks: no row here says up or down, and the stop and target are reference levels, not orders. <span data-tested-on="swing">{testedOn("swing").full}</span>
        </p>
        <CopyNote at={copyAt} failed={failed} />
        {value?.unavailable && <p className="mt-2 text-sm text-down">{value.unavailable}</p>}
      </section>
      </View>

      {/* bbsqueeze (2026-12-14): the stocks with the tightest Bollinger bands against their own past year. Descriptive. */}
      <View k="bands">
      <BbSqueeze />
      </View>

      <View k="record">
      <Section title="How the ranking has done" what={<>The combined model's after-cost record on history (<TestLink id={ENSEMBLE_ID}>{ENSEMBLE_ID}</TestLink>); its forward record (<TestLink id={ENSEMBLE_FORWARD_ID}>{ENSEMBLE_FORWARD_ID}</TestLink>) is under Track record.</>} flush>
        <Swing2Record />
      </Section>
      </View>

      <View k="families">
      <Section title="The twelve strategy families" what="Each family of the strategy list as an exact rule, scored as trades after costs against the average stock entered the same day." flush>
        <Swing2Families />
      </Section>
      </View>

      <View k="setups" className="space-y-4">
      <Section title="The five scored setups" what={<>Every family's history after costs (<TestLink id={HISTORY_ID}>{HISTORY_ID}</TestLink>, today's listings only, {swingHistory.data.from} to {swingHistory.data.cutoff}) and its forward record (<TestLink id={FORWARD_ID}>{FORWARD_ID}</TestLink>).</>} flush>
        <FamiliesTable tally={value?.tally?.families ?? null} />
        <div className="space-y-1 px-4 py-3 text-xs text-muted">
          <p>Each trade enters at the close after the trigger, ends at the first close past the reference stop (2 ATR) or target (3 ATR), or at the end of its window, and pays a 0.5% round trip. "Random entries" takes the same trades in randomly chosen liquid stocks on the same dates ({swingHistory.data.draws} draws). &quot;Weekly mean vs random&quot; is the test&apos;s own comparison: the mean over weeks of each week&apos;s average excess over SPY, for the family and for the random entries (the &quot;vs SPY&quot; column is the plain per-trade mean, which weights busy weeks more). &quot;Worst run&quot; is the deepest fall in the running sum of each week&apos;s average trade return minus SPY&apos;s, after costs: a sum of returns over SPY, not an account balance, so it can pass −100%. ATR is the simple mean of the last 14 true ranges; RSI(2) uses simple 2-day means, so any two down closes in a row read 0. A family passes only if it beats SPY by 2 standard errors in both halves, beats random entries, and survives a five-family false-discovery check; even then it shows here as passed only once its forward record (written live, so no company that later failed is missing) passes too.</p>
          <p>{SWING_TRADED}</p>
          <p>The history uses today's listings, so companies that failed or were bought are missing; that flatters every long rule, and still none passed.</p>
        </div>
      </Section>

      <Section title="Passed a test" what="Candidates from families whose history test and forward record both passed.">
        {passedRows.length ? (
          <CandidatesTable rows={passedRows} onOpen={openRow} />
        ) : (
          <EmptyState title="None today." reason="No setup family has passed its tests, so no candidate is shown as tested. Today's candidates are under Watching (untested) below, with each family's record." />
        )}
      </Section>

      <section className="card min-w-0 overflow-hidden">
        <Fold summary={`Watching (untested): ${watchRows.length} candidate${watchRows.length === 1 ? "" : "s"}${rows.length !== all.length ? ` of ${all.length} (filtered)` : ""}`} hint="every setup that fired at the last close, with its family's running record">
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <Select label="Setup" value={fam} options={FAM_FILTER} onChange={setFam} names={{ any: "All five", ...Object.fromEntries(FAMILIES.map((f) => [f.id, f.name])) }} />
            <label className="flex items-center gap-1.5 text-xs text-muted">
              Sector
              <select value={sec} onChange={(e) => setSec(e.target.value)} className="min-h-9 rounded-md border border-border bg-surface px-2 text-xs text-fg">
                <option value="">All</option>
                {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <Select label="Price" value={price} options={PRICE_FILTER} onChange={setPrice} names={{ any: "Any", "5-20": "$5-20", "20-100": "$20-100", "100+": "$100+" }} />
            <Select label="Liquidity" value={liq} options={LIQ_FILTER} onChange={setLiq} names={{ any: "Any ($20M+)", "20m": "$20M+ a day", "100m": "$100M+ a day", "500m": "$500M+ a day" }} />
            <Select label="Stop distance" value={stop} options={STOP_FILTER} onChange={setStop} names={{ any: "Any", near: "Under 5%", mid: "5-10%", far: "10%+" }} />
          </div>
          <p className="mb-2 text-xs text-muted">Every setup has the same reward-to-risk by its registered rule (target 3 ATR over stop 2 ATR = 1.5 R), so the risk filter is the stop's distance from the close.</p>
          {firstLoad ? (
            <Skeleton rows={8} label="Loading candidates" />
          ) : !view ? (
            failed ? <ErrorState detail="The stored list could not be read." /> : <EmptyState title="No list stored yet." reason="The collector builds the first list after the nightly scan of every stock is stored, after the close." />
          ) : watchRows.length ? (
            <CandidatesTable rows={watchRows} onOpen={openRow} />
          ) : (
            <EmptyState title={behindRows.length ? "Only setups that did clearly worse than SPY fired." : all.length ? "No candidate matches these filters." : `No setup fired after the close of ${view.day}.`} reason={behindRows.length ? "They are in the closed section below." : all.length ? "Clear a filter to see the rest." : `${view.prefiltered} stocks met a family's price-only part; ${view.read} charts were read.`} />
          )}
          {behindRows.length > 0 && (
            <Fold
              inset
              lazy
              className="mt-3"
              summary={`Did clearly worse than SPY in their test: ${behindRows.length} candidate${behindRows.length === 1 ? "" : "s"}`}
              hint={behind.map((f) => `${f.name.toLowerCase()} ${signed(histOf(f.id)?.full.meanExcess, 2)} a trade against SPY`).join("; ")}
            >
              <CandidatesTable rows={behindRows} onOpen={openRow} />
            </Fold>
          )}
          {view && (
            <p className="mt-2 text-xs text-muted">
              {view.scanned.toLocaleString("en-US")} stocks scanned ($1 billion or more); {view.prefiltered} met a family's close-only part and {view.read} charts were read{view.notRead ? `, ${view.notRead} not read` : ""}{view.skippedOpen ? `; ${view.skippedOpen} skipped because an earlier setup in the same stock and family was still open` : ""}.
              {Object.keys(view.shortHistory).length ? ` Not enough stored closes yet for: ${Object.entries(view.shortHistory).map(([k, n]) => `${familyOf(k)?.name.toLowerCase()} (${n})`).join(", ")}.` : ""}
              {view.notes.length ? ` ${view.notes.join(" ")}` : ""}
            </p>
          )}
        </Fold>
      </section>
      </View>

      <View k="record">
      <Section title="Track record" what={<>Every candidate since the list started, graded automatically at the end of its window from stored closes (<TestLink id={FORWARD_ID}>forward record</TestLink>).</>} flush>
        <h3 className="t-h3 px-4 pt-3">The ranking's top 20</h3>
        <Swing2Track />
        <h3 className="t-h3 px-4 pt-3">The five scored setups</h3>
        <TrackRecord answer={value} loading={firstLoad} failed={failed} />
      </Section>
      </View>

      <View k="more" className="space-y-4">
      <RiskFold />

      <Fold summary="What else was considered" hint="registered tests not yet run, and families left out" className="rounded-xl border border-border bg-surface">
        <ul className="list-disc space-y-1 pl-5">
          <li>Registered before any data was read, scoring not yet written (family signals-2026-12-08, false-discovery check at 10%): <TestLink id="2026-12-08-sig-07-earnings-realized-vs-implied">earnings move against the options-implied move</TestLink>, <TestLink id="2026-12-08-sig-10-earnings-announcement-premium">earnings-announcement premium</TestLink>, <TestLink id="2026-12-08-sig-12-finra-short-volume">FINRA short-sale volume</TestLink>, <TestLink id="2026-12-08-sig-14-weekly-industry-adj-reversal">weekly reversal against the sector</TestLink>, <TestLink id="2026-12-08-sig-24-dividend-initiations">dividend initiations</TestLink>. Each needs companies that later failed (Tiingo, server only) or history the site starts storing now.</li>
          <li>Post-earnings drift by analysts' surprise already failed on this site (2026-12-07-pead-history); the earnings-drift family above uses the price and volume reaction instead, because no analyst-surprise history is on file.</li>
          <li>Short-squeeze conditions: the squeeze scores find big moves in both directions, not which way (2026-12-07-explosive-downside-history); the squeeze family above adds a breakout and a catalyst and is judged like every other family.</li>
          <li>Pairs trading is out of scope: it needs short legs and a borrow-cost model the site does not have.</li>
          <li>Not in the combined model because no point-in-time history is on file for single stocks: options IV and skew, dark-pool share, insider and congress trades, 13F changes, news and 8-K items. Each can join by a new written-down test once the store holds its history.</li>
          <li>Insider and congress cluster buys: buying what members of Congress buy failed five tests here and is on the folklore list; insiders' own buys need the SEC's bulk files, read only from the deployed collector (owner D1), and are registered with the model round.</li>
          <li>Funds and coins: the ranking covers US stocks only. A fund model and a coin model (with funding, open interest and liquidations) need their own written-down tests and are not built yet.</li>
        </ul>
      </Fold>
      </View>
      {open && <Drawer c={open} sectors={view?.sectors ?? {}} median20={view?.regime.median20 ?? null} onClose={close} />}
    </div>
  );
}

function TrackRecord({ answer, loading, failed = false }: { answer: SwingAnswer | null; loading: boolean; failed?: boolean }) {
  if (loading) return <Skeleton rows={4} label="Loading the track record" />;
  const track = answer?.track ?? [];
  // tabs34: a failed read said "No candidate written yet."
  if (!track.length && ((failed && !answer) || answer?.unavailable)) return <div className="p-4"><ReadFailed what="The track record" detail={answer?.unavailable ?? null} /></div>;
  const tally = answer?.tally;
  if (!track.length) return <div className="p-4"><EmptyState title="No candidate written yet." reason="The record starts with the first list after the tab ships; each session's candidates are written before any later close exists and graded after their window (5 to 20 sessions)." /></div>;
  return (
    <div>
      {tally && <p className="px-4 pt-3 text-sm">{tally.written.toLocaleString("en-US")} candidates written since {tally.firstDay}; {tally.graded.toLocaleString("en-US")} graded. Judged per family at 300 graded trades or on 2027-12-31.</p>}
      <div className="overflow-auto" style={{ maxHeight: "60vh" }}>
        <table className="dt">
          <caption className="sr-only">Every written candidate and how it ended</caption>
          <thead><tr><th scope="col">Session</th><th scope="col">Ticker</th><th scope="col">Setup</th><th scope="col" className="text-right">Entry ref.</th><th scope="col">Status</th><th scope="col" className="text-right">Net R</th><th scope="col" className="text-right">vs SPY</th></tr></thead>
          <tbody>
            {track.map((t) => (
              <tr key={`${t.day}-${t.s}-${t.fam}`}>
                <td>{t.day}</td>
                <td><TickerLink symbol={t.s} /></td>
                <td>{familyOf(t.fam)?.name ?? t.fam}</td>
                <td className="num text-right">{fmtPrice(t.close)}</td>
                <td>{t.status === "graded" ? `ended ${t.exitDay} (${t.how === "T" ? "target" : t.how === "S" ? "stop" : "window end"})` : t.status === "open" ? "open" : "no close stored"}</td>
                <td className="num text-right">{t.netR == null ? tradeResultWord(t.status) : rFmt(t.netR)}</td>
                <td className="num text-right">{t.excess == null ? tradeResultWord(t.status) : signed(t.excess, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
