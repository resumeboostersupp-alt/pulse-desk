import { pctPlace } from "@/lib/ordinal";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSqueezeForStock, loadSqueezeWatchView, type SqueezeLoad, type SqueezeStockLoad, type SqueezeViewRow } from "@/lib/squeeze.functions";
import { squeezeHistory } from "@/lib/squeeze-results";
import {
  BAND_A_WORDS,
  FRAME,
  MISSING_WHY,
  NOT_ADVICE,
  STAGE_WORDS,
  TARGETS,
  UNTESTED,
  WATCH_MIN,
  dash,
  evidenceOf,
  inHundred,
  readingsFor,
  sortSqueeze,
  type LiveFacts,
  type SqueezeSort,
  type WatchTally,
} from "@/lib/squeeze";
import { ALERT_KIND_WORDS, kindOn, type AlertKind } from "@/lib/board";
import { KINDS_EVENT, readKinds, setKind } from "@/components/alerts-poller";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { WatchStar } from "@/components/watch-star";

// The short squeeze watch (owner 2026-12-06): the same section on the Explosive tab and the Under $10 tab (filtered to
// each tab's list), squeeze chips for every row of both tables, and a squeeze panel on the stock page. One kv read per
// page view (squeeze.server.ts builds it after each session from what other readers stored). Register entries
// 2026-12-07-squeeze-setup-history (history) and 2026-12-07-squeeze-watch-forward (forward). No advice, no sizing.

type ListId = "explosive" | "under10";
type Open = (m: { id: string; name: string; kind: "equity" }) => void;

const num = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
const pct = (x: number | null | undefined, d = 1) => (num(x) ? `${(x * 100).toFixed(d)}%` : dash);
const signed = (x: number | null | undefined, d = 0) => (num(x) ? `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%` : dash);
const sharesTxt = (x: number | null | undefined) => (!num(x) ? dash : x >= 1e9 ? `${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(0)}K` : String(Math.round(x)));
const priceTxt = (x: number | null | undefined) => (num(x) ? `$${x >= 1 ? x.toFixed(2) : x.toFixed(4)}` : dash);
const dayOf = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : dash);

// ------------------------------------------------------------------ one shared read per page

let viewMemo: Promise<SqueezeLoad | null> | null = null;
function useSqueezeView(): { load: SqueezeLoad | null; loading: boolean; problem: string | null } {
  const fetchView = useServerFn(loadSqueezeWatchView);
  const [state, setState] = useState<{ load: SqueezeLoad | null; loading: boolean; problem: string | null }>({ load: null, loading: true, problem: null });
  useEffect(() => {
    let live = true;
    viewMemo ??= fetchView()
      .then((r) => r.load)
      .catch(() => null);
    viewMemo.then((load) => live && setState({ load, loading: false, problem: load ? null : "The database did not answer." }));
    return () => {
      live = false;
    };
  }, [fetchView]);
  return state;
}

/** Symbol -> squeeze row, for the chips in the two tabs' tables. */
export function useSqueezeMap(): Map<string, SqueezeViewRow> | null {
  const { load } = useSqueezeView();
  return useMemo(() => (load?.view ? new Map(load.view.rows.map((r) => [r.s, r])) : null), [load]);
}

// ------------------------------------------------------------------ chips

function StageChips({ r }: { r: SqueezeViewRow }) {
  return (
    <span className="inline-flex flex-wrap gap-0.5">
      {r.stages.map((s) => (
        <span key={s.id} title={`${STAGE_WORDS[s.id]}: ${s.why}`} className={`rounded px-1 text-[10px] uppercase tracking-wide ${s.on === true ? "bg-primary/15 font-semibold text-primary" : s.on === false ? "text-muted line-through" : "text-muted"}`}>
          {STAGE_WORDS[s.id].split(" ")[0].slice(0, 5)}
          {s.on == null ? "?" : ""}
        </span>
      ))}
    </span>
  );
}

