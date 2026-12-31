// The Picks tab's plain answer, why-cards, calibration charts, live record and history months, and the model cards on
// the Model page (brief picks-models, 2026-12-07). Every figure is read from a stored results file or the database
// board; a missing figure shows "–". Nothing here is a forecast unless its registered test passed.
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Fold } from "@/components/ui/fold";
import { Pill, type PillTone } from "@/components/ui/pill";
import type { PicksBoard, PickReading } from "@/lib/picks.functions";
import { READINGS, type PicksResults } from "@/lib/picks-engine";
import { picksModelsResults } from "@/lib/picks-models-results";
import { COMBINED_ID, MODEL_CARDS, OUTLOOK_HARNESS_ID, PICKS_HARNESS_ID, combinedMargin, directionLine, liveRows, picksVerdictLine, trustOf, verdictOf, type Trust } from "@/lib/picks-models";
import type { RegisteredTest } from "@/lib/model.functions";
import { driversHistory } from "@/lib/drivers-results";
import { squeezeV2History } from "@/lib/squeeze-v2-results";
import { catalystSizeResults } from "@/lib/catalyst-size-results";
import { sentimentGaugesResults } from "@/lib/sentiment-gauges-results";
import { picksEngineResults } from "@/lib/picks-engine-results";
import { upgradeResults } from "@/lib/model-upgrade-results";
import { COMBINED_STEADY, MOVES_STEADY } from "@/lib/tests3/round3d";
import { bigMoveAnswer, boostLine, regimeLine, upgradeVerdict, BIG_MOVE_ID, BOOST_ID, REGIME_ID } from "@/lib/model-upgrade";
import { AnswerLine } from "@/components/ui/answer-line";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";

const DASH = "–";
const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? DASH : `${(x * 100).toFixed(d)}%`);
const signed = (x: number | null | undefined, d = 2) => fmtSignedPct(x, d, DASH);
const tText = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? DASH : x.toFixed(1));
const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : DASH);
const monthName = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return Number.isFinite(y) && Number.isFinite(mo) ? new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : m;
};

const TRUST_TONE: Record<Trust, PillTone> = {
  "passed a registered test": "up",
  "passed in part": "accent",
  "tested, no edge": "muted",
  "test void": "muted",
  untested: "muted",
  "still being graded": "muted",
};
export function TrustPill({ trust }: { trust: Trust }) {
  return (
    <Pill tone={TRUST_TONE[trust]} dot title="How far to trust it: only a registered test that passed counts as evidence.">
      {trust}
    </Pill>
  );
}

const R = picksModelsResults;
const U = upgradeResults;
const HISTORY_SOURCE = `History files: picks re-test ${day(R.picks.generatedAt)}, combined model ${day(R.combined.generatedAt)}, outlook re-test ${day(R.outlook.generatedAt)} (scripts/backtest-picks-models.mjs).`;

/** The one-line answer that leads the Picks tab, generated from the stored results only. */
export function PicksAnswer({ history }: { history: PicksResults }) {
  const line = picksVerdictLine(R, history.verdicts);
  const anyPass = history.verdicts.buy === "PASS ON HISTORY" && verdictOf(R.picks) === "passed";
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs uppercase tracking-wider text-muted">Will these stocks go up or down?</p>
        <TrustPill trust={anyPass ? "passed a registered test" : "tested, no edge"} />
      </div>
      <p className="mt-1 text-base font-semibold">{line}</p>
      <Fold summary="The three re-tests behind this line" hint="registered before any outcome" className="mt-2" inset>
        <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
          {[R.picks, R.outlook, R.combined].map((r) => (
            <li key={r.registerId}>
              <span className="font-mono">{r.registerId}</span>: <span className="text-fg">{verdictOf(r) ?? "not yet run"}</span>. {r.headline}
              {r.why.length ? ` Why: ${r.why.join("; ")}.` : ""}
            </li>
          ))}
          <li>{R.picks.trials?.words ?? ""}</li>
        </ul>
        <p className="mt-1 text-xs text-muted">{HISTORY_SOURCE}</p>
      </Fold>
    </div>
  );
}

