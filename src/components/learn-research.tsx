// learn1: Sources > Research. What the models learned, in plain words: the winners and losers model's held-out test
// (report period only, after costs, with n and dates), which kind of model was kept and why, where its ratings held up
// and where they did not, and its live record. Every figure comes from the shipped result file or the store.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadResearch, type ResearchAnswer } from "@/lib/learn/rating.functions";
import { LaggardList } from "@/components/laggard-warning";
import { Learn5Findings, RatingReportCard } from "@/components/rating-report-card";
import { BuyTruthTable } from "@/components/buy-truth-table";

const pct = (x: number | null | undefined, d = 1) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);

export function LearnResearchView() {
  const ask = useServerFn(loadResearch);
  const [got, setGot] = useState<ResearchAnswer | null>(null);
  useEffect(() => {
    ask().then(setGot).catch(() => setGot({ results: null, live: null, verdict: null, unavailable: "The store could not be reached just now." }));
  }, [ask]);
  if (!got) return <p className="text-sm text-muted">Reading…</p>;
  const r = got.results;
  return (
    <>
    <BuyTruthTable />
    <RatingReportCard />
    <Learn5Findings />
    <section id="research" className="scroll-mt-28 space-y-3 rounded-xl border border-border bg-surface px-4 py-4">
      <h2 className="text-lg font-semibold">Winners and losers model</h2>
      {!r ? (
        <p className="text-sm text-muted">{got.unavailable}</p>
      ) : (
        <>
          <p className="text-sm text-muted">
            Model {r.version}, trained {r.generatedAt.slice(0, 10)} on {r.data.stocks.toLocaleString("en-US")} of today&apos;s listed US stocks (survivors only), {r.data.from} to {r.data.to}, {r.data.rows.toLocaleString("en-US")} stock-dates. Walk-forward, purged and embargoed; chances calibrated on a later fold; the kind of model and the rating cuts were chosen on an earlier period, and every figure below is from the later, untouched period, after costs.
          </p>
          {r.horizons.map((h) => (
            <div key={h.h} className="rounded-lg border border-border px-3 py-2 text-sm" data-research-horizon={h.h}>
              <p className="font-semibold">{h.h} sessions · kept: {h.chosen}{h.ensembleBeatBest ? " (the ensemble beat every single model)" : " (the ensemble did not beat it)"}</p>
              <p className="mt-1 text-xs text-muted">
                Held out {h.report.from} to {h.report.to}: {h.report.dates} dates, n={h.report.n.toLocaleString("en-US")}. AUC {h.report.auc?.toFixed(3) ?? "–"}; Brier {h.report.brier?.toFixed(4) ?? "–"} vs {h.report.brierBase?.toFixed(4) ?? "–"} for the base rate; top tenth minus bottom tenth {pct(h.report.spreadAfterCosts.mean, 2)} after costs (t {h.report.spreadAfterCosts.t?.toFixed(1) ?? "–"}), <span className={h.report.spreadAboveCosts ? "text-up" : "text-down"}>{h.report.spreadAboveCosts ? "above costs" : "not above costs"}</span>; top-tenth turnover {pct(h.report.topTurnover, 0)} a step. All stocks beat SPY after costs {pct(h.report.base, 0)} of the time.
              </p>
              <ul className="mt-1 space-y-0.5 text-xs">
                {h.report.bands.filter((b) => b.rating !== "HOLD").map((b) => (
                  <li key={b.rating}>
                    <span className="font-semibold">{b.rating}</span>: {b.n ? <>n={b.n.toLocaleString("en-US")}, {b.dates} dates, hit {pct(b.hit, 0)}, {pct(b.meanAfterCosts, 2)} after costs (t {b.t?.toFixed(1) ?? "–"}) · {b.heldUp ? <span className="text-up">held up</span> : <span className="text-down">did not hold up: shown as HOLD</span>}{b.failsIn.length ? <> · under 50% in {b.failsIn.join(", ")}</> : null}</> : "never called (no cut cleared its level on the earlier period)"}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-xs text-muted">
            Live: {got.live ? <>{got.live.rated.toLocaleString("en-US")} stocks rated on {got.live.day} ({Object.entries(got.live.counts).map(([k, v]) => `${v} ${k}`).join(", ")}; {got.live.heldBack} calls held back to HOLD).</> : "no ratings stored yet."} Forward record: {got.verdict ? `judged ${got.verdict.judgedOn}: ${got.verdict.verdict}` : "running, judged at 60 closed sessions or on 2027-06-30"} (register 2026-12-14-learn1-wl-model-forward).
          </p>
          <ChallengersBlock got={got} />
          <TradeLessBlock got={got} />
          <WhereAndAssetsBlock got={got} />
          <div className="space-y-1" data-research-laggards>
            <h3 className="text-base font-semibold">Likely laggards: the sell-side list&apos;s live record</h3>
            <LaggardList />
          </div>
        </>
      )}
    </section>
    </>
  );
}

function ChallengersBlock({ got }: { got: ResearchAnswer }) {
  const sv = got.survivor;
  return (
    <div className="space-y-2" data-research-challengers>
      <h3 className="text-base font-semibold">Challengers</h3>
      {!got.challengers?.length ? (
        <p className="text-xs text-muted">Not yet run.</p>
      ) : (
        <ul className="space-y-1 text-xs">
          {got.challengers.map((c) => (
            <li key={`${c.challenger}-${c.h}`} className="rounded-lg border border-border px-3 py-2">
              <span className="font-semibold">{c.challenger.toUpperCase()}, {c.h} sessions</span> ({c.inputs} inputs), held out {c.from} to {c.to}, n={c.n.toLocaleString("en-US")}: AUC {c.auc?.toFixed(3) ?? "–"} (the champion on the same rows {c.championAuc?.toFixed(3) ?? "–"}); top minus bottom tenth {pct(c.spreadAfterCosts.mean, 2)} after costs (t {c.spreadAfterCosts.t?.toFixed(1) ?? "–"}); log-loss gain over the champion {c.gain.mean?.toFixed(5) ?? "–"} (t {c.gain.t?.toFixed(1) ?? "–"}, {c.gain.dates} dates) ·{" "}
              <span className={c.passes ? "text-up" : "text-down"}>{c.passes ? "passed its model rule" : "did not pass its model rule"}</span>
              {c.heldUp.length ? <> · held up: {c.heldUp.join(", ")}</> : null}
              {c.top.length ? <span className="block text-muted">Most useful inputs on the earlier period: {c.top.slice(0, 5).map((t) => t.input).join(", ")}</span> : null}
            </li>
          ))}
        </ul>
      )}
      {got.promotion?.length ? <p className="text-xs">Promotion rule: {got.promotion.map((p) => `${p.h} sessions: ${p.promoted ? `${p.promoted.toUpperCase()} promoted (not live yet)` : "champion kept"}`).join("; ")}.</p> : null}
      <h3 className="text-base font-semibold">Survivorship check</h3>
      {sv?.horizons?.length ? (
        <ul className="space-y-0.5 text-xs">
          {sv.horizons.map((h) => (
            <li key={h.h}>
              {h.h} sessions, {sv.from} to {sv.to}: all names AUC {h.all.meanAuc?.toFixed(3) ?? "–"}, spread {pct(h.all.spreadAfterCosts.mean, 2)} after costs ({h.all.names.toLocaleString("en-US")} name-dates); still-trading names only AUC {h.survivors.meanAuc?.toFixed(3) ?? "–"}, spread {pct(h.survivors.spreadAfterCosts.mean, 2)} ·{" "}
              {h.flatters ? <span className="text-down">testing on survivors flatters these figures</span> : "no material flattering measured"}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">Not yet run.</p>
      )}
    </div>
  );
}

/** learn2: does trading less keep the edge after costs (register 2026-12-19-learn2-wl-trade-less-history). */
function TradeLessBlock({ got }: { got: ResearchAnswer }) {
  const t = got.tradeLess;
  const rule = (r: "H" | "M") => (r === "H" ? "enter the top tenth, keep while in the top third (checked weekly)" : "hold the top tenth, rebalanced monthly");
  return (
    <div className="space-y-2" data-research-trade-less>
      <h3 className="text-base font-semibold">Trading less</h3>
      {!t ? (
        <p className="text-xs text-muted">Not yet run.</p>
      ) : (
        <>
          <p className="text-xs text-muted">
            {t.inputs} inputs, {t.stocks.toLocaleString("en-US")} US stocks (survivors only), {t.from} to {t.to}; cleaned first: {t.cleaned.foreignLeftOut} foreign listings left out, {t.cleaned.badPrintDays} bad prints removed, {t.cleaned.seriesCut} series cut at a split error, {t.cleaned.keptYahoo} kept on the second source where the two disagreed. Each stock pays its own cost (0.5% to 1% a round trip) on every trade. Untouched later period only. {t.auc.map((a) => `${a.h} sessions: AUC ${a.auc?.toFixed(3) ?? "–"}`).join("; ")}.
          </p>
          <ul className="space-y-0.5 text-xs">
            {t.arms.map((a) => (
              <li key={`${a.h}-${a.rule}-${a.side}`}>
                <span className="font-semibold">{a.side} list, {a.h} sessions</span>, {rule(a.rule)}: {a.side === "BUY" ? "beat SPY by" : "trailed SPY by"} {pct(a.annualNet, 1)} a year after costs (t {a.t?.toFixed(1) ?? "–"}, {a.periods} periods {a.from} to {a.to}, about {a.held?.toFixed(0) ?? "–"} names, {a.turnoverYear?.toFixed(1) ?? "–"} turnovers a year) ·{" "}
                <span className={a.passes ? "text-up" : "text-down"}>{a.passes ? "cleared costs" : "did not clear costs"}</span>
                {a.passes && a.failsIn.length ? <> · abstains in {a.failsIn.join(", ")}</> : null}
              </li>
            ))}
          </ul>
          <p className="text-xs">{t.passed.length ? `Cleared costs: ${t.passed.join(", ")}. These need a live input path and their own forward record before any rating changes.` : "None cleared costs: every rating stays HOLD, no reliable call."}</p>
          {t.screen ? (
            <p className="text-xs text-muted" data-research-split-screen>
              Split check ({t.screen.registerId}): a price jump counts as a split error only where the second source disagrees or it equals a stored split. Of the whole-number jumps both sources cover, {t.screen.real} were real moves and {t.screen.errors} errors, so such jumps are kept: {t.screen.keptBack.toLocaleString("en-US")} stock-days the first screen cut are back{t.screen.abvxKept ? " (ABVX's 2025-07-23 rise among them)" : ""}, and {t.screen.cutMore.toLocaleString("en-US")} it let through are cut (stored splits the prices had not applied).
            </p>
          ) : null}
          {t.repair ? (
            <p className="text-xs text-muted" data-research-split-repair>
              Split repair (version {t.repair.version}, run {t.repair.runId}, not a test): where the prices step by the size of a stored split within 2 sessions of it, every earlier close is put on the same basis and the repair is logged with its source, day and factor; the stored prices are not changed. It fixed {t.repair.steps} steps in {t.repair.series} series, including the {t.repair.splitRecordBefore} days in {t.repair.splitRecordSeriesBefore} series the split check had cut ({t.repair.splitRecordAfter} remain), and brings back {t.repair.daysBack.toLocaleString("en-US")} stock-days. On the {t.repair.yahooSteps} repaired days Yahoo also covers, Yahoo's move agrees with the repaired one on {t.repair.yahooStepsAgree}{t.repair.aapl ? " (AAPL's 2014-06-09 and 2020-08-31 among them)" : ""}. The results above were run before the repair; no registered result was re-scored.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/** learn3: where the SELL list's edge sits (2026-12-20-learn3-laggard-where) and the trend rule on other assets (2026-12-20-learn3-asset-trend). */
const CELL_WORDS: Record<string, string> = { EARN: "after an earnings reaction 5+ points above SPY", INSIDER: "after a second insider purchase in 30 days", SHORT: "after days to cover fell a quarter" };
const FEATURE_WORDS: Record<string, string> = { earnGap: "earnings reactions", insiderBuys30: "insider purchases", siChange: "short-interest changes" };

function EventsBlock({ e }: { e: NonNullable<ResearchAnswer["events"]> }) {
  const tested = e.cells.filter((c) => c.verdict !== "too few months");
  const few = [...new Set(e.cells.filter((c) => c.verdict === "too few months").map((c) => c.cell))];
  const ins = e.coverage.find((c) => c.feature === "insiderBuys30");
  return (
    <>
      <p data-research-workbench>
        <span className="font-semibold">Indicator workbench</span> (run {e.runId}): each stock&apos;s checked prices joined with its events, every value dated by the first session it was public. {e.coverage.map((c) => `${FEATURE_WORDS[c.feature] ?? c.feature}: ${c.stamps.toLocaleString("en-US")} in ${c.series.toLocaleString("en-US")} stocks${c.first ? `, ${c.first.slice(0, 4)} to ${c.last?.slice(0, 4)}` : ""}`).join("; ")}. No value is dated before it was public ({e.coverage.reduce((p, c) => p + c.lookAhead, 0)} found). Analyst upgrades have no dated history in the stores, so they are not tested.
      </p>
      <p data-research-events>
        <span className="font-semibold">Event signals</span> (one family, corrected across its cells; how much the stocks beat SPY after costs over the sessions held, the mean of each entry month, held-out years): {tested.map((c) => `${CELL_WORDS[c.cell] ?? c.cell}, ${c.h} sessions: ${pct(c.meanMonthly, 1)} (t ${c.t?.toFixed(1) ?? "–"}, ${c.heldFrom} to ${c.heldTo})`).join("; ")}.{few.length ? ` Too few months to test: ${few.map((c) => CELL_WORDS[c] ?? c).join(", ")}${ins ? ` (the stores hold ${ins.stamps.toLocaleString("en-US")} insider purchase records for these stocks, from ${ins.first?.slice(0, 7) ?? "–"})` : ""}.` : ""}{" "}
        {e.passed.length ? <span className="text-up">Passed: {e.passed.join(", ")}.</span> : <span className="text-down">None passed, so no event signal is shown on the boards.</span>}
        {e.combined ? <> The combined score (those events plus 6-month strength, ranked equally, monthly top tenth): {pct(e.combined.annualNet, 1)} a year after costs (t {e.combined.t?.toFixed(1) ?? "–"}, {e.combined.heldFrom} to {e.combined.heldTo}): <span className={e.combined.verdict === "passed" ? "text-up" : "text-down"}>{e.combined.verdict}</span>.</> : null}
      </p>
    </>
  );
}

function WhereAndAssetsBlock({ got }: { got: ResearchAnswer }) {
  const w = got.laggardWhere, a = got.assetTrend;
  if (!w && !a && !got.events) return null;
  const size = w?.cells.filter((c) => c.id.startsWith("size:")) ?? [];
  const best = w?.cells.filter((c) => c.id.startsWith("sector:") && c.inFamily).sort((x, y) => (y.t ?? -9) - (x.t ?? -9))[0];
  return (
    <div className="space-y-1 text-xs" data-research-where>
      {w ? (
        <p>
          <span className="font-semibold">Where the SELL list&apos;s edge sits</span> (how far each part trailed SPY a year after costs, 120 sessions, monthly): {size.map((c) => `${c.id.slice(5)} trading size ${pct(c.annualNet, 1)} (t ${c.t?.toFixed(1) ?? "–"})`).join(", ")}{best ? `; strongest sector ${best.id.slice(7)} ${pct(best.annualNet, 1)} (t ${best.t?.toFixed(1) ?? "–"})` : ""}.{" "}
          {w.passed.length ? <span className="text-up">Cleared the correction across {w.family} cells: {w.passed.join(", ")} (report only).</span> : <span className="text-down">No cell clears the correction across {w.family} cells, so the list is not narrowed.</span>}
        </p>
      ) : null}
      {a ? (
        <p>
          <span className="font-semibold">Trend rule on other assets</span> (12-month trend, long when up and short when down, checked monthly, after costs, held-out years): {a.classes.map((c) => `${c.name} ${pct(c.annualNet, 1)} a year (t ${c.t?.toFixed(1) ?? "–"}, ${c.heldFrom} to ${c.heldTo})`).join("; ")}.{" "}
          {a.passed.length ? <span className="text-up">Passed: {a.passed.join(", ")}.</span> : <span className="text-down">None passed, so no trend rating is shown.</span>}
        </p>
      ) : null}
      {got.events ? <EventsBlock e={got.events} /> : null}
    </div>
  );
}
