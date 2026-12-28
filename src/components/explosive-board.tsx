import { pctPlace } from "@/lib/ordinal";
import { DayNote } from "@/components/day-note";
import { FilingFlagChip } from "@/components/filing-flag-chip";
import { UntestedChip } from "@/components/ui/untested-chip";
import { useEffect, useMemo, useState } from "react";
import { CashPileLine, NewerQuarterLabel } from "@/components/cash-pile";
import { TiltChip } from "@/components/tilt-chip";
import { CongressChip } from "@/components/congress-trades";
import { CoinRowExtras } from "@/components/coin-desk";
import { CoinDriverStrip } from "@/components/coin-drivers";
import { CatalystChip, EarningsWindowChip } from "@/components/catalysts";
import { SymbolCatalystTypeChip } from "@/components/catalyst-id-chips";
import { useServerFn } from "@tanstack/react-start";
import { CopyNote, useStoredRead } from "@/components/ui/stored-copy";
import { useUrlState } from "@/components/ui/use-url-state";
import { CsvButton } from "@/components/ui/csv-button";
import { ReadFailed, Skeleton } from "@/components/ui/states";
import { loadExplosiveBoardView, type ExplosiveBoardLoad } from "@/lib/explosive-board.functions";
import type { BoardLoad, ExplosiveBoard as Board } from "@/lib/explosive-board.server";
import { readSavedExplosive } from "@/lib/saved-explosive";
import { savedLabel } from "@/lib/saved-under-10";
import { ASSET_LINES, BAND_WORDS, BANDS, BOARD, CLASS_WORDS, NOT_ADVICE, UNTESTED, beforeFillNote, dash, filterRows, sortRows, tiltWords, type AssetClass, type AssetRead, type Band, type BoardRow, type BoardTally, type SortKey as BoardSortKey } from "@/lib/explosive-board";
import { BuysOnlyToggle, SignalCellView, StockLinks, buysOnly, bySignal, useSignalCells } from "@/components/signals-today";
import { noBuysHere } from "@/lib/buys6/shown";

import { explosiveH1, explosiveH5Daily, explosiveH6, explosiveH8History } from "@/lib/explosive-results";
import { breakoutResults } from "@/lib/breakout-results";
import { correctionSentence, passWord } from "@/lib/sig1/correction";
import { optionsLeanResults } from "@/lib/options-lean-results";
import { optionsEvidenceFrom } from "@/lib/sentiment";
import { LABEL_WORDS } from "@/lib/explosive-rules";
import { INGREDIENT_LINES as L } from "@/lib/explosion-ingredients";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { WatchStar } from "@/components/watch-star";
import { LiveQuote } from "@/components/ui/live-quote";
import { SqueezeChips, useSqueezeMap } from "@/components/squeeze-watch";
import { AfterHoursChip, useAfterHoursMap } from "@/components/after-hours";
import { DriversStrip, useDriversMap } from "@/components/drivers-panel";
import { fmtPct, toneOfText } from "@/components/ui/format";

// "Explosive stocks & assets" (owner 2026-12-06): stocks at any price of $1 or more with fuel, spark and
// confirmation side by side with business health and sentiment, and coins, commodities and currencies with their
// supply-and-demand readings. One kv read per page view, precomputed by the collector (src/lib/explosive-board.server.ts);
// a saved copy (public/snapshots/explosive.json) when the database does not answer. Register
// 2026-12-08-explosive-board-forward-v2 (the first version, 2026-12-06-explosive-board-forward, is paused). No buy or sell words, no sizing, no orders.

type Open = (m: { id: string; name: string; kind: "equity" | "crypto" | "futures" }) => void;

const num = (x: number | null | undefined) => x != null && Number.isFinite(x);
const pct = (x: number | null | undefined, d = 1) => (num(x) ? `${(x! * 100).toFixed(d)}%` : dash);
const signed = (x: number | null | undefined, d = 1) => (num(x) ? fmtPct(x!, d) : dash);
const times = (x: number | null | undefined) => (num(x) ? `${x!.toFixed(1)}x` : dash);
const money = (x: number | null | undefined) => {
  if (!num(x)) return dash;
  const v = Math.abs(x!);
  const s = v >= 1e12 ? `$${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}K` : `$${v.toFixed(0)}`;
  return x! < 0 ? `-${s}` : s;
};
const price = (x: number | null | undefined) => (num(x) ? `$${x! >= 100 ? x!.toFixed(2) : x! >= 1 ? x!.toFixed(2) : x!.toFixed(4)}` : dash);
const short = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" }) : dash);

/** signals1: the board also sorts by the stored Signal reading. */
type SortKey = BoardSortKey | "signal";

