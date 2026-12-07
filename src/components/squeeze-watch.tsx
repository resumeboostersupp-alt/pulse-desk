import { pctPlace } from "@/lib/ordinal";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSqueezeForStock, loadSqueezeWatchView, type SqueezeLoad, type SqueezeStockLoad, type SqueezeViewRow } from "@/lib/squeeze.functions";
import { squeezeHistory } from "@/lib/squeeze-results";
import { squeezeV2History } from "@/lib/squeeze-v2-results";
import { BADGE_WORDS, PART_KEYS, PART_WORDS, V2_FORWARD_ID, V2_HISTORY_ID, evidenceLines, missingV2, v2Readings, type EvidenceLine, type StageBadge, type V2Facts, type V2Tally } from "@/lib/squeeze-v2";
import type { SqueezeView } from "@/lib/squeeze.functions";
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

// ------------------------------------------------------------------ squeeze-v2 beside v1 (2026-12-07-squeeze-v2-history)

/** The evidence facts of one row, from the stored view (the lines are written here, not stored). */
function v2FactsOf(r: SqueezeViewRow, sources: SqueezeView["sources"] | null): V2Facts | null {
  const v = r.v2;
  if (!v) return null;
  return {
    parts: v.p,
    si: r.si ? { shares: r.si.shares, previous: r.si.previous, daysToCover: r.si.daysToCover, dtcBefore: v.dtcBefore, settlement: r.si.settlement, priorSettlement: v.priorDate } : null,
    chartDay: r.day,
    chartSource: v.chart,
    threshold: v.th,
    thresholdWhy: sources?.threshold ? "(no list stored for a recent session)" : "(the lists have not been read yet)",
    shortVol: v.sv,
    shortVolWhy: sources?.shortVol ? "(fewer than 10 of the last 20 FINRA files hold this stock yet)" : "(the files have not been read yet)",
    pauses: v.pz,
    calls: r.inputs.optionsHot == null ? null : { topFifth: r.inputs.optionsHot },
    catalyst: r.nextCatalyst,
  };
}

const V2_PASSED = squeezeV2History.targets.filter((t) => t.verdict === "passed").map((t) => t.target);

function BadgePill({ badge }: { badge: StageBadge | null | undefined }) {
  if (!badge) return <span className="text-muted" title="A part the badge needs was not read.">{dash}</span>;
  return (
    <Pill tone={badge === "IGNITION" ? "up" : badge === "SETUP" ? "accent" : "muted"} dot={badge !== "NONE"} title={BADGE_WORDS[badge]}>
      {badge === "IGNITION" ? "Ignition" : badge === "SETUP" ? "Setup" : "Neither"}
    </Pill>
  );
}

/** v2's chances: a probability only for the targets whose v2 history test passed; "untested" with the verdict otherwise. */
function V2Chances({ r, compact = false }: { r: SqueezeViewRow; compact?: boolean }) {
  const rs = v2Readings(r.v2?.p ?? null, squeezeV2History);
  const miss = r.v2 ? missingV2(r.v2.p) : ["v2 not built for this row yet"];
  return (
    <ul className={compact ? "space-y-0.5" : "space-y-1"}>
      {rs.map((x) => (
        <li key={x.target} title={x.kind === "forecast" ? `Squeeze-v2 walk-forward fit (passed, ${V2_HISTORY_ID}).` : `${x.verdict === "pending" ? "Not scored yet" : `v2 ${x.verdict} for this target`}: ${UNTESTED}`}>
          <span className="text-muted">{x.words}:</span>{" "}
          {x.kind === "forecast" ? <span className="font-medium">{pct(x.p, 0)} chance</span> : <span className="text-muted">{miss.length && V2_PASSED.includes(x.target) ? `${dash} (not read: ${miss.join(", ")})` : `untested (${x.verdict})`}</span>}
        </li>
      ))}
    </ul>
  );
}

