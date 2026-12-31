import { testedOn } from "@/lib/sig24/tested-on";
import { readWithin } from "@/components/client-watch";
import { LazyDetails } from "@/components/ui/lazy-details";
import { nyToday } from "@/lib/game-day";
import { pctPlace } from "@/lib/ordinal";
import { Term } from "@/components/plain/term";
import { UntestedChip } from "@/components/ui/untested-chip";
import { WideTable } from "@/components/ui/wide-table";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadSqueezeForStock, loadSqueezeWatchView, type SqueezeLoad, type SqueezeStockLoad, type SqueezeViewRow } from "@/lib/squeeze.functions";
import { squeezeHistory } from "@/lib/squeeze-results";
import { squeezeV2History } from "@/lib/squeeze-v2-results";
import { SQUEEZE_TRADED } from "@/lib/tests3/round3c";
import { REBUILT_TRADED, V2_STEADY, V3_STEADY } from "@/lib/tests3/round3d";
import { MATCHED_TRADED } from "@/lib/tests3/round3e";
import { squeezeRebuiltHistory } from "@/lib/squeeze-rebuilt-results";
import { squeezeV3History } from "@/lib/squeeze-v3-results";
import { BOTH_WAYS, V3_FORWARD_ID, V3_HISTORY_ID, v3Reading, v3UpChance, type V3Tally } from "@/lib/squeeze-v3";
import { mathfixA } from "@/lib/mathfix-a-results";
import { REBUILT_ID, R_PART_WORDS, SAME_CLOSE_ENTRY, callFromV2, placeboLine, stagePlain, volMatchedLine, type SqueezeCall } from "@/lib/squeeze-rebuilt";
import { m8SqueezeVolMatched as VM } from "@/lib/m8-squeeze-vol-matched-results";
import { BADGE_WORDS, PART_KEYS, PART_WORDS, V2_FORWARD_ID, V2_HISTORY_ID, evidenceLines, missingV2, v2Readings, type EvidenceLine, type StageBadge, type V2Facts, type V2Tally } from "@/lib/squeeze-v2";
import type { SqueezeView } from "@/lib/squeeze.functions";
import {
  nextCatalystText,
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
import { NOW_HEADER_TITLE, NowCell } from "@/components/ui/now-cell";
import { Fold } from "@/components/ui/fold";
import { InfoPop } from "@/components/ui/info-pop";
import { WatchStar } from "@/components/watch-star";
import { fmtPct } from "@/components/ui/format";

// The short squeeze watch (owner 2026-12-06): the same section on the Explosive tab and the Under $10 tab (filtered to
// each tab's list), squeeze chips for every row of both tables, and a squeeze panel on the stock page. One kv read per
// page view (squeeze.server.ts builds it after each session from what other readers stored). Register entries
// 2026-12-07-squeeze-setup-history (history) and 2026-12-07-squeeze-watch-forward (forward). No advice, no sizing.

type ListId = "explosive" | "under10";
type Open = (m: { id: string; name: string; kind: "equity" }) => void;

const num = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
const pct = (x: number | null | undefined, d = 1) => (num(x) ? `${(x * 100).toFixed(d)}%` : dash);
const signed = (x: number | null | undefined, d = 0) => (num(x) ? fmtPct(x, d) : dash);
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
      {rs.map((x) => {
        // Owner 2026-12-14: the +25% line shows squeeze-v3's chance in place of v2's (v3's +25% part passed against v2).
        if (x.target === "UP25_10") {
          const u = v3Up25(r);
          return (
            <li key={x.target} title={V3_UP_WORDS}>
              <span className="text-muted">{x.words} (v3):</span>{" "}
              {u.kind === "forecast" ? <span className="font-medium">{pct(u.p, 0)} chance</span> : <span className="text-muted">{u.kind === "not read" ? `${dash} (a part was not read)` : "untested"}</span>}
            </li>
          );
        }
        return (
          <li key={x.target} title={x.kind === "forecast" ? `Squeeze-v2 walk-forward fit (passed, ${V2_HISTORY_ID}).` : `${x.verdict === "pending" ? "Not scored yet" : `v2 ${x.verdict} for this target`}: ${UNTESTED}`}>
            <span className="text-muted">{x.words}:</span>{" "}
            {x.kind === "forecast" ? <span className="font-medium">{pct(x.p, 0)} chance</span> : <span className="text-muted">{miss.length && V2_PASSED.includes(x.target) ? `${dash} (not read: ${miss.join(", ")})` : `untested (${x.verdict})`}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function EvidenceTable({ lines }: { lines: EvidenceLine[] }) {
  return (
    <table className="w-full text-left text-[11px]">
      <tbody>
        {lines.map((l) => (
          <tr key={l.key} className="border-t border-border align-top">
            <th scope="row" className="text-left font-normal py-0.5 pr-2 text-muted" style={{ verticalAlign: "top" }}>{l.label}</th>
            <td className={`py-0.5 pr-2 ${l.tone === "for" ? "text-up" : l.tone === "missing" ? "text-muted" : ""}`}>{l.value}</td>
            <td className="py-0.5 pr-2 text-muted">{l.source}{l.asOf ? `, ${l.asOf}` : ""}</td>
            <td className="py-0.5 text-muted">{l.inScore ? "in v2 score" : "context, untested"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A small gain written out in full ("0.00048", "-0.0018"), never in exponent notation (data-audit C6). */
export function small(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return dash;
  if (x === 0) return "0";
  const digits = Math.min(10, Math.max(2, 1 - Math.floor(Math.log10(Math.abs(x)))));
  return x.toFixed(digits);
}

// ------------------------------------------------------------------ squeeze-v3: which way (2026-12-08-squeeze-v3-direction-history)

const V3 = squeezeV3History;
/** True only when v3's DIRECTION part passed its history test; until then every score here "finds big moves both ways". */
const V3_PASS = V3.status === "scored" && V3.direction.pass === true;

/** v3's line for one row: a lean only if DIRECTION passed; otherwise the plain "both ways" words and what was not read. */
function V3Line({ r }: { r: SqueezeViewRow }) {
  const x = v3Reading(r.v3?.p ?? null, V3);
  const miss = r.v3?.missing?.length ? ` Not read: ${r.v3.missing.join(", ")}.` : r.v3 === undefined ? " (this view was built before v3)" : "";
  return (
    <p className={x.kind === "forecast" ? "" : "text-muted"} title={`Squeeze-v3 (${V3_HISTORY_ID}, ${V3.verdict}). ${V3.headline}`}>
      {x.words}
      {x.kind !== "forecast" ? miss : ""}
    </p>
  );
}

function V3Findings() {
  const h = V3;
  if (h.status !== "scored") return <p className="text-muted">Registered before any fit ({V3_HISTORY_ID}): among stocks that moved 25% within 10 sessions, does v3 tell the up moves from the down moves better than v2 and the base rate? The history run has not finished; until it passes, the squeeze scores here {BOTH_WAYS}.</p>;
  const d = h.direction;
  const n2 = (x: number | null) => (x == null ? dash : x.toFixed(3));
  return (
    <div className="space-y-1 text-xs">
      <p className="text-sm">{h.headline}</p>
      <p className="text-muted">{h.answer}</p>
      <p>Up vs down among {h.coverage.bigPredicted.toLocaleString("en-US")} big movers predicted out of sample ({h.coverage.predictedFrom} to {h.coverage.predictedTo}): AUC v3 {n2(d.auc.v3)} (95% {n2(d.auc.lo)}–{n2(d.auc.hi)}) · v2 refit for direction {n2(d.auc.v2dir)} · v2's up chance {n2(d.auc.v2up)} · 0.5 is a coin flip.</p>
      <p>Brier v3 {n2(d.brier.v3)} · base rate {n2(d.brier.base)} · v2 {n2(d.brier.v2dir)}; gain over base {small(d.gainBase.mean)} (t {d.gainBase.t ?? dash}), over v2 {small(d.gainV2.mean)} (t {d.gainV2.t ?? dash}). Halves: {d.early.from}–{d.early.to} AUC {n2(d.early.auc)}; {d.late.from}–{d.late.to} AUC {n2(d.late.auc)}.</p>
      <p className="text-muted">Direction: {d.why}. Up chance: {h.upChance.why}. Placebo (labels shuffled within each date): AUC {n2(h.placebo.auc)}{h.placebo.passes ? " — the placebo reached the line, so the test is void" : ", short of the line"}.</p>
      {h.likelyGroup ? <p className="text-muted">The rebuilt score's "likely" group split by v3's lean (description): leans up {h.likelyGroup.leanUp.n} — {inHundred(h.likelyGroup.leanUp.up)} rose 25%, {inHundred(h.likelyGroup.leanUp.down)} fell 25%; leans down {h.likelyGroup.leanDown.n} — {inHundred(h.likelyGroup.leanDown.up)} rose, {inHundred(h.likelyGroup.leanDown.down)} fell.</p> : null}
      <ul className="list-disc pl-5 text-muted">
        {h.caveats.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </div>
  );
}

function V3ForwardTally({ tally }: { tally: V3Tally | null }) {
  if (!tally) return <p className="text-muted">Nothing graded yet. From the 2026-12-09 session, every stock with all sixteen v3 parts read is written down after the close with v3's frozen chance that a 25% move would be up, and graded 10 sessions later on the stocks that did move 25% ({V3_FORWARD_ID}). It passes at 300 big movers over 60 sessions if it beats the history base rate (t at least 2) and tells up from down in both halves. Judged then or on 2027-12-31.</p>;
  return (
    <div className="space-y-1">
      <p>{tally.verdict}: {tally.note}</p>
      <p className="text-muted">{tally.written} sessions written, {tally.graded} graded, {tally.counted} with a big mover; {tally.big} big movers, {inHundred(tally.upShare)} of them up · AUC {tally.auc == null ? dash : tally.auc.toFixed(3)} · Brier gain over the base {small(tally.gainBase.mean)} (t {tally.gainBase.t ?? dash}).</p>
    </div>
  );
}

// ------------------------------------------------------------------ one shared read per page

let viewMemo: Promise<SqueezeLoad | null> | null = null;
function useSqueezeView(): { load: SqueezeLoad | null; loading: boolean; problem: string | null } {
  const fetchView = useServerFn(loadSqueezeWatchView);
  const [state, setState] = useState<{ load: SqueezeLoad | null; loading: boolean; problem: string | null }>({ load: null, loading: true, problem: null });
  useEffect(() => {
    let live = true;
    // clientwatch: the memo is shared by every table, so a read that never answered left all of them waiting for good.
    // It now ends at the section deadline, and a failed read is forgotten so the next view asks again.
    viewMemo ??= readWithin(fetchView(), "The squeeze watch")
      .then((r) => r.load)
      .catch(() => {
        viewMemo = null;
        return null;
      });
    viewMemo.then((load) => live && setState({ load, loading: false, problem: load ? null : "The database did not answer." }));
    return () => {
      live = false;
    };
  }, [fetchView]);
  return state;
}

/** Symbol -> squeeze row with whether the read is still on its way (a failed read is not "loading"). */
export function useSqueezeRead(): { map: Map<string, SqueezeViewRow> | null; loading: boolean } {
  const { load, loading } = useSqueezeView();
  const map = useMemo(() => (load?.view ? new Map(load.view.rows.map((r) => [r.s, r])) : null), [load]);
  return { map, loading };
}

/** Symbol -> squeeze row, for the chips in the two tabs' tables. */
export function useSqueezeMap(): Map<string, SqueezeViewRow> | null {
  const { load } = useSqueezeView();
  return useMemo(() => (load?.view ? new Map(load.view.rows.map((r) => [r.s, r])) : null), [load]);
}

// ------------------------------------------------------------------ chips

const RB = squeezeRebuiltHistory;
const callOf = (r: SqueezeViewRow): SqueezeCall => callFromV2(r.v2?.p ?? null, r.v2?.sv ?? null, RB, VM);
const v2Up25 = (r: SqueezeViewRow) => v2Readings(r.v2?.p ?? null, squeezeV2History).find((x) => x.target === "UP25_10") ?? null;
/** Squeeze v3's +25% chance (owner 2026-12-14: shown in place of v2's), from v3's saved fit of the arm that passed. */
const v3Up25 = (r: SqueezeViewRow) => v3UpChance(r.v2?.p ?? null, r.v3?.p ?? null, V3);
const V3_UP_WORDS = `Squeeze-v3's chance of +25% within 10 sessions (${V3_HISTORY_ID}, the +25% part passed on 2022-2026 history: Brier gain over v2 t ${V3.upChance.gainV2.t ?? "–"}, over the base t ${V3.upChance.gainBase.t ?? "–"}; live record filling in). ${V3_STEADY} ${testedOn("squeeze").short} Counted from the close of the flag day; a reader could act a session later at the earliest. Size of a rise only: it says nothing about a fall.`;

/** The five stages in plain words ("stage 3 of 5: short sellers piling in, …"); the stage names and reasons are in the ⓘ. */
function StagePlain({ r }: { r: SqueezeViewRow }) {
  return <span className="text-muted">{stagePlain(r.stages)}</span>;
}

/** "likely" in the page's normal colour unless the rebuilt score passed its test (2026-12-07-squeeze-rebuilt-history); even
 *  then it is the accent colour, not green: the score finds big moves both ways, not which way. */
function CallText({ c }: { c: SqueezeCall }) {
  const tone = c.tested && c.word === "likely" ? "text-primary" : "";
  return (
    <span title={c.trust}>
      <span className={`font-medium ${tone}`}>{c.word}</span>
      {c.chance != null && c.base != null ? <span className="text-muted"> ({inHundred(c.chance)} for +25% in 10 sessions; typical {inHundred(c.base)})</span> : null}
      <span className="text-muted"> · {c.word === "not enough data" ? "a part was not read" : c.tested ? "passed on all stocks, not on picked ones" : c.volFailed ? "passed against all stocks, not against same-volatility stocks: description only" : RB.status === "scored" ? "failed its test, description only" : "not tested yet, description only"}</span>
      {!V3_PASS && c.word === "likely" ? <span className="text-muted" title={`Until squeeze-v3 passes its direction test (${V3_HISTORY_ID}), no score here says which way.`}> · {BOTH_WAYS}</span> : null}
    </span>
  );
}

/** The short answer and every input behind it, for the ⓘ (row) and the stock page. */
function CallDetail({ r, c }: { r: SqueezeViewRow; c: SqueezeCall }) {
  const v2 = v2Up25(r);
  const v3 = v3Up25(r);
  const sv = r.v2?.sv ?? null;
  const p = c.parts;
  return (
    <div className="space-y-1">
      <div className="font-semibold">Short squeeze: <CallText c={c} /></div>
      <p className="text-muted">{c.trust}</p>
      {c.chance != null && (
        <p>
          Rebuilt score's chance of +25% within 10 sessions after costs: {inHundred(c.chance)} (a typical stock: {inHundred(c.base)}; "likely" means at least twice that){c.tested ? "." : " — description only."} Counted from the close of the day it was flagged, which also sets the score; you could act a session later at the earliest.
        </p>
      )}
      <p data-tested-on="squeeze">{testedOn("squeeze").short}</p>
      <p title={V3_UP_WORDS}>
        Squeeze-v3's chance of +25% within 10 trading days: {v3.kind === "forecast" ? <b>{pct(v3.p, 0)}</b> : v3.kind === "not read" ? "a part was not read" : "not shown (its +25% part has not passed)"}
        {v3.base != null ? ` (a typical stock in the history: ${pct(v3.base, 1)})` : ""}. Shown in place of v2's since 2026-12-14.
        {v2 && v2.kind === "forecast" ? <span className="text-muted"> Squeeze-v2's figure for the same target: {pct(v2.p, 0)}.</span> : null}
      </p>
      <div><span className="font-medium">Squeeze-v3 ({V3_HISTORY_ID}, {V3.verdict}):</span> <V3Line r={r} /></div>
      <div className="font-medium">The inputs</div>
      <ul className="space-y-0.5">
        <li>Days to cover: {num(r.si?.daysToCover) ? `${r.si!.daysToCover!.toFixed(1)} days of normal trading to buy back` : dash}{num(r.inputs.dtcRank) ? ` (${pctPlace(r.inputs.dtcRank)} percentile)` : ""} <span className="text-muted">FINRA{r.si ? `, settled ${r.si.settlement}` : ""}</span></li>
        <li>Short-sale share of daily volume: {sv ? `${(sv.r5 * 100).toFixed(0)}% last 5 sessions vs ${(sv.r20 * 100).toFixed(0)}% last 20 (${sv.r5 > sv.r20 ? "rising" : "falling"}; trading flow, not shorts held)` : `${dash} (fewer than 10 of the last 20 files hold this stock)`} <span className="text-muted">FINRA daily files{sv ? `, ${sv.from} to ${sv.to}` : ""}</span></li>
        <li>{R_PART_WORDS.brk20}: {p ? (p.brk20 ? "yes" : "no") : r.v2?.p.brk20 == null ? dash : r.v2.p.brk20 ? "yes" : "no"} <span className="text-muted">{r.v2?.chart ?? "daily chart"}, {r.day ?? dash}</span></li>
        <li>{R_PART_WORDS.rvol2in5}: {r.v2?.p.rvol2in5 == null ? dash : r.v2.p.rvol2in5 ? "yes" : "no"} <span className="text-muted">{r.v2?.chart ?? "daily chart"}, {r.day ?? dash}</span></li>
        <li>Shares sold short as a share of all shares: {r.siPctOut != null ? pct(r.siPctOut, 1) : dash} <span className="text-muted">FINRA over SEC shares outstanding{r.sharesOut?.asOf ? ` (${r.sharesOut.asOf})` : ""}; context, not in the score (no history of share counts here)</span></li>
        <li>Shares short vs the report before: {num(r.si?.change) ? signed(r.si!.change, 0) : dash} <span className="text-muted">FINRA</span></li>
        {r.v2?.th ? <li>Reg SHO threshold list: {r.v2.th.on ? "on the list (persistent fails to deliver)" : "not on it"} <span className="text-muted">{r.v2.th.source ?? "exchange lists"}, {r.v2.th.newest ?? dash}; context</span></li> : null}
      </ul>
      <div className="font-medium">Stages ({stagePlain(r.stages)})</div>
      <ul className="space-y-0.5 text-muted">
        {r.stages.map((s) => (
          <li key={s.id}>
            {STAGE_WORDS[s.id]} ({STAGE_WORDS[s.id].split(" ")[0].slice(0, 5).toUpperCase()}): {s.on == null ? "not read" : s.on ? "on" : "off"} — {s.why}
          </li>
        ))}
      </ul>
      {missing(c)}
      <p className="text-muted">{FRAME} {NOT_ADVICE}</p>
    </div>
  );
}

const missing = (c: SqueezeCall) => (c.missing.length ? <p className="text-muted">Not read: {c.missing.join("; ")}.</p> : null);

/** The squeeze answer for one row of the Explosive or Under $10 table: the call first, the stages in plain words, details in the ⓘ. */
export function SqueezeChips({ symbol, map }: { symbol: string; map: Map<string, SqueezeViewRow> | null }) {
  const r = map?.get(symbol.toUpperCase());
  if (!map) return null;
  if (!r) return <div className="mt-0.5 text-xs text-muted" title="Not scored by the squeeze watch this session (no FINRA row or no chart read).">Short squeeze: not scored</div>;
  const c = callOf(r);
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
      <span className="inline-flex items-center gap-1 text-muted">
        Short squeeze:{" "}
        <InfoPop label={`The short squeeze reading for ${r.s}`}>
          <CallDetail r={r} c={c} />
        </InfoPop>
      </span>
      <CallText c={c} />
      <StagePlain r={r} />
    </div>
  );
}

// ------------------------------------------------------------------ the section (both tabs)

type SortKey = SqueezeSort | "v2";
const v2Key = (r: SqueezeViewRow) => v3Up25(r).p ?? -1;
const SORTS: Array<[SortKey, string]> = [
  ["v2", "v3 chance of +25% in 10 sessions"],
  ["score", "Setup score (v1)"],
  ["dtc", "Days to cover"],
  ["siChange", "Short interest change"],
  ["siPct", "Short interest / shares out"],
  ["points", "100-point stage weights"],
  ["symbol", "Symbol"],
];

/** The section's one plain answer: how the rows split, and how far to trust it. */
function CallSummary({ rows }: { rows: SqueezeViewRow[] }) {
  const cs = rows.map(callOf);
  const n = (w: SqueezeCall["word"]) => cs.filter((c) => c.word === w).length;
  const tested = RB.status === "scored" && RB.verdict === "passed";
  return (
    <p className="mt-2 text-sm">
      <span className="font-medium">Short squeeze: {n("likely")} likely, {n("unlikely")} unlikely, {n("not enough data")} not enough data.</span>{" "}
      <span className="text-muted">
        {RB.status !== "scored"
          ? "The rebuilt score has not been scored on history yet, so every answer is description only."
          : tested && VM && VM.jumpVerdict !== "PASS ON HISTORY"
            ? // sig1: the registered display rule (2026-12-14-m8-squeeze-rebuilt-vol-matched) leads, as squeezeCall's rows do.
              `How far to trust it: not as a tested call. The rebuilt score passed against all stocks (${REBUILT_ID}), but not against stocks that swing as much. ${volMatchedLine(VM)} ${MATCHED_TRADED} ${REBUILT_TRADED} So every "likely" here is a description.`
            : tested
            ? `How far to trust it: the rebuilt score passed its history test (${REBUILT_ID}): ${RB.answer} ${placeboLine(RB, mathfixA.squeezePlacebo)} ${REBUILT_TRADED} ${volMatchedLine(VM)} ${MATCHED_TRADED}`
            : `How far to trust it: not as a forecast. The rebuilt score failed its history test (${REBUILT_ID}, ${RB.verdict}): ${RB.answer} Every "likely" here is a description.`}
      </span>
    </p>
  );
}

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
          <p className="min-h-[100dvh] text-sm text-muted" data-loading="">Loading the squeeze watch…</p>
        ) : !view ? (
          <p className="text-sm text-muted">The squeeze watch has not been built yet{problem ? ` (${problem})` : ""}. It is built after each trading day's close, after the Explosive board.</p>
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
            <CallSummary rows={all} />
            <p className="mt-1 text-xs text-muted" data-tested-on="squeeze">{testedOn("squeeze").short}</p>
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
            <p className="mt-1 text-xs text-muted">
              Squeeze-v3 ({V3_HISTORY_ID}, {V3.verdict}): {V3_PASS ? `passed its direction test, so each row shows which way a 25% move has leaned in the past. ${V3.answer}` : `asks which way a 25% move goes. Until it passes, v1, v2 and the rebuilt score each ${BOTH_WAYS}; v1, v2 and v3 stay side by side while v3's tests run.`}
            </p>
          </>
        )}
      </div>
      <Fold summary="How the watch is read" hint="the score, the stages, what is missing" lazy>
        <p className="mb-2 text-sm">{testedOn("squeeze", view?.rows.length ?? null).full}</p>
        <Method />
      </Fold>
      <Fold summary="What the history test found" hint={`${squeezeHistory.verdict} · ${squeezeHistory.coverage.stockDates.toLocaleString("en-US")} stock-dates`} lazy>
        <HistoryFindings />
      </Fold>
      <Fold summary="The forward test" hint={load?.tally ? load.tally.verdict.toLowerCase() : "filling in from 2026-12-07"} lazy>
        <ForwardTally tally={load?.tally ?? null} />
      </Fold>
      <Fold summary="Squeeze-v2: what the history test found" hint={`${squeezeV2History.verdict} · against v1 and the base rate`} lazy>
        <V2Findings />
      </Fold>
      <Fold summary="Squeeze-v2 forward test" hint={load?.v2tally ? load.v2tally.verdict.toLowerCase() : "filling in from 2026-12-08"} lazy>
        <V2ForwardTally tally={load?.v2tally ?? null} />
      </Fold>
      <Fold summary="Squeeze-v3: which way the move goes" hint={`${V3.verdict} · up vs down among 25% movers`} lazy>
        <V3Findings />
      </Fold>
      <Fold summary="Squeeze-v3 forward test" hint={load?.v3tally ? load.v3tally.verdict.toLowerCase() : "filling in from 2026-12-09"} lazy>
        <V3ForwardTally tally={load?.v3tally ?? null} />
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
  if (!rows.length) return <p className="mt-3 text-sm text-muted">No stock on this list is on the squeeze watch this trading day.</p>;
  const th = "py-1 pr-3 font-medium align-bottom";
  // tabs36: figures right-aligned; the stock's name stays in view while the 1,240 px row scrolls sideways on a phone.
  const thR = `${th} text-right`;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[1240px] text-left text-xs" data-squeeze-table="">
        <thead className="text-muted">
          <tr>
            <th className={`${th} sticky left-0 z-10 bg-surface`} colSpan={2}>Stock</th>
            <th className={thR} title={`The stored close and its day; under it, now: ${NOW_HEADER_TITLE}`}>Price</th>
            <th className={th} title={`The rebuilt score's answer (${REBUILT_ID}); the ⓘ on each row has every input.`}>Short squeeze</th>
            <th className={thR} title="FINRA consolidated short interest, by settlement date: reported positions, never estimates.">Shares short (reported)</th>
            <th className={thR}>Days to cover</th>
            {/* tabs44: one column for the two short shares. Apart they were 55 and 33 dashes of 63 rows (exploder/squeeze 10.7%
                empty cells, live check 51689189383); together a cell is a dash only when neither is read. */}
            <th className={thR} title="Shares sold short (FINRA) over shares outstanding (SEC); short interest over float is not read (no free float figure). Under it, FINRA daily short-sale volume over total volume, last 5 files: trading flow, NOT outstanding short positions.">Short % of shares<span className="block">· short-sale volume (5 files)</span></th>
            {list === "under10" && <th className={thR} title="Shares outstanding (SEC) and its change over about a year; share-offering papers (S-1, S-3, 424B) in the last year. Dilution is the #1 risk for cheap stocks.">Shares out · dilution</th>}
            <th className={th}>Stages (of 5)</th>
            <th className={thR} title="Setup score 0–6 (history entry's ARM A); the 100-point stage weights are the builder's table, untested on their own.">Score</th>
            <th className={th} title="Calibrated chance where the history test passed for the target; else the band's past rate (description).">Chances (v1)</th>
            <th className={th} title={`Squeeze-v2 (${V2_HISTORY_ID}): the stage badge, v2's chance for each target whose v2 history test passed ("untested" otherwise), and every evidence line with its source and date. Squeeze-v3 (${V3_HISTORY_ID}) below it: which way, shown as a lean only if its direction test passed.`}>Squeeze-v2 · v3</th>
            <th className={th}>Next catalyst</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.s} className={`border-t border-border align-top ${r.watch ? "bg-primary/5" : ""}`}>
              <td className="py-1.5 pr-1"><WatchStar symbol={r.s} name={r.name ?? r.s} kind="equity" /></td>
              <td className="sticky left-0 z-10 bg-surface py-1.5 pr-3">
                <button type="button" className="cell-tap text-left font-semibold hover:underline" onClick={() => onOpen?.({ id: r.s, name: r.name ?? r.s, kind: "equity" })}>{r.s}</button>
                <div className="max-w-[160px] truncate text-muted">{r.name ?? dash}</div>
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{priceTxt(r.price)}<div className="text-muted">{r.day ?? dash}</div><NowCell id={r.s} inline className="block whitespace-nowrap" /></td>
              <td className="min-w-[150px] py-1.5 pr-3">
                <span className="inline-flex items-center gap-1">
                  <CallText c={callOf(r)} />
                  <InfoPop label={`The short squeeze reading for ${r.s}`}>
                    <CallDetail r={r} c={callOf(r)} />
                  </InfoPop>
                </span>
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums">
                {r.si ? sharesTxt(r.si.shares) : dash} <span className="text-fg" data-si-change title="Shown in a neutral colour (owner 2026-12-14): more shares short is neither good nor bad news by itself.">{signed(r.si?.change)}</span>
                <div className="text-muted">{r.si ? `settled ${r.si.settlement}; seen ${dayOf(r.si.firstSeen)}` : "no FINRA row"}</div>
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{num(r.si?.daysToCover) ? r.si!.daysToCover!.toFixed(1) : dash}<div className="text-muted">{num(r.inputs.dtcRank) ? `${pctPlace(r.inputs.dtcRank)} pct` : ""}</div></td>
              <td className="py-1.5 pr-3 text-right tabular-nums" data-short-shares="">
                {num(r.siPctOut) || r.shortVolShare ? (
                  <>
                    {num(r.siPctOut) ? pct(r.siPctOut) : <span className="text-muted">no share count</span>}
                    {r.shortVolShare ? <div>{pct(r.shortVolShare.share, 0)} <span className="text-muted">flow, not shorts held</span></div> : null}
                  </>
                ) : dash}
              </td>
              {list === "under10" && (
                <td className="py-1.5 pr-3 text-right tabular-nums">
                  {sharesTxt(r.sharesOut?.value)} <span className={num(r.dilution?.growth) && r.dilution!.growth! >= 0.2 ? "text-down" : "text-muted"}>{signed(r.dilution?.growth)}</span>
                  <div className={r.dilution?.offerings365 ? "text-down" : "text-muted"}>{r.dilution?.offerings365 == null ? `offerings ${dash}` : r.dilution.offerings365 ? `${r.dilution.offerings365} offering paper(s), 1 yr` : "no offering papers, 1 yr"}</div>
                </td>
              )}
              <td className="max-w-[200px] py-1.5 pr-3"><StagePlain r={r} /></td>
              <td className="py-1.5 pr-3 text-right tabular-nums">
                {num(r.score) ? r.score.toFixed(1) : dash}
                <div className="text-muted" title="This site's 100-point table built on the five squeeze stages; points whose data cannot be read (borrow fee, utilization, float) score 0.">{Math.round(r.points)} / 100 pts</div>
              </td>
              <td className="py-1.5 pr-3"><Chances score={r.score} compact /></td>
              <td className="min-w-[220px] py-1.5 pr-3">
                <BadgePill badge={r.v2?.badge} />
                <div className="mt-1"><V2Chances r={r} compact /></div>
                <div className="mt-1"><V3Line r={r} /></div>
                {(() => {
                  const f = v2FactsOf(r, sources);
                  return f ? (
                    <LazyDetails className="mt-1" summary={<summary className="cursor-pointer text-muted">Evidence</summary>}>
                      <div className="min-w-[520px]"><EvidenceTable lines={evidenceLines(f)} /></div>
                    </LazyDetails>
                  ) : null;
                })()}
              </td>
              <td className="py-1.5 pr-3" title={r.nextCatalyst ? undefined : r.inputs.catalyst == null ? "The catalyst store has not read this stock: no earnings, dividend, split or lock-up date is known either way." : "The catalyst store read this stock and holds no earnings, ex-dividend, split or lock-up date in its next 45 days."}><span className={r.nextCatalyst ? undefined : "text-muted"}>{nextCatalystText(r.nextCatalyst, r.inputs.catalyst)}</span></td>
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
        <strong className="text-fg">The short answer (likely / unlikely / not enough data):</strong> the rebuilt score ({REBUILT_ID}) reads four things: days to cover, whether short sales are a growing share of daily volume (FINRA's daily files, last 5 sessions against 20), a close above the 20-session high on 2x volume, and a 2x volume day in the last 5 sessions. "Likely" means its chance of +25% within 10 sessions after costs is at least twice a typical stock's. {RB.status === "scored" ? `${RB.headline} ${RB.why} ${placeboLine(RB, mathfixA.squeezePlacebo)} ${volMatchedLine(VM)} ${SAME_CLOSE_ENTRY}` : "Not scored yet."} "Not enough data" means days to cover or the chart was not read for the stock.
      </p>
      <p>
        <strong className="text-fg">Missing on purpose:</strong> {MISSING_WHY.siFloat} {MISSING_WHY.borrow} {MISSING_WHY.utilization} {MISSING_WHY.ftd} {MISSING_WHY.options}
      </p>
      <p>
        <strong className="text-fg">Labels:</strong> short interest is FINRA's reported figure by settlement date (published about a week later; the date this site first saw it is shown). The short-sale volume share is FINRA's daily trading-flow file, not shorts held. <UntestedChip />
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
      <WideTable className="overflow-x-auto">
        <table className="first-frozen w-full min-w-[720px] text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-3">Arm · target</th>
              <th className="py-1 pr-3 text-right" title="Brier score: 0 is perfect, lower is better"><Term id="miss-score">Miss score</Term>: score · base rate · days to cover</th>
              <th className="py-1 pr-3 text-right">Gain vs base (t)</th>
              <th className="py-1 pr-3 text-right">Gain vs days to cover (t)</th>
              <th className="py-1 pr-3 text-right">BH p</th>
              <th className="py-1 pr-3 text-right">Calibration slope</th>
              <th className="py-1 pr-3">Verdict</th>
            </tr>
          </thead>
          <tbody>
            {h.pairs.map((p) => (
              <tr key={`${p.arm}${p.target}`} className="border-t border-border">
                <td className="py-1 pr-3">{p.arm === "A" ? "Setup score" : "100-pt weights"} · {words(p.target)}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{p.brier.arm?.toFixed(5)} · {p.brier.base?.toFixed(5)} · {p.brier.dtc?.toFixed(5)}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{small(p.gainBase.mean)} ({p.gainBase.t ?? dash})</td>
                <td className="py-1 pr-3 tabular-nums text-right">{small(p.gainDtc.mean)} ({p.gainDtc.t ?? dash})</td>
                <td className="py-1 pr-3 tabular-nums text-right">{p.bhP ?? dash}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{p.calibration.slope ?? dash}</td>
                <td className="py-1 pr-3" title={p.why}>{p.verdict}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </WideTable>
      <p className="text-xs text-muted">Bands of the setup score, all {h.coverage.stockDates.toLocaleString("en-US")} stock-dates ({h.coverage.from} to {h.coverage.to}), description only:</p>
      <WideTable className="overflow-x-auto">
        <table className="first-frozen w-full min-w-[720px] text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-3">Score band</th>
              <th className="py-1 pr-3 text-right">n</th>
              {TARGETS.map((t) => (
                <th key={t.id} className="py-1 pr-3 text-right">{t.words}</th>
              ))}
              <th className="py-1 pr-3 text-right">SQUEEZE in 10</th>
              <th className="py-1 pr-3 text-right">Best / worst close in 10 (median)</th>
              <th className="py-1 pr-3 text-right">10-trading-day excess after costs (t)</th>
            </tr>
          </thead>
          <tbody>
            {h.bands.filter((b) => b.arm === "A").map((b) => (
              <tr key={b.band} className="border-t border-border">
                <td className="py-1 pr-3">{BAND_A_WORDS[b.band as keyof typeof BAND_A_WORDS] ?? b.words}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{b.n.toLocaleString("en-US")}</td>
                {b.rates.map((x, k) => (
                  <td key={k} className="py-1 pr-3 tabular-nums text-right">{inHundred(x)}</td>
                ))}
                <td className="py-1 pr-3 tabular-nums text-right">{pct(b.squeeze10)}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{signed(b.mfe.median, 1)} / {signed(b.mae.median, 1)}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{signed(b.excessAfterCost.mean, 2)} ({b.excessAfterCost.t ?? dash})</td>
              </tr>
            ))}
          </tbody>
        </table>
      </WideTable>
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
      <p>{SQUEEZE_TRADED}</p>
      <p>{V2_STEADY}</p>
      <div className="overflow-x-auto">
        <table className="first-frozen w-full min-w-[860px] text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-3">Target</th>
              <th className="py-1 pr-3 text-right" title="Brier score: 0 is perfect, lower is better"><Term id="miss-score">Miss score</Term>: v2 · v1 · base rate</th>
              <th className="py-1 pr-3 text-right">Gain vs v1 (t)</th>
              <th className="py-1 pr-3 text-right">Gain vs base (t)</th>
              <th className="py-1 pr-3 text-right">BH p</th>
              <th className="py-1 pr-3 text-right">Calibration slope</th>
              <th className="py-1 pr-3 text-right" title="Mean share of each date's 20 highest-ranked stocks that reached the target (precision), and the share of the date's hits they held (recall).">Top 20 a date: v2 · v1 · all (recall v2 · v1)</th>
              <th className="py-1 pr-3">Verdict</th>
            </tr>
          </thead>
          <tbody>
            {h.targets.map((t) => (
              <tr key={t.target} className="border-t border-border">
                <td className="py-1 pr-3">{words(t.target)}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{t.brier.v2?.toFixed(5)} · {t.brier.v1?.toFixed(5)} · {t.brier.base?.toFixed(5)}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{small(t.gainV1.mean)} ({t.gainV1.t ?? dash})</td>
                <td className="py-1 pr-3 tabular-nums text-right">{small(t.gainBase.mean)} ({t.gainBase.t ?? dash})</td>
                <td className="py-1 pr-3 tabular-nums text-right">{t.bhP ?? dash}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{t.calibration.slope ?? dash}</td>
                <td className="py-1 pr-3 tabular-nums text-right">{pct(t.top20.v2)} · {pct(t.top20.v1)} · {pct(t.top20.base)} ({pct(t.top20.recallV2)} · {pct(t.top20.recallV1)})</td>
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
          <li key={t.target}>{TARGETS.find((x) => x.id === t.target)?.words}: v2 Brier gain over the session rate {small(t.gain)} · top 20 by v2 {inHundred(t.top20)} · all scored {inHundred(t.base)}</li>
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
  const today = state?.day ?? nyToday(Date.now());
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
            <div className="rounded-md border border-border p-2 text-xs">
              <CallDetail r={r} c={callOf(r)} />
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
              <div><dt className="text-muted">Shares short (reported)</dt><dd className="tabular-nums">{r.si ? `${sharesTxt(r.si.shares)} (${signed(r.si.change)})` : dash}</dd></div>
              <div><dt className="text-muted">Settled · first seen here</dt><dd>{r.si ? `${r.si.settlement} · ${dayOf(r.si.firstSeen)}` : dash}</dd></div>
              <div><dt className="text-muted">Days to cover</dt><dd className="tabular-nums">{num(r.si?.daysToCover) ? r.si!.daysToCover!.toFixed(1) : dash}</dd></div>
              <div><dt className="text-muted">Short % of shares</dt><dd className="tabular-nums">{pct(r.siPctOut)}</dd></div>
              <div><dt className="text-muted">Short-sale volume (flow)</dt><dd className="tabular-nums">{r.shortVolShare ? `${pct(r.shortVolShare.share, 0)} (${r.shortVolShare.from}–${r.shortVolShare.to})` : dash}</dd></div>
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
                return f ? <div className="overflow-x-auto"><EvidenceTable lines={evidenceLines(f)} /></div> : <p className="text-xs text-muted">Squeeze-v2 has not read this stock yet (it is built after each trading day's close).</p>;
              })()}
            </div>
            <div className="space-y-1 border-t border-border pt-2 text-xs">
              <p className="font-medium">Squeeze-v3: which way <span className="font-normal text-muted">({V3_HISTORY_ID}, {V3.verdict})</span></p>
              <V3Line r={r} />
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
      <p className="text-muted">If shorts entered at the volume-weighted average price of the last 20, 50 or 100 trading days — scenarios, not their actual positions:</p>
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