/** The squeeze chips for one row of the Explosive or Under $10 table. Shows "–" for what was not read. */
export function SqueezeChips({ symbol, map }: { symbol: string; map: Map<string, SqueezeViewRow> | null }) {
  const r = map?.get(symbol.toUpperCase());
  if (!map) return null;
  if (!r) return <div className="mt-0.5 text-[10px] text-muted" title="Not scored by the squeeze watch this session (no FINRA row or no chart read).">squeeze {dash}</div>;
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px]" title={`${FRAME} ${UNTESTED}`}>
      <span className="text-muted" title={MISSING_WHY.siFloat}>SI/float {dash}</span>
      <span title={r.siPctOut != null ? `Shares short over SEC shares outstanding (${r.sharesOut?.asOf ?? "date unknown"})` : "Shares outstanding not read for this stock"}>SI/out {pct(r.siPctOut, 0)}</span>
      <span title={r.si ? `FINRA, settled ${r.si.settlement}: reported, not estimated` : "No FINRA row"}>DTC {num(r.si?.daysToCover) ? r.si!.daysToCover!.toFixed(1) : dash}</span>
      <span className={num(r.si?.change) ? (r.si!.change! > 0 ? "text-up" : "text-down") : "text-muted"}>SI {signed(r.si?.change)}</span>
      <span className="text-muted" title={MISSING_WHY.borrow}>borrow {dash}</span>
      <StageChips r={r} />
      {r.watch && <Pill tone="accent" title={`Setup score ${r.score?.toFixed(1)} (watch at ${WATCH_MIN} or more). ${UNTESTED}`}>squeeze watch</Pill>}
    </div>
  );
}

// ------------------------------------------------------------------ the section (both tabs)

const SORTS: Array<[SqueezeSort, string]> = [
  ["score", "Setup score"],
  ["dtc", "Days to cover"],
  ["siChange", "Short interest change"],
  ["siPct", "Short interest / shares out"],
  ["points", "100-point stage weights"],
  ["symbol", "Symbol"],
];

