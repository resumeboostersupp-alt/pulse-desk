// "How our calls are doing" (insights round, stage B): the forward scorecard on the Track record page. Everything is
// read from stored rows by src/lib/call-scorecard.server.ts; the rules and every sentence's figures are in
// src/lib/call-scorecard.ts. Nothing is scored here.
import { useServerFn } from "@tanstack/react-start";
import { loadCallScorecard, type CallScorecard } from "@/lib/call-scorecard.functions";
import { MIN_FOR_BANDS, OVERDUE_GRACE_DAYS, type Calibration, type RecordLine, type RecordState } from "@/lib/call-scorecard";
import { SECTION_LABEL } from "@/lib/top-picks";
import { Fold } from "@/components/ui/fold";
import { fmtSigned } from "@/components/ui/format";
import { PhoneFold, PhoneList, usePhoneRows } from "@/components/ui/phone-list";
import { Pill, type PillTone } from "@/components/ui/pill";
import { TestLink } from "@/components/ui/site-link";
import { WideTable } from "@/components/ui/wide-table";
import { ModelLeaderboard, Models5Scorecard } from "@/components/models5-scorecard";
import { Models8Scorecard } from "@/components/models8-scorecard";
import { Plain } from "@/components/plain/plain";
import { Term } from "@/components/plain/term";
import { plainCalibration } from "@/lib/plain/say";
import { ReadAt } from "@/components/ui/read-at";
import { useVisiblePoll } from "@/lib/use-visible-poll";