const SORTS: Array<[SortKey, string, string]> = [
  ["lined", "Ingredients lined up", "Most of fuel, spark and confirmation first (the registered arm is all three)."],
  ["tested", "Tested signals", "Rows with a signal that passed part of a history test first: options calls-heavy (top fifth, before costs only) and the high tight flag. Neither pass survives the site-wide check for chance passes."],
  ["move", "Day move", "The session's change, largest rise first."],
  ["growth", "Revenue growth", "Latest quarter's revenue against the same quarter a year before, highest first."],
  ["signal", "Signal", "BUY or NOT A BUY after the last stored close: BUY first, strong before weak, then the rest. A BUY's record is beside it (hover the word)."],
];

function useBoard(): { load: BoardLoad | null; savedAt: string | null; problem: string | null; loading: boolean; copyAt: number | null } {
  const fetchBoard = useServerFn(loadExplosiveBoardView);
  type Got = { load: BoardLoad | null; savedAt: string | null; problem: string | null };
  // Stocks round 5: this browser's last copy of the board shows at once (marked with its time) while the fresh read
  // is out; the site's saved snapshot stays the fallback when the database does not answer.
  const r = useStoredRead<Got>("explosive-board", (): Promise<Got> =>
    fetchBoard()
      .then(async (r: ExplosiveBoardLoad) => {
        if (r.load?.board?.rows?.length) return { load: r.load, savedAt: null, problem: null };
        const saved = await readSavedExplosive();
        if (saved) return { load: { board: saved.board, tally: saved.tally ?? r.load?.tally ?? null, at: saved.at }, savedAt: saved.savedAt, problem: r.unavailable };
        return { load: r.load, savedAt: null, problem: r.unavailable };
      })
      .catch(async () => {
        const saved = await readSavedExplosive();
        return saved ? { load: { board: saved.board, tally: saved.tally, at: saved.at }, savedAt: saved.savedAt, problem: "The database did not answer." } : { load: null, savedAt: null, problem: "The database did not answer." };
      }), (got) => !!got.load?.board?.rows?.length && !got.savedAt && !got.problem);
  return { load: r.value?.load ?? null, savedAt: r.value?.savedAt ?? null, problem: r.value?.problem ?? null, loading: r.loading && !r.value, copyAt: r.copyAt };
}

/** Rows drawn at first, and added per "show more". */
export const PAGE = 150;
/** tabs7-b: the first page drawn (performance budget: 150 rows were about 27,000 words); "Show more" adds PAGE. */
export const FIRST_PAGE = 30;

