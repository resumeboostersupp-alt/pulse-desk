import { PhoneList } from "@/components/ui/phone-list";
import { fmtSigned } from "@/components/ui/format";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { testAnchor } from "@/lib/palette";
import { WANT_EVENT } from "@/lib/go-event";
import { View, ViewBar, usePageView } from "@/components/ui/page-views";
import { ModelCards } from "@/components/picks-models";
import { ModelScorecard } from "@/components/model-scorecard";
import { useServerFn } from "@tanstack/react-start";
import { loadConnections, loadSourceHistoryView, type SourceHistoryView, loadModelRecord, loadRegister, type ConnReport, type ModelRecord, type Parts, type RegisteredTest, type SourceRecord, type Verdict } from "@/lib/model.functions";
import { isFailed, loadOutsideRecord, type Failed } from "@/lib/bets.functions";
import type { OutsideRecord } from "@/lib/outside-ledger.server";
import { AGREE_WITHIN, AUDIT_MIN, AUDIT_Z, CLOSING_SOON_MS, EXCHANGES_AGREE, FAIR_SPREAD, FIRM_SPREAD, RECORD_MIN, STALE_QUOTE_MS, THIN_SPREAD, TIER_BADGE, TIER_MEANING, type Tier } from "@/lib/predict";
import { accuracy, type AccuracyBand, type AccuracyCorrection, type AccuracyVenue } from "@/lib/accuracy-results";
import { fieldCoherence } from "@/lib/field-coherence-results";
import { kalshiFills } from "@/lib/kalshi-fills-results";
import { archiveAtlas } from "@/lib/archive-atlas-results";
import { SOURCES_MISSING, SOURCES_USED, type SourceGap } from "@/lib/sources";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { RegisterLead } from "@/components/proof-tabs";
import { Status } from "@/components/ui/status";
import { Pill, type PillTone } from "@/components/ui/pill";
import { KIND_MEANING, kindOf, type SourceKind } from "@/components/ui/source-kind";
import { ENOUGH_QUESTIONS, NOT_YET } from "@/lib/outside-observe";
import { STOP_BLOCKS } from "@/lib/outside-ledger";
import { loadExams, type ExamRecord as ExamData } from "@/lib/exam-ledger.functions";
import { ExamRecord } from "@/components/exam-record";
import { TestDetailView } from "@/components/test-figures";
import { RangeCoverageChart, ScoreboardChart } from "@/components/accuracy-charts";
import { SourceWatchBlock } from "@/components/sources";
import { verdictIs } from "@/lib/test-ledger";
import { cautionFor } from "@/lib/buytest/cautions";
import { TestLink } from "@/components/ui/site-link";
import { askedAgain, clockNote } from "@/lib/filings/clock-notes";

// The site's predictive model on one page: how a prediction is made, how accurate the price has been, what the
// registered tests found, every outside source's track record, the forward paper record and what data is missing.
// Every figure below is read from a generated results file, the register, or the database. Nothing is typed in.

/** The register entry that is the first audit of Kalshi's own prices (its archive), shown on the Kalshi line. */
const KALSHI_AUDIT_TEST = "2026-12-02-archive-calibration-atlas";

const cents = (x: number) => Math.round(x * 100);
const in100 = (x: number) => (x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0);
const num = (x: number, d = 3) => (Number.isFinite(x) ? x.toFixed(d) : "—");
const whole = (x: number) => (Number.isFinite(x) ? Math.round(x).toLocaleString("en-US") : "—");
const signed = (x: number, d = 3) => fmtSigned(x, d);
const day = (iso: string | null | undefined) => (iso ? String(iso).slice(0, 10) : "—");
const minutes = (ms: number) => Math.round(ms / 60000);

type Loaded<T> = T | undefined | "failed";

/** The audit read enough settled bets on this exchange, and was not cut short, to say anything. */
const kalshiAudited = (v: AccuracyVenue) => v.bets >= AUDIT_MIN && !v.refused;

const ATLAS_HORIZON: Record<string, string> = { "1d": "A day ahead", "7d": "A week ahead", "30d": "A month ahead", G: "An hour before the game", S: "Shortly before the close" };
const ATLAS_ORDER = ["S", "G", "1d", "7d", "30d"];
const rank = (h: string) => (ATLAS_ORDER.includes(h) ? ATLAS_ORDER.indexOf(h) : ATLAS_ORDER.length);

/**
 * Kalshi's record from its own trade history (the archive atlas, a descriptive record with no pass or fail): its
 * category-by-horizon rows pooled, weighted by rows, so every figure is the file's own arithmetic. A bet can appear
 * at more than one horizon, so these are price-and-outcome rows, not separate bets.
 */
const KALSHI_RECORD = (() => {
  const rows = archiveAtlas.mustAlsoReport.logLossAndBrierByCategoryAndHorizon.filter((r) => r.exchange === "kalshi" && r.markets > 0 && r.brier != null && r.logLoss != null);
  const by = new Map<string, { rows: number; brier: number; logLoss: number }>();
  for (const r of rows) {
    const h = by.get(r.horizon) ?? { rows: 0, brier: 0, logLoss: 0 };
    h.rows += r.markets;
    h.brier += (r.brier ?? 0) * r.markets;
    h.logLoss += (r.logLoss ?? 0) * r.markets;
    by.set(r.horizon, h);
  }
  const horizons = [...by]
    .map(([horizon, h]) => ({ horizon, rows: h.rows, brier: h.brier / h.rows, logLoss: h.logLoss / h.rows }))
    .sort((a, b) => rank(a.horizon) - rank(b.horizon));
  const total = horizons.reduce((a, h) => a + h.rows, 0);
  const shown = archiveAtlas.cells.filter((c) => c.shown && c.exchange === "kalshi");
  return {
    rows: total,
    brier: total ? horizons.reduce((a, h) => a + h.brier * h.rows, 0) / total : NaN,
    logLoss: total ? horizons.reduce((a, h) => a + h.logLoss * h.rows, 0) / total : NaN,
    horizons,
    from: archiveAtlas.archiveDateRange.kalshiAnchors.firstAnchor,
    to: archiveAtlas.archiveDateRange.kalshiAnchors.lastAnchor,
    shown: shown.length,
    wide: shown.filter((c) => c.z != null && Math.abs(c.z) >= 2).length,
    luck: archiveAtlas.placebo.meanShareAbsZOver2,
  };
})();

/** The line that Polymarket's archive failed its data check and was not scored, from the atlas's integrity gate. */
const polymarketArchiveLine = () => {
  const g = archiveAtlas.integrityGate;
  return g.overallPass
    ? null
    : `Polymarket's archive failed its data check and was not scored: in ${(100 * (1 - g.winnerShare)).toFixed(1)}% of ${whole(g.markets)} settled Polymarket markets the last trades did not clearly match the declared winner (the labelled winner traded at 90 cents or more at the end in ${(100 * g.winnerShare).toFixed(1)}%), short of the standard fixed before any outcome was read.`;
};

/** One server read with loading, failed and retry; `ok` decides whether the answer is usable. */
function useRead<T>(read: () => Promise<T>, ok: (x: T) => boolean): [Loaded<T>, () => void] {
  const [value, setValue] = useState<Loaded<T>>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setValue(undefined);
    read()
      .then((x) => live && setValue(ok(x) ? x : "failed"))
      .catch(() => live && setValue("failed"));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, attempt]);
  return [value, () => setAttempt((n) => n + 1)];
}

function Retry({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="ml-1 inline-flex min-h-11 items-center rounded-md border border-border px-3 text-primary hover:bg-surface-2">
      Try again
    </button>
  );
}