const pct = (x: number | null, d = 0) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}%`);
const int = (n: number) => n.toLocaleString("en-US");
const dayOf = (iso: string | null) => (iso ? iso.slice(0, 10) : "–");
// audit17: a record held by a standing refusal (owner 2026-12-24: keep holding) is amber, never red or green.
const TONE: Record<RecordState, PillTone> = { grading: "up", behind: "accent", "not grading": "down", waiting: "muted", stopped: "muted", record: "muted", held: "warn" };

function CalibrationCard({ c }: { c: Calibration }) {
  return (
    <li className="border-t border-border px-4 py-3 first:border-t-0" data-calibration={c.kind}>
      <p className="text-sm font-medium">
        {c.name} <span className="font-normal text-muted">· {c.whose}{c.registerId ? <> · <TestLink id={c.registerId}>its test</TestLink></> : null}</span>
      </p>
      {/* Simple: the same figures in the three parts, with the miss score on its scale. Detailed: the line as it was. */}
      <Plain className="simple-only mt-1" line={plainCalibration({ n: c.n, said: c.said, happened: c.happened, worstGap: c.worstGap, miss: c.brier, baseMiss: c.baseBrier, whose: c.whose, minForBands: MIN_FOR_BANDS, testId: c.registerId })} />
      <p className="detail-only mt-0.5 text-sm">{c.line}</p>
      {c.n >= MIN_FOR_BANDS && (
        <PhoneFold holds={`what happened by chance said, ${c.bands.filter((b) => b.n > 0).length} rows`}>
        <WideTable className="mt-2 overflow-x-auto" ariaLabel={`Said versus happened: ${c.name}`}>
          <table className="w-full text-left text-xs">
            <thead className="uppercase tracking-wider text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">Chance said</th>
                <th className="py-1 pr-3 text-right font-medium">How many calls</th>
                <th className="py-1 pr-3 text-right font-medium">Said (average)</th>
                <th className="py-1 pr-3 text-right font-medium">Happened</th>
                <th className="py-1 text-right font-medium">Gap, in <Term id="points">points</Term></th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {c.bands.filter((b) => b.n > 0).map((b) => (
                <tr key={b.lo} className="border-t border-border">
                  <td className="py-1 pr-3">{pct(b.lo)} to {pct(b.hi)}</td>
                  <td className="py-1 pr-3 text-right">{int(b.n)}</td>
                  <td className="py-1 pr-3 text-right">{pct(b.said, 1)}</td>
                  <td className="py-1 pr-3 text-right">{b.thin ? "too few" : pct(b.happened, 1)}</td>
                  <td className="py-1 text-right">{b.thin || b.gap == null ? "–" : fmtSigned(b.gap * 100, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </WideTable>
        </PhoneFold>
      )}
      <p className="mt-1 text-xs text-muted">The chance is of {c.of}. A <Term id="calibrated">well-set</Term> chance has "happened" close to "said" in every row of the table.</p>
    </li>
  );
}

function RecordRow({ r, cut = "" }: { r: RecordLine; cut?: string }) {
  return (
    <tr className={`border-t border-border align-top ${cut}`} data-record-state={r.state}>
      <td className="py-1.5 pr-3">
        <span className="font-mono">{r.kind}</span>
        {r.name && <span className="block text-muted">{r.name}</span>}
        {r.why && <span className="mt-0.5 block max-w-xl whitespace-normal font-sans text-muted">{r.why}</span>}
      </td>
      <td className="py-1.5 pr-3"><Pill tone={TONE[r.state]}>{r.stateWords}</Pill></td>
      <td className="py-1.5 pr-3 text-right font-mono">{int(r.written)}</td>
      <td className="py-1.5 pr-3 text-right font-mono">{int(r.closed)}</td>
      <td className="py-1.5 pr-3 text-right font-mono">{r.scored ? `${int(r.hits)} of ${int(r.scored)}` : "–"}</td>
      <td className="py-1.5 pr-3 text-right font-mono">{int(r.waiting)}</td>
      <td className={`py-1.5 pr-3 text-right font-mono ${r.overdue ? "text-down" : ""}`}>{int(r.overdue)}</td>
      <td className="py-1.5 pr-3 text-right font-mono">{dayOf(r.lastWritten)}</td>
      <td className="py-1.5 text-right font-mono">{dayOf(r.lastGraded)}</td>
    </tr>
  );
}

/** tabs26: a phone starts with the first five records (each is a card of about 290 px there); a computer shows every row. */
function RecordsTable({ rows, label }: { rows: RecordLine[]; label: string }) {
  const { rowClass, more } = usePhoneRows(5, rows.length, "records");
  return (
    <>
      <WideTable className="overflow-x-auto" ariaLabel={label}>
        <table className="w-full text-left text-xs">
          <thead className="uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Record</th>
              <th className="py-1 pr-3 font-medium">State</th>
              <th className="py-1 pr-3 text-right font-medium">Written</th>
              <th className="py-1 pr-3 text-right font-medium">Outcomes in</th>
              <th className="py-1 pr-3 text-right font-medium">Happened</th>
              <th className="py-1 pr-3 text-right font-medium">Waiting</th>
              <th className="py-1 pr-3 text-right font-medium">Overdue</th>
              <th className="py-1 pr-3 text-right font-medium">Last written</th>
              <th className="py-1 text-right font-medium">Last graded</th>
            </tr>
          </thead>
          <tbody>{rows.map((r, i) => <RecordRow key={r.kind} r={r} cut={rowClass(i)} />)}</tbody>
        </table>
      </WideTable>
      {more}
    </>
  );
}

export function CallScorecardView({ card }: { card: CallScorecard }) {
  const stalled = card.records.filter((r) => r.state === "not grading" || r.state === "behind" || r.state === "stopped" || r.state === "held");
  const rest = card.records.filter((r) => !stalled.includes(r));
  const table = (rows: RecordLine[], label: string) => <RecordsTable rows={rows} label={label} />;
  return (
    <section className="rounded-xl border border-border bg-surface" data-call-scorecard aria-label="How our calls are doing">
      <header className="px-4 pt-4">
        <p className="t-label text-muted">How our calls are doing</p>
        <p className="mt-1 text-base font-medium">{card.headline}</p>
        <p className="mt-1 max-w-3xl text-xs text-muted">
          From stored grades only: what each record said before its outcome existed, and how it came out. Nothing here is re-scored, and a registered test's verdict comes from its own rule, not from this table. <ReadAt at={card.at} every="30 min" />; re-read after each collector run while this page is open.
        </p>
        {card.notes.map((n) => <p key={n} className="mt-1 text-xs text-warn">{n}</p>)}
      </header>

      <div className="mt-3 border-t border-border">
        <p className="px-4 pt-3 text-sm font-medium">Said versus happened</p>
        <p className="px-4 text-xs text-muted">Only the records whose stored figure is a chance. Every other record keeps its score on its own page.</p>
        <PhoneList first={3} total={card.calibrations.length} noun="records with a chance" className="mt-1">{card.calibrations.map((c) => <CalibrationCard key={c.kind} c={c} />)}</PhoneList>
      </div>

      {/* models8: every shown chance against the figure it has to beat, from one dated read, and this round's upgrades tried. */}
      <Models8Scorecard />

      {/* tabs31: the model records (ranges, chances, bitcoin, weather, the leaderboard) made Track record 18,219 px tall on
          a phone; a phone starts them as one line that says what they hold, and the records table under them is reached. */}
      {card.models5 && (
        <PhoneFold holds={`the model records: ranges, chances${card.models5.leaderboard?.length ? `, the leaderboard of ${card.models5.leaderboard.length} models` : ""}`} className="max-sm:border-t max-sm:border-border max-sm:px-4">
          <Models5Scorecard m={card.models5} />
          {card.models5.leaderboard && card.models5.leaderboard.length > 0 && <ModelLeaderboard rows={card.models5.leaderboard} />}
        </PhoneFold>
      )}

      <div className="border-t border-border px-4 py-3">
        <p className="text-sm font-medium">Not grading, held, behind or stopped: {stalled.length}</p>
        {stalled.length ? (
          <>
            <p className="mb-2 text-xs text-muted">Overdue means due more than {OVERDUE_GRACE_DAYS} days ago with no outcome recorded. The reason under each name is what the database holds; where it holds none, the line says so.</p>
            {table(stalled, "Records not grading, held, behind or stopped")}
          </>
        ) : (
          <p className="text-xs text-muted">Every record with rows due has graded them.</p>
        )}
      </div>

      {card.collector && (
        <div className="border-t border-border px-4 py-3 text-sm">
          <p className="font-medium">Steps the collector did not reach</p>
          <p className="mt-0.5 text-muted">
            In the last {card.collector.windowDays} days, {int(card.collector.starved)} of {int(card.collector.runs)} finished runs skipped at least one step for want of time{card.collector.gradingSkipped ? `; grading steps were skipped ${int(card.collector.gradingSkipped)} times` : "; no grading step was skipped"}.
          </p>
          {card.collector.skipped.length > 0 && (
            <p className="mt-1 text-xs text-muted">Most often skipped: {card.collector.skipped.map((s) => `${s.step} (${s.times})`).join(", ")}.</p>
          )}
        </div>
      )}

      {card.pauses.length > 0 && (
        <div className="border-t border-border px-4 py-3 text-sm">
          <p className="font-medium">Sources held off now: {card.pauses.length}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted">{card.pauses.map((p) => <li key={p.key}>{p.source}, since {dayOf(p.at)}</li>)}</ul>
        </div>
      )}

      {card.afterCost.length > 0 && (
        <div className="border-t border-border px-4 py-3 text-sm">
          <p className="font-medium">After costs: the four lists on What to buy and bet on</p>
          <ul className="mt-1 space-y-1.5">
            {card.afterCost.map((a) => (
              <li key={a.section}>
                <span className="font-medium">{SECTION_LABEL[a.section]}</span> <span className="text-muted">· {int(a.written)} written, {int(a.graded)} graded · <TestLink id={a.testId}>its test</TestLink></span>
                <span className="block text-muted">{a.line}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(card.kvRecords?.length ?? 0) > 0 && (
        <div className="border-t border-border px-4 py-3 text-sm">
          <p className="font-medium">Forward records kept outside the table above</p>
          <PhoneList first={3} total={card.kvRecords.length} noun="forward records" className="mt-1 space-y-1.5">
            {card.kvRecords.map((r) => (
              <li key={r.testId}>
                <span className="font-medium">{r.name}</span> <span className="text-muted">· {r.state} · <TestLink id={r.testId}>its test</TestLink></span>
                <span className="block text-muted">{r.line}</span>
              </li>
            ))}
          </PhoneList>
        </div>
      )}

      <Fold summary={`Every other record (${rest.length})`} className="border-t border-border">
        <div className="px-4 pb-3">{table(rest, "Records grading or waiting")}</div>
      </Fold>

      <Fold summary={`Shown on the site with no forward record (${card.noRecord.length})`} className="border-t border-border">
        <ul className="list-disc space-y-1 px-8 pb-3 text-sm">
          {card.noRecord.map((n) => (
            <li key={n.reading}>
              <span className="font-medium">{n.reading}</span> <span className="text-muted">({n.where}): {n.history}.</span>
            </li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}

/**
 * ux2 C: while the scorecard is read, a card with its own frame and heading, at least a screen tall: the real card is
 * longer than a screen, so the Record section under it never jumps into view and back (the live check measured the
 * Track record pages moving about 220 px when the card landed, layout shift 0.67).
 */
export function CallScorecardSkeleton() {
  return (
    <section className="min-h-[100dvh] rounded-xl border border-border bg-surface" aria-label="How our calls are doing" data-call-scorecard="pending">
      <header className="px-4 pt-4">
        <p className="t-label text-muted">How our calls are doing</p>
        <p className="mt-1 text-sm text-muted" role="status">Reading how the calls are doing…</p>
        <span aria-hidden="true" className="mt-3 block h-4 w-3/4 rounded bg-surface-2 motion-safe:animate-pulse" />
        <span aria-hidden="true" className="mt-2 block h-4 w-1/2 rounded bg-surface-2 motion-safe:animate-pulse" />
      </header>
    </section>
  );
}

/** The scorecard on the Track record page: one stored read. */
export function CallScorecardPanel() {
  const read = useServerFn(loadCallScorecard);
  const state = useVisiblePoll<{ card: CallScorecard | null; unavailable: string | null }>("call-scorecard", () => read().catch(() => ({ card: null, unavailable: "The scorecard did not load." })), 30 * 60_000, { aligned: true }) ?? null;
  if (!state) return <CallScorecardSkeleton />;
  if (!state.card) return <p className="text-sm text-muted">How our calls are doing could not be read{state.unavailable ? `: ${state.unavailable}` : "."}</p>;
  return <CallScorecardView card={state.card} />;
}