export function ExplosiveBoard({ onOpen }: { onOpen?: Open }) {
  const { load, savedAt, problem, loading, copyAt } = useBoard();
  // Stocks round 5: band and sort kept in the address (?band=under10&sort=move), so a filtered board can be shared.
  const [band, setBand] = useUrlState<Band | "all">("band", ["all", ...BANDS], "all");
  const [sector, setSector] = useState<string>("all");
  const [sort, setSort] = useUrlState<SortKey>("sort", ["lined", "tested", "move", "growth", "signal"], "lined");
  const listed = useMemo(() => (load?.board?.rows ?? []).map((r) => r.s), [load]);
  // tabs10: a stock outside the nightly scan reads its Screener row's BUY / NOT A BUY (one reading per stock site-wide).
  const signalCells = useSignalCells(listed);
  const [onlyLined, setOnlyLined] = useState(false);
  const [onlyBuys, setOnlyBuys] = useState(false);
  // The board can hold thousands of rows; drawing them all at once made the tab take 10 s or more to appear.
  // The table shows the first PAGE rows of the current sort and filters, with buttons for more.
  const [limit, setLimit] = useState(FIRST_PAGE);
  useEffect(() => setLimit(FIRST_PAGE), [band, sector, sort, onlyLined, onlyBuys]);
  const board = load?.board ?? null;
  const rows = useMemo(() => {
    if (!board) return [];
    const f = filterRows(board.rows, band, sector);
    const lined = onlyLined ? f.filter((r) => r.lined) : f;
    const kept = onlyBuys ? buysOnly(lined, (r) => r.s, signalCells.cells) : lined;
    return sort === "signal" ? bySignal(kept, (r) => r.s, signalCells.cells) : sortRows(kept, sort);
  }, [board, band, sector, sort, onlyLined, onlyBuys, signalCells]);

  return (
    <div className="space-y-4">
      <Panel tone="accent" label="Explosive stocks and assets">
        <PanelHeader eyebrow="Stocks at any price · coins · commodities · currencies" title="Explosive stocks & assets" tone="accent" aside={board?.day ? <Pill tone="muted">Session {board.day}</Pill> : null}>
          Fuel, spark and confirmation for US stocks at any price of $1 or more, with business health and sentiment beside them. {NOT_ADVICE}
        </PanelHeader>
        <div className="px-4 py-3 sm:px-5">
          {loading ? (
            <Skeleton rows={8} label="Loading the board" />
          ) : !board ? (
            // tabs34: a failed read said "No board has been built yet (The database did not answer.)".
            problem ? <ReadFailed what="The board" detail={problem} /> : <p className="text-sm text-muted">No board has been built yet. It is built after each session&apos;s close.</p>
          ) : (
            <>
              {savedAt && <p className="mb-2 text-xs text-muted">{savedLabel(savedAt)}: the database did not answer.</p>}
              <div className="mb-2"><CopyNote at={copyAt} /></div>
              <Filters board={board} band={band} setBand={setBand} sector={sector} setSector={setSector} sort={sort} setSort={setSort} onlyLined={onlyLined} setOnlyLined={setOnlyLined} />
              <div className="mt-2"><BuysOnlyToggle on={onlyBuys} onChange={setOnlyBuys} /></div>
              <div className="mt-2"><CsvButton name={`explosive-board-${board.day ?? "session"}`} header={["symbol", "name", "sector", "market_value_usd", "price", "day_move", "gap", "relative_volume", "from_52w_high", "move_20d", "days_to_cover", "earnings", "parts_lined_up", "tested_signals"]} rows={rows.map((r) => [r.s, r.n, r.sec, r.cap, r.price, r.chg, r.gap, r.rvol, r.fromHigh, r.ret20, r.dtc, r.earnings ? `${r.earnings.date} ${r.earnings.when}` : "", r.parts, r.tested.join(" ")])} /></div>
              <p className="mt-2 text-xs text-muted">
                {rows.length.toLocaleString("en-US")} of {board.rows.length.toLocaleString("en-US")} rows · {board.universe.eligible.toLocaleString("en-US")} eligible stocks ({BANDS.map((b) => `${BAND_WORDS[b]} ${board.universe.byBand[b].toLocaleString("en-US")}`).join(", ")}) · {board.universe.charted} of {board.universe.shortlist} shortlisted charts read · built {short(board.builtAt)} New York time
              </p>
              <StockTable rows={rows.slice(0, limit)} onOpen={onOpen} signals={signalCells.cells} />
              {!rows.length && onlyBuys ? <p className="mt-2 text-sm text-muted">{noBuysHere(signalCells)}</p> : null}
              {rows.length > limit && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span>Showing the first {limit.toLocaleString("en-US")} of {rows.length.toLocaleString("en-US")} in this order.</span>
                  <button type="button" className="min-h-11 rounded border border-border px-3 hover:bg-surface-2" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, rows.length - limit)} more</button>
                  <button type="button" className="min-h-11 rounded border border-border px-3 hover:bg-surface-2" onClick={() => setLimit(rows.length)}>Show all (slow)</button>
                </div>
              )}
            </>
          )}
        </div>
      </Panel>

      {board && <Assets assets={board.assets} builtAt={board.assetsBuiltAt} onOpen={onOpen} />}

      <Panel label="How the board is read">
        <Fold summary="How a row is read" hint="method, lines and sources" lazy>
          <Method board={board} />
        </Fold>
        <Fold summary="What the research found" hint={`H1, H5, H6 fail · H8 inconclusive · two signals passed in part${[OPTIONS_WORD, HTF_WORD].every((w) => w.includes("not after correction")) ? ", not after correction" : ""}`} lazy>
          <Verdicts />
        </Fold>
        <Fold summary="The forward test" hint={load?.tally ? load.tally.verdict.toLowerCase() : "collecting from the first session"} lazy>
          <Tally tally={load?.tally ?? null} />
        </Fold>
        <Fold summary="Coverage and read pace" hint="how much of the list is read and how often" lazy>
          <Coverage board={board} />
        </Fold>
      </Panel>
    </div>
  );
}