/** A section: the heading, one headline sentence, and the detail below it. */
function Section({ id, eyebrow, title, headline, children }: { id: string; eyebrow: string; title: string; headline: ReactNode; children: ReactNode }) {
  return (
    <Panel id={id} label={title}>
      <PanelHeader eyebrow={eyebrow} title={title} />
      <p className="px-4 pt-3 text-base sm:px-5">{headline}</p>
      <div className="space-y-3 px-4 pb-4 pt-3 sm:px-5">{children}</div>
    </Panel>
  );
}

function Figure({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-bg px-3 py-2">
      <p className="text-xs text-muted">{label}</p>
      <p className="font-mono text-lg font-semibold">{value}</p>
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ the page

export function ModelPage() {
  const fetchRegister = useServerFn(loadRegister);
  const fetchModel = useServerFn(loadModelRecord);
  const fetchForward = useServerFn(loadOutsideRecord);
  const [register, retryRegister] = useRead<RegisteredTest[] | null>(fetchRegister, (x) => Array.isArray(x));
  // null from loadModelRecord means the table is not there yet (or the database could not be read): an empty state.
  const [model, retryModel] = useRead<ModelRecord | null>(fetchModel, () => true);
  const [forward, retryForward] = useRead<OutsideRecord | Failed>(fetchForward, (x) => x != null && !isFailed(x));

  const tests = Array.isArray(register) ? register : null;
  const poly = accuracy.polymarket;

  const { all: longView } = usePageView();
  return (
    <div className="min-w-0 space-y-4">
      <Panel tone="accent" label="The model">
        <PanelHeader as="h1" tone="accent" eyebrow="The model" title="What this site predicts, and how good it is">
          How the site's chances are set, how often they came true, and which ideas passed a test.
        </PanelHeader>
        <Fold summary="The short version" hint="price, tests and accuracy" className="mx-4 mt-3 sm:mx-5" inset>
          {[accuracy.polymarket, accuracy.kalshi].some((v) => v.corrections.some((c) => c.id === v.use && c.pass && c.shifts.all != null)) || fieldCoherence.pass
            ? "The stated chance on every question starts from the exchange's price, adjusted only where a correction passed a registered test."
            : "The stated chance on every question is the exchange's own price."}{" "}
          {tests ? ledgerSummary(tests) : "The register of tests is loading below."}{" "}
          On {whole(poly.bets)} settled Polymarket bets the price scored a Brier of {num(poly.brier)}
          {kalshiAudited(accuracy.kalshi)
            ? `; on ${whole(accuracy.kalshi.bets)} settled Kalshi bets, ${num(accuracy.kalshi.brier)}.`
            : KALSHI_RECORD.rows
              ? `; on ${whole(KALSHI_RECORD.rows)} Kalshi price-and-outcome rows from its own trade history (bets dated ${KALSHI_RECORD.from.slice(0, 7)} to ${KALSHI_RECORD.to.slice(0, 7)}), ${num(KALSHI_RECORD.brier)}.`
              : "; Kalshi's prices are not yet audited."}
        </Fold>
        {/* nav2: the sub-tab bar under this header replaces these links; they stay on "Everything", the long view. */}
        <nav aria-label="Sections" hidden={!longView} className={longView ? "flex flex-wrap gap-x-1 px-2 py-1 text-sm sm:px-3" : undefined}>
          {[
            ["model-how", "How it's made"],
            ["model-scorecard", "Scorecard"],
            ["model-cards", "Model cards"],
            ["model-accuracy", "Accuracy"],
            ["model-tests", "Tests"],
            ["model-sources", "Sources' record"],
            ["model-forward", "Paper record"],
            ["model-data", "Data"],
          ].map(([id, label]) => (
            <a key={id} href={`#${id}`} className="inline-flex min-h-11 items-center rounded-md px-2 text-primary hover:bg-surface-2">
              {label}
            </a>
          ))}
        </nav>
      </Panel>

      <ViewBar />
      {/* tabs26: the lead's place on a phone while the register is read (it landed about 780 px tall above the scorecard and
          pushed it off the screen: 0.28, live check 50776002164). tabs43: and on a wider screen too, where it held nothing
          and landed 418 px tall (model/scorecard 0.135, model/all 0.116 wide, live check 51640437766). */}
      <View k="scorecard">{register === undefined ? <div className="max-sm:min-h-[49rem] sm:min-h-[26rem]" data-lead-held="" aria-hidden="true" /> : <RegisterLead forModel given={register} />}</View>
      <View k="how"><HowSection /></View>
      <View k="scorecard"><ModelScorecard tests={tests} /></View>
      <View k="cards"><ModelCards tests={tests} /></View>
      <View k="accuracy" className="space-y-4">
      <AccuracySection tests={tests} />
      <ExamSection />
      </View>
      <View k="tests"><TestsSection register={register} onRetry={retryRegister} /></View>
      <View k="sources"><TrackSection model={model} onRetry={retryModel} /></View>
      <View k="forward"><ForwardSection forward={forward} onRetry={retryForward} /></View>
      <View k="data"><DataSection /></View>

      <p className="px-1 text-xs text-muted">The site gives no personal advice and places no trades. Every figure on this page is read from a results file, the register of tests, or the database.</p>
    </div>
  );
}

// ------------------------------------------------------------------ (1) how a prediction is made

const TIERS: Tier[] = ["thin or stale", "contested", "well supported", "price only"];

/** The weekly exams of the site's own mortgage and gas models against the crowd, scored as each week settles. */
function ExamSection() {
  const fetchExams = useServerFn(loadExams);
  const [exams, setExams] = useState<ExamData>();
  useEffect(() => {
    fetchExams().then(setExams).catch(() => setExams({ summaries: [], unavailable: "The exam record could not be loaded." }));
  }, [fetchExams]);
  return <ExamRecord summaries={exams?.summaries} unavailable={exams?.unavailable} />;
}

function HowSection() {
  const venues: Array<[string, AccuracyVenue]> = [["Polymarket", accuracy.polymarket], ["Kalshi", accuracy.kalshi]];
  const tried = venues.flatMap(([name, v]) => v.corrections.map((c) => ({ name, c })));
  // The same rule as predict.ts auditedChance: only a passed correction for the whole exchange (shifts.all) is applied.
  const applied = venues.filter(([, v]) => v.corrections.some((c) => c.id === v.use && c.pass && c.shifts.all != null)).map(([name]) => name);
  const adjustments = [...(applied.length ? [`on ${applied.join(" and ")} by a correction`] : []), ...(fieldCoherence.pass ? ["in Polymarket fields by scaling the prices to add up to 100"] : [])];
  return (
    <Section
      id="model-how"
      eyebrow="1 · Method"
      title="How a prediction is made"
      headline={
        adjustments.length
          ? `The chance shown is the exchange's price, adjusted ${adjustments.join(", and ")} that passed a registered test; outside sources are shown beside it and never change it.`
          : "The chance shown is the exchange's own price, unchanged: no correction has passed its registered test. Outside sources are shown beside it and never change it."
      }
    >
      <Fold summary="Step by step" hint="pick, chance, quote, other exchange, outside sources, audit, record" inset>
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>
          <span className="font-medium">The pick.</span> Where exactly one of several outcomes wins, the pick is the highest-priced one. Otherwise it is "Yes" when the price is 50 in 100 or more, "No" below, so a long shot at 3 reads as "No, 97 in 100".
        </li>
        <li>
          <span className="font-medium">The chance.</span> The price (the middle of what buyers bid and sellers ask, or the last trade). A correction is applied only after a test registered in advance shows it beats the price on bets it was not fitted to.{" "}
          {tried.length ? `${tried.length} ${tried.length === 1 ? "has" : "have"} been tried: ${tried.filter((x) => x.c.pass).length} passed.` : ""} Scaling a field so its prices add up to 100 was tested too: {fieldCoherence.pass ? "it passed and is applied on Polymarket fields." : "it did not pass, so it is not applied."}
        </li>
        <li>
          <span className="font-medium">The quote.</span> Buyers and sellers within {cents(FIRM_SPREAD)} cents of each other is a firm quote; up to {cents(FAIR_SPREAD)} cents is fairly firm; wider than {cents(THIN_SPREAD)} cents is too loose to stand behind. A stored quote older than {minutes(STALE_QUOTE_MS)} minutes, or a question closing within {minutes(CLOSING_SOON_MS)} minutes, makes the price shaky.
        </li>
        <li>
          <span className="font-medium">The other exchange.</span> When Kalshi and Polymarket list the same bet word for word, the other's middle is shown; within {cents(EXCHANGES_AGREE)} points, the two agree.
        </li>
        <li>
          <span className="font-medium">Outside sources.</span> A figure from another market for the same outcome (options, futures, bookmakers, other betting sites) agrees when it is under {cents(AGREE_WITHIN)} points from the price. Rating models, base rates (how often something like this happened before) and background are shown as context; they never move the confidence level.
        </li>
        <li>
          <span className="font-medium">The audit.</span> How often bets priced like this one came true, shown when at least {AUDIT_MIN} audited bets sit in its price band, and flagged when the gap is wider than chance ({AUDIT_Z} standard errors, a measure of how far a gap is from what luck alone would give).
        </li>
        <li>
          <span className="font-medium">This site's own record.</span> How its own settled predictions at this level came out, once at least {RECORD_MIN} have settled.
        </li>
      </ol>
      </Fold>
      <Fold summary="The four confidence levels" hint="checked in this order; the first that holds" inset>
        <ul className="space-y-2">
          {TIERS.map((t) => (
            <li key={t} className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
              <span className="shrink-0">
                <Pill tone={TIER_BADGE[t].tone} dot>
                  {TIER_BADGE[t].label}
                </Pill>
              </span>
              <span className="text-muted">{TIER_MEANING[t]}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">A confidence level says how firmly the price is backed, not that the pick will come true.</p>
      </Fold>
    </Section>
  );
}

// ------------------------------------------------------------------ (2) how accurate the price has been

const CORRECTION_NAME: Record<string, string> = {
  recalibrated: "Stretch or shrink every price by one fitted curve",
  "by-category": "A separate shift for each category of question",
};

function BandTable({ bands, caption }: { bands: AccuracyBand[]; caption: string }) {
  return (
    <table className="w-full table-fixed text-left text-sm">
      <caption className="pb-2 text-left text-xs text-muted">{caption}</caption>
      <thead className="text-xs text-muted">
        <tr>
          <th className="py-1 pr-2 font-medium">Priced</th>
          <th className="py-1 pr-2 text-right font-medium">Avg price</th>
          <th className="py-1 pr-2 text-right font-medium">Came true</th>
          <th className="py-1 text-right font-medium">Bets</th>
        </tr>
      </thead>
      <tbody className="font-mono text-xs">
        {bands.map((b) => {
          const few = b.n < AUDIT_MIN;
          const wide = !few && Math.abs(b.z) >= AUDIT_Z;
          return (
            <tr key={`${b.from}-${b.to}`} className="border-t border-border">
              <td className="py-1.5 pr-2 font-sans">
                {cents(b.from)}–{cents(b.to)}
              </td>
              <td className="py-1.5 pr-2 text-right">{b.n ? in100(b.said) : "—"}</td>
              <td className={`py-1.5 pr-2 text-right ${wide ? "text-down" : ""}`}>
                {b.n ? in100(b.came) : "—"}
                {wide && <span className="sr-only"> (gap wider than chance)</span>}
                {wide && <span aria-hidden="true">*</span>}
              </td>
              <td className={`py-1.5 text-right ${few ? "text-muted" : ""}`}>{whole(b.n)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CorrectionList({ corrections }: { corrections: AccuracyCorrection[] }) {
  if (!corrections.length) return <p className="text-muted">No correction was tried.</p>;
  return (
    <ul className="space-y-2">
      {corrections.map((c) => (
        <li key={c.id} className="rounded-lg border border-border px-3 py-2">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{CORRECTION_NAME[c.id] ?? c.id}</span>
            <Pill tone={c.pass ? "up" : "muted"} dot>
              {c.pass ? "Passed" : "Did not pass"}
            </Pill>
          </p>
          <p className="mt-1 text-xs text-muted">
            Log loss saved against the plain price, per bet (the price's log loss minus the correction's, so above zero would mean the correction did better): checking half {signed(c.check.mean, 4)} (t {num(c.check.t, 1)}, {whole(c.check.bets)} bets); test half {signed(c.test.mean, 4)} (t {num(c.test.t, 1)}, {whole(c.test.bets)} bets). Placebo (the correction turned the wrong way round, which must not look like a gain): {c.placebo.pass ? "it looked like a gain too, so a pass would not count" : "it did not look like a gain, as it should not"} (t {num(c.placebo.check, 1)} and {num(c.placebo.test, 1)}).
          </p>
        </li>
      ))}
    </ul>
  );
}

function AccuracySection({ tests }: { tests: RegisteredTest[] | null }) {
  const p = accuracy.polymarket;
  const k = accuracy.kalshi;
  const kalshiTest = tests?.find((t) => t.id === KALSHI_AUDIT_TEST) ?? null;
  const fills = kalshiFills;
  const fillsPass = fills.armA.pass || fills.armB.pass;
  const kAudited = kalshiAudited(k);
  const kr = KALSHI_RECORD;
  const polyArchive = polymarketArchiveLine();
  const readable = p.bands.filter((b) => b.n >= AUDIT_MIN);
  const wideBands = readable.filter((b) => Math.abs(b.z) >= AUDIT_Z).length;
  return (
    <Section
      id="model-accuracy"
      eyebrow="2 · Accuracy"
      title="How accurate the price has been"
      headline={`On ${whole(p.bets)} settled Polymarket bets (${day(p.from)} to ${day(p.to)}), the price scored a Brier of ${num(p.brier)}; in ${readable.length - wideBands} of ${readable.length} price bands with ${AUDIT_MIN}+ bets, how often bets came true was within chance of their price. ${
        kAudited
          ? `Kalshi was audited on ${whole(k.bets)} bets.`
          : kr.rows
            ? `Kalshi's own trade history gives ${whole(kr.rows)} price-and-outcome rows (bets dated ${kr.from.slice(0, 7)} to ${kr.to.slice(0, 7)}), where its price scored a Brier of ${num(kr.brier)}.`
            : "Kalshi is not yet audited."
      }`}
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Figure label="Polymarket bets" value={whole(p.bets)} note={`${day(p.from)} to ${day(p.to)}`} />
        <Figure label="Brier score" value={num(p.brier)} note="0 is perfect" />
        <Figure label="Log loss" value={num(p.priceLogLoss)} note="lower is better" />
        {kAudited || !kr.rows ? (
          <Figure label="Kalshi bets read" value={whole(k.bets)} note={k.refused ? "audit cut short" : undefined} />
        ) : (
          <Figure label="Kalshi Brier, its archive" value={num(kr.brier)} note={`${whole(kr.rows)} rows`} />
        )}
      </div>
      <Fold summary="What the scores mean" inset>
        <p>
          <span className="font-medium">Brier score:</span> the average of (chance minus what happened) squared, where what happened is 1 or 0. Zero is perfect; always saying 50 in 100 scores 0.25.
        </p>
        <p className="mt-2">
          <span className="font-medium">Log loss:</span> like the Brier score, but it punishes a confident miss much harder. Lower is better.
        </p>
        <p className="mt-2 text-muted">
          The bets were split by date into three thirds: one to fit corrections ({whole(p.teach.bets)} bets, {day(p.teach.from)} to {day(p.teach.to)}), one to check them ({whole(p.check.bets)}, {day(p.check.from)} to {day(p.check.to)}) and one held back to test them ({whole(p.test.bets)}, {day(p.test.from)} to {day(p.test.to)}). The test is registered as {accuracy.registerId}; results generated {day(accuracy.generatedAt)}.
        </p>
      </Fold>
      <Fold summary="Polymarket: priced against came true, by price band" hint={`${p.bands.filter((b) => b.n >= AUDIT_MIN).length} bands with ${AUDIT_MIN}+ bets`} inset>
        <BandTable bands={p.bands} caption={`Prices and outcomes in 100s. * marks a gap wider than chance (${AUDIT_Z} standard errors, with several bets on one question counted as one group since they settle together). Bands under ${AUDIT_MIN} bets are too few to read.`} />
      </Fold>
      <Fold summary="Corrections tried on the price" hint={`${p.corrections.filter((c) => c.pass).length} of ${p.corrections.length} passed`} inset>
        <CorrectionList corrections={p.corrections} />
      </Fold>
      <div className="rounded-lg border border-border bg-bg px-3 py-2 text-sm">
        <p className="font-medium">Kalshi</p>
        <p className="mt-1 text-muted">
          {kAudited
            ? `Audited on ${whole(k.bets)} settled bets, ${day(k.from)} to ${day(k.to)}.`
            : `The live audit read ${whole(k.bets)} settled ${k.bets === 1 ? "bet" : "bets"}${k.refused ? ` before ${k.refused}` : ""}, too few to say anything.`}{" "}
          {kr.rows ? (
            <>
              Its record comes from its own trade history instead{kalshiTest ? `, registered ${kalshiTest.date} as ${verdictIs(kalshiTest.verdict, "descriptive record") ? "a descriptive record with no pass or fail" : `a test (${kalshiTest.verdict})`}` : ""}: on {whole(kr.rows)} price-and-outcome rows, bets whose scheduled date (the game's start, or the date the question names) fell from {day(kr.from)} to {day(kr.to)}, the price read a fixed time before that date scored a Brier of {num(kr.brier)} and a log loss of {num(kr.logLoss)}. A bet can be read at more than one time before that date, so rows are not separate bets.
            </>
          ) : kalshiTest ? (
            <>
              An audit on Kalshi's own trade history is registered ({kalshiTest.date}): "{kalshiTest.claim}" {verdictIs(kalshiTest.verdict, "see results file") ? "Its results are not in yet." : `It reads: ${kalshiTest.verdict}.`}
            </>
          ) : tests ? (
            "An audit on Kalshi's own trade history is registered; its entry could not be read here."
          ) : null}
        </p>
        {kr.rows > 0 && (
          <Fold summary="Kalshi: by how far ahead the price was read" hint={`${kr.horizons.length} horizons`} className="-mx-4 mt-1">
            <table className="w-full table-fixed text-left text-sm">
              <caption className="pb-2 text-left text-xs text-muted">Brier and log loss of the price, pooled over every kind of question, weighted by rows. Lower is better.</caption>
              <thead className="text-xs text-muted">
                <tr>
                  <th className="w-2/5 py-1 pr-2 font-medium">Read</th>
                  <th className="py-1 pr-2 text-right font-medium">Rows</th>
                  <th className="py-1 pr-2 text-right font-medium">Brier</th>
                  <th className="py-1 text-right font-medium">Log loss</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {kr.horizons.map((h) => (
                  <tr key={h.horizon} className="border-t border-border">
                    <td className="py-1.5 pr-2 font-sans">{ATLAS_HORIZON[h.horizon] ?? h.horizon}</td>
                    <td className="py-1.5 pr-2 text-right">{whole(h.rows)}</td>
                    <td className="py-1.5 pr-2 text-right">{num(h.brier)}</td>
                    <td className="py-1.5 text-right">{num(h.logLoss)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted">
              Of the {kr.shown} groups shown (a kind of question, how far ahead, and a price band), {kr.wide} had a gap between price and how often bets came true wider than two standard errors{kr.luck != null ? `; on made-up outcomes drawn at exactly the price, ${(kr.luck * 100).toFixed(1)}% of groups would by luck alone` : ""}. Each group's table is under "Can anything predict these bets better than the price?" on the betting tabs. The trades are a third party's collection, not checked against the exchange. Registered as {archiveAtlas.registerId}; results generated {day(archiveAtlas.generatedAt)}.
            </p>
          </Fold>
        )}
        <Fold summary="A related test on Kalshi trades" hint={fillsPass ? "passed" : "did not pass"} className="-mx-4 mt-1">
          <p>
            Registered {fills.registered}. Read {whole(fills.archive.tradeRows)} Kalshi trades from {day(fills.archive.firstTrade)} to {day(fills.archive.lastTrade)}, asking whether cheap "yes" fills come true less often than their price, and whether the other side of them pays after fees.
          </p>
          <p className="mt-2 text-muted">(A) {fills.armA.verdict}</p>
          <p className="mt-2 text-muted">(B) {fills.armB.verdict}</p>
        </Fold>
      </div>
      {polyArchive && <p className="text-xs text-muted">{polyArchive}</p>}
    </Section>
  );
}

// ------------------------------------------------------------------ (3) the registered tests

type Bucket = "passed" | "part" | "failed" | "too few" | "void" | "record" | "open" | "unrun";
const BUCKETS: Array<{ id: Bucket | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "passed", label: "Passed" },
  { id: "part", label: "Passed in part" },
  { id: "failed", label: "Did not pass" },
  { id: "too few", label: "Too few to tell" },
  { id: "void", label: "Void, withdrawn or closed" },
  { id: "record", label: "Records" },
  { id: "open", label: "Running" },
  { id: "unrun", label: "Not yet run" },
];
/** Each verdict's list and pill; the verdict itself is read from the test's results file through the ledger. */
const VERDICT_PILL: Record<Verdict, { bucket: Bucket; tone: PillTone; label: string }> = {
  passed: { bucket: "passed", tone: "up", label: "Passed" },
  "passed in part": { bucket: "part", tone: "up", label: "Passed in part" },
  "did not pass": { bucket: "failed", tone: "muted", label: "Did not pass" },
  "too few to tell": { bucket: "too few", tone: "accent", label: "Too few to tell" },
  void: { bucket: "void", tone: "muted", label: "Void: decided nothing" },
  withdrawn: { bucket: "void", tone: "muted", label: "Withdrawn" },
  "descriptive record": { bucket: "record", tone: "accent", label: "Record, no pass or fail" },
  running: { bucket: "open", tone: "muted", label: "Running" },
  "not yet run": { bucket: "unrun", tone: "muted", label: "Not yet run" },
  "will not be run": { bucket: "void", tone: "muted", label: "Will not be run" },
  "see results file": { bucket: "open", tone: "muted", label: "Not settled yet" },
};
const VERDICT_MEANING: Partial<Record<Verdict, string>> = {
  "passed in part": "Its pass rule was met for some parts (asset classes, horizons or candidates) and not others; which ones is listed here, from its results file.",
  void: "Its own check of its method failed, so it decided nothing either way.",
  withdrawn: "A later entry found a fault in its measure and withdrew its result.",
  "descriptive record": "Published whatever it shows: a record with no pass or fail.",
  running: "A forward record: it fills over time and decides nothing until its count is reached.",
  "will not be run": "Closed without a run, because what it needs is not held. Neither a pass nor a fail; it still counts as a try where many tests are corrected for.",
  "not yet run": "Written down, with its pass rule, before any data was read; it has not been run yet, so it has decided nothing.",
};

const bucketOf = (t: RegisteredTest): Bucket => VERDICT_PILL[t.verdict]?.bucket ?? "open";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "A and B" / "A, B and C". */
const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The register in one sentence: each verdict counted, passes named, and for each part-pass the parts that passed. */
function ledgerSummary(tests: RegisteredTest[]): string {
  const of = (v: Verdict) => tests.filter((t) => verdictIs(t.verdict, v));
  const passed = of("passed");
  const part = of("passed in part");
  const rest = [
    of("did not pass").length ? `${of("did not pass").length} did not pass` : "",
    of("too few to tell").length ? `${plural(of("too few to tell").length, "was", "were")} too few to tell` : "",
    of("void").length ? `${of("void").length} decided nothing (void: the test's own check failed)` : "",
    of("withdrawn").length ? `${plural(of("withdrawn").length, "was", "were")} withdrawn` : "",
    of("descriptive record").length ? `${plural(of("descriptive record").length, "is a descriptive record", "are descriptive records")} with no pass or fail` : "",
    of("running").length ? `${plural(of("running").length, "is a forward record", "are forward records")} still running` : "",
    of("not yet run").length ? `${plural(of("not yet run").length, "is written down but not yet run", "are written down but not yet run")}` : "",
    of("will not be run").length ? `${of("will not be run").length} will not be run` : "",
    of("see results file").length ? `${of("see results file").length} cannot be settled from ${of("see results file").length === 1 ? "its file" : "their files"}` : "",
  ].filter(Boolean);
  const parts = [
    passed.length ? `${passed.length} passed (${passed.map((t) => t.name ?? t.claim.replace(/\.$/, "")).join("; ")})` : "none passed outright",
    part.length ? `${part.length} passed in part (${part.map((t) => `${t.name ?? t.claim.replace(/\.$/, "")}: for ${t.parts?.passed.join("; ") ?? "see the test"} only`).join(". ")})` : "",
  ].filter(Boolean);
  return `Of ${tests.length} tests registered before their data was read, ${parts.join("; ")}; ${andList(rest)}.`;
}

function PartsLine({ parts }: { parts: Parts }) {
  return (
    <div className="mt-2 space-y-1">
      <p>
        <span className="font-medium text-up">Passed for:</span> {parts.passed.join("; ")}.
      </p>
      {parts.not.map((g) => (
        <p key={g.verdict} className="text-muted">
          <span className="font-medium">{g.verdict.charAt(0).toUpperCase() + g.verdict.slice(1)}:</span> {g.items.join("; ")}.
        </p>
      ))}
    </div>
  );
}

/** How many tests the list shows before "Show more" (passes first). */
const TESTS_STEP = 40;

function TestsSection({ register, onRetry }: { register: Loaded<RegisteredTest[] | null>; onRetry: () => void }) {
  const [show, setShow] = useState<Bucket | "all">("all");
  const tests = Array.isArray(register) ? register : null;
  const ordered = useMemo(() => {
    if (!tests) return [];
    // Newest first (the register keeps newest last), with passes, then part-passes, pinned to the top.
    const rows = tests.map((t, i) => ({ t, i, b: bucketOf(t) }));
    const pin = (b: Bucket) => (b === "passed" ? 0 : b === "part" ? 1 : 2);
    return rows.sort((a, b) => pin(a.b) - pin(b.b) || b.t.date.localeCompare(a.t.date) || b.i - a.i);
  }, [tests]);
  const counts = useMemo(() => {
    const c: Record<Bucket, number> = { passed: 0, part: 0, failed: 0, "too few": 0, void: 0, record: 0, open: 0, unrun: 0 };
    for (const r of ordered) c[r.b] += 1;
    return c;
  }, [ordered]);
  const listed = ordered.filter((r) => show === "all" || r.b === show);
  // tabs9: the page was 66,000 words (every test's text in the page). The passes lead, the first TESTS_STEP rows
  // show, and "Show more" adds the rest; a link to a test further down (#test-<id>) shows enough to include it.
  const [limit, setLimit] = useState(TESTS_STEP);
  // tabs27: a link to one test also opens the phone's short list, or the test it names would be hidden there.
  const [linked, setLinked] = useState(false);
  useEffect(() => {
    const want = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (typeof id !== "string" || !id.startsWith("test-")) return;
      const at = ordered.findIndex((r) => testAnchor(r.t.id) === id);
      if (at >= 0) {
        setLinked(true);
        setShow("all");
        setLimit((l) => Math.max(l, at + 1));
      }
    };
    window.addEventListener(WANT_EVENT, want);
    return () => window.removeEventListener(WANT_EVENT, want);
  }, [ordered]);
  const visible = listed.slice(0, limit);
  const moreTests = listed.length > visible.length ? (
    <button type="button" onClick={() => setLimit((l) => l + TESTS_STEP * 2)} className="mt-2 min-h-11 rounded-full border border-border px-4 text-sm text-muted hover:bg-surface-2" data-tests-more="">
      Show {Math.min(TESTS_STEP * 2, listed.length - visible.length)} more of {listed.length} ({listed.length - visible.length} not shown)
    </button>
  ) : null;

  // tabs44: the three read sections hold 40rem on a phone while they read (130 px, then 1,127 to 4,702 px: the page's
  // footer line was pushed off the screen, model/forward, model/sources and model/tests 0.068 each, live check 51689189383).
  if (register === undefined)
    return (
      <Panel id="model-tests" label="What has passed, and what has not" className="max-sm:min-h-[40rem]">
        <PanelHeader eyebrow="3 · Tests" title="What has passed, and what has not" />
        <Status kind="loading">Reading the register of tests…</Status>
      </Panel>
    );
  if (!tests)
    return (
      <Panel id="model-tests" label="What has passed, and what has not">
        <PanelHeader eyebrow="3 · Tests" title="What has passed, and what has not" />
        <Status kind="error">
          The register of tests could not be read just now. <Retry onClick={onRetry} />
        </Status>
      </Panel>
    );
  return (
    <Section
      id="model-tests"
      eyebrow="3 · Tests"
      title="What has passed, and what has not"
      headline={`${tests.length} registered: ${counts.passed} passed, ${counts.part} passed in part, ${counts.failed} did not pass, ${counts["too few"]} too few to tell, ${counts.void} void or withdrawn, ${counts.record} ${counts.record === 1 ? "record" : "records"} with no pass or fail, ${tests.filter((t) => verdictIs(t.verdict, "running")).length} running, ${counts.unrun} not yet run${tests.some((t) => verdictIs(t.verdict, "see results file")) ? `, ${tests.filter((t) => verdictIs(t.verdict, "see results file")).length} not settled from ${tests.filter((t) => verdictIs(t.verdict, "see results file")).length === 1 ? "its file" : "their files"}` : ""}. Each test was written down, with its pass rule, before its data was read.`}
    >
      <div role="group" aria-label="Show tests" className="flex flex-wrap gap-2">
        {BUCKETS.map((b) => {
          const n = b.id === "all" ? tests.length : counts[b.id];
          const on = show === b.id;
          return (
            <button
              key={b.id}
              type="button"
              aria-pressed={on}
              onClick={() => setShow(b.id)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm ${on ? "border-primary bg-primary/10 text-primary" : "border-border text-muted hover:bg-surface-2"}`}
            >
              {b.label} <span className="font-mono text-xs">{n}</span>
            </button>
          );
        })}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <ScoreboardChart tests={tests} />
        <RangeCoverageChart />
      </div>
      {visible.length === 0 ? (
        <p className="py-2 text-sm text-muted">No test is in this list.</p>
      ) : (
        <PhoneList key={show} open={linked} first={8} total={visible.length} noun="tests here" className="divide-y divide-border rounded-lg border border-border" after={moreTests}>
          {visible.map(({ t, b }) => (
            <li key={t.id} className={b === "passed" || b === "part" ? "bg-up/5" : undefined}>
              <TestFold
                id={t.id}
                summary={
                  <span className="flex flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <Pill tone={VERDICT_PILL[t.verdict].tone} dot>
                        {VERDICT_PILL[t.verdict].label}
                      </Pill>
                      <span className="font-mono text-xs text-muted">{t.date}</span>
                    </span>
                    <span>{t.claim}</span>
                    {t.parts && <span className="text-xs text-muted">Passed for {t.parts.passed.join("; ")} only.</span>}
                    {cautionFor(t.id) && <span className="text-xs text-muted" data-price-caution="">{cautionFor(t.id)}</span>}
                    {clockNote(t.id) && <span className="text-xs text-muted" data-clock-note="">{clockNote(t.id)}</span>}
                  </span>
                }
              >
                <p className="font-mono text-xs text-muted break-all">{t.id}</p>
                {VERDICT_MEANING[t.verdict] && <p className="mt-2 text-xs text-muted">{VERDICT_MEANING[t.verdict]}</p>}
                {t.parts && <PartsLine parts={t.parts} />}
                {t.said && <p className="mt-2">Its results say: {t.said}</p>}
                {askedAgain(t.id) && <p className="mt-2"><TestLink id={askedAgain(t.id)!}>See the test that asked this again with the right times</TestLink></p>}
                {verdictIs(t.verdict, "see results file") && !t.said && <p className="mt-2 text-muted">{t.resultsFile ? "Its results file cannot settle the pass rule on its own; see the file." : "No results file is scored for it yet: a forward record that fills over time, or a test still to run."}</p>}
                {t.resultsFile && <p className="mt-2 text-xs text-muted">Results file: {t.resultsFile}</p>}
                {t.claimFull && t.claimFull !== t.claim && (
                  <p className="mt-2 text-xs text-muted">
                    <span className="font-medium">The full claim:</span> {t.claimFull}
                  </p>
                )}
              </TestFold>
            </li>
          ))}
        </PhoneList>
      )}
      <CodeCheckFold />
    </Section>
  );
}

/**
 * One test's fold. What the test registered beyond its claim, and every figure in its results file, are read only
 * once the fold has been opened.
 */
function TestFold({ id, summary, children }: { id: string; summary: ReactNode; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  // Round 4: each test has an address (#test-<id>), so a test named anywhere on the site links straight to it.
  return (
    // tabs9: lazy, so a closed test's text is not in the page until it is opened (the claim stays in its summary).
    <Fold id={testAnchor(id)} summary={summary} onToggle={(open) => open && setOpened(true)} lazy>
      {children}
      <TestDetailView id={id} open={opened} />
    </Fold>
  );
}

/** The check of the site's own pick code: generated figures that are not a registered test, shown whole. */
function CodeCheckFold() {
  const [opened, setOpened] = useState(false);
  return (
    <Fold summary="A check of this site's own pick code" hint="not a registered test, and not a finding about the market" onToggle={(open) => open && setOpened(true)} inset>
      <p className="text-muted">This runs the site's real prediction code over questions that have already settled, to catch mistakes in how a pick is chosen. Its hit rates are a sanity check on the code, not evidence that a pick beats the price.</p>
      <TestDetailView id="check:picks" open={opened} figuresOnly />
    </Fold>
  );
}

// ------------------------------------------------------------------ (4) every source's track record

const KIND_PILL: Record<SourceKind, PillTone> = { market: "accent", model: "muted", "base rate": "muted", background: "muted" };

function ScoreLine({ s }: { s: SourceRecord }) {
  const sc = s.scored;
  if (!sc) return <p className="text-xs text-muted">No settled chance with a two-sided quote to score yet.</p>;
  const se = (x: number | null) => (x != null ? ` ± ${num(x, 3)}` : "");
  return (
    <p className="text-xs text-muted">
      On the same {whole(sc.rows)} settled figures ({whole(sc.questions)} questions): log loss {num(sc.logLoss)} for the source, {num(sc.marketLogLoss)} for the price, a difference of {signed(sc.logLossDiff.mean)}
      {se(sc.logLossDiff.se)}. Brier {num(sc.brier)} for the source, {num(sc.marketBrier)} for the price, a difference of {signed(sc.brierDiff.mean)}
      {se(sc.brierDiff.se)}. Differences are the source minus the price, with a standard error grouped by question; lower scores are better.
    </p>
  );
}

function TrackSection({ model, onRetry }: { model: Loaded<ModelRecord | null>; onRetry: () => void }) {
  const title = "Every source's track record";
  if (model === undefined)
    return (
      <Panel id="model-sources" label={title} className="max-sm:min-h-[40rem]">
        <PanelHeader eyebrow="4 · Sources" title={title} />
        <Status kind="loading">Reading every source's figures…</Status>
      </Panel>
    );
  if (model === "failed")
    return (
      <Panel id="model-sources" label={title}>
        <PanelHeader eyebrow="4 · Sources" title={title} />
        <Status kind="error">
          The track record could not be read just now. <Retry onClick={onRetry} />
        </Status>
      </Panel>
    );
  const sources = model ? [...model.sources].sort((a, b) => b.settledQuestions - a.settledQuestions || b.observations - a.observations) : [];
  if (!model || sources.length === 0)
    return (
      <Panel id="model-sources" label={title}>
        <PanelHeader eyebrow="4 · Sources" title={title} />
        <Status kind="empty">{model ? "No source's figures have been recorded yet. They are written each time the collector reads a question." : "The track record has not started: its table is not in the database yet, or the database could not be reached."}</Status>
      </Panel>
    );
  const enough = sources.filter((s) => s.enough);
  const settled = sources.reduce((a, s) => a + s.settledQuestions, 0);
  const observations = sources.reduce((a, s) => a + s.observations, 0);
  return (
    <Section
      id="model-sources"
      eyebrow="4 · Sources"
      title={title}
      headline={`${sources.length} sources have ${whole(observations)} figures recorded; ${enough.length} ${enough.length === 1 ? "has" : "have"} enough settled questions to read.`}
    >
      <Fold summary="How to read this" inset>
        <p>Each time a question is read, what every outside source said is written down beside the exchange's live quote. When the question settles, each stated chance is scored against what happened, and so is the price on the same bets.</p>
        <p className="mt-2 text-muted">This is a description of how figures did, not a registered test. Below {ENOUGH_QUESTIONS} settled questions a source shows "{NOT_YET}". Kinds: {(Object.keys(KIND_MEANING) as SourceKind[]).map((k) => `${k}: ${KIND_MEANING[k]}`).join(" ")}</p>
        <p className="mt-2 text-xs text-muted">As of {model.asOf.slice(0, 16).replace("T", " ")} UTC; {whole(settled)} settled question-and-source pairs in all.</p>
      </Fold>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {sources.map((s) => {
          const kind = kindOf(s.source);
          return (
            <li key={s.source} className="space-y-1 px-3 py-2.5">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{s.name || s.source}</span>
                <Pill tone={KIND_PILL[kind]}>{kind}</Pill>
              </p>
              <p className="font-mono text-xs text-muted">
                {whole(s.observations)} figures on {whole(s.questions)} questions · {whole(s.settledQuestions)} settled
              </p>
              <p className="text-sm">{s.reading}</p>
              {s.enough && <ScoreLine s={s} />}
              {s.enough && s.picks && (
                <p className="text-xs text-muted">
                  Picks (a figure landing in one outcome): {whole(s.picks.rows)} settled, came true {in100(s.picks.came)} in 100{s.picks.market != null ? `; the price on those averaged ${in100(s.picks.market)}` : ""}.
                </p>
              )}
              {s.enough && s.calibration.some((b) => b.rows > 0) && (
                <Fold summary="Stated chance against came true" className="-mx-3">
                  <div className="overflow-x-auto">
                  <table className="w-full table-fixed text-left text-xs">
                    <thead className="text-muted">
                      <tr>
                        <th className="py-1 font-medium">Said</th>
                        <th className="py-1 text-right font-medium">Avg said</th>
                        <th className="py-1 text-right font-medium">Came true</th>
                        <th className="py-1 text-right font-medium">Price</th>
                        <th className="py-1 text-right font-medium">Rows</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono">
                      {s.calibration
                        .filter((b) => b.rows > 0)
                        .map((b) => (
                          <tr key={`${b.from}-${b.to}`} className="border-t border-border">
                            <td className="py-1 font-sans">
                              {cents(b.from)}–{cents(b.to)}
                            </td>
                            <td className="py-1 text-right">{in100(b.said)}</td>
                            <td className="py-1 text-right">{in100(b.came)}</td>
                            <td className="py-1 text-right">{b.market != null ? in100(b.market) : "—"}</td>
                            <td className="py-1 text-right">{whole(b.rows)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  </div>
                </Fold>
              )}
              <p className="text-xs text-muted">
                {s.firstAt ? `Since ${day(s.firstAt)}` : ""}
                {s.lastAt ? `, last ${day(s.lastAt)}` : ""} · <span className="font-mono">{s.source}</span>
              </p>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

// ------------------------------------------------------------------ (5) the forward paper record

const VERDICT_WORDS = { usable: "Has beaten the price", "nothing found": "Tested forward: did not beat the price", "filling in": "Filling in" } as const;

function ForwardSection({ forward, onRetry }: { forward: Loaded<OutsideRecord | Failed>; onRetry: () => void }) {
  const title = "The forward paper record";
  if (forward === undefined)
    return (
      <Panel id="model-forward" label={title} className="max-sm:min-h-[40rem]">
        <PanelHeader eyebrow="5 · Paper record" title={title} />
        <Status kind="loading">Reading the forward record…</Status>
      </Panel>
    );
  if (forward === "failed" || isFailed(forward))
    return (
      <Panel id="model-forward" label={title}>
        <PanelHeader eyebrow="5 · Paper record" title={title} />
        <Status kind="error">
          The forward record could not be read just now. <Retry onClick={onRetry} />
        </Status>
      </Panel>
    );
  const r = forward;
  const gaps = Array.isArray(r.gaps) ? r.gaps : [];
  const sources = Array.isArray(r.sources) ? r.sources : [];
  const usable = sources.filter((s) => s.verdict === "usable");
  return (
    <Section
      id="model-forward"
      eyebrow="5 · Paper record"
      title={title}
      headline={
        r.marks === 0
          ? "Nothing has been written down yet; the record starts with the collector's next run."
          : `${gaps.length} open ${gaps.length === 1 ? "gap" : "gaps"} now where a market-derived source is ${cents(r.threshold)} points or more better than the asking price after fees; ${whole(r.all.entries)} paper trades settled${usable.length ? `, and ${usable.map((s) => s.name).join(", ")} ${usable.length === 1 ? "has" : "have"} beaten the price` : ", nothing decided yet"}.`
      }
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Figure label="Marks written" value={whole(r.marks)} note={r.since ? `since ${day(r.since)}` : undefined} />
        <Figure label="Open gaps" value={whole(gaps.length)} />
        <Figure label="Settled trades" value={whole(r.all.entries)} note={`${whole(r.all.blocks)} questions`} />
        <Figure label="Needed to decide" value={whole(r.needed)} note="questions per source" />
      </div>
      {sources.length > 0 ? (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {sources.map((s) => (
            <li key={s.source} className="space-y-1 px-3 py-2.5">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{s.name}</span>
                <Pill tone={s.verdict === "usable" ? "up" : "muted"} dot>
                  {s.verdict === "filling in" ? (s.settled.blocks < r.needed ? `${VERDICT_WORDS["filling in"]}: ${s.settled.blocks} of ${r.needed}` : `${VERDICT_WORDS["filling in"]}: ${s.settled.blocks} questions, not yet decided`) : VERDICT_WORDS[s.verdict]}
                </Pill>
              </p>
              <p className="font-mono text-xs text-muted">
                {whole(s.marks)} read · {whole(s.open)} open · {whole(s.settled.entries)} settled in {whole(s.settled.blocks)} questions
                {s.settled.entries ? ` · ${signed(s.settled.mean * 100, 1)}% a dollar${s.settled.se > 0 ? ` (t ${num(s.settled.t, 1)})` : ""}` : ""}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No source has written a mark yet.</p>
      )}
      <Fold summary="How the paper record works" hint="registered as 2026-12-02-outside-forward" inset>
        <p>
          The first time a market-derived source implies a chance at least {cents(r.threshold)} points better than the exchange's asking price after the fee, a paper trade is written down at the price that could have been bought, one per bet and source, and scored when the bet settles. A source counts as having beaten the price only after {r.needed} separate questions and a result three standard errors above zero, a bar luck alone rarely clears. Past {r.needed} questions, a source whose average return is less than one standard error above zero, or that reaches {STOP_BLOCKS} questions without clearing the bar, is marked as not having beaten the price.
        </p>
        <p className="mt-2 text-muted">A paper record, not advice: the site places no trades. Quotes are the exchange's best bid and ask at the moment the source was read, with no size, so a real order may fill worse. The open gaps are listed on the Kalshi and Polymarket tabs.</p>
      </Fold>
    </Section>
  );
}

// ------------------------------------------------------------------ (6) data in use and missing

const GAP_STATUS: Record<SourceGap["status"], { label: string; tone: PillTone }> = {
  next: { label: "Can add", tone: "up" },
  key: { label: "Needs a free key", tone: "accent" },
  hard: { label: "Free but unreliable", tone: "muted" },
};

const CONN_TONE: Record<string, PillTone> = { ok: "up", down: "down", refusing: "down", "needs key": "accent", "cooling off": "muted", "not probed": "muted" };
const CONN_WORD: Record<string, string> = { ok: "Connected", down: "Not answering", refusing: "Refusing", "needs key": "Needs a key", "cooling off": "Cooling off", "not probed": "Not tested" };

/** Every outside source and whether it answers right now, and the free keys that would switch more on. */
function Connections() {
  const fetchConnections = useServerFn(loadConnections);
  const [report, setReport] = useState<ConnReport | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchConnections().then((r) => live && setReport(r)).catch(() => live && setReport(null));
    return () => {
      live = false;
    };
  }, [fetchConnections]);
  const fetchHistory = useServerFn(loadSourceHistoryView);
  const [history, setHistory] = useState<SourceHistoryView | null>(null);
  useEffect(() => {
    let live = true;
    fetchHistory().then((h) => live && setHistory(h)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [fetchHistory]);
  // The source watch is read on its own, so it shows whether or not the live connection check below has answered.
  if (report === undefined)
    return (
      <div className="space-y-3">
        <SourceWatchBlock />
        <Status kind="loading">Testing each source once (this can take half a minute the first time)…</Status>
      </div>
    );
  if (!report)
    return (
      <div className="space-y-3">
        <SourceWatchBlock />
        <Status kind="empty">The connection check could not run just now.</Status>
        {history && <SourceHistoryList history={history} />}
      </div>
    );
  const c = report.counts;
  const trouble = report.results.filter((r) => r.state === "down" || r.state === "refusing" || r.state === "cooling off");
  const unset = report.keyed.filter((k) => !k.set);
  const stamp = (iso: string | null | undefined) => (iso ? `${String(iso).slice(0, 16).replace("T", " ")} UTC` : "–");
  return (
    <div className="space-y-3">
      <SourceWatchBlock />
      <p className="text-sm">
        <span className="font-medium">{c.ok} of {c.total} sources connected.</span>{" "}
        <span className="text-muted">
          {c.down + c.refusing + c.coolingOff} not answering or refusing, {c.needsKey} waiting for a free key, {c.notProbed} not tested. Checked <span suppressHydrationWarning>{new Date(report.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>; each source is asked once and the answer kept for half an hour; an older copy is shown at once while a new check runs, so reload in a minute for it. {report.fresh ? "These answers were asked for just now." : "These answers were read back from the last check, not asked again for this page."}
        </span>
      </p>
      {trouble.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {trouble.map((r) => (
            <li key={r.id} className="px-3 py-2 text-sm">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span>{r.name}</span>
                <span className="flex items-baseline gap-2 text-xs text-muted">
                  {r.status ? `status ${r.status}` : r.status === 0 ? "no answer" : ""} <Pill tone={CONN_TONE[r.state]}>{CONN_WORD[r.state]}</Pill>
                </span>
              </span>
              {r.note && <span className="mt-0.5 block text-xs text-muted">{r.note}</span>}
            </li>
          ))}
        </ul>
      )}
      <Fold summary="Free keys that switch more sources on" hint={`${report.keyed.length - unset.length} of ${report.keyed.length} set`} inset>
        <ul className="space-y-2.5">
          {report.keyed.map((k) => (
            <li key={k.env} className="text-sm">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium">{k.name}</span>
                <Pill tone={k.set ? "up" : "accent"}>{k.set ? "Key set" : "Not set"}</Pill>
              </span>
              <span className="block text-muted">{k.unlocks}</span>
              <span className="block text-xs text-muted">
                {k.freeTier} Sign up at <a href={k.signup} target="_blank" rel="noreferrer" className="text-primary hover:underline">{k.signup.replace(/^https:\/\//, "").replace(/\/$/, "")}</a>, then save it on the server as <span className="font-mono">{k.env}</span>.
              </span>
            </li>
          ))}
        </ul>
      </Fold>
      <Fold summary="Every source, one by one" hint={`${c.total}`} inset>
        <ul className="divide-y divide-border">
          {report.results.map((r) => (
            <li key={r.id} className="py-1.5 text-sm">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span>{r.name} <span className="font-mono text-xs text-muted">{r.host}</span></span>
                <span className="flex items-baseline gap-2 text-xs text-muted">
                  {r.ms != null ? `${r.ms} ms` : ""} <Pill tone={CONN_TONE[r.state]}>{CONN_WORD[r.state]}</Pill>
                </span>
              </span>
              {r.note && <span className="mt-0.5 block text-xs text-muted">{r.note}</span>}
              <span className="mt-0.5 block text-xs text-muted">
                {history?.sources[r.id]
                  ? `In this state since ${stamp(history.sources[r.id].since)}; last answered ${history.sources[r.id].lastOk ? stamp(history.sources[r.id].lastOk) : "– (not since the watch began)"}.`
                  : "No history stored for this source yet."}{" "}
                This answer is from {stamp(r.at)}
                {r.needsKey ? `; needs the key ${r.needsKey} (${r.keySet ? "set" : "not set"})` : ""}.
              </span>
            </li>
          ))}
        </ul>
        {history?.at && <p className="mt-2 text-xs text-muted">History last written {stamp(history.at)}. "Since" is when the source entered its present state (answering, or in trouble); it carries forward while that does not change.</p>}
      </Fold>
    </div>
  );
}

/** The stored history alone, for when the live check did not answer: each source's last known state and times. */
function SourceHistoryList({ history }: { history: SourceHistoryView }) {
  const stamp = (iso: string | null | undefined) => (iso ? `${String(iso).slice(0, 16).replace("T", " ")} UTC` : "–");
  const rows = Object.entries(history.sources);
  if (rows.length === 0) return null;
  return (
    <Fold summary="Every source, as last recorded" hint={`${rows.length}`} inset>
      <ul className="divide-y divide-border">
        {rows.map(([id, h]) => (
          <li key={id} className="py-1.5 text-sm">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span>{h.name}</span>
              <Pill tone={CONN_TONE[h.state] ?? "muted"}>{CONN_WORD[h.state] ?? h.state}</Pill>
            </span>
            <span className="mt-0.5 block text-xs text-muted">
              In this state since {stamp(h.since)}; last answered {h.lastOk ? stamp(h.lastOk) : "– (not since the watch began)"}.
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted">Read from the last stored check{history.at ? `, written ${stamp(history.at)}` : ""}; nothing was asked again for this list.</p>
    </Fold>
  );
}

function DataSection() {
  // A name listed twice in an area counts once.
  const areas = SOURCES_USED.map((g) => ({ area: g.area, sources: g.sources.filter((s, i, all) => all.findIndex((x) => x.name === s.name) === i) }));
  const used = areas.reduce((a, g) => a + g.sources.length, 0);
  const next = SOURCES_MISSING.filter((s) => s.status === "next").length;
  return (
    <Section
      id="model-data"
      eyebrow="6 · Data"
      title="What is being collected and what is missing"
      headline={`${used} sources in use across ${areas.length} areas; ${SOURCES_MISSING.length} free sources are not read yet, ${next} of them ready to add.`}
    >
      <Connections />
      <Fold summary="Sources in use" hint={`${used}`} inset>
        <div className="space-y-3">
          {areas.map((g) => (
            <div key={g.area}>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">{g.area}</p>
              <ul className="mt-1 space-y-1.5">
                {g.sources.map((s) => (
                  <li key={s.name}>
                    <span className="font-medium">{s.name}.</span> <span className="text-muted">Feeds: {s.feeds}.</span>
                    {s.limit && <span className="block text-xs text-muted">Limit: {s.limit}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Fold>
      <Fold summary="Free sources not read yet" hint={`${SOURCES_MISSING.length}`} inset>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {SOURCES_MISSING.map((s) => (
          <li key={s.name} className="space-y-1 px-3 py-2.5 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{s.name}</span>
              <Pill tone={GAP_STATUS[s.status].tone}>{GAP_STATUS[s.status].label}</Pill>
            </p>
            <p className="text-muted">Would add: {s.adds}</p>
            {s.note && <p className="text-xs text-muted">{s.note}</p>}
          </li>
        ))}
      </ul>
      </Fold>
      <p className="text-xs text-muted">More data does not by itself make a prediction better: a new source earns a place only when a rule built on it clears a bar registered before its data is read.</p>
    </Section>
  );
}
