import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadModelRecord, loadRegister, type ModelRecord, type RegisteredTest, type SourceRecord } from "@/lib/model.functions";
import { isFailed, loadOutsideRecord, type Failed } from "@/lib/bets.functions";
import type { OutsideRecord } from "@/lib/outside-ledger.server";
import { AGREE_WITHIN, AUDIT_MIN, AUDIT_Z, CLOSING_SOON_MS, EXCHANGES_AGREE, FAIR_SPREAD, FIRM_SPREAD, RECORD_MIN, STALE_QUOTE_MS, THIN_SPREAD, TIER_BADGE, TIER_MEANING, type Tier } from "@/lib/predict";
import { accuracy, type AccuracyBand, type AccuracyCorrection, type AccuracyVenue } from "@/lib/accuracy-results";
import { fieldCoherence } from "@/lib/field-coherence-results";
import { kalshiFills } from "@/lib/kalshi-fills-results";
import { SOURCES_MISSING, SOURCES_USED, type SourceGap } from "@/lib/sources";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { Status } from "@/components/ui/status";
import { Pill, type PillTone } from "@/components/ui/pill";
import { KIND_MEANING, kindOf, type SourceKind } from "@/components/ui/source-kind";
import { ENOUGH_QUESTIONS, NOT_YET } from "@/lib/outside-observe";
import { STOP_BLOCKS } from "@/lib/outside-ledger";

// The site's predictive model on one page: how a prediction is made, how accurate the price has been, what the
// registered tests found, every outside source's track record, the forward paper record and what data is missing.
// Every figure below is read from a generated results file, the register, or the database. Nothing is typed in.

/** The register entry that is the first audit of Kalshi's own prices (its archive), shown on the Kalshi line. */
const KALSHI_AUDIT_TEST = "2026-12-02-archive-calibration-atlas";