/** Each reading's own one-reading test (from the engine's history file): did a list sorted on it alone beat the average? */
const singleStatus = (id: string, side: "buy" | "avoid"): Trust => {
  const s = picksEngineResults.singles.find((x) => x.id === id);
  if (!s) return "untested";
  return (side === "buy" ? s.buyClears : s.avoidClears) ? "passed a registered test" : "tested, no edge";
};

/** The why-card: the plain answer first, then which inputs set the rank, each input's own test, and each model's test. */
export function WhyCard({ side, readings, engineVerdict }: { side: "buy" | "avoid"; readings: PickReading[]; engineVerdict: string }) {
  const harness = verdictOf(R.picks);
  const d = directionLine(side, engineVerdict, harness);
  const comb = verdictOf(R.combined);
  const top = [...readings].sort((a, b) => (side === "buy" ? b.push - a.push : a.push - b.push)).slice(0, 3);
  return (
    <div className="rounded-md border border-border p-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs uppercase tracking-wider text-muted">Up or down?</span>
        <TrustPill trust={d.trust} />
      </div>
      <p className="mt-1">{d.answer}</p>
      <Fold summary="Why it is here, and what each part was tested to show" hint="inputs and their tests" className="mt-1">
        <p className="text-xs text-muted">{top.length ? `What moved its rank most: ${top.map((r) => READINGS.find((x) => x.id === r.id)?.label ?? r.label).join("; ")}.` : "The readings behind this rank were not stored."}</p>
        <ul className="mt-1 space-y-1 text-xs">
          {READINGS.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-2">
              <span>{r.label}</span>
              <span className="text-muted" title="Sorting every stock on this reading alone, did the top (or bottom) 20 beat (or trail) the average stock in both halves of history?">
                on its own: {singleStatus(r.id, side)}
              </span>
            </li>
          ))}
        </ul>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted">
          <li>The nine together (2026-12-02-picks-engine): {engineVerdict === "PASS ON HISTORY" ? "passed on history" : "no edge on history"}. At a 0.5% trading cost ({PICKS_HARNESS_ID}): {harness ?? "not yet run"}.</li>
          <li>
            Combined model of the signals that did pass ({COMBINED_ID}): {comb ?? "not yet run"}{combinedMargin(R.combined)}. It answers a different question (a jump of 25% within 10 sessions) and does not choose these lists.
          </li>
        </ul>
      </Fold>
    </div>
  );
}

