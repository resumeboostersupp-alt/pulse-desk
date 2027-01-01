import { LaggardMark } from "@/components/laggard-mark";
import { SessionAsOf } from "@/components/ui/session-as-of";
import { TabLead } from "@/components/ui/tab-lead";
import { swingLead } from "@/lib/tab-leads";
import { useEffect, useMemo, useRef, useState } from "react";
import { SignalCellView, StockBuyState, useSignalCells } from "@/components/signals-today";
import { tradeResultWord } from "@/lib/gap-words";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { summedRun } from "@/lib/display-text";
import { Section } from "@/components/ui/section";
import { Pill } from "@/components/ui/pill";
import { KpiRow } from "@/components/ui/kpi-row";
import { EmptyState, Skeleton } from "@/components/ui/states";
import { CopyNote, useStoredRead } from "@/components/ui/stored-copy";
import { useUrlState, useUrlText } from "@/components/ui/use-url-state";
import { TestLink, TickerLink } from "@/components/ui/site-link";
import { fmtPrice, fmtSignedPct } from "@/components/ui/format";
import { loadSwing2, type Swing2Answer } from "@/lib/swing2.functions";
import { swing2Results } from "@/lib/swing2-results";
import { againLine } from "@/lib/sig25/said";
import { swingHistory } from "@/lib/swing-results";
import { CHECKLIST_ID, ENGINES, ENSEMBLE_FORWARD_ID, ENSEMBLE_ID, FAMILIES2, FAMILIES_ID, FEATURES, FLAGSHIP_ID, HORIZONS_ID, HORIZON_TARGETS, R2, checklistBand, family2Of, type Family2Id } from "@/lib/swing2";
import { JUDGE_SESSIONS, regimeWords, type Cand2, type Tally2 } from "@/lib/swing2-live";
import { armLine, badgeOf, engineChips, horizonNote, realizedFor, verdictWords, type ArmSummary } from "@/lib/swing2-words";
import { atrWords, linesOf, narrowNote, narrowSummary, rewardToRiskWords } from "@/lib/swing2-lines";
import { COMPANION_ID, companionLine, ENSEMBLE_FORWARD_V2_ID, v2Line } from "@/lib/swing2-v2";
import { KnownWeaknesses } from "@/components/model-audit-fold";
import { asTable } from "@/lib/chance-record";
import { historyLine, tableMap, type TableRow } from "@/lib/chance-table";
import { NO_DIRECTION, readingFor } from "@/lib/chance-reading";
import { SaysMeansTrust } from "@/components/models5-scorecard";
import { LiveChanceNote, LiveRangeNote, StockRangeLine } from "@/components/models5-lines";
import { m5Stocks } from "@/lib/models5-ranges-results";
import { Plain } from "@/components/plain/plain";
import { Term } from "@/components/plain/term";
import { plainSwing, swingRecord } from "@/lib/plain/say";
import type { TrustKind } from "@/lib/plain/trust";

/**
 * Swing round 2 on the Swing setups tab (2026-12-08; owner: "use our current data to suggest stocks we think are about
 * to swing upwards with all data taken into account", then the strategy document and "Rank all, label honestly").
 * One ranking from five engines, the fixed-weight checklist beside it, twelve strategy families with their records,
 * per-asset chances over several horizons, and descriptive risk lines. Every figure of a record comes from
 * src/lib/swing2-results.ts (scripts/backtest-swing2.mjs) or the forward record; nothing here is an order, a size or
 * advice, and no row says "buy" unless its history test and its forward record have both passed.
 */

const R = swing2Results;
const ENS = R.ensemble;
const pct = (x: number | null | undefined, d = 0) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}%`.replace("-", "−"));
const signed = (x: number | null | undefined, d = 2) => fmtSignedPct(x ?? null, d);
const tFmt = (t: number | null | undefined) => (t == null || !Number.isFinite(t) ? "–" : (Math.abs(t) < 0.05 ? "0.0" : t.toFixed(1)).replace("-", "−"));
const money = (x: number) => (x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(0)}M` : `$${Math.round(x / 1e3)}K`);
const capWords = (cap: number | null) => (cap == null ? "–" : cap >= 200_000 ? "mega" : cap >= 10_000 ? "large" : cap >= 2_000 ? "mid" : "small");
const WORDS = verdictWords(ENS.L.verdict, (ENS.L as unknown as ArmSummary).full.vsUniverse.mean, (ENS.L as unknown as ArmSummary).full.vsUniverse.t);
const PASSED = ENS.L.verdict === "passed";
const CAL = ENS.calibration as unknown as Array<{ meanP: number; rate: number; gap: number }>;
/** What stocks the model scored like this really did on history (shown beside its own figure). */
const realized = (p: number) => realizedFor(p, CAL);
/** The ranking's trust kind: a pass on past data is only "passed" once the live record has passed too; anything else did not pass. */
const swingTrustKind = (forward: string): TrustKind => (PASSED ? (forward === "passed" ? "passed" : "passed-past") : "failed");
const plainOf = (c: Cand2, forward: string) => {
  const L0 = (ENS.L as unknown as ArmSummary).full;
  return plainSwing({ symbol: c.s, rank: c.rank, p: c.p, realized: ENS.calibrated ? null : realized(c.p), baseRate: R.data.baseRate ?? null, stop: c.stop, target: c.target, days: R2.hold, narrow: !!linesOf(c)?.narrow, kind: swingTrustKind(forward), record: swingRecord({ dates: L0.dates, net: L0.meanNet, universe: L0.meanUniverse, t: L0.vsUniverse.t }), testId: ENSEMBLE_ID });
};
const HORIZON_ARMS = R.horizons.arms as unknown as Array<{ id: string; label: string; kind: string; verdict: string; passed: boolean; baseRate?: number | null; auc?: number | null; gain?: { full: { t: number | null }; halves: Array<{ t: number | null }> }; halves?: Array<{ coverage: number }>; relMse?: number | null }>;
const horizonArm = (id: string) => HORIZON_ARMS.find((a) => a.id === id);
// models5 stage A: the ranking chance read through its own registered history table. The table is flat (every tenth saw
// 23 to 32 in 100), so under the one-line switch in chance-reading.ts the list leads with the group's history rate and
// "no tested direction reading"; the model's own number stays in the drawer's detailed part with its record.
const S_TABLE = asTable(R.ensemble.calibration as unknown as Array<{ n: number; meanP: number; rate: number }>);
const sReading = (p: number) => readingFor({ issued: p, table: S_TABLE, what: "reach the target before the stop", testWords: "The model's ranking did not pass its history test (2026-12-08-sw2-ensemble-history)." });
const H_TABLES: Record<string, TableRow[]> = Object.fromEntries(["hit5", "dd5"].map((id) => [id, asTable(((HORIZON_ARMS.find((a) => a.id === id) as unknown as { calibration?: Array<{ n: number; meanP: number; rate: number }> })?.calibration) ?? [])]));