const cents = (x: number) => Math.round(x * 100);
const in100 = (x: number) => (x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0);
const num = (x: number, d = 3) => (Number.isFinite(x) ? x.toFixed(d) : "—");
const whole = (x: number) => (Number.isFinite(x) ? Math.round(x).toLocaleString("en-US") : "—");
const signed = (x: number, d = 3) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(d)}`;
const day = (iso: string | null | undefined) => (iso ? String(iso).slice(0, 10) : "—");
const minutes = (ms: number) => Math.round(ms / 60000);

type Loaded<T> = T | undefined | "failed";

/** The audit read enough settled bets on this exchange, and was not cut short, to say anything. */
const kalshiAudited = (v: AccuracyVenue) => v.bets >= AUDIT_MIN && !v.refused;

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
  const passed = tests ? tests.filter((t) => t.verdict === "passed") : [];
  const poly = accuracy.polymarket;

  return (
    <div className="min-w-0 space-y-4">
      <Panel tone="accent" label="The model">
        <PanelHeader as="h1" tone="accent" eyebrow="The model" title="What this site predicts, and how good it is">
          {[accuracy.polymarket, accuracy.kalshi].some((v) => v.corrections.some((c) => c.id === v.use && c.pass && c.shifts.all != null)) || fieldCoherence.pass
            ? "The stated chance on every question starts from the exchange's price, adjusted only where a correction passed a registered test."
            : "The stated chance on every question is the exchange's own price."}{" "}
          {tests ? (
            <>
              Of {tests.length} tests registered before their data was read, {passed.length} passed
              {passed.length ? `: ${passed.map((t) => t.claim.replace(/\.$/, "")).join("; ")}.` : "."}
            </>
          ) : (
            "The register of tests is loading below."
          )}{" "}
          On {whole(poly.bets)} settled Polymarket bets the price scored a Brier of {num(poly.brier)}
          {kalshiAudited(accuracy.kalshi) ? `; on ${whole(accuracy.kalshi.bets)} settled Kalshi bets, ${num(accuracy.kalshi.brier)}.` : "; Kalshi's prices are not yet audited."}
        </PanelHeader>
        <nav aria-label="Sections" className="flex flex-wrap gap-x-1 px-2 py-1 text-sm sm:px-3">
          {[
            ["model-how", "How it's made"],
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

      <HowSection />
      <AccuracySection tests={tests} />
      <TestsSection register={register} onRetry={retryRegister} />
      <TrackSection model={model} onRetry={retryModel} />
      <ForwardSection forward={forward} onRetry={retryForward} />
      <DataSection />

      <p className="px-1 text-xs text-muted">The site gives no personal advice and places no trades. Every figure on this page is read from a results file, the register of tests, or the database.</p>
    </div>
  );
}

// ------------------------------------------------------------------ (1) how a prediction is made

const TIERS: Tier[] = ["thin or stale", "contested", "well supported", "price only"];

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
  const readable = p.bands.filter((b) => b.n >= AUDIT_MIN);
  const wideBands = readable.filter((b) => Math.abs(b.z) >= AUDIT_Z).length;
  return (
    <Section
      id="model-accuracy"
      eyebrow="2 · Accuracy"
      title="How accurate the price has been"
      headline={`On ${whole(p.bets)} settled Polymarket bets (${day(p.from)} to ${day(p.to)}), the price scored a Brier of ${num(p.brier)}; in ${readable.length - wideBands} of ${readable.length} price bands with ${AUDIT_MIN}+ bets, how often bets came true was within chance of their price. Kalshi ${kAudited ? `was audited on ${whole(k.bets)} bets.` : "is not yet audited."}`}
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Figure label="Polymarket bets" value={whole(p.bets)} note={`${day(p.from)} to ${day(p.to)}`} />
        <Figure label="Brier score" value={num(p.brier)} note="0 is perfect" />
        <Figure label="Log loss" value={num(p.priceLogLoss)} note="lower is better" />
        <Figure label="Kalshi bets read" value={whole(k.bets)} note={k.refused ? "audit cut short" : undefined} />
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
        <BandTable bands={p.bands} caption={`Prices and outcomes in 100s. * marks a gap wider than chance (${AUDIT_Z} standard errors). Bands under ${AUDIT_MIN} bets are too few to read.`} />
      </Fold>
      <Fold summary="Corrections tried on the price" hint={`${p.corrections.filter((c) => c.pass).length} of ${p.corrections.length} passed`} inset>
        <CorrectionList corrections={p.corrections} />
      </Fold>
      <div className="rounded-lg border border-border bg-bg px-3 py-2 text-sm">
        <p className="font-medium">Kalshi</p>
        <p className="mt-1 text-muted">
          {kAudited
            ? `Audited on ${whole(k.bets)} settled bets, ${day(k.from)} to ${day(k.to)}.`
            : `Not yet audited: the audit read ${whole(k.bets)} settled ${k.bets === 1 ? "bet" : "bets"}${k.refused ? ` before ${k.refused}` : ""}, too few to say anything.`}{" "}
          {kalshiTest ? (
            <>
              An audit on Kalshi's own trade history is registered ({kalshiTest.date}): "{kalshiTest.claim}"{" "}
              {kalshiTest.verdict === "see results file" ? "Its results are not in yet." : kalshiTest.verdict === "passed" ? "It passed." : "It did not pass."}
            </>
          ) : tests ? (
            "An audit on Kalshi's own trade history is registered; its entry could not be read here."
          ) : null}
        </p>
        <Fold summary="A related test on Kalshi trades" hint={fillsPass ? "passed" : "did not pass"} className="-mx-4 mt-1">
          <p>
            Registered {fills.registered}. Read {whole(fills.archive.tradeRows)} Kalshi trades from {day(fills.archive.firstTrade)} to {day(fills.archive.lastTrade)}, asking whether cheap "yes" fills come true less often than their price, and whether the other side of them pays after fees.
          </p>
          <p className="mt-2 text-muted">(A) {fills.armA.verdict}</p>
          <p className="mt-2 text-muted">(B) {fills.armB.verdict}</p>
        </Fold>
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ (3) the registered tests

type Bucket = "passed" | "failed" | "too few" | "open";
const BUCKETS: Array<{ id: Bucket | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "passed", label: "Passed" },
  { id: "failed", label: "Did not pass" },
  { id: "too few", label: "Too few to tell" },
  { id: "open", label: "Not settled yet" },
];
const BUCKET_PILL: Record<Bucket, { tone: PillTone; label: string }> = {
  passed: { tone: "up", label: "Passed" },
  failed: { tone: "muted", label: "Did not pass" },
  "too few": { tone: "accent", label: "Too few to tell" },
  open: { tone: "muted", label: "Not settled yet" },
};

/** Which list a test belongs in. "Too few" only when its own results file says so. */
function bucketOf(t: RegisteredTest): Bucket {
  if (t.verdict === "passed") return "passed";
  if (t.verdict === "did not pass") return /too few/i.test(t.said ?? "") ? "too few" : "failed";
  return /too few/i.test(t.said ?? "") ? "too few" : "open";
}

function TestsSection({ register, onRetry }: { register: Loaded<RegisteredTest[] | null>; onRetry: () => void }) {
  const [show, setShow] = useState<Bucket | "all">("all");
  const tests = Array.isArray(register) ? register : null;
  const ordered = useMemo(() => {
    if (!tests) return [];
    // Newest first (the register keeps newest last), with any pass pinned to the top.
    const rows = tests.map((t, i) => ({ t, i, b: bucketOf(t) }));
    return rows.sort((a, b) => (a.b === "passed" ? 0 : 1) - (b.b === "passed" ? 0 : 1) || b.t.date.localeCompare(a.t.date) || b.i - a.i);
  }, [tests]);
  const counts = useMemo(() => {
    const c: Record<Bucket, number> = { passed: 0, failed: 0, "too few": 0, open: 0 };
    for (const r of ordered) c[r.b] += 1;
    return c;
  }, [ordered]);
  const visible = ordered.filter((r) => show === "all" || r.b === show);

  if (register === undefined)
    return (
      <Panel id="model-tests" label="What has passed, and what has not">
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
      headline={`${tests.length} registered, ${counts.passed} passed. Each test was written down, with its pass rule, before its data was read.`}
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
      {visible.length === 0 ? (
        <p className="py-2 text-sm text-muted">No test is in this list.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {visible.map(({ t, b }) => (
            <li key={t.id} className={b === "passed" ? "bg-up/5" : undefined}>
              <Fold
                summary={
                  <span className="flex flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <Pill tone={BUCKET_PILL[b].tone} dot>
                        {BUCKET_PILL[b].label}
                      </Pill>
                      <span className="font-mono text-xs text-muted">{t.date}</span>
                    </span>
                    <span>{t.claim}</span>
                  </span>
                }
              >
                <p className="font-mono text-xs text-muted break-all">{t.id}</p>
                {t.said && <p className="mt-2">Its results say: {t.said}</p>}
                {t.verdict === "see results file" && !t.said && <p className="mt-2 text-muted">{t.resultsFile ? "Its results file cannot settle the pass rule on its own; see the file." : "No results file is scored for it yet: a forward record that fills over time, or a test still to run."}</p>}
                {t.resultsFile && <p className="mt-2 text-xs text-muted">Results file: {t.resultsFile}</p>}
                {t.claimFull && t.claimFull !== t.claim && (
                  <p className="mt-2 text-xs text-muted">
                    <span className="font-medium">The full claim:</span> {t.claimFull}
                  </p>
                )}
              </Fold>
            </li>
          ))}
        </ul>
      )}
    </Section>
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
      <Panel id="model-sources" label={title}>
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
      <Panel id="model-forward" label={title}>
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
      <p className="text-xs text-muted">More data does not by itself make a prediction better: a new source earns a place only when a rule built on it clears a bar registered before its data is read.</p>
    </Section>
  );
}