/** Calibration: the picks score by group (did the top group beat the average more often?) and the combined model's chances. */
export function CalibrationCharts() {
  const groups = R.picks.calibration.map((g) => ({ g: `${g.group}`, beat: g.beat == null ? null : g.beat * 100 }));
  const base = R.picks.ranking?.baseRate;
  const buckets = (R.combined.vsBase?.buckets ?? []).map((b, k) => ({ k: `${k + 1}`, said: b.meanP == null ? null : b.meanP * 100, happened: b.rate == null ? null : b.rate * 100 }));
  const allBeat = R.picks.calibration.reduce((s, g) => s + (g.beat ?? 0) * g.n, 0) / Math.max(1, R.picks.calibration.reduce((s, g) => s + g.n, 0));
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-base font-semibold">When the model said more, did more happen?</h3>
      <p className="mt-1 text-sm text-muted">Two checks on past data, out of sample. Read them as: a model worth trusting has bars that climb from left to right.</p>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <figure className="min-w-0">
          <figcaption className="text-sm font-medium">Picks score: share of stocks that beat the average stock next month, by score group (1 = lowest tenth, 10 = highest)</figcaption>
          {groups.length ? (
            <div className="mt-2 h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={groups} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis dataKey="g" tick={{ fontSize: 10, fill: "var(--color-muted)" }} />
                  <YAxis width={36} domain={[40, 55]} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(x: number) => `${x}%`} />
                  <Tooltip formatter={(v) => [`${Number(v).toFixed(1)}%`, "beat the average"]} labelFormatter={(l) => `score group ${l}`} />
                  <ReferenceLine y={allBeat * 100} stroke="var(--color-muted)" strokeDasharray="4 3" />
                  <Bar dataKey="beat" fill="var(--color-primary)" isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">{DASH} Not scored yet.</p>
          )}
          <p className="mt-1 text-xs text-muted">
            Flat bars mean the score cannot tell winners from losers: the top group beat the average {pct(R.picks.calibration.at(-1)?.beat)} of the time, the bottom group {pct(R.picks.calibration[0]?.beat)}, all stocks {pct(allBeat)} (dashed line; under half because a few big winners pull the average up). Before cost. {R.picks.from ?? DASH} to {R.picks.to ?? DASH}, survivors only.{base != null ? ` After a 0.5% round trip, a stock picked at random beat the average ${pct(base)} of the time.` : ""}
          </p>
        </figure>
        <figure className="min-w-0">
          <figcaption className="text-sm font-medium">Combined model: when it said X% for a 25% jump within 10 trading days, how often it happened (ten groups)</figcaption>
          {buckets.length ? (
            <div className="mt-2 h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={buckets} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis dataKey="k" tick={{ fontSize: 10, fill: "var(--color-muted)" }} />
                  <YAxis width={36} tick={{ fontSize: 10, fill: "var(--color-muted)" }} tickFormatter={(x: number) => `${x}%`} />
                  <Tooltip formatter={(v, n) => [`${Number(v).toFixed(1)}%`, n === "said" ? "said" : "happened"]} labelFormatter={(l) => `group ${l}`} />
                  <Line dataKey="said" stroke="var(--color-muted)" strokeDasharray="4 3" dot={false} isAnimationActive={false} />
                  <Line dataKey="happened" stroke="var(--color-primary)" dot isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">{DASH} Not scored yet.</p>
          )}
          <p className="mt-1 text-xs text-muted">
            Dashed: what it said; solid: what happened. Verdict: {verdictOf(R.combined) ?? "not yet run"}{combinedMargin(R.combined)}; calibration slope {tText(R.combined.vsBase?.calibration.slope)} (1 is perfect). {COMBINED_STEADY} It was tested for a 25% rise against squeeze v2 alone, not against the stock's recent swing; the same inputs also flag big falls, so it is not a call on direction, and for a 25% move either way they added nothing to recent swing ({upgradeVerdict(U.bigMove) ?? "not yet run"}, {BIG_MOVE_ID}). {R.combined.predictedFrom ?? DASH} to {R.combined.predictedTo ?? DASH}, survivors only.
          </p>
        </figure>
      </div>
      <p className="mt-2 text-xs text-muted">{HISTORY_SOURCE}</p>
    </section>
  );
}