const ENGINE_FILTER = ["any", ...ENGINES.map((e) => e.id)] as const;
const FAMILY_FILTER = ["any", ...FAMILIES2.map((f) => f.id)] as const;
const PRICE_FILTER = ["any", "5-20", "20-100", "100+"] as const;
const CAP_FILTER = ["any", "small", "mid", "large", "mega"] as const;
const SHOW_FILTER = ["top", "all"] as const;

function Select<T extends string>({ label, value, options, onChange, names }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void; names?: Partial<Record<T, string>> }) {
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)} className="min-h-9 rounded-md border border-border bg-surface px-2 text-xs text-fg">
        {options.map((o) => <option key={o} value={o}>{names?.[o] ?? o}</option>)}
      </select>
    </label>
  );
}

function StatusPill({ tally }: { tally: Tally2 | null }) {
  const b = badgeOf(ENS.L.verdict, tally?.verdict ?? "running");
  return <Pill tone={b.tone} dot title={b.title}>{b.label}</Pill>;
}

/** The KPI row, the ranked table with filters, and a row's detail. */
export function Swing2Top({ oldFamiliesFiring }: { oldFamiliesFiring: number }) {
  const ask = useServerFn(loadSwing2);
  const { value, copyAt, loading, failed } = useStoredRead<Swing2Answer>("swing2", () => ask(), (v) => !v.unavailable);
  const [engine, setEngine] = useUrlState("engine", ENGINE_FILTER, "any");
  const [fam, setFam] = useUrlState("family", FAMILY_FILTER, "any");
  const [price, setPrice] = useUrlState("px", PRICE_FILTER, "any");
  const [cap, setCap] = useUrlState("cap", CAP_FILTER, "any");
  const [show, setShow] = useUrlState("show", SHOW_FILTER, "top");
  const [sec, setSec] = useUrlText("sec");
  const [open, setOpen] = useState<Cand2 | null>(null);
  const view = value?.view ?? null;
  const all = useMemo(() => view?.rows ?? [], [view]);
  // tabs11: each candidate's one BUY or NOT A BUY (the Screener's reading) beside the model's chance.
  const read = useSignalCells(all.map((c) => c.s));
  const baseRate = R.data.baseRate ?? 0;
  const rows = useMemo(
    () =>
      all.filter((c) => {
        if (show === "top" && !c.top) return false;
        if (engine !== "any" && !engineChips(c.engines, baseRate).includes(engine)) return false;
        if (fam !== "any" && !c.firing.includes(fam as Family2Id)) return false;
        if (sec && c.sec !== sec) return false;
        if (price !== "any" && !(price === "5-20" ? c.close < 20 : price === "20-100" ? c.close >= 20 && c.close < 100 : c.close >= 100)) return false;
        if (cap !== "any" && capWords(c.cap) !== cap) return false;
        return true;
      }),
    [all, show, engine, fam, sec, price, cap, baseRate],
  );
  const sectors = useMemo(() => [...new Set(all.map((c) => c.sec).filter(Boolean))].sort(), [all]);
  const top = all.filter((c) => c.top);
  const sectorCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of top) m.set(c.sec, (m.get(c.sec) ?? 0) + 1);
    return m;
  }, [top]);
  const firing = new Set(all.flatMap((c) => c.firing));
  // Stocks pinned in a tiny range (often an agreed takeover): the lines are right but sit inside the round trip's cost.
  const narrowLine = narrowSummary(top, `the top ${R2.top}`);
  const firstLoad = loading && !value;
  const L = ENS.L as unknown as ArmSummary;
  return (
    <div className="space-y-4">
      <KpiRow
        label="Swing desk"
        at={view?.builtAt ?? null}
        items={[
          { key: "cands", label: PASSED ? "Candidates today" : "Stocks ranked today", value: view ? String(top.length) : "–", sub: view ? `${view.qualified} of ${view.read} read stocks qualify` : "first list after the next close" },
          { key: "fams", label: "Families firing", value: view ? String(firing.size + oldFamiliesFiring) : "–", sub: view ? `${firing.size} of ${FAMILIES2.length} new, ${oldFamiliesFiring} of 5 scored` : "among the stocks read", title: "Strategy families whose rule holds for at least one stock read today" },
          { key: "regime", label: "Market regime", value: view?.market?.spy200 == null ? "–" : view.market.spy200 > 0 ? "Uptrend" : "Downtrend", sub: regimeWords(view?.market ?? null), title: "SPY against its 200-day average, and the VIX" },
          { key: "breadth", label: "Above 50-day average", value: pct(view?.market?.breadth50), sub: "share of scanned stocks" },
        ]}
      />

      <Section
        title={PASSED ? "Top swing candidates" : "Swing candidates by the combined model (did not pass its test)"}
        what={<>One ranking from five <Term id="engine">engines</Term> (trend, momentum, reversal, breakout, catalyst) on {FEATURES.length} readings. The chance is the model's estimate that the upper reference line (3 times the stock's <Term id="atr">usual daily range</Term> above the last close) is reached before the lower one (2 times below) within {R2.hold} <Term id="trading-day">trading days</Term>.</>}
        at={view?.builtAt ?? null}
        actions={<StatusPill tally={value?.tally ?? null} />}
        tone={ENS.L.verdict === "passed" ? "accent" : "plain"}
        flush
      >
        <div className="space-y-2 px-4 pt-3">
          {/* tabs29: who ranks first, and how far that can be trusted, before the method. */}
          <TabLead hold={firstLoad || !!view} text={swingLead(top[0] ?? all[0] ?? null, view?.qualified ?? 0, view?.read ?? 0, view?.day ?? null, PASSED)} />
          {view && <SessionAsOf day={view.day} />}
          {firstLoad && <SessionAsOf day={null} hold />}
          <p className={`rounded-md border border-warn/40 bg-warn/5 px-3 py-2 text-sm ${rows[0] || firstLoad ? "detail-only" : ""}`}>
            <strong>{WORDS.head}</strong> {armLine(L)} {WORDS.tail} The stop and target are reference lines, not orders; nothing here is advice or a position size.
          </p>
          <KnownWeaknesses id="swing2" />
          <div className="flex flex-wrap items-end gap-3">
            <Select label="Show" value={show} options={SHOW_FILTER} onChange={setShow} names={{ top: `Top ${R2.top}`, all: "Every stock read" }} />
            <Select label="Engine" value={engine} options={ENGINE_FILTER} onChange={setEngine} names={{ any: "Any", ...Object.fromEntries(ENGINES.map((e) => [e.id, e.name])) }} />
            <Select label="Family" value={fam} options={FAMILY_FILTER} onChange={setFam} names={{ any: "Any", ...Object.fromEntries(FAMILIES2.map((f) => [f.id, f.id === "FLAG" ? "The combination" : f.name])) }} />
            <label className="flex items-center gap-1.5 text-xs text-muted">
              Sector
              <select value={sec} onChange={(e) => setSec(e.target.value)} className="min-h-9 rounded-md border border-border bg-surface px-2 text-xs text-fg">
                <option value="">All</option>
                {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <Select label="Size" value={cap} options={CAP_FILTER} onChange={setCap} names={{ any: "Any", small: "Under $2B", mid: "$2-10B", large: "$10-200B", mega: "$200B+" }} />
            <Select label="Price" value={price} options={PRICE_FILTER} onChange={setPrice} names={{ any: "Any", "5-20": "$5-20", "20-100": "$20-100", "100+": "$100+" }} />
            <span className="text-xs text-muted">Asset type: US stocks (funds and coins are not in this model yet)</span>
          </div>
          {/* tabs29: these two arrive with the list, so they sit where its loading rows were. Above the filters they pushed
              everything down when they landed (0.091 of layout shift on swing/all wide). Simple: today's first row read
              out in the three parts, as the pattern for every row. Detailed: the full record line, above. */}
          <StockBuyState read={read} />
          {narrowLine && <p className="rounded-md border border-warn/40 bg-warn/5 px-3 py-2 text-sm" data-testid="swing2-narrow">{narrowLine}</p>}
          {rows[0] && (
            <div className="simple-only rounded-md border border-warn/40 bg-warn/5 px-3 py-2" data-testid="swing2-plain">
              <p className="mb-1 text-xs text-muted">How to read a row, using today's first one. Every row on this list carries the same trust line.</p>
              <Plain line={plainOf(rows[0], value?.tally?.verdict ?? "running")} />
              <p className="mt-1 text-xs text-muted">The two lines are reference lines, not orders; nothing here is advice or a position size.</p>
            </div>
          )}
        </div>
        {firstLoad ? (
          // tabs24: the ranking (about 1,100 px) and its how-to-read rows replaced an 8-row skeleton (swing/all 0.34 wide,
          // live check after tabs23); the skeleton holds a screen.
          <div className="min-h-[100dvh] p-4" data-swing-held><Skeleton rows={8} label="Loading the ranking" /></div>
        ) : !view ? (
          <div className="p-4"><EmptyState title="No list stored yet." reason="The first list is built after the next close: the nightly step ranks every scanned stock on stored closes, reads a chart for the 60 highest and ranks those with the full model." /></div>
        ) : rows.length ? (
          <div className="overflow-x-auto">
            <table className="dt">
              <caption className="sr-only">Today's ranked swing candidates</caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Ticker</th>
                  <th scope="col" title="The stock's one BUY or NOT A BUY after the last stored close: the same reading as its Screener row. The model's chance is not a reading.">Signal</th>
                  <th scope="col" className="text-right" title="The ensemble's calibrated estimate that the 3-ATR target is reached before the 2-ATR stop within 20 sessions">Model's chance</th>
                  <th scope="col" className="detail-only text-right" title="Fixed weights, not fitted: 19 items of 5 points; 95 at most (options readings are not scored)">Checklist (of 95)</th>
                  <th scope="col" className="detail-only">Engines and families</th>
                  <th scope="col">Three strongest reasons</th>
                  <th scope="col" className="detail-only text-right" title="Chance of a close 5% or more above the entry within 20 trading days">Chance of +5%</th>
                  <th scope="col" className="detail-only text-right" title="Chance of a close 5% or more below the entry within 20 trading days">Chance of −5%</th>
                  <th scope="col" className="detail-only text-right" title="Expected 20-trading-day swing (one standard deviation, from the standard volatility model, HAR)">Expected move</th>
                  <th scope="col" className="text-right" title="Reference lines: 2 times the usual daily range (ATR) under and 3 times over the last close. Not orders.">Lower / upper line</th>
                  <th scope="col" className="detail-only">Next catalyst</th>
                  <th scope="col" className="detail-only">Sector</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const chips = engineChips(c.engines, baseRate);
                  const n = sectorCount.get(c.sec) ?? 0;
                  return (
                    <tr key={c.s} className="cursor-pointer hover:bg-surface-2" tabIndex={0} onClick={() => setOpen(c)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(c); } }} aria-label={`${c.s}: open the detail`}>
                      <td className="num text-muted">{c.rank}</td>
                      <td className="whitespace-nowrap"><span onClick={(e) => e.stopPropagation()}><TickerLink symbol={c.s} name={c.n} /></span> <span className="num text-xs text-muted">{fmtPrice(c.close)}</span><LaggardMark symbol={c.s} /></td>
                      <td className="whitespace-nowrap"><SignalCellView cell={read.cells.get(c.s)} notRead={read.notRead.get(c.s)} /></td>
                      <td className="num whitespace-nowrap text-right">{sReading(c.p).lead === "group rate" ? <><span className="block text-xs text-muted" title={sReading(c.p).means}>{NO_DIRECTION}</span><span className="font-medium" title="How often stocks the model ranked reached the target first on history, whatever their rank">{pct(tableMap(S_TABLE)?.rate)} all ranked</span></> : <><span className="font-medium">{pct(c.p)}</span>{!ENS.calibrated && <span className="block text-xs text-muted" title="The share of past stocks the model scored like this that reached the target first">{pct(realized(c.p))} on history</span>}</>}</td>
                      <td className="detail-only num text-right" title={checklistBand(c.score)}>{c.score}</td>
                      <td className="detail-only min-w-48">
                        <span className="flex flex-wrap gap-1">
                          {chips.map((id) => <Pill key={id} tone="accent">{ENGINES.find((e) => e.id === id)?.name}</Pill>)}
                          {c.firing.map((id) => <Pill key={id} title={family2Of(id)?.rule}>{id === "FLAG" ? "Combination" : family2Of(id)?.name}</Pill>)}
                          {!chips.length && !c.firing.length && <span className="text-xs text-muted">none above its usual level</span>}
                        </span>
                      </td>
                      <td className="min-w-64 text-sm">{c.reasons.length ? c.reasons.join(", ") : <span className="text-muted">no reading stands out</span>}</td>
                      <td className="detail-only num text-right">{pct(c.horizons.hit5)}</td>
                      <td className="detail-only num text-right">{pct(c.horizons.dd5)}</td>
                      <td className="detail-only num text-right">{c.swing20 == null ? "–" : `±${(c.swing20 * 100).toFixed(1)}%`}</td>
                      <td className="num whitespace-nowrap text-right">{fmtPrice(c.stop)} / {fmtPrice(c.target)}{linesOf(c)?.narrow ? <span className="block text-xs text-warn" title={narrowNote(linesOf(c)!, c.reasons.includes("a quiet stock")) ?? undefined}>narrow range</span> : null}</td>
                      <td className="detail-only whitespace-nowrap">{c.earn ? <span className={c.earnIn ? "text-warn" : ""}>{c.earnIn ? "⚠ " : ""}{c.earn}</span> : c.earnRead ? <span className="text-muted">none on file</span> : <span className="text-muted">not read</span>}</td>
                      <td className="detail-only whitespace-nowrap">{c.sec || "–"}{c.top && n >= 4 ? <span className="ml-1 text-xs text-warn" title={`${n} of the top ${R2.top} are in this sector: they tend to move together, so they are closer to one bet than ${n}`}>×{n}</span> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4"><EmptyState title={all.length ? "No candidate matches these filters." : `No stock read after the close of ${view.day} qualified.`} reason={all.length ? "Clear a filter to see the rest." : `${view.read} charts were read.`} /></div>
        )}
        <p className="simple-only px-4 pt-2 text-xs text-muted">Simple shows 5 of this table's 12 columns. Switch to Detailed at the top of the page for the checklist score, the engines, the ±5% chances, the expected move, the next catalyst and the sector. Click a row for its full detail.</p>
        <div className="space-y-1 px-4 py-3 text-xs text-muted">
          {!ENS.calibrated && <p>The model's chances were not accurate on history: the tenth of stocks it rated highest (average estimate {pct(CAL[CAL.length - 1]?.meanP)}) reached the target first {pct(CAL[CAL.length - 1]?.rate)} of the time, and the tenth it rated lowest ({pct(CAL[0]?.meanP)}) {pct(CAL[0]?.rate)}; all stocks {pct(R.data.baseRate)}. Each row shows that measured figure under the model's own.</p>}
          <p className="detail-only">Chance of +5% and of −5%: {horizonNote(horizonArm("hit5")?.verdict ?? "")} and {horizonNote(horizonArm("dd5")?.verdict ?? "")} on history ({pct(horizonArm("hit5")?.baseRate)} and {pct(horizonArm("dd5")?.baseRate)} of all stocks). Expected move: the standard volatility model (HAR), which {horizonArm("har")?.passed ? "beat" : "did not beat"} the naive forecast on history.</p>
          {view && (
            <p>
              {view.scanned.toLocaleString("en-US")} stocks scanned; {view.eligible.toLocaleString("en-US")} at $5 or more with a year of closes were ranked by the close-only baseline; charts were read for the {view.read} highest{view.notRead ? ` (${view.notRead} not read)` : ""}; {view.qualified} trade $20M a day or more. Model fitted through {view.modelThrough}. As of: closes {view.asOf.closes ?? "–"}, context {view.asOf.context ?? "–"}, short interest {view.asOf.shortInterest ?? "not read"}. {view.notes.join(" ")}
            </p>
          )}
          <p>
            History (<TestLink id={ENSEMBLE_ID}>{ENSEMBLE_ID}</TestLink>): {R.data.decisionRows.toLocaleString("en-US")} stock-dates, {R.data.from} to {R.data.cutoff}, today's listings only: companies that failed or were bought are missing, which flatters every long rule. Not in the model because no point-in-time history is on file: {R.data.notOnFile.join(", ")}.
          </p>
          <CopyNote at={copyAt} failed={failed} />
          {value?.unavailable && <p className="text-down">{value.unavailable}</p>}
        </div>
      </Section>
      {open && <Detail c={open} sectorN={sectorCount.get(open.sec) ?? 0} view={view} forward={value?.tally?.verdict ?? "running"} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Detail({ c, sectorN, view, forward, onClose }: { c: Cand2; sectorN: number; view: Swing2Answer["view"]; forward: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const lines = linesOf(c);
  const show = (v: number | null, kind: string) => (v == null ? "not read" : kind === "pct" ? fmtSignedPct(v, 2) : kind === "flag" ? (v ? "yes" : "no") : String(Math.round(v * 1000) / 1000).replace("-", "−"));
  const asOfOf = (src: string, id: string) => (src === "V" ? c.barsTo : id === "dtc" || id === "si_chg" ? (view?.asOf.shortInterest ?? "not read") : id.startsWith("earn") ? (view?.asOf.earnings?.slice(0, 10) ?? "not read") : src === "X" ? (view?.asOf.context ?? "–") : c.day);
  return (
    <div role="dialog" aria-modal="true" aria-label={`${c.s}: every reading`} className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      <div className="h-full w-full max-w-2xl overflow-y-auto border-l border-border bg-bg p-4 shadow-xl sm:p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold"><TickerLink symbol={c.s} name={c.n} /> <span className="text-sm font-normal text-muted">{c.n}</span><LaggardMark symbol={c.s} /></h2>
            <p className="text-sm text-muted">Rank {c.rank} of {view?.qualified ?? "–"} read · close of {c.day} · {c.sec || "sector not on file"} · {money(c.dv)} a day</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="min-h-9 rounded-md border border-border px-3 text-sm hover:border-primary">Close</button>
        </div>
        <p className="mb-3 rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted">{WORDS.head} The figures below are the model's estimates and reference levels that describe the tested rule. They are not orders, sizes or advice.</p>

        <Plain line={plainOf(c, forward)} className="mb-3 rounded-md border border-border bg-surface px-3 py-2" />
        <h3 className="t-h3 mb-1">The model's estimate</h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          {sReading(c.p).lead === "group rate" ? (
            <div><dt className="text-xs text-muted">Chance of the target first</dt><dd className="num" title={sReading(c.p).means}>{pct(tableMap(S_TABLE)?.rate)} <span className="text-xs text-muted">all ranked stocks · {NO_DIRECTION.toLowerCase()}</span></dd></div>
          ) : (
            <div><dt className="text-xs text-muted">Model's chance of the target first</dt><dd className="num">{pct(c.p)}</dd></div>
          )}
          <div><dt className="text-xs text-muted">Close-only baseline</dt><dd className="num">{pct(c.baseP)}</dd></div>
          <div><dt className="text-xs text-muted">Checklist (fixed weights)</dt><dd className="num">{c.score} of 95</dd></div>
          <div><dt className="text-xs text-muted">Expected 20-trading-day swing</dt><dd className="num">{c.swing20 == null ? "–" : `±${(c.swing20 * 100).toFixed(1)}%`}</dd></div>
        </dl>
        <p className="mt-2 text-xs text-muted">{!ENS.calibrated ? `On history, stocks the model scored like this reached the target first ${pct(realized(c.p))} of the time; ` : "On history "}all stocks {pct(R.data.baseRate)}.</p>
        {sReading(c.p).lead === "group rate" && (
          <Fold inset summary="Detailed: the model's own number" hint="carries no information on history" className="mt-2">
            <SaysMeansTrust says={`The model said ${pct(c.p)} for this stock.`} means={sReading(c.p).means} trust={`${sReading(c.p).history ?? ""} ${sReading(c.p).trust} Its live record: 2026-12-12-m5-chance-table-forward.`} />
            <LiveChanceNote id="S" />
          </Fold>
        )}
        <p className="mt-2 text-sm">Pushing it up: {c.reasons.length ? c.reasons.join(", ") : "nothing stands out"}.{c.against.length ? ` Pulling it down: ${c.against.join(", ")}.` : ""}</p>
        <div className="mt-2 flex flex-wrap gap-1">
          {c.engines.map((e) => <Pill key={e.id} tone={e.p > (R.data.baseRate ?? 0) * 1.2 ? "accent" : "muted"}>{ENGINES.find((x) => x.id === e.id)?.name} {pct(e.p)}</Pill>)}
          {c.confirm && <Pill title="Held up on SPY's down days and traded more volume on up days over 20 sessions. A confirmation, not a tested signal.">Confirmation</Pill>}
        </div>

        <h3 className="t-h3 mb-1 mt-4">Reference lines (descriptive, not orders)</h3>
        {lines?.narrow && <p className="mb-2 rounded-md border border-warn/40 bg-warn/5 px-3 py-2 text-sm">{narrowNote(lines, c.reasons.includes("a quiet stock"))}</p>}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-muted">Last close</dt><dd className="num">{fmtPrice(c.close)}</dd></div>
          <div><dt className="text-xs text-muted" title="Average true range over 14 sessions (Wilder), in dollars a share: the usual size of one day's range. The lines are 2 and 3 of it from the close."><Term id="atr">Usual daily range (14 trading days)</Term></dt><dd className="num">{lines ? atrWords(lines) : "–"}</dd></div>
          <div><dt className="text-xs text-muted">Lower line (2 usual daily ranges under)</dt><dd className="num">{fmtPrice(c.stop)} <span className="text-xs text-muted">({pct((c.close - c.stop) / c.close, 1)})</span></dd></div>
          <div><dt className="text-xs text-muted">Upper line (3 usual daily ranges over)</dt><dd className="num">{fmtPrice(c.target)} <span className="text-xs text-muted">({pct((c.target - c.close) / c.close, 1)})</span></dd></div>
        </dl>
        <p className="mt-1 text-sm">Reward to risk: <span className="num">{lines ? rewardToRiskWords(lines) : "1.5 to 1 before costs"}</span>.</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>{c.earn ? (c.earnIn ? <span className="text-warn">Earnings on {c.earn}, inside the 20-session window: a report can carry the stock past either line in one session.</span> : `Next earnings on file: ${c.earn}, after the 20-session window.`) : c.earnRead ? "No earnings date on file." : "The earnings date was not read for this stock, so a report inside the window cannot be ruled out."}</li>
          <li>{sectorN >= 4 ? <span className="text-warn">{sectorN} of the top {R2.top} are {c.sec} stocks. They tend to move together, so they are closer to one bet than {sectorN}.</span> : `${sectorN || "No other"} of the top ${R2.top} ${sectorN === 1 ? "is" : "are"} in ${c.sec || "this sector"}.`}</li>
          <li>Lines are checked on closes, as in the test: a gap can carry a stock well past its stop line before any close.</li>
        </ul>

        <h3 className="t-h3 mb-1 mt-4">Chances over several horizons</h3>
        <table className="dt">
          <thead><tr><th scope="col">From the next close</th><th scope="col" className="text-right">Model</th><th scope="col" className="text-right">All stocks</th><th scope="col">Record on past data</th></tr></thead>
          <tbody>
            {HORIZON_TARGETS.map((h) => {
              const arm = horizonArm(h.id);
              return (
                <tr key={h.id}>
                  <td>{h.label}</td>
                  <td className="num text-right">{pct(c.horizons[h.id])}</td>
                  <td className="num text-right">{pct(arm?.baseRate)}</td>
                  <td className="text-xs">{arm ? <Pill tone={arm.passed ? "up" : "muted"} dot>{horizonNote(arm.verdict)}</Pill> : "–"}{H_TABLES[h.id] && c.horizons[h.id] != null ? <span className="mt-0.5 block text-muted">{historyLine(H_TABLES[h.id], c.horizons[h.id])}</span> : null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {/* dataaudit M5: the return forecast failed its history test and reads about the same for every stock, so it is
            out of the headline reading and inside a fold, marked. The figure itself is the tested computation, unchanged. */}
        {horizonArm("ret20")?.passed ? (
          <p className="mt-1 text-sm">Expected 20-session return{horizonArm("ret20")?.passed ? "" : " (this forecast did not pass its test)"}: {c.ret ? `${signed(c.ret.exp, 1)} (8 in 10 outcomes between ${signed(c.ret.lo, 1)} and ${signed(c.ret.hi, 1)})` : "–"}. <span className="text-xs text-muted">On history the return forecast was {horizonNote(horizonArm("ret20")?.verdict ?? "", "return")} and the range {horizonArm("interval80")?.passed ? "held its 80%" : "did not hold its 80% in both halves"}. Typical sessions to a 5% rise when one came: {R.horizons.toTarget.hit5.medianSessions ?? "–"}.</span></p>
        ) : (
          <Fold inset summary="20-session return forecast" hint="did not pass its test" className="mt-2">
            <p className="text-sm">Expected 20-session return{horizonArm("ret20")?.passed ? "" : " (this forecast did not pass its test)"}: {c.ret ? `${signed(c.ret.exp, 1)} (8 in 10 outcomes between ${signed(c.ret.lo, 1)} and ${signed(c.ret.hi, 1)})` : "–"}. <span className="text-xs text-muted">On history the return forecast was {horizonNote(horizonArm("ret20")?.verdict ?? "", "return")} and the range {horizonArm("interval80")?.passed ? "held its 80%" : "did not hold its 80% in both halves"}. Typical sessions to a 5% rise when one came: {R.horizons.toTarget.hit5.medianSessions ?? "–"}.</span></p>
          </Fold>
        )}
        {/* owneryes (owner 2026-12-14, backlog decision 5: keep both): the current 20-session range and the newer
            conformal range are both on screen, each with its own test status. */}
        <div className="mt-2 rounded-md border border-border px-3 py-2 text-sm" data-swing-ranges>
          <p className="text-xs font-medium">Two ranges for the next 20 trading days, side by side</p>
          <p className="mt-1">
            Current range (this drawer's 8-in-10 interval): {c.ret ? `${signed(c.ret.lo, 1)} to ${signed(c.ret.hi, 1)} from the close` : "–"}{" "}
            <Pill tone={horizonArm("interval80")?.passed ? "up" : "muted"} dot>{horizonArm("interval80") ? (horizonArm("interval80")?.passed ? "Tested: held its 80% on history" : "Tested: did not hold its 80% in both halves") : "Untested"}</Pill>{" "}
            <TestLink id={HORIZONS_ID}>its test</TestLink>
          </p>
          <p className="mt-0.5">
            Newer range (conformal): in the box below{" "}
            <Pill tone={m5Stocks.verdict === "passed" ? "up" : m5Stocks.verdict === "passed in part" ? "accent" : "muted"} dot>{m5Stocks.status !== "scored" ? "Untested" : m5Stocks.verdict === "passed" ? "Tested: passed on history" : m5Stocks.verdict === "passed in part" ? "Tested: passed in part" : "Tested: did not pass"}</Pill>{" "}
            <TestLink id={m5Stocks.registerId}>its test</TestLink>
          </p>
        </div>
        <LiveRangeNote model="drawer-interval" className="mt-1" />
        <LiveRangeNote model="drawer-swing" className="mt-0.5" />
        {/* models5 stage A: the conformal range beside the drawer's interval; the owner keeps both (2026-12-14). */}
        <StockRangeLine symbol={c.s} compareDrawer className="mt-2" />

        <h3 className="t-h3 mb-1 mt-4">Checklist score (fixed weights, not fitted)</h3>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm sm:grid-cols-4">
          {c.parts.map((p) => <li key={p.id} className="flex justify-between gap-2"><span className="text-muted">{p.name}</span><span className="num">{p.got}/{p.max}</span></li>)}
        </ul>

        <h3 className="t-h3 mb-1 mt-4">Every reading, its formula and its as-of</h3>
        <div className="overflow-x-auto">
          <table className="dt">
            <thead><tr><th scope="col">Reading</th><th scope="col" className="text-right">Value</th><th scope="col">Formula</th><th scope="col">As of</th></tr></thead>
            <tbody>
              {FEATURES.map((f, j) => (
                <tr key={f.id}>
                  <td className="whitespace-nowrap text-xs">{f.group} · {f.id}</td>
                  <td className="num text-right">{show(c.values[j] ?? null, f.show)}</td>
                  <td className="text-xs text-muted">{f.formula}</td>
                  <td className="whitespace-nowrap text-xs text-muted">{c.values[j] == null ? "–" : asOfOf(f.src, f.id)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-xs text-muted">A reading shown as "not read" enters the model as its average over the history. Chart bars to {c.barsTo}; a date older than the close of {c.day} means the feed is behind.</p>
      </div>
    </div>
  );
}

type FamArm = { id: string; n: number; name: string; rule: string; hold: number; verdict: string; full: { trades: number; winRate?: number | null; meanNet?: number | null; meanExcess?: number | null; meanExcessSpy?: number | null; worstFall?: number | null; longestLosingWeeks?: number; nw?: { mean: number | null; t: number | null } | null }; halves: Array<{ nw?: { t: number | null } | null }>; random: { mean: number | null; pRandom: number | null }; pBH: number | null };

/** The twelve families of the owner's list with each one's record, the combination and the checklist. */
export function Swing2Families() {
  const arms = [...(R.families.arms as unknown as FamArm[]), R.flagship as unknown as FamArm];
  const gap = swingHistory.families.find((f) => f.id === "G");
  const tone = (v: string): "up" | "down" | "muted" => (v === "passed" ? "up" : v === "did not pass" || v === "void" ? "down" : "muted");
  const words = (v: string) => (v === "passed" ? "Held on history" : v === "did not pass" ? "No edge after costs" : v === "too few to tell" ? "Too few to tell" : v);
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="dt">
          <caption className="sr-only">The twelve strategy families and their tested records</caption>
          <thead>
            <tr>
              <th scope="col">Family</th>
              <th scope="col">Standing</th>
              <th scope="col" className="text-right">Past trades</th>
              <th scope="col" className="text-right">Won</th>
              <th scope="col" className="text-right" title="Mean net return per trade after a 0.5% round trip">Net a trade</th>
              <th scope="col" className="text-right" title="The test's own figure: the mean over weeks of each week's average (trade's net return minus the average qualifying stock entered the same day). The t values and the random-entry check are on this same weekly basis.">vs average stock, weekly</th>
              <th scope="col" className="text-right" title="Per trade: mean net return minus SPY's over the same days (the five older families' yardstick)">vs SPY, a trade</th>
              <th scope="col" className="text-right" title="Newey-West t on weekly cohorts against the average stock, first half / second half">t (halves)</th>
              <th scope="col" className="text-right" title="Share of 200 random-entry draws that did as well">Random p</th>
              <th scope="col" className="text-right" title="The deepest fall in the running sum of each week's average excess return, and the longest run of losing weeks. A sum of returns, not an account balance, so it can pass −100%.">Worst run (summed)</th>
            </tr>
          </thead>
          <tbody>
            {arms.map((f) => (
              <tr key={f.id}>
                <td className="min-w-72"><span className="font-medium">{f.n ? `${f.n}. ` : ""}{f.name}</span><span className="block text-xs text-muted">{f.rule}; hold {f.hold} sessions</span>{(f.id === "F4" || f.id === "F5") && <span className="block text-xs text-muted">{againLine(f.id === "F4" ? "BOUNCE" : "STRONG")}</span>}</td>
                <td className="whitespace-nowrap"><Pill tone={tone(f.verdict)} dot>{words(f.verdict)}</Pill></td>
                <td className="num text-right">{f.full.trades.toLocaleString("en-US")}</td>
                <td className="num text-right">{pct(f.full.winRate)}</td>
                <td className="num text-right">{signed(f.full.meanNet, 2)}</td>
                <td className="num text-right" title={`Per trade: ${signed(f.full.meanExcess, 2)}`}>{signed(f.full.nw?.mean, 2)}</td>
                <td className="num text-right">{signed(f.full.meanExcessSpy, 2)}</td>
                <td className="num text-right">{f.halves.map((h) => tFmt(h.nw?.t)).join(" / ")}</td>
                <td className="num text-right">{f.random.pRandom == null ? "–" : f.random.pRandom.toFixed(2)}</td>
                <td className="num whitespace-nowrap text-right">{summedRun(pct(f.full.worstFall, 0), f.full.worstFall)}; {f.full.longestLosingWeeks ?? "–"} wk</td>
              </tr>
            ))}
            <tr>
              <td><span className="font-medium">8. News catalyst</span><span className="block text-xs text-muted">Earnings, guidance, contracts, approvals, deals, 8-K items, confirmed by price and volume</span></td>
              <td><Pill>Not tested</Pill></td>
              <td colSpan={8} className="text-xs text-muted">No point-in-time history of headlines or 8-K items is on file, so no honest history test can be run yet.</td>
            </tr>
            <tr>
              <td><span className="font-medium">9. Gap and go</span><span className="block text-xs text-muted">The scored "Gap and hold" family, reused as is</span></td>
              <td><Pill tone="down" dot>No edge after costs</Pill></td>
              <td className="num text-right">{gap?.full.trades.toLocaleString("en-US") ?? "–"}</td>
              <td className="num text-right">{pct(gap?.full.winRate)}</td>
              <td className="num text-right">{signed(gap?.full.meanNet, 2)}</td>
              <td className="num text-right">–</td>
              <td className="num text-right">{signed(gap?.full.meanExcess, 2)}</td>
              <td colSpan={3} className="text-xs text-muted">See the five scored families below.</td>
            </tr>
            <tr>
              <td><span className="font-medium">12. Institutional accumulation</span><span className="block text-xs text-muted">Holding up on down-market days with heavier up-day volume</span></td>
              <td><Pill>Confirmation only</Pill></td>
              <td colSpan={8} className="text-xs text-muted">A chip on a candidate, not a signal. 13F changes and the dark-pool share have no point-in-time history on file.</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="space-y-1 px-4 py-3 text-xs text-muted">
        <p>
          Each trade enters at the close after the signal, ends at the first close past the 2-ATR stop line or the 3-ATR target line or at its window's end, and pays a 0.5% round trip (<TestLink id={FAMILIES_ID}>{FAMILIES_ID}</TestLink>, <TestLink id={FLAGSHIP_ID}>the combination</TestLink>; {R.data.from} to {R.data.cutoff}, today's listings only). "vs average stock, weekly" is the figure the test judges: trades are grouped by the week they start, and the weeks are averaged, so one crowded week cannot dominate (a family can be ahead per trade and behind week by week). A family passes only if it beats the average qualifying stock by 2 standard errors in both halves, beats random entries, and survives a false-discovery check across all {R.bhFamily.members.length} swing tests at 10%.
        </p>
        <p>
          Checklist score (<TestLink id={CHECKLIST_ID}>{CHECKLIST_ID}</TestLink>): {verdictChecklist()}
        </p>
      </div>
    </div>
  );
}

function verdictChecklist(): string {
  const c = R.checklist;
  const b = c.bands as unknown as Array<{ band: string; rows: number; share: number | null; meanNet: number | null; hitRate: number | null }>;
  const top = c.top as unknown as ArmSummary;
  return `${c.verdict === "passed" ? "held on history" : "did not beat the average stock on history"}: its 20 highest scores each date made ${signed(top.full.meanNet, 2)} a trade after costs against ${signed(top.full.meanUniverse, 2)} for the average stock (t ${top.halves.map((h) => tFmt(h.vsUniverse.t)).join(" / ")} by half). By band: ${b.map((x) => `${x.band} ${signed(x.meanNet, 2)} (${pct(x.share, 1)} of stock-dates)`).join("; ")}. Against the fitted ensemble's list: ${signed(c.vsEnsemble.mean, 2)} a date (t ${tFmt(c.vsEnsemble.t)}).`;
}

/** The ensemble's own record: arms, engines, calibration, per-horizon verdicts. */
export function Swing2Record() {
  const L = ENS.L as unknown as ArmSummary;
  const U = ENS.U as unknown as ArmSummary;
  const row = (name: string, a: ArmSummary, verdict: string) => (
    <tr>
      <td className="min-w-56"><span className="font-medium">{name}</span></td>
      <td className="whitespace-nowrap"><Pill tone={verdict === "passed" ? "up" : "down"} dot>{verdict === "passed" ? "Held on history" : verdict}</Pill></td>
      <td className="num text-right">{a.full.dates}</td>
      <td className="num text-right">{signed(a.full.meanNet, 2)}</td>
      <td className="num text-right">{signed(a.full.meanUniverse, 2)}</td>
      <td className="num text-right">{signed(a.full.vsUniverse.mean, 2)} ({a.halves.map((h) => tFmt(h.vsUniverse.t)).join(" / ")})</td>
      <td className="num text-right">{signed(a.full.vsBaseline?.mean, 2)} ({a.halves.map((h) => tFmt(h.vsBaseline?.t)).join(" / ")})</td>
      <td className="num text-right">{a.pRandom?.toFixed(2) ?? "–"}</td>
      <td className="num text-right">{signed(a.holdout.vsUniverse.mean, 2)}</td>
      <td className="num text-right">{pct(a.hitRate)}</td>
      <td className="num whitespace-nowrap text-right">{summedRun(pct(a.worstFall, 0), a.worstFall)}; {a.longestLosingDates} dates</td>
    </tr>
  );
  const engines = ENS.engines as unknown as Array<{ id: string; aucUsed: number | null; monthsTrees: number; months: number }>;
  const cal = ENS.calibration as unknown as Array<{ meanP: number; rate: number; gap: number }>;
  const worstGap = cal.reduce((m, b) => Math.max(m, Math.abs(b.gap)), 0);
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="dt">
          <caption className="sr-only">The combined model's record on past data</caption>
          <thead>
            <tr>
              <th scope="col">List</th>
              <th scope="col">Standing</th>
              <th scope="col" className="text-right">Dates</th>
              <th scope="col" className="text-right">Net a trade</th>
              <th scope="col" className="text-right">Average stock</th>
              <th scope="col" className="text-right" title="Mean difference per date, with Newey-West t by half">vs average (t halves)</th>
              <th scope="col" className="text-right" title="Against the simple close-only model's own list">vs simple model (t halves)</th>
              <th scope="col" className="text-right">Random p</th>
              <th scope="col" className="text-right" title={`Dates from ${ENS.holdoutFrom}, held out`}>Last 12 months</th>
              <th scope="col" className="text-right">Target reached</th>
              <th scope="col" className="text-right" title="The deepest fall in the running sum of each date's average return against the average stock. A sum of returns, not an account balance, so it can pass −100%.">Worst run (summed)</th>
            </tr>
          </thead>
          <tbody>
            {row(`The page's list: top ${R2.top} of the ${R2.prescreen} read`, L, ENS.L.verdict)}
            {row("Research: top tenth if every chart could be read", U, ENS.U.verdict)}
          </tbody>
        </table>
      </div>
      <div className="space-y-1 px-4 py-3 text-xs text-muted">
        <p>
          Walk-forward, refitted monthly, purged and embargoed; out of sample from {ENS.scoredFrom} ({ENS.scoredRows.toLocaleString("en-US")} stock-dates); every return after a 0.5% round trip. All stocks reached the target first {pct(R.data.baseRate, 1)} of the time. The chances {ENS.calibrated ? "were calibrated within 3 points in every tenth" : `were off by up to ${(worstGap * 100).toFixed(1)} points in a tenth (the bar is 3)`}; ranking skill (AUC, 0.5 = none): ensemble {ENS.quality.ensemble.auc?.toFixed(2) ?? "–"}, simple model {ENS.quality.baseline.auc?.toFixed(2) ?? "–"}; engines {engines.map((e) => `${e.id} ${e.aucUsed?.toFixed(2) ?? "–"}${e.monthsTrees ? ` (trees in ${e.monthsTrees} of ${e.months} months)` : ""}`).join(", ")}.
        </p>
        <p>
          Per-asset chances (<TestLink id={HORIZONS_ID}>{HORIZONS_ID}</TestLink>): {HORIZON_ARMS.map((a) => `${a.label.charAt(0).toLowerCase()}${a.label.slice(1)}: ${horizonNote(a.verdict, a.kind)}`).join("; ")}.
        </p>
      </div>
    </div>
  );
}

/** The forward record of the ranking: every written list, graded at its window's end. */
export function Swing2Track() {
  const ask = useServerFn(loadSwing2);
  const { value, loading, failed } = useStoredRead<Swing2Answer>("swing2", () => ask(), (v) => !v.unavailable);
  if (loading && !value) return <Skeleton rows={4} label="Loading the ranking's record" />;
  // tabs33: a read that failed (or a store that did not answer) said "No list written yet."
  if ((failed && !value) || (value?.unavailable && !value.track?.length)) return <p className="p-4 text-sm text-muted" data-read-failed="">The ranking&apos;s record could not be read just now{value?.unavailable ? ` (${value.unavailable})` : ""}; reloading the page asks again.</p>;
  const track = value?.track ?? [];
  const t = value?.tally;
  if (!track.length) return <div className="p-4"><EmptyState title="No list written yet." reason={`The record starts with the first list after the tab ships: each session's top ${R2.top} are written before any later close exists and graded after ${R2.hold} sessions. Judged at ${JUDGE_SESSIONS} graded sessions.`} /></div>;
  return (
    <div>
      {t && (
        <p className="px-4 pt-3 text-sm">
          {t.sessions} session{t.sessions === 1 ? "" : "s"} written since {t.firstDay}; {t.gradedSessions} graded{t.picks ? `: ${pct(t.hitRate)} reached the target, ${pct(t.stopRate)} the stop, ${signed(t.meanNet, 2)} a trade after costs, ${signed(t.vsSpy.mean, 2)} against SPY (t ${tFmt(t.vsSpy.t)})${t.vsOthers.mean != null ? `, ${signed(t.vsOthers.mean, 2)} against the other stocks read` : ""}` : ""}. {t.verdict === "running" ? `Judged at ${JUDGE_SESSIONS} graded sessions.` : `Verdict: ${t.verdict}.`}
        </p>
      )}
      <p className="px-4 pt-2 text-sm text-muted">{v2Line(value?.tallyV2)} <TestLink id={ENSEMBLE_FORWARD_V2_ID}>{ENSEMBLE_FORWARD_V2_ID}</TestLink></p>
      {companionLine(value?.tallyV2, value?.companion) && <p className="px-4 pt-2 text-sm text-muted">{companionLine(value?.tallyV2, value?.companion)} <TestLink id={COMPANION_ID}>{COMPANION_ID}</TestLink></p>}
      <div className="overflow-auto" style={{ maxHeight: "50vh" }}>
        <table className="dt">
          <caption className="sr-only">Every written pick of the ranking and how it ended</caption>
          <thead><tr><th scope="col">Trading day</th><th scope="col">Ticker</th><th scope="col" className="text-right">Model's chance</th><th scope="col" className="text-right">Close then</th><th scope="col">Status</th><th scope="col" className="text-right">Net</th><th scope="col" className="text-right">SPY, same days</th></tr></thead>
          <tbody>
            {track.map((r) => (
              <tr key={`${r.day}-${r.s}`}>
                <td>{r.day}</td>
                <td><TickerLink symbol={r.s} /></td>
                <td className="num text-right">{pct(r.p)}</td>
                <td className="num text-right">{fmtPrice(r.close)}</td>
                <td>{r.status === "graded" ? `ended ${r.exitDay} (${r.how === "T" ? "target" : r.how === "S" ? "stop" : "window end"})` : r.status === "open" ? "open" : "no close stored"}</td>
                <td className="num text-right">{r.net == null ? tradeResultWord(r.status) : signed(r.net, 1)}</td>
                <td className="num text-right">{r.spy == null ? tradeResultWord(r.status) : signed(r.spy, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-2 text-xs text-muted">Forward record <TestLink id={ENSEMBLE_FORWARD_ID}>{ENSEMBLE_FORWARD_ID}</TestLink>: no survivorship and no look-ahead. The ranking moves under "Passed a test" only if this record and its history test both pass.</p>
    </div>
  );
}

/** Education only: the textbook rules, beside this page's own measured worst runs. No calculator, no account size. */
export function RiskFold() {
  const arms = [...(R.families.arms as unknown as FamArm[]), R.flagship as unknown as FamArm];
  const L = ENS.L as unknown as ArmSummary;
  return (
    <Fold summary="How traders size risk" hint="textbook rules, and this page's own worst runs" className="rounded-xl border border-border bg-surface">
      <p className="mb-2 text-sm">General education, not advice and not a recommendation for any account. This page does not know your finances and offers no sizing tool.</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>Textbooks commonly cap the loss on one trade at 0.5% to 1% of an account: the distance from entry to stop, times the number of shares, is kept under that.</li>
        <li>A common floor for reward to risk is 2 to 1. Every row on this page uses reference lines 3 usual daily ranges over and 2 under the entry, which is 1.5 to 1: below that floor.</li>
        <li>A trailing stop moves the stop up as the price rises and never down. The tests here use a fixed stop line checked on closes only.</li>
        <li>Positions in one sector tend to fall together. The table marks a sector that holds four or more of the top {R2.top}: closer to one bet than several.</li>
        <li>Plan for the worst run, not the average trade. Measured on this page's history (weekly sums of average excess returns, after costs): {arms.map((f) => `${f.id === "FLAG" ? "the combination" : f.name.toLowerCase()} ${pct(f.full.worstFall, 0)} with ${f.full.longestLosingWeeks ?? "–"} losing weeks in a row`).join("; ")}. The ranking's list: {pct(L.worstFall, 0)} at worst against the average stock, {L.longestLosingDates} losing dates in a row, and {pct(L.stopRate)} of its trades ended at the stop line.</li>
      </ul>
    </Fold>
  );
}