export function SqueezeWatch({ list, onOpen }: { list: ListId; onOpen?: Open }) {
  const { load, loading, problem } = useSqueezeView();
  const [sort, setSort] = useState<SqueezeSort>("score");
  const [onlyWatch, setOnlyWatch] = useState(true);
  const view = load?.view ?? null;
  const all = useMemo(() => (view ? view.rows.filter((r) => r.lists.includes(list)) : []), [view, list]);
  const rows = useMemo(() => sortSqueeze(onlyWatch ? all.filter((r) => r.watch) : all, sort).slice(0, 150), [all, onlyWatch, sort]);
  const passed = squeezeHistory.pairs.filter((p) => p.arm === "A" && p.verdict === "passed").map((p) => p.target);
  return (
    <Panel label="Short squeeze watch">
      <PanelHeader eyebrow={list === "explosive" ? "Explosive stocks · short squeezes" : "Under $10 · short squeezes"} title="Short squeeze watch" aside={view?.day ? <Pill tone="muted">Session {view.day}</Pill> : null}>
        Setups where short sellers could be forced to buy, read from FINRA short interest, the daily chart and dated catalysts. {FRAME} {NOT_ADVICE}
      </PanelHeader>
      <div className="px-4 py-3 sm:px-5">
        {loading ? (
          <p className="text-sm text-muted">Loading the squeeze watch…</p>
        ) : !view ? (
          <p className="text-sm text-muted">The squeeze watch has not been built yet{problem ? ` (${problem})` : ""}. It is built after each session's close, after the Explosive board.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1 text-muted">
                Sort
                <select className="min-h-9 rounded-md border border-border bg-bg px-2 text-xs text-fg" value={sort} onChange={(e) => setSort(e.target.value as SqueezeSort)}>
                  {SORTS.map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="flex min-h-9 items-center gap-1">
                <input type="checkbox" checked={onlyWatch} onChange={(e) => setOnlyWatch(e.target.checked)} /> On the watch only (setup score {WATCH_MIN}+)
              </label>
              <AlertSwitches />
            </div>
            <p className="mt-2 text-xs text-muted">
              {all.filter((r) => r.watch).length} on the watch of {all.length} scored or read on this tab's list · FINRA short interest settled {view.siDate ?? dash} (reported figures, first seen here {dayOf(view.siFirstSeen)}) · built {dayOf(view.builtAt)}
            </p>
            <SqueezeTable rows={rows} list={list} onOpen={onOpen} />
            <p className="mt-2 text-xs text-muted">
              History (2026-12-07-squeeze-setup-history, {squeezeHistory.verdict}): the setup score's calibrated chance passed for {passed.length ? passed.map((t) => TARGETS.find((x) => x.id === t)?.words).join(", ") : "no target"}; +10% within 5 sessions did not pass. It predicts bigger moves both ways — the −10% chance rises with the score too. A chance shown with "in 100" is a past rate for the band, description only.
            </p>
          </>
        )}
      </div>
      <Fold summary="How the watch is read" hint="the score, the stages, what is missing">
        <Method />
      </Fold>
      <Fold summary="What the history test found" hint={`${squeezeHistory.verdict} · ${squeezeHistory.coverage.stockDates.toLocaleString("en-US")} stock-dates`}>
        <HistoryFindings />
      </Fold>
      <Fold summary="The forward test" hint={load?.tally ? load.tally.verdict.toLowerCase() : "filling in from 2026-12-07"}>
        <ForwardTally tally={load?.tally ?? null} />
      </Fold>
    </Panel>
  );
}

function AlertSwitches() {
  const [kinds, setKinds] = useState<{ on: Set<string>; off: Set<string> }>({ on: new Set(), off: new Set() });
  useEffect(() => {
    const read = () => setKinds(readKinds());
    read();
    window.addEventListener(KINDS_EVENT, read);
    return () => window.removeEventListener(KINDS_EVENT, read);
  }, []);
  const box = (k: AlertKind) => (
    <label key={k} className="flex min-h-9 items-center gap-1" title="Browser notifications for starred stocks only; off by default.">
      <input type="checkbox" checked={kindOn(k, kinds.on, kinds.off)} onChange={(e) => setKind(k, e.target.checked)} /> Alert: {ALERT_KIND_WORDS[k]}
    </label>
  );
  return <span className="flex flex-wrap gap-2">{box("squeeze-watch")}{box("momentum-confirmed")}</span>;
}

function SqueezeTable({ rows, list, onOpen }: { rows: SqueezeViewRow[]; list: ListId; onOpen?: Open }) {
  if (!rows.length) return <p className="mt-3 text-sm text-muted">No stock on this list is on the squeeze watch this session.</p>;
  const th = "py-1 pr-3 font-medium align-bottom";
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[1100px] text-left text-xs">
        <thead className="text-muted">
          <tr>
            <th className={th} colSpan={2}>Stock</th>
            <th className={th}>Price</th>
            <th className={th} title="FINRA consolidated short interest, by settlement date: reported positions, never estimates.">Shares short (reported)</th>
            <th className={th}>Days to cover</th>
            <th className={th} title={MISSING_WHY.siFloat}>SI / float · SI / shares out</th>
            <th className={th} title="FINRA daily short-sale volume over total volume, last 5 files: trading flow, NOT outstanding short positions.">Short-sale volume (5 files)</th>
            <th className={th} title={`${MISSING_WHY.borrow} ${MISSING_WHY.utilization}`}>Borrow · utilization</th>
            {list === "under10" && <th className={th} title="Shares outstanding (SEC) and its change over about a year; share-offering papers (S-1, S-3, 424B) in the last year. Dilution is the #1 risk for cheap stocks.">Shares out · dilution</th>}
            <th className={th}>Stages</th>
            <th className={th} title="Setup score 0–6 (history entry's ARM A); the 100-point stage weights are the builder's table, untested on their own.">Score</th>
            <th className={th} title="Calibrated chance where the history test passed for the target; else the band's past rate (description).">Chances</th>
            <th className={th}>Next catalyst</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.s} className={`border-t border-border align-top ${r.watch ? "bg-primary/5" : ""}`}>
              <td className="py-1.5 pr-1"><WatchStar symbol={r.s} name={r.name ?? r.s} kind="equity" /></td>
              <td className="py-1.5 pr-3">
                <button type="button" className="text-left font-semibold hover:underline" onClick={() => onOpen?.({ id: r.s, name: r.name ?? r.s, kind: "equity" })}>{r.s}</button>
                <div className="max-w-[160px] truncate text-muted">{r.name ?? dash}</div>
              </td>
              <td className="py-1.5 pr-3 tabular-nums">{priceTxt(r.price)}<div className="text-muted">{r.day ?? dash}</div></td>
              <td className="py-1.5 pr-3 tabular-nums">
                {r.si ? sharesTxt(r.si.shares) : dash} <span className={num(r.si?.change) ? (r.si!.change! > 0 ? "text-up" : "text-down") : "text-muted"}>{signed(r.si?.change)}</span>
                <div className="text-muted">{r.si ? `settled ${r.si.settlement}; seen ${dayOf(r.si.firstSeen)}` : "no FINRA row"}</div>
              </td>
              <td className="py-1.5 pr-3 tabular-nums">{num(r.si?.daysToCover) ? r.si!.daysToCover!.toFixed(1) : dash}<div className="text-muted">{num(r.inputs.dtcRank) ? `${pctPlace(r.inputs.dtcRank)} pct` : ""}</div></td>
              <td className="py-1.5 pr-3 tabular-nums"><span className="text-muted">{dash}</span> · {pct(r.siPctOut)}</td>
              <td className="py-1.5 pr-3 tabular-nums">{r.shortVolShare ? pct(r.shortVolShare.share, 0) : dash}<div className="text-muted">{r.shortVolShare ? "flow, not shorts held" : ""}</div></td>
              <td className="py-1.5 pr-3 text-muted" title={`${MISSING_WHY.borrow} ${MISSING_WHY.utilization}`}>{dash} · {dash}<div>paid data only (Ortex/S3)</div></td>
              {list === "under10" && (
                <td className="py-1.5 pr-3 tabular-nums">
                  {sharesTxt(r.sharesOut?.value)} <span className={num(r.dilution?.growth) && r.dilution!.growth! >= 0.2 ? "text-down" : "text-muted"}>{signed(r.dilution?.growth)}</span>
                  <div className={r.dilution?.offerings365 ? "text-down" : "text-muted"}>{r.dilution?.offerings365 == null ? `offerings ${dash}` : r.dilution.offerings365 ? `${r.dilution.offerings365} offering paper(s), 1 yr` : "no offering papers, 1 yr"}</div>
                </td>
              )}
              <td className="py-1.5 pr-3"><StageChips r={r} /></td>
              <td className="py-1.5 pr-3 tabular-nums">
                {num(r.score) ? r.score.toFixed(1) : dash}
                <div className="text-muted" title="This site's 100-point table built on the five squeeze stages; points whose data cannot be read (borrow fee, utilization, float) score 0.">{Math.round(r.points)} / 100 pts</div>
              </td>
              <td className="py-1.5 pr-3"><Chances score={r.score} compact /></td>
              <td className="py-1.5 pr-3">{r.nextCatalyst ? `${r.nextCatalyst.what} ${r.nextCatalyst.date}` : dash}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Chances({ score, compact = false }: { score: number | null; compact?: boolean }) {
  const rs = readingsFor(score, squeezeHistory);
  if (score == null) return <span className="text-muted">{dash}</span>;
  return (
    <ul className={compact ? "space-y-0.5" : "space-y-1"}>
      {rs.map((x) => (
        <li key={x.target} title={x.kind === "forecast" ? `Calibrated chance from the walk-forward fit (passed, 2026-12-07-squeeze-setup-history). Band's past rate: ${inHundred(x.bandRate)}.` : `Did not pass as a forecast (${x.verdict ?? "not tested"}): the band's past rate, description only.`}>
          <span className="text-muted">{x.words}:</span> {x.kind === "forecast" ? <span className="font-medium">{pct(x.p, 0)} chance</span> : <span>came true {inHundred(x.p)}</span>}
        </li>
      ))}
    </ul>
  );
}

function Method() {
  return (
    <div className="space-y-2 text-muted">
      <p>
        <strong className="text-fg">Setup score (0–6):</strong> days to cover rank among the site's stored FINRA rows (0–1) + shares short rising vs the report before + close above its 20-session average + volume 2x its 50-session average on any of the last 5 sessions + an earnings date in the next 10 sessions + short interest as a share of float (rank; never read, scores 0). The watch is a score of {WATCH_MIN} or more. These lines were fixed in the register before any outcome was computed.
      </p>
      <p>
        <strong className="text-fg">Five stages</strong> (accumulation, supply constraint, catalyst, initiation, acceleration) are on/off chips from the same data; a "?" means not read. <strong className="text-fg">100-point stage weights</strong>: the builder's table from the owner's five stages (the owner's own numbers were not in the build brief): accumulation 25 (SI/float 15, SI rising 10), supply 25 (days to cover 10, borrow 10, utilization 5), catalyst 15, initiation 20 (above 20-session average 10, 2x volume 10), acceleration 15 (options calls-heavy 10, up 10% in 5 sessions 5). Data that cannot be read scores 0 and is listed, never filled. Shown as "untested" unless it passes; on history it passed for the same three targets as the setup score, but live it can add options points its history never saw, so no live chance uses it.
      </p>
      <p>
        <strong className="text-fg">Missing on purpose:</strong> {MISSING_WHY.siFloat} {MISSING_WHY.borrow} {MISSING_WHY.utilization} {MISSING_WHY.ftd} {MISSING_WHY.options}
      </p>
      <p>
        <strong className="text-fg">Labels:</strong> short interest is FINRA's reported figure by settlement date (published about a week later; the date this site first saw it is shown). The short-sale volume share is FINRA's daily trading-flow file, not shorts held. {UNTESTED}
      </p>
    </div>
  );
}

function HistoryFindings() {
  const h = squeezeHistory;
  const words = (t: string) => TARGETS.find((x) => x.id === t)?.words ?? t;
  return (
    <div className="space-y-2">
      <p>{h.headline}</p>
      <p className="text-muted">{h.answer}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-3">Arm · target</th>
              <th className="py-1 pr-3">Brier: score · base rate · days to cover</th>
              <th className="py-1 pr-3">Gain vs base (t)</th>
              <th className="py-1 pr-3">Gain vs days to cover (t)</th>
              <th className="py-1 pr-3">BH p</th>
              <th className="py-1 pr-3">Calibration slope</th>
              <th className="py-1 pr-3">Verdict</th>
            </tr>
          </thead>
          <tbody>
            {h.pairs.map((p) => (
              <tr key={`${p.arm}${p.target}`} className="border-t border-border">
                <td className="py-1 pr-3">{p.arm === "A" ? "Setup score" : "100-pt weights"} · {words(p.target)}</td>
                <td className="py-1 pr-3 tabular-nums">{p.brier.arm?.toFixed(5)} · {p.brier.base?.toFixed(5)} · {p.brier.dtc?.toFixed(5)}</td>
                <td className="py-1 pr-3 tabular-nums">{p.gainBase.mean?.toExponential(1)} ({p.gainBase.t ?? dash})</td>
                <td className="py-1 pr-3 tabular-nums">{p.gainDtc.mean?.toExponential(1)} ({p.gainDtc.t ?? dash})</td>
                <td className="py-1 pr-3 tabular-nums">{p.bhP ?? dash}</td>
                <td className="py-1 pr-3 tabular-nums">{p.calibration.slope ?? dash}</td>
                <td className="py-1 pr-3" title={p.why}>{p.verdict}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Bands of the setup score, all {h.coverage.stockDates.toLocaleString("en-US")} stock-dates ({h.coverage.from} to {h.coverage.to}), description only:</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-3">Score band</th>
              <th className="py-1 pr-3">n</th>
              {TARGETS.map((t) => (
                <th key={t.id} className="py-1 pr-3">{t.words}</th>
              ))}
              <th className="py-1 pr-3">SQUEEZE in 10</th>
              <th className="py-1 pr-3">Best / worst close in 10 (median)</th>
              <th className="py-1 pr-3">10-session excess after costs (t)</th>
            </tr>
          </thead>
          <tbody>
            {h.bands.filter((b) => b.arm === "A").map((b) => (
              <tr key={b.band} className="border-t border-border">
                <td className="py-1 pr-3">{BAND_A_WORDS[b.band as keyof typeof BAND_A_WORDS] ?? b.words}</td>
                <td className="py-1 pr-3 tabular-nums">{b.n.toLocaleString("en-US")}</td>
                {b.rates.map((x, k) => (
                  <td key={k} className="py-1 pr-3 tabular-nums">{inHundred(x)}</td>
                ))}
                <td className="py-1 pr-3 tabular-nums">{pct(b.squeeze10)}</td>
                <td className="py-1 pr-3 tabular-nums">{signed(b.mfe.median, 1)} / {signed(b.mae.median, 1)}</td>
                <td className="py-1 pr-3 tabular-nums">{signed(b.excessAfterCost.mean, 2)} ({b.excessAfterCost.t ?? dash})</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="list-disc pl-5 text-xs text-muted">
        {h.caveats.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </div>
  );
}

function ForwardTally({ tally }: { tally: WatchTally | null }) {
  if (!tally) return <p className="text-muted">Nothing graded yet. Each session's watch is written down after the close (from 2026-12-07) and graded 20 sessions later; judged at 300 watch stock-sessions over 60 sessions or on 2027-12-31.</p>;
  return (
    <div className="space-y-1">
      <p>{tally.verdict}: {tally.note}</p>
      <p className="text-muted">{tally.written} sessions written, {tally.graded} graded, {tally.counted} counted.</p>
      <ul className="text-xs text-muted">
        {tally.rates.map((r) => (
          <li key={r.target}>{TARGETS.find((t) => t.id === r.target)?.words}: watch {inHundred(r.watch)} · others {inHundred(r.other)}</li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ the stock page

export function StockSqueezeCard({ symbol }: { symbol: string }) {
  const fetchOne = useServerFn(loadSqueezeForStock);
  const [state, setState] = useState<SqueezeStockLoad | null>(null);
  useEffect(() => {
    let live = true;
    setState(null);
    fetchOne({ data: { symbol } })
      .then((r) => live && setState(r))
      .catch(() => live && setState({ row: null, siDate: null, day: null, unavailable: "The database did not answer." }));
    return () => {
      live = false;
    };
  }, [fetchOne, symbol]);
  const r = state?.row ?? null;
  const today = state?.day ?? new Date().toISOString().slice(0, 10);
  const facts: LiveFacts | null = r ? { symbol: r.s, si: r.si, sharesOut: r.sharesOut, shortVolShare: r.shortVolShare, close: r.price, closeDay: r.day, inputs: r.inputs, nextCatalyst: r.nextCatalyst, dilution: r.dilution, options: null } : null;
  const ev = facts ? evidenceOf(facts, today) : null;
  return (
    <Panel label="Short squeeze setup">
      <PanelHeader eyebrow="Short squeeze setup" title={`${symbol}: squeeze setup`} aside={r?.watch ? <Pill tone="accent">on the squeeze watch</Pill> : null}>
        {FRAME} {NOT_ADVICE}
      </PanelHeader>
      <div className="space-y-3 px-4 py-3 text-sm sm:px-5">
        {!state ? (
          <p className="text-muted">Loading…</p>
        ) : !r ? (
          <p className="text-muted">{state.unavailable ?? `No FINRA short-interest row for ${symbol} in the newest stored report${state.siDate ? ` (settled ${state.siDate})` : ""}.`}</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1">
              {r.stages.map((s) => (
                <Pill key={s.id} tone={s.on === true ? "accent" : "muted"} dot={s.on === true} title={s.why}>
                  {STAGE_WORDS[s.id]}: {s.on == null ? "not read" : s.on ? "on" : "off"}
                </Pill>
              ))}
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
              <div><dt className="text-muted">Shares short (reported)</dt><dd className="tabular-nums">{r.si ? `${sharesTxt(r.si.shares)} (${signed(r.si.change)})` : dash}</dd></div>
              <div><dt className="text-muted">Settled · first seen here</dt><dd>{r.si ? `${r.si.settlement} · ${dayOf(r.si.firstSeen)}` : dash}</dd></div>
              <div><dt className="text-muted">Days to cover</dt><dd className="tabular-nums">{num(r.si?.daysToCover) ? r.si!.daysToCover!.toFixed(1) : dash}</dd></div>
              <div><dt className="text-muted">SI / float</dt><dd title={MISSING_WHY.siFloat}>{dash}</dd></div>
              <div><dt className="text-muted">SI / shares out</dt><dd className="tabular-nums">{pct(r.siPctOut)}</dd></div>
              <div><dt className="text-muted">Short-sale volume (flow)</dt><dd className="tabular-nums">{r.shortVolShare ? `${pct(r.shortVolShare.share, 0)} (${r.shortVolShare.from}–${r.shortVolShare.to})` : dash}</dd></div>
              <div><dt className="text-muted">Borrow fee · utilization</dt><dd title={MISSING_WHY.borrow}>{dash} · {dash} (paid data only)</dd></div>
              <div><dt className="text-muted">Fails to deliver</dt><dd title={MISSING_WHY.ftd}>{dash}</dd></div>
            </dl>
            <div>
              <p className="text-xs font-medium">Setup score {num(r.score) ? `${r.score.toFixed(1)} of 6` : `${dash} (needs a daily chart read today)`} · {Math.round(r.points)} of 100 stage points (builder's table, untested on its own; {Math.round(r.pointsReachable)} of 100 points have data)</p>
              <Chances score={r.score} />
            </div>
            {ev && (
              <div className="grid gap-2 text-xs sm:grid-cols-2">
                <EvList title="Evidence for" items={ev.for} />
                <EvList title="Evidence against" items={ev.against} />
                <EvList title="Missing or stale" items={ev.missing} />
                <EvList title="Would confirm" items={ev.confirm} />
                <EvList title="Would invalidate" items={ev.invalidate} />
                <Pain r={r} />
              </div>
            )}
            <p className="text-xs text-muted">{UNTESTED} Probabilities appear only for targets whose history test passed (2026-12-07-squeeze-setup-history); everything else is description.</p>
          </>
        )}
      </div>
    </Panel>
  );
}

function EvList({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="font-medium">{title}</p>
      {items.length ? (
        <ul className="list-disc pl-4 text-muted">
          {items.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">{dash}</p>
      )}
    </div>
  );
}

function Pain({ r }: { r: SqueezeViewRow }) {
  const ws = [20, 50, 100] as const;
  const close = r.price;
  return (
    <div>
      <p className="font-medium">Short-seller pain scenarios</p>
      <p className="text-muted">If shorts entered at the volume-weighted average price of the last 20, 50 or 100 sessions — scenarios, not their actual positions:</p>
      <ul className="text-muted">
        {ws.map((w, k) => {
          const v = r.vwap[k];
          const pnl = v != null && v > 0 && close != null && close > 0 ? 1 - close / v : null;
          return (
            <li key={w}>
              {w}-session VWAP {priceTxt(v)}: shorts {pnl == null ? dash : pnl >= 0 ? `up ${pct(pnl)}` : `down ${pct(-pnl)}`}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
