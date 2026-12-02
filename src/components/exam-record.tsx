import type { ExamSummary, Verdict } from "@/lib/exam-ledger";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill, type PillTone } from "@/components/ui/pill";

// The forward exam of the site's two weekly Economy models against the crowd, as registered. Presentational only:
// every figure comes from loadExams() (src/lib/exam-ledger.functions.ts). Nothing here is advice or a trade.

const TONE: Record<Verdict, PillTone> = { "NOT YET": "muted", PASS: "up", FAIL: "down", VOID: "muted" };
const b3 = (x: number | null) => (x == null || !Number.isFinite(x) ? "—" : x.toFixed(3));

function ExamLine({ s }: { s: ExamSummary }) {
  return (
    <li className="px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{s.name}</h3>
        <Pill tone={TONE[s.verdict]} dot>
          {s.verdict}
        </Pill>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted">Weeks written down</dt>
          <dd className="tabular-nums">{s.written}</dd>
        </div>
        <div>
          <dt className="text-muted">Weeks settled and scored</dt>
          <dd className="tabular-nums">{s.scored}</dd>
        </div>
        <div>
          <dt className="text-muted">Our score</dt>
          <dd className="tabular-nums">{b3(s.ourBrier)}</dd>
        </div>
        <div>
          <dt className="text-muted">The crowd's score</dt>
          <dd className="tabular-nums">{b3(s.crowdBrier)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-sm">{s.sentence}</p>
      {s.skipped > 0 && <p className="mt-1 text-xs text-muted">{s.skipped} week{s.skipped === 1 ? "" : "s"} gave no chance of ours (a market holiday or a missing figure) and are not scored.</p>}
      {s.placebo && s.placebo.lines.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-xs text-muted">
          {s.placebo.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-xs text-muted">{s.caveat}</p>
    </li>
  );
}

/**
 * Per model: weeks written, weeks settled, our score against the crowd's (Brier score over the question's price
 * levels; lower is better), and the verdict in one plain sentence.
 */
export function ExamRecord({ summaries, unavailable }: { summaries: ExamSummary[] | undefined; unavailable?: string | null }) {
  return (
    <Panel label="Weekly Economy exams">
      <PanelHeader eyebrow="Forward exam" title="Our weekly mortgage and gas models against the crowd">
        Each week the model's chance and the crowd's price are written down before the result, at the registered hour, and scored once
        the exchange settles. Scores are Brier scores: lower is better.
      </PanelHeader>
      {unavailable ? (
        <p className="px-4 py-3 text-sm text-muted sm:px-5">{unavailable}</p>
      ) : !summaries ? (
        <p className="px-4 py-3 text-sm text-muted sm:px-5">Loading…</p>
      ) : !summaries.length ? (
        <p className="px-4 py-3 text-sm text-muted sm:px-5">Nothing written down yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {summaries.map((s) => (
            <ExamLine key={s.entryId} s={s} />
          ))}
        </ul>
      )}
    </Panel>
  );
}