function Filters(p: { board: Board; band: Band | "all"; setBand: (b: Band | "all") => void; sector: string; setSector: (s: string) => void; sort: SortKey; setSort: (s: SortKey) => void; onlyLined: boolean; setOnlyLined: (v: boolean) => void }) {
  const chip = (on: boolean) => `min-h-9 rounded-full border px-3 text-xs ${on ? "border-primary bg-primary/10 font-medium" : "border-border"}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Price band" className="flex flex-wrap gap-1">
        {(["all", ...BANDS] as Array<Band | "all">).map((b) => (
          <button key={b} type="button" className={chip(p.band === b)} aria-pressed={p.band === b} onClick={() => p.setBand(b)}>
            {b === "all" ? "All prices" : BAND_WORDS[b]}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-1 text-xs text-muted">
        Sector
        <select className="min-h-9 rounded-md border border-border bg-bg px-2 text-xs text-fg" value={p.sector} onChange={(e) => p.setSector(e.target.value)}>
          <option value="all">All sectors</option>
          {p.board.sectors.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1 text-xs text-muted">
        Sort
        <select className="min-h-9 rounded-md border border-border bg-bg px-2 text-xs text-fg" value={p.sort} onChange={(e) => p.setSort(e.target.value as SortKey)} title={SORTS.find((s) => s[0] === p.sort)?.[2]}>
          {SORTS.map(([k, label]) => (
            <option key={k} value={k}>{label}</option>
          ))}
        </select>
      </label>
      <label className="flex min-h-9 items-center gap-1 text-xs">
        <input type="checkbox" checked={p.onlyLined} onChange={(e) => p.setOnlyLined(e.target.checked)} /> All three parts only
      </label>
    </div>
  );
}

function PartsPill({ r }: { r: BoardRow }) {
  const has = (part: string) => r.ingredients.some((i) => i.part === part);
  return (
    <span className="inline-flex gap-1" title={r.ingredients.map((i) => `${i.part}: ${i.text}`).join("\n") || "No ingredient present"}>
      {(["fuel", "spark", "confirmation"] as const).map((part) => (
        <span key={part} className={`rounded px-1 text-[10px] uppercase tracking-wide ${has(part) ? "bg-primary/15 font-semibold text-primary" : "text-muted line-through"}`}>{part === "confirmation" ? "conf." : part}</span>
      ))}
    </span>
  );
}

function StockTable({ rows, onOpen, signals }: { rows: BoardRow[]; onOpen?: Open; signals: ReturnType<typeof useSignalCells>["cells"] }) {
  const sqMap = useSqueezeMap();
  const ahMap = useAfterHoursMap();
  const drvMap = useDriversMap("explosive");
  if (!rows.length) return <p className="mt-3 text-sm text-muted">No row matches these filters.</p>;
  const th = "py-1 pr-3 font-medium align-bottom";
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[1180px] text-left text-xs">
        <thead className="text-muted">
          <tr>
            <th className={th} colSpan={2}>Stock</th>
            <th className={`${th} text-right`}>Price</th>
            <th className={`${th} text-right`}>Day</th>
            <th className={th} title="The stored Signal reading after the last stored close (signals1). A BUY's record is beside it (hover the word).">Signal</th>
            <th className={`${th} text-right`} title="Open against the previous close (from the daily chart).">Gap</th>
            <th className={`${th} text-right`} title="Volume against its 50-session average (chart), or against the stored listing volumes (marked s).">Volume vs usual</th>
            <th className={th}>Setup</th>
            <th className={th} title="Days to cover from FINRA's short interest; Reg SHO threshold list; earnings date from the site's stored earnings calendar.">Short · Reg SHO · earnings</th>
            <th className={th} title="Revenue growth on the year, quarters of the last steps that rose, cash runway at the latest quarter's operating burn.">Business health</th>
            <th className={th} title="OCC call share percentile on the session; Yahoo headlines' tone and attention.">Sentiment</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.s} className={`border-t border-border align-top ${r.lined ? "bg-primary/5" : ""}`}>
              <td className="py-1.5 pr-1"><WatchStar symbol={r.s} name={r.n} kind="equity" /></td>
              <td className="py-1.5 pr-3">
                <button type="button" className="cell-tap text-left font-semibold hover:underline" onClick={() => onOpen?.({ id: r.s, name: r.n, kind: "equity" })}>{r.s}</button> <StockLinks symbol={r.s} />
                <div className="max-w-[180px] truncate text-muted" title={`${r.n} · ${r.sec || dash} · ${r.ind || dash}`}>{r.n}</div>
                <div className="text-muted">{BAND_WORDS[r.band]} · {money(r.cap)}</div>
                <div className="mt-0.5 flex flex-wrap gap-1"><CatalystChip symbol={r.s} /><EarningsWindowChip symbol={r.s} sessions={20} /><SymbolCatalystTypeChip symbol={r.s} /><FilingFlagChip symbol={r.s} /></div>
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums">
                {/* The session close, replaced by the shared stream's price (marked Live) while the row is on screen. */}
                <LiveQuote id={r.s} kind="equity" fallback={{ price: r.price, asOf: null }} prefix="$" digits={num(r.price) && r.price! < 1 ? 4 : 2} staleAge={false} />
              </td>
              <td className={`py-1.5 pr-3 text-right tabular-nums ${toneOfText(signed(r.chg), "")}`}>{r.chg == null && r.chgNote ? null : signed(r.chg)}<DayNote change={r.chg} note={r.chgNote} /></td>
              <td className="py-1.5 pr-3"><SignalCellView cell={signals.get(r.s)} /></td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{r.gap == null && !r.charted ? <span className="text-xs text-muted" title="Not on this session's chart shortlist: the gap is read from the chart.">not charted</span> : signed(r.gap)}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{r.rvol == null && !r.charted ? <span className="text-xs text-muted" title="Not on this session's chart shortlist, and no stored listing volume to compare.">not charted</span> : times(r.rvol)}{r.rvolBasis === "stored" ? <span className="text-muted" title="From the stored listing volumes, not a chart"> s</span> : null}</td>
              <td className="py-1.5 pr-3">
                <PartsPill r={r} />
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {r.tested.includes("callsTopFifth") && <Pill tone="accent" title={OPTIONS_TESTED}>calls-heavy · {OPTIONS_WORD}</Pill>}
                  {r.tested.includes("highTightFlag") && <Pill tone="accent" title={HTF_TESTED}>high tight flag · {HTF_WORD}</Pill>}
                  {!r.charted && <span className="text-muted" title="Not on this session's chart shortlist: gap, 52-week high and chart setups are not read.">no chart</span>}
                </div>
                {r.fromHigh != null && <div className="text-muted">{r.fromHigh >= 0 ? "at its 52-wk high" : `${pct(-r.fromHigh)} below 52-wk high`}</div>}
              </td>
              <td className="py-1.5 pr-3">
                <div>{num(r.dtc) ? `${r.dtc!.toFixed(1)} days to cover` : dash}{r.siDate ? <span className="text-muted"> ({r.siDate})</span> : null}</div>
                <div>{r.regSho == null ? <span className="text-muted">Reg SHO {dash}</span> : r.regSho ? "On Reg SHO list" : <span className="text-muted">Not on Reg SHO</span>}</div>
                <div>{r.earnings ? `Earnings ${r.earnings.when === "ahead" ? "expected" : "reported"} ${r.earnings.date}` : <span className="text-muted">No earnings in window</span>}</div>
                <SqueezeChips symbol={r.s} map={sqMap} />
                <AfterHoursChip symbol={r.s} map={ahMap} />
                <DriversStrip symbol={r.s} map={drvMap} />
                <TiltChip symbol={r.s} className="mt-0.5" />
                <CongressChip symbol={r.s} className="mt-0.5" />
              </td>
              <td className="max-w-[260px] py-1.5 pr-3"><Health r={r} /></td>
              <td className="py-1.5 pr-3"><Sentiment r={r} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Health({ r }: { r: BoardRow }) {
  const h = r.health;
  if (!h) return <span className="text-muted">{dash} <span title="This company's filings have not been read yet; the any-price reader works through the list.">not read yet</span></span>;
  return (
    <div>
      <div className="tabular-nums">
        Revenue {signed(h.yoy)} on the year · {h.rises != null && h.steps != null ? `${h.rises} of ${h.steps} quarters up` : `quarters ${dash}`}
      </div>
      <div className="tabular-nums text-muted">
        {h.noBurn ? "No cash burn" : num(h.burn) ? `Burn ${money(h.burn)}/qtr` : `Burn ${dash}`} · {num(h.runway) ? `runway ${h.runway! > 40 ? "40+" : h.runway!.toFixed(1)} qtrs` : `runway ${dash}`} · cash {money(h.cash)}
      </div>
      <CashPileLine pile={h.pile} compact className="mt-0.5" />
      <div className="mt-0.5 line-clamp-2 text-muted" title={[h.note, ...h.cautions].join(" ")}>{h.note || dash}</div>
      <div className="text-[10px] text-muted">{h.quarterEnd ? `Quarter to ${h.quarterEnd}` : dash}{num(h.ageDays) ? `, ${h.ageDays} days old` : ""} · {h.from === "sec-filings" ? "SEC filings" : h.from === "under-10" ? "Under $10 reader" : "any-price reader"}</div>
      <NewerQuarterLabel date={h.newerReported} />
    </div>
  );
}

function Sentiment({ r }: { r: BoardRow }) {
  const o = r.options;
  const m = r.media;
  return (
    <div>
      <div>
        Options: {o && o.label !== "–" ? `${o.label}${num(o.pct) ? ` (${pctPlace(o.pct!)} pct)` : ""}` : dash}
        {o?.day ? <span className="text-muted"> {o.day}</span> : null}
      </div>
      <div title={UNTESTED}>
        Media: {m && m.tone !== "–" ? m.tone : dash}
        {m?.count != null ? <span className="text-muted"> ({m.count} headlines)</span> : null}
        <span className="text-muted"> · untested</span>
      </div>
      <div className="text-muted" title={UNTESTED}>Attention: {m?.attention && m.attention !== "–" ? m.attention : dash}{m?.n24 != null ? ` (${m.n24} in 24h${m.usual24 != null ? `, usual ${m.usual24.toFixed(1)}` : ""})` : ""}</div>
    </div>
  );
}

const OPTIONS_EV = optionsEvidenceFrom(optionsLeanResults);
const OPTIONS_TESTED = OPTIONS_EV
  ? `Options calls-heavy (top fifth by call share): ${OPTIONS_EV.passed20 ? "passed" : "did not pass"} at 20 sessions on history (${OPTIONS_EV.from} to ${OPTIONS_EV.to}), on the site's list of US stocks worth $100 million or more at any price, today's listings only${OPTIONS_EV.afterCost === false ? "; it did not clear the 0.5% round-trip cost check" : ""}.${correctionSentence(OPTIONS_EV.registerId)} Register ${OPTIONS_EV.registerId}.`
  : "Options calls-heavy: the history test's results file was not read.";
const HTF_PASSED = breakoutResults.passed.some((p) => p.kind === "equity" && p.id === "highTightFlag");
const HTF_TESTED = `High tight flag: ${HTF_PASSED ? "passed" : "did not pass"} on stocks in the breakout history (today's listings, five years); it did not beat the average there.${HTF_PASSED ? correctionSentence(breakoutResults.registerId) : ""}`;
// sig1/sig2: a history pass is shown as a plain "passed" only when it survives the whole-register correction; the options
// cell passed before costs only, so it is a pass in part.
const OPTIONS_WORD = OPTIONS_EV?.passed20 ? passWord(OPTIONS_EV.registerId, OPTIONS_EV.afterCost === false) : "not passed";
const HTF_WORD = HTF_PASSED ? passWord(breakoutResults.registerId, true) : "not passed";

function Assets({ assets, builtAt, onOpen }: { assets: AssetRead[]; builtAt: string; onOpen?: Open }) {
  const classes: AssetClass[] = ["coin", "commodity", "currency"];
  return (
    <Panel label="Assets: supply and demand">
      <PanelHeader eyebrow="Coins · commodities · currencies" title="Supply and demand">
        Each reading with its number, unit, date and source. {UNTESTED} Read {short(builtAt)} New York time.
      </PanelHeader>
      <div className="space-y-4 px-4 py-3 sm:px-5">
        {classes.map((c) => {
          const list = assets.filter((a) => a.cls === c);
          if (!list.length) return null;
          return (
            <section key={c}>
              <h3 className="text-sm font-semibold">{CLASS_WORDS[c]}</h3>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                {list.map((a) => (
                  <div key={a.id} className="rounded-lg border border-border p-3">
                    <div className="flex items-center gap-2">
                      <WatchStar symbol={a.chart} name={a.name} kind={a.cls === "coin" ? "crypto" : "futures"} />
                      <button type="button" className="cell-tap font-semibold hover:underline" onClick={() => onOpen?.({ id: a.chart, name: a.name, kind: a.cls === "coin" ? "crypto" : "futures" })}>{a.name}</button>
                      <span className="text-xs text-muted">{a.chart}</span>
                      {/* The streamed price, shown only once the stream has one (Coinbase for coins, Yahoo for futures). */}
                      <LiveQuote id={a.chart} kind={a.cls === "coin" ? "crypto" : "futures"} className="ml-auto text-xs" />
                      {a.tight && <Pill tone="accent" title={`Tilt ${a.tilt}: ${ASSET_LINES.tightTilt} or more readings lean the same way. ${UNTESTED}`}>tight · untested</Pill>}
                    </div>
                    <p className="mt-1 text-xs text-muted">{tiltWords(a)}</p>
                    {a.readings.length ? (
                      <ul className="mt-2 space-y-1.5 text-xs">
                        {a.readings.map((x, i) => (
                          <li key={i} title={x.why}>
                            <span className={x.lean > 0 ? "text-up" : x.lean < 0 ? "text-down" : "text-muted"} aria-label={x.lean > 0 ? "leans tighter" : x.lean < 0 ? "leans looser" : "context"}>{x.lean > 0 ? "▲" : x.lean < 0 ? "▼" : "·"}</span>{" "}
                            <span className="font-medium">{x.label}:</span> <span className="tabular-nums">{x.value}</span>
                            <span className="text-muted"> · {x.date ?? dash} · {x.source}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {a.cls === "coin" && <CoinDriverStrip coin={a.id} className="mt-2" />}
                    {a.cls === "coin" && <CoinRowExtras coin={a.id} />}
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </Panel>
  );
}

function Method({ board }: { board: Board | null }) {
  return (
    <div className="space-y-2 text-sm">
      <p>
        <b>Universe.</b> The site's US common stocks worth $100 million or more at any price, with its $1 billion list. A stock is eligible on a session when its last sale is ${BOARD.minPrice} or more and last sale times volume is ${(BOARD.minDollarVolume / 1e6).toFixed(0)} million or more. The day's last sale, change and volume come from the listing master (every US listing, Nasdaq Trader) and the nightly Yahoo scans: the regular-session close and the volume on every exchange, built once after each close. Nasdaq's own screener stopped answering this site on 2026-12-08 and is no longer asked; market value and sector are the site's stored lists'. Bands: {BANDS.map((b) => BAND_WORDS[b]).join(", ")}.
      </p>
      <p>
        <b>Shortlist.</b> In each band the {BOARD.perBand} stocks with the most ingredients visible without a chart (days to cover, Reg SHO, earnings, options top fifth, stored relative volume, a 5% day) get a two-year daily chart from Yahoo. Other stocks show only what the listing and the stored feeds give; their gap and volume say "not charted", and their 52-week high and chart setups show "{dash}".
      </p>
      <p>
        <b>Parts.</b> From the chart, the radar's own lines: fuel is {L.daysToCover} or more days to cover, a short share of {Math.round(L.shortShare * 100)}% or more, or a chart setup forming; spark is a breakout from one in the last five sessions or a close within {Math.round((1 - L.nearHigh) * 100)}% of the 52-week high; confirmation is volume {L.rvol}x or more its 50-session average or more buying days than selling. Relative strength is not ranked on this board. Added on this board: on the Reg SHO threshold list (fuel); an earnings report from the session before to {BOARD.earningsAhead} sessions after (spark); an open {Math.round(BOARD.gap * 100)}% or more above the previous close, or options calls-heavy in the top fifth (confirmation). "Ingredients lined up" sorts by how many of the three parts are present.
      </p>
      <p>
        <b>Business health.</b> Revenue and cash from Nasdaq's company pages, as the Under $10 page reads them; stocks outside that page are read by a separate any-price reader that never takes turns from the Under $10 group. Revenue growth is the latest quarter against the same quarter a year before; cash runway is cash over the latest quarter's operating cash burn. <UntestedChip />
      </p>
      <p>
        <b>Sentiment.</b> Options: OCC's daily volume per underlying, ranked by call share. {OPTIONS_TESTED} Media tone and attention: Yahoo's company headlines, the same word lists as the Sentiment read. <UntestedChip />
      </p>
      <p>
        <b>Assets.</b> CFTC positioning (managed money for commodities, leveraged funds for currencies), open interest, funding, liquidations, ETF flows, stablecoin supply, EIA storage and USDA crop figures, each with its own date. A reading leans "tighter" by fixed lines (open interest up {Math.round(ASSET_LINES.oiBuild * 100)}% on the week, liquidations {ASSET_LINES.liqRatio}x one side, positioning in the top or bottom fifth of its year, funding {(ASSET_LINES.crowdedFunding * 100).toFixed(2)}% a period). "Tight" means {ASSET_LINES.tightTilt} or more readings lean that way, net. <UntestedChip />
      </p>
      <p className="text-muted">Labels: EXPLODE_1D — {LABEL_WORDS.EXPLODE_1D} EXPLODE_RUN — {LABEL_WORDS.EXPLODE_RUN}</p>
      {board && (
        <p className="text-xs text-muted">
          Sources for session {board.day ?? dash}: listing: {board.sources.listingSource ?? (board.version === "board-v1" ? "Nasdaq's stock screener (the last session read before that host refused the site)" : dash)}, as of {short(board.sources.listingAt)}{board.sources.listingNote ? ` (${board.sources.listingNote})` : ""}{board.sources.listingCheck ? `; ${board.sources.listingCheck}` : ""}; earnings {board.sources.earningsFrom ?? dash} to {board.sources.earningsTo ?? dash}{board.sources.earningsSource ? `, ${board.sources.earningsSource}` : ""}{board.sources.earningsNote ? ` (${board.sources.earningsNote})` : ""}; OCC day {board.sources.occDay ?? dash}; short interest {board.sources.siDate ?? dash}; Reg SHO {board.sources.regShoDay ?? dash}{board.sources.yahooNote ? `; ${board.sources.yahooNote}` : ""}{board.sources.newsNote ? `; ${board.sources.newsNote}` : ""}.
        </p>
      )}
      <p className="text-xs text-muted">{NOT_ADVICE}</p>
    </div>
  );
}

function Verdicts() {
  const items: Array<[string, string, string]> = [
    ["H1 · days to cover", explosiveH1.verdict, explosiveH1.headline],
    ["H5 · gap with heavy volume (daily)", explosiveH5Daily.verdict, explosiveH5Daily.headline],
    ["H6 · the MAX effect", explosiveH6.verdict, explosiveH6.headline],
    ["H8 · crypto flush", explosiveH8History.verdict, explosiveH8History.headline],
  ];
  return (
    <div className="space-y-2 text-sm">
      {items.map(([name, v, headline]) => (
        <div key={name}>
          <span className="font-medium">{name}:</span> <Pill tone="muted">{v === "fails" ? "fails here" : v}</Pill>
          <p className="text-xs text-muted">{headline}</p>
        </div>
      ))}
      <div>
        <span className="font-medium">Options calls-heavy, 20 sessions:</span> <Pill tone="accent">{OPTIONS_WORD}</Pill>
        <p className="text-xs text-muted">{OPTIONS_TESTED}</p>
      </div>
      <div>
        <span className="font-medium">High tight flag on stocks:</span> <Pill tone="accent">{HTF_WORD}</Pill>
        <p className="text-xs text-muted">{HTF_TESTED}</p>
      </div>
      <p className="text-xs text-muted">The ingredients failed one at a time; whether they work together is what the forward test below asks.</p>
    </div>
  );
}

function rate(hits: number, n: number) {
  return n ? `${((hits / n) * 100).toFixed(1)}% of ${n.toLocaleString("en-US")}` : dash;
}

function Tally({ tally }: { tally: BoardTally | null }) {
  return (
    <div className="space-y-2 text-sm">
      <p>
        Register {BOARD.registerId}: each session the charted stocks with all three parts are written down after the close and before the next open, and graded {BOARD.horizon} sessions later against a fixed one-in-{BOARD.panelMod} sample of every eligible stock in the same price band. It passes only if the arm's EXPLODE_1D rate beats its band by a Newey-West t of {BOARD.passT} or more with both halves positive, judged at {BOARD.minArmStockSessions} arm stock-sessions over {BOARD.minSessions} counted sessions or on {BOARD.endDay}; a {BOARD.placeboDraws}-draw shuffle placebo voids it if more than {Math.round(BOARD.placeboVoid * 100)}% of draws pass.
      </p>
      {!tally ? (
        <p className="text-muted">No session has been graded yet. The first record is session {BOARD.firstSession}. An earlier version of this record ({BOARD.pausedRegisterId}) read Nasdaq's listing; it wrote one session, 2026-12-07, and is paused since that host refused the site. Its session is not counted here.</p>
      ) : (
        <>
          <p>
            <Pill tone={tally.verdict === "PASS" ? "accent" : "muted"}>{tally.verdict}</Pill> <span className="text-muted">{tally.note}</span>
          </p>
          <p className="text-xs text-muted">Sessions written {tally.written}, graded {tally.graded}, counted {tally.counted}; arm stock-sessions {tally.armStockSessions}. As of {tally.asOf}.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 pr-3 font-medium">Band</th>
                  <th className="py-1 pr-3 text-right font-medium">Arm EXPLODE_1D</th>
                  <th className="py-1 pr-3 text-right font-medium">Band sample EXPLODE_1D</th>
                  <th className="py-1 pr-3 text-right font-medium">Arm EXPLODE_RUN</th>
                  <th className="py-1 pr-3 text-right font-medium">Band sample EXPLODE_RUN</th>
                </tr>
              </thead>
              <tbody>
                {BANDS.map((b) => (
                  <tr key={b} className="border-t border-border tabular-nums">
                    <td className="py-1 pr-3">{BAND_WORDS[b]}</td>
                    <td className="py-1 pr-3 text-right">{rate(tally.bands[b].arm.hits, tally.bands[b].arm.n)}</td>
                    <td className="py-1 pr-3 text-right">{rate(tally.bands[b].panel.hits, tally.bands[b].panel.n)}</td>
                    <td className="py-1 pr-3 text-right">{rate(tally.bands[b].arm.runs, tally.bands[b].arm.n)}</td>
                    <td className="py-1 pr-3 text-right">{rate(tally.bands[b].panel.runs, tally.bands[b].panel.n)}</td>
                  </tr>
                ))}
                {(["coin", "commodity", "currency"] as AssetClass[]).map((c) => (
                  <tr key={c} className="border-t border-border tabular-nums">
                    <td className="py-1 pr-3">{CLASS_WORDS[c]} (tight vs all days, reported only)</td>
                    <td className="py-1 pr-3 text-right">{rate(tally.assets[c].tight.hits, tally.assets[c].tight.n)}</td>
                    <td className="py-1 pr-3 text-right">{rate(tally.assets[c].all.hits, tally.assets[c].all.n)}</td>
                    <td className="py-1 pr-3 text-right">{rate(tally.assets[c].tight.runs, tally.assets[c].tight.n)}</td>
                    <td className="py-1 pr-3 text-right">{rate(tally.assets[c].all.runs, tally.assets[c].all.n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {tally.skipped.length > 0 && <p className="text-xs text-muted">Not counted: {tally.skipped.map((s) => `${s.day} (${s.why})`).join("; ")}.</p>}
          {beforeFillNote(tally) ? <p className="text-xs text-muted" data-before-fill>{beforeFillNote(tally)}</p> : null}
        </>
      )}
    </div>
  );
}

function Coverage({ board }: { board: Board | null }) {
  if (!board) return <p className="text-sm text-muted">{dash}</p>;
  const h = board.health;
  return (
    <div className="space-y-1 text-sm">
      <p>
        Stocks on the site's lists: {board.universe.inLists.toLocaleString("en-US")}; on the listing feed: {board.universe.listed.toLocaleString("en-US")}; eligible this session: {board.universe.eligible.toLocaleString("en-US")}.
      </p>
      <p>
        Charts: {board.universe.charted} of {board.universe.shortlist} shortlisted read{board.universe.failed ? `, ${board.universe.failed} without a chart` : ""}. Charts are read one at a time, 1.5 seconds apart, after the close; headlines for up to 25 shortlisted stocks a run, 1 second apart.
      </p>
      <p>
        Business figures: {h ? `${h.withFigures.toLocaleString("en-US")} of ${h.universe.toLocaleString("en-US")} eligible companies have figures (${h.fromUnder10.toLocaleString("en-US")} from the Under $10 reader); ${h.readThisWeek.toLocaleString("en-US")} read in the last 7 days.` : dash} The any-price reader asks for up to 40 companies a run (8 while the Under $10 group has companies due), board stocks first, and re-reads each every 7 days.
      </p>
      <p className="text-xs text-muted">Every reader stops for good on a refusal (403, 418, 429 or 451) from its host until a person clears it.</p>
    </div>
  );
}