function EvidenceTable({ lines }: { lines: EvidenceLine[] }) {
  return (
    <table className="w-full text-left text-[11px]">
      <tbody>
        {lines.map((l) => (
          <tr key={l.key} className="border-t border-border align-top">
            <td className="py-0.5 pr-2 text-muted">{l.label}</td>
            <td className={`py-0.5 pr-2 ${l.tone === "for" ? "text-up" : l.tone === "missing" ? "text-muted" : ""}`}>{l.value}</td>
            <td className="py-0.5 pr-2 text-muted">{l.source}{l.asOf ? `, ${l.asOf}` : ""}</td>
            <td className="py-0.5 text-muted">{l.inScore ? "in v2 score" : "context, untested"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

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
  if (!r) return <div className="mt-0.5 text-xs text-muted" title="Not scored by the squeeze watch this session (no FINRA row or no chart read).">Short squeeze: not scored</div>;
  // Plain words; fields the site never reads (short interest over float, borrow cost) are left out, not shown as dashes.
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs" title={`${FRAME} ${UNTESTED}`}>
      <span className="text-muted">Short sellers:</span>
      {r.siPctOut != null && <span title={`Shares sold short over SEC shares outstanding (${r.sharesOut?.asOf ?? "date unknown"})`}>{pct(r.siPctOut, 0)} of shares sold short</span>}
      {num(r.si?.daysToCover) && <span title={r.si ? `FINRA, settled ${r.si.settlement}: reported, not estimated. Days of normal trading it would take short sellers to buy back.` : ""}>· {r.si!.daysToCover!.toFixed(1)} days to buy back</span>}
      {num(r.si?.change) && <span className={r.si!.change! > 0 ? "text-up" : "text-down"} title="Change in shares sold short since the previous FINRA report">· {r.si!.change! > 0 ? "more" : "fewer"} short than last report ({signed(r.si?.change)})</span>}
      <StageChips r={r} />
      {r.v2?.badge && r.v2.badge !== "NONE" && <span title={`Squeeze-v2: ${BADGE_WORDS[r.v2.badge]}`} className={`rounded px-1 font-semibold uppercase ${r.v2.badge === "IGNITION" ? "bg-up/15 text-up" : "bg-primary/10 text-primary"}`}>{r.v2.badge === "IGNITION" ? "ignition" : "setup"}</span>}
      {r.v2?.th?.on && <span className="text-muted" title={`On a Reg SHO threshold list (${r.v2.th.source}, ${r.v2.th.newest}): persistent fails to deliver. Context, untested.`}>Reg SHO</span>}
      {r.watch && <Pill tone="accent" title={`Setup score ${r.score?.toFixed(1)} (watch at ${WATCH_MIN} or more). ${UNTESTED}`}>squeeze watch</Pill>}
    </div>
  );
}

// ------------------------------------------------------------------ the section (both tabs)

type SortKey = SqueezeSort | "v2";
const v2Key = (r: SqueezeViewRow) => {
  const x = v2Readings(r.v2?.p ?? null, squeezeV2History).find((y) => y.target === "UP25_10");
  return x?.p ?? -1;
};
const SORTS: Array<[SortKey, string]> = [
  ["v2", "v2 chance of +25% in 10 sessions"],
  ["score", "Setup score (v1)"],
  ["dtc", "Days to cover"],
  ["siChange", "Short interest change"],
  ["siPct", "Short interest / shares out"],
  ["points", "100-point stage weights"],
  ["symbol", "Symbol"],
];

export function SqueezeWatch({ list, onOpen }: { list: ListId; onOpen?: Open }) {
  const { load, loading, problem } = useSqueezeView();
  const [sort, setSort] = useState<SortKey>("score");
  const [badgeOnly, setBadgeOnly] = useState<"all" | StageBadge>("all");
  const [onlyWatch, setOnlyWatch] = useState(true);
  const view = load?.view ?? null;
  const all = useMemo(() => (view ? view.rows.filter((r) => r.lists.includes(list)) : []), [view, list]);
  const rows = useMemo(() => {
    const kept = (onlyWatch ? all.filter((r) => r.watch) : all).filter((r) => badgeOnly === "all" || r.v2?.badge === badgeOnly);
    const sorted = sort === "v2" ? [...kept].sort((a, b) => v2Key(b) - v2Key(a) || (a.s < b.s ? -1 : 1)) : sortSqueeze(kept, sort);
    return sorted.slice(0, 150);
  }, [all, onlyWatch, sort, badgeOnly]);
  const passed = squeezeHistory.pairs.filter((p) => p.arm === "A" && p.verdict === "passed").map((p) => p.target);
  return (
    <Panel label="Short squeeze watch">
      <PanelHeader eyebrow={list === "explosive" ? "Stocks only · short squeezes (short interest is reported for stocks, not coins or futures)" : "Under $10 · short squeezes"} title="Short squeeze watch" aside={view?.day ? <Pill tone="muted">Session {view.day}</Pill> : null}>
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
                <select className="min-h-9 rounded-md border border-border bg-bg px-2 text-xs text-fg" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                  {SORTS.map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="flex min-h-9 items-center gap-1">
                <input type="checkbox" checked={onlyWatch} onChange={(e) => setOnlyWatch(e.target.checked)} /> On the v1 watch only (setup score {WATCH_MIN}+)
              </label>
              <label className="flex items-center gap-1 text-muted">
                v2 stage
                <select className="min-h-9 rounded-md border border-border bg-bg px-2 text-xs text-fg" value={badgeOnly} onChange={(e) => setBadgeOnly(e.target.value as "all" | StageBadge)}>
                  <option value="all">All</option>
                  <option value="IGNITION">Ignition (move under way)</option>
                  <option value="SETUP">Setup (fuel, no move yet)</option>
                  <option value="NONE">Neither</option>
                </select>
              </label>
              <AlertSwitches />
            </div>
            <p className="mt-2 text-xs text-muted">
              {all.filter((r) => r.watch).length} on the watch of {all.length} scored or read on this tab's list · FINRA short interest settled {view.siDate ?? dash} (reported figures, first seen here {dayOf(view.siFirstSeen)}) · built {dayOf(view.builtAt)}
            </p>
            <SqueezeTable rows={rows} list={list} onOpen={onOpen} sources={view.sources} />
            <p className="mt-2 text-xs text-muted">
              History (2026-12-07-squeeze-setup-history, {squeezeHistory.verdict}): the setup score's calibrated chance passed for {passed.length ? passed.map((t) => TARGETS.find((x) => x.id === t)?.words).join(", ") : "no target"}; +10% within 5 sessions did not pass. It predicts bigger moves both ways — the −10% chance rises with the score too. A chance shown with "in 100" is a past rate for the band, description only.
            </p>
            <p className="mt-1 text-xs text-muted">
              Squeeze-v2 ({V2_HISTORY_ID}, {squeezeV2History.verdict}): {squeezeV2History.status === "scored" ? <>v2 adds the size of the short-interest change, the days-to-cover change and same-day ignition (a breakout on 2x volume, a 10% gap, three up closes) and was judged against v1 on the same stock-dates. Passed for {V2_PASSED.length ? V2_PASSED.map((t) => TARGETS.find((x) => x.id === t)?.words).join(", ") : "no target"}; other targets show "untested".{V2_PASSED.includes("DOWN10_5") ? " It also passed for −10% within 5 sessions: v2 finds stocks about to move a lot, in either direction, not which way." : ""} v1 stays beside it until the v2 forward test is judged.</> : "registered, not scored yet."}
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
      <Fold summary="Squeeze-v2: what the history test found" hint={`${squeezeV2History.verdict} · against v1 and the base rate`}>
        <V2Findings />
      </Fold>
      <Fold summary="Squeeze-v2 forward test" hint={load?.v2tally ? load.v2tally.verdict.toLowerCase() : "filling in from 2026-12-08"}>
        <V2ForwardTally tally={load?.v2tally ?? null} />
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

function SqueezeTable({ rows, list, onOpen, sources }: { rows: SqueezeViewRow[]; list: ListId; onOpen?: Open; sources: SqueezeView["sources"] | null }) {
  if (!rows.length) return <p className="mt-3 text-sm text-muted">No stock on this list is on the squeeze watch this session.</p>;
  const th = "py-1 pr-3 font-medium align-bottom";
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[1320px] text-left text-xs">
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
            <th className={th} title="Calibrated chance where the history test passed for the target; else the band's past rate (description).">Chances (v1)</th>
            <th className={th} title={`Squeeze-v2 (${V2_HISTORY_ID}): the stage badge, v2's chance for each target whose v2 history test passed ("untested" otherwise), and every evidence line with its source and date.`}>Squeeze-v2</th>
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
              <td className="min-w-[220px] py-1.5 pr-3">
                <BadgePill badge={r.v2?.badge} />
                <div className="mt-1"><V2Chances r={r} compact /></div>
                {(() => {
                  const f = v2FactsOf(r, sources);
                  return f ? (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-muted">Evidence</summary>
                      <div className="min-w-[520px]"><EvidenceTable lines={evidenceLines(f)} /></div>
                    </details>
                  ) : null;
                })()}
              </td>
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

function V2Findings() {
  const h = squeezeV2History;
  if (h.status !== "scored") return <p className="text-muted">{h.headline}</p>;
  const words = (t: string) => TARGETS.find((x) => x.id === t)?.words ?? t;
  return (
    <div className="space-y-2">
      <p>{h.headline}</p>
      <p className="text-muted">{h.answer}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-3">Target</th>
              <th className="py-1 pr-3">Brier: v2 · v1 · base rate</th>
              <th className="py-1 pr-3">Gain vs v1 (t)</th>
              <th className="py-1 pr-3">Gain vs base (t)</th>
              <th className="py-1 pr-3">BH p</th>
              <th className="py-1 pr-3">Calibration slope</th>
              <th className="py-1 pr-3" title="Mean share of each date's 20 highest-ranked stocks that reached the target (precision), and the share of the date's hits they held (recall).">Top 20 a date: v2 · v1 · all (recall v2 · v1)</th>
              <th className="py-1 pr-3">Verdict</th>
            </tr>
          </thead>
          <tbody>
            {h.targets.map((t) => (
              <tr key={t.target} className="border-t border-border">
                <td className="py-1 pr-3">{words(t.target)}</td>
                <td className="py-1 pr-3 tabular-nums">{t.brier.v2?.toFixed(5)} · {t.brier.v1?.toFixed(5)} · {t.brier.base?.toFixed(5)}</td>
                <td className="py-1 pr-3 tabular-nums">{t.gainV1.mean?.toExponential(1)} ({t.gainV1.t ?? dash})</td>
                <td className="py-1 pr-3 tabular-nums">{t.gainBase.mean?.toExponential(1)} ({t.gainBase.t ?? dash})</td>
                <td className="py-1 pr-3 tabular-nums">{t.bhP ?? dash}</td>
                <td className="py-1 pr-3 tabular-nums">{t.calibration.slope ?? dash}</td>
                <td className="py-1 pr-3 tabular-nums">{pct(t.top20.v2)} · {pct(t.top20.v1)} · {pct(t.top20.base)} ({pct(t.top20.recallV2)} · {pct(t.top20.recallV1)})</td>
                <td className="py-1 pr-3" title={t.why}>{t.verdict}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Calibration of v2's +10% within 5 sessions (ten equal groups by v2's chance; out of sample): {h.targets.find((t) => t.target === "UP10_5")?.calTable.map((c) => `${pct(c.meanP, 0)}→${pct(c.rate, 0)}`).join(" · ")}.{h.targets.find((t) => t.target === "UP10_5")?.verdict === "did not pass" ? " In the upper groups v2's chance ran above what came true, so its calibration slope fell outside the registered range and that target did not pass." : ""}</p>
      <p className="text-xs text-muted">Stage badge, all {h.coverage.stockDates.toLocaleString("en-US")} stock-dates (description): {h.badges.map((b) => `${b.badge.toLowerCase()} ${b.n.toLocaleString("en-US")} — ${TARGETS.map((t, k) => `${t.words} ${inHundred(b.rates[k])}`).join(", ")}`).join("; ")}.</p>
      <p className="text-xs text-muted">Parts in the v2 score: {PART_KEYS.map((k) => PART_WORDS[k]).join("; ")}. Shown as context only (no history here, untested): Reg SHO threshold lists, the short-sale volume trend, volatility pauses, call volume. Missing on purpose: {MISSING_WHY.siFloat} {MISSING_WHY.borrow} {MISSING_WHY.utilization} {MISSING_WHY.ftd}</p>
      <ul className="list-disc pl-5 text-xs text-muted">
        {h.caveats.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </div>
  );
}

function V2ForwardTally({ tally }: { tally: V2Tally | null }) {
  if (!tally) return <p className="text-muted">Nothing graded yet. From the 2026-12-08 session, every stock scored by both versions is written down after the close with v1's and v2's frozen chances, and graded 20 sessions later; v2 passes if its +10%-in-5-sessions chances score better than v1's ({V2_FORWARD_ID}). Judged at 60 counted sessions or on 2027-12-31.</p>;
  return (
    <div className="space-y-1">
      <p>{tally.verdict}: {tally.note}</p>
      <p className="text-muted">{tally.written} sessions written, {tally.graded} graded, {tally.counted} counted.</p>
      <ul className="text-xs text-muted">
        {tally.targets.map((t) => (
          <li key={t.target}>{TARGETS.find((x) => x.id === t.target)?.words}: v2 Brier gain over the session rate {t.gain == null ? dash : t.gain.toExponential(1)} · top 20 by v2 {inHundred(t.top20)} · all scored {inHundred(t.base)}</li>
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
            <div className="space-y-1 border-t border-border pt-2">
              <p className="flex flex-wrap items-center gap-2 text-xs font-medium">Squeeze-v2 <BadgePill badge={r.v2?.badge} /> <span className="font-normal text-muted">{r.v2?.badge ? BADGE_WORDS[r.v2.badge] : "a part the badge needs was not read"}</span></p>
              <V2Chances r={r} />
              {(() => {
                const f = v2FactsOf(r, null);
                return f ? <div className="overflow-x-auto"><EvidenceTable lines={evidenceLines(f)} /></div> : <p className="text-xs text-muted">Squeeze-v2 has not read this stock yet (it is built after each session's close).</p>;
              })()}
            </div>
            <p className="text-xs text-muted">{UNTESTED} Probabilities appear only for targets whose history test passed (2026-12-07-squeeze-setup-history for v1, {V2_HISTORY_ID} for v2); everything else is description.</p>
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