/** The live record, month by month: the list after the stored cost and after a 0.5% round trip, the average stock, SPY. */
export function LiveRecordMonthly({ board }: { board: PicksBoard | null }) {
  const rows = liveRows(board?.tally?.buyMonths ?? [], board?.spy ?? null);
  const hasHalf = rows.some((r) => r.listAtHalf != null);
  const hasSpy = rows.some((r) => r.spy != null);
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-base font-semibold">The live record, month by month</h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-muted">No live month has been graded yet, so there is nothing to compare. A month is graded once the next month-end's prices exist.</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[20rem] text-left text-xs">
            <thead className="uppercase tracking-wider text-muted">
              <tr>
                <th className="py-1 pr-2 font-medium">Month</th>
                <th className="px-2 py-1 text-right font-medium" title="The highest-ranked list, equal amounts, after 0.10% of every amount traded">List</th>
                {hasHalf && <th className="px-2 py-1 text-right font-medium" title="The same list after a 0.5% round trip, the cost every model on the site is judged at">List, 0.5% cost</th>}
                <th className="px-2 py-1 text-right font-medium" title="Every stock the model scored, equal amounts: the base rate a pick has to beat">Average stock</th>
                {hasSpy && <th className="px-2 py-1 text-right font-medium" title="SPY month-end to month-end, from closes another step stored">SPY</th>}
                <th className="py-1 pl-2 text-right font-medium" title="List minus the average stock">Ahead?</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {rows.map((r) => {
                const net = (r.listAtHalf ?? r.list) - r.average;
                return (
                  <tr key={r.month} className="border-t border-border">
                    <td className="py-1 pr-2 font-sans">{/^\d{4}-\d{2}$/.test(r.month) ? monthName(r.month) : r.month}</td>
                    <td className="px-2 py-1 text-right">{signed(r.list)}</td>
                    {hasHalf && <td className="px-2 py-1 text-right">{signed(r.listAtHalf)}</td>}
                    <td className="px-2 py-1 text-right">{signed(r.average)}</td>
                    {hasSpy && <td className="px-2 py-1 text-right">{signed(r.spy)}</td>}
                    <td className={`py-1 pl-2 text-right ${toneOfText(signed(net))}`}>{signed(net)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-xs text-muted">
        Graded months from the site's own record. SPY: {board?.spy ? `daily closes stored by the Explosive weekly record, through ${board.spy.day}` : `${DASH} (not stored yet)`}; a month it does not cover shows {DASH}. "Ahead?" uses the 0.5% cost where it is known. A handful of months says nothing either way.
      </p>
    </section>
  );
}

/** The history test's months, year by year, sortable and filterable: the list after a 0.5% round trip vs the average stock. */
export function HistoryMonths() {
  const [sort, setSort] = useState<"new" | "old" | "best" | "worst">("new");
  const [only, setOnly] = useState<"all" | "behind" | "ahead">("all");
  const years = useMemo(() => {
    const by = new Map<string, { list: number; average: number; months: number; ahead: number }>();
    for (const m of R.picks.monthly) {
      const y = m.month.slice(0, 4);
      const a = by.get(y) ?? { list: 1, average: 1, months: 0, ahead: 0 };
      a.list *= 1 + m.list;
      a.average *= 1 + m.average;
      a.months++;
      if (m.list > m.average) a.ahead++;
      by.set(y, a);
    }
    return [...by].map(([year, a]) => ({ year, list: a.list - 1, average: a.average - 1, gap: a.list - a.average, months: a.months, ahead: a.ahead }));
  }, []);
  const shown = years
    .filter((y) => (only === "all" ? true : only === "ahead" ? y.gap > 0 : y.gap <= 0))
    .sort((a, b) => (sort === "new" ? b.year.localeCompare(a.year) : sort === "old" ? a.year.localeCompare(b.year) : sort === "best" ? b.gap - a.gap : a.gap - b.gap));
  if (!years.length) return null;
  return (
    <Fold summary="Every past year of the history test" hint={`${years.length} years, after a 0.5% round trip`} className="rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap gap-2 text-xs">
        <label className="flex items-center gap-1">
          Sort
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="min-h-11 rounded border border-border bg-surface px-2 sm:min-h-0">
            <option value="new">newest first</option>
            <option value="old">oldest first</option>
            <option value="best">list furthest ahead</option>
            <option value="worst">list furthest behind</option>
          </select>
        </label>
        <label className="flex items-center gap-1">
          Show
          <select value={only} onChange={(e) => setOnly(e.target.value as typeof only)} className="min-h-11 rounded border border-border bg-surface px-2 sm:min-h-0">
            <option value="all">every year</option>
            <option value="ahead">years the list was ahead</option>
            <option value="behind">years the list was behind</option>
          </select>
        </label>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[20rem] text-left text-xs">
          <thead className="uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-2 font-medium">Year</th>
              <th className="px-2 py-1 text-right font-medium" title="The 20 highest-ranked stocks, after a 0.5% round trip, compounded over the year's months">List</th>
              <th className="px-2 py-1 text-right font-medium" title="Every scored stock in equal amounts: what picking nothing gives">Average stock</th>
              <th className="px-2 py-1 text-right font-medium">Ahead?</th>
              <th className="py-1 pl-2 text-right font-medium" title="Months in the year the list beat the average stock">Months ahead</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {shown.map((y) => (
              <tr key={y.year} className="border-t border-border">
                <td className="py-1 pr-2">{y.year}</td>
                <td className="px-2 py-1 text-right">{signed(y.list, 1)}</td>
                <td className="px-2 py-1 text-right">{signed(y.average, 1)}</td>
                <td className={`px-2 py-1 text-right ${y.gap >= 0 ? "text-up" : "text-down"}`}>{signed(y.gap, 1)}</td>
                <td className="py-1 pl-2 text-right">
                  {y.ahead} of {y.months}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        {R.picks.headline} Companies that failed are missing from this history, which flatters both columns. {HISTORY_SOURCE}
      </p>
    </Fold>
  );
}

// ------------------------------------------------------------------ model cards (Model page)

const LAST_EVALUATED: Record<string, string | null> = {
  "2026-12-02-picks-engine": picksEngineResults.generatedAt,
  [PICKS_HARNESS_ID]: R.picks.generatedAt,
  "2026-12-07-drivers-ensemble-history": driversHistory.generatedAt,
  [OUTLOOK_HARNESS_ID]: R.outlook.generatedAt,
  "2026-12-07-squeeze-v2-history": squeezeV2History.generatedAt,
  "2026-12-07-catalyst-size-history": catalystSizeResults.generatedAt,
  "2026-12-07-sentiment-gauges-history": sentimentGaugesResults.generatedAt,
  [COMBINED_ID]: R.combined.generatedAt,
  [BIG_MOVE_ID]: upgradeResults.bigMove.generatedAt,
  [BOOST_ID]: upgradeResults.boost.generatedAt,
  [REGIME_ID]: upgradeResults.regime.generatedAt,
};

/** Every model the site shows: what it predicts, its inputs, how it is trained, its tests and their verdicts. */
export function ModelCards({ tests }: { tests: RegisteredTest[] | null }) {
  const byId = new Map((tests ?? []).map((t) => [t.id, t]));
  return (
    <section id="model-cards" className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Model cards</h2>
      <p className="mt-1 text-sm text-muted">Every model the site uses, in one place. Status is each test's verdict read from its results file; a model is only a forecast where a test passed.</p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {MODEL_CARDS.map((m) => {
          const verdicts = m.testIds.map((id) => byId.get(id)?.verdict ?? null);
          const best: Trust = verdicts.includes("passed") ? "passed a registered test" : verdicts.includes("passed in part") ? "passed in part" : verdicts.includes("running") && !verdicts.some((v) => v === "did not pass") ? "still being graded" : verdicts.includes("did not pass") ? "tested, no edge" : tests ? "untested" : "untested";
          return (
            <article key={m.id} className="rounded-lg border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{m.name}</h3>
                {tests ? <TrustPill trust={best} /> : <Pill tone="muted">loading the register</Pill>}
              </div>
              <dl className="mt-2 space-y-1">
                <div>
                  <dt className="inline text-muted">Predicts: </dt>
                  <dd className="inline">{m.predicts}</dd>
                </div>
                <div>
                  <dt className="inline text-muted">Inputs: </dt>
                  <dd className="inline">{m.inputs}</dd>
                </div>
                <div>
                  <dt className="inline text-muted">Training window: </dt>
                  <dd className="inline">{m.training}</dd>
                </div>
              </dl>
              <ul className="mt-2 space-y-1 text-xs">
                {m.testIds.map((id) => {
                  const t = byId.get(id);
                  // tabs43: while the register is read each test line holds about a typical result's height (the results
                  // landed 60 to 340 px per test, median 120, and the cards grew 278 -> 764 px: model/cards 0.095 wide,
                  // live check 51640437766), so the cards below move far less when they arrive.
                  return (
                    <li key={id} className={tests ? undefined : "min-h-24"}>
                      <span className="font-mono">{id}</span>: <span className="font-medium">{t ? trustOf(t.verdict) : DASH}</span>
                      <span className="text-muted"> · last evaluated {day(LAST_EVALUATED[id] ?? null)}</span>
                      {t?.said ? <span className="block text-muted">{t.said}</span> : null}
                    </li>
                  );
                })}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ the 2026-12-07 model upgrades (brief models3)


/**
 * The three upgrades registered 2026-12-07, each led by its plain answer. The big-move chance gets the shared answer
 * line (never up or down: it is about size) and its calibration chart only when its test passed; a failed or
 * undecided one is one plain line.
 */
export function ModelUpgrades() {
  const big = upgradeVerdict(U.bigMove);
  const ans = bigMoveAnswer(U.bigMove);
  const buckets = (U.bigMove.vsBase?.buckets ?? []).map((b, k) => ({ k: `${k + 1}`, said: b.meanP == null ? null : b.meanP * 100, happened: b.rate == null ? null : b.rate * 100 }));
  const tried = [U.bigMove, U.boost, U.regime];
  return (
    <section id="model-upgrades" className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-base font-semibold">Three new model tests (registered 2026-12-07)</h3>
      <div className="mt-2 space-y-3">
        {big === "passed" ? (
          <AnswerLine
            label="A 25% move either way within 10 sessions"
            lean="none"
            trust="passed"
            sentence={ans.answer}
            source="squeeze-v2 rows, catalyst size, Under $10 rule (scripts/backtest-models3.mjs)"
            asOf={day(U.bigMove.generatedAt)}
          />
        ) : (
          <p className="text-sm">
            <span className="font-medium">A 25% move either way: </span>
            {ans.answer} {MOVES_STEADY}
          </p>
        )}
        {big === "passed" && buckets.length ? (
          <figure className="min-w-0">
            <figcaption className="text-sm font-medium">When it said X% for a 25% move either way, how often it happened (ten groups)</figcaption>
            <div className="mt-2 h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={buckets} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis dataKey="k" tick={{ fontSize: 11, fill: "var(--color-muted)" }} />
                  <YAxis width={36} tick={{ fontSize: 11, fill: "var(--color-muted)" }} tickFormatter={(x: number) => `${x}%`} />
                  <Tooltip formatter={(v, n) => [`${Number(v).toFixed(1)}%`, n === "said" ? "said" : "happened"]} labelFormatter={(l) => `group ${l}`} />
                  <Line dataKey="said" stroke="var(--color-muted)" strokeDasharray="4 3" dot={false} isAnimationActive={false} />
                  <Line dataKey="happened" stroke="var(--color-primary)" dot isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-1 text-xs text-muted">
              Dashed: what it said; solid: what happened. Calibration slope {tText(U.bigMove.vsBase?.calibration.slope)} (1 is perfect). {U.bigMove.predictedFrom ?? DASH} to {U.bigMove.predictedTo ?? DASH}, survivors only (companies that died are missing, which hides some falls). Live record: none kept yet, so no figure here is confirmed on new data.
            </p>
          </figure>
        ) : null}
        <p className="text-sm">
          <span className="font-medium">Picks from boosted trees: </span>
          {boostLine(U.boost)} The list on this tab is unchanged.
        </p>
        <p className="text-sm">
          <span className="font-medium">Does the combined chance depend on the market? </span>
          {regimeLine(U.regime)}
        </p>
      </div>
      <Fold summary="The three tests in full" hint="registered before any outcome" className="mt-2" inset>
        <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
          {tried.map((r) => (
            <li key={r.registerId}>
              <span className="font-mono">{r.registerId}</span>: <span className="text-fg">{upgradeVerdict(r) ?? "not yet run"}</span>. {r.headline}
              {r.why.length ? ` Why: ${r.why.join("; ")}.` : ""} {r.trials?.words ?? ""}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-muted">Not a re-test of the market's own prices: the prediction-market corrections (favourite-longshot, shrinking toward the middle) were already tested and failed (2026-12-01-polymarket-shrink, 2026-12-02-kalshi-longshot-fills, 2026-12-02-archive-discover-confirm), so they were not tried again.</p>
      </Fold>
    </section>
  );
}
