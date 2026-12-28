// sig17 (2026-12-27; register 2026-12-27-sig17-weekly-scorecard-read): the weekly progress scorecard on the Track record
// tab (owner decision 2026-12-26 item 7). Every figure comes from src/lib/sig17/scorecard.ts on stored graded rows; an
// unjudged register entry is only ever "waiting until <date>". Not advice.
import { useServerFn } from "@tanstack/react-start";
import { loadWeeklyScorecard, type ScorecardPage } from "@/lib/sig17/scorecard.functions";
import { fmtScore, fmtT, groupLine, BTC_GATE_WORDS, type Reading } from "@/lib/sig17/scorecard";
import { Fold } from "@/components/ui/fold";
import { WideTable } from "@/components/ui/wide-table";
import { ReadAt } from "@/components/ui/read-at";
import { useVisiblePoll } from "@/lib/use-visible-poll";

const int = (n: number) => (Number.isFinite(n) ? n.toLocaleString("en-US") : "0");
const tone = (r: Reading) => (r === "ours closer" ? "text-up" : r === "the price closer" ? "text-down" : "text-muted");

export function WeeklyScorecardPanel() {
  const read = useServerFn(loadWeeklyScorecard);
  const state = useVisiblePoll<{ card: ScorecardPage | null; unavailable: string | null }>("weekly-scorecard", () => read().catch(() => ({ card: null, unavailable: "The weekly scorecard did not load." })), 60 * 60_000, { aligned: true }) ?? null;
  if (!state) return <section className="rounded-xl border border-border bg-surface px-5 py-4 text-sm text-muted" aria-busy="true">Weekly progress: loading…</section>;
  if (!state.card) return <p className="text-sm text-muted">Weekly progress could not be read{state.unavailable ? `: ${state.unavailable}` : "."}</p>;
  return <WeeklyScorecardView card={state.card} />;
}

export function WeeklyScorecardView({ card }: { card: ScorecardPage }) {
  const reg = card.register;
  return (
    <section className="rounded-xl border border-border bg-surface" aria-labelledby="weekly-progress">
      <div className="border-b border-border px-4 py-3">
        <h2 id="weekly-progress" className="text-sm font-medium">Weekly progress: our chance against the price</h2>
        <ReadAt at={card.readAt} prefix="read " />
        <ul className="mt-2 space-y-1 text-sm">
          {card.groups.map((g) => <li key={g.group}>{groupLine(g)}</li>)}
        </ul>
        <p className="mt-1 text-xs text-muted">Miss score (Brier, lower is better) on graded rows only. Gap is ours minus the price: above 0 means the price was closer. A week names a side only with at least 30 graded rows over at least 5 days, and only when chance alone would give a gap that clear less than 1 time in 20. Props is usually graded on four days a week, so read its all-weeks line.</p>
      </div>
      {card.groups.filter((g) => g.weeks.length).map((g) => (
        <Fold key={g.group} summary={`${g.group} by week`} hint={`${int(g.total.rows)} graded, ${int(g.total.voided)} closed with no yes or no, ${int(g.total.waiting)} waiting`}>
          <WideTable className="overflow-x-auto px-4 pb-3" ariaLabel={`${g.group} by week`}>
            <table className="w-full text-left text-xs">
              <thead className="uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-1 pr-3 font-medium">Week</th>
                  <th className="py-1 pr-3 text-right font-medium">Graded</th>
                  <th className="py-1 pr-3 text-right font-medium">Ours</th>
                  <th className="py-1 pr-3 text-right font-medium">Price</th>
                  <th className="py-1 pr-3 text-right font-medium">Gap</th>
                  <th className="py-1 pr-3 text-right font-medium">t</th>
                  <th className="py-1 font-medium">Reads</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {g.weeks.map((w) => (
                  <tr key={w.week} className="border-t border-border">
                    <td className="py-1 pr-3" title={`${w.from} to ${w.to}`}>{w.week}</td>
                    <td className="py-1 pr-3 text-right">{int(w.rows)}{w.voided ? <span className="text-muted"> (+{int(w.voided)} void)</span> : null}</td>
                    <td className="py-1 pr-3 text-right">{fmtScore(w.brierOurs)}</td>
                    <td className="py-1 pr-3 text-right">{fmtScore(w.brierPrice)}</td>
                    <td className="py-1 pr-3 text-right">{fmtScore(w.gap, true)}</td>
                    <td className="py-1 pr-3 text-right">{fmtT(w.t)}</td>
                    <td className={`py-1 font-sans ${tone(w.shown)}`}>{w.rows ? w.shown : w.waiting ? `${int(w.waiting)} waiting` : "no graded row"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {g.olderWeeks > 0 && <p className="mt-1 text-xs text-muted">{int(g.olderWeeks)} older weeks are in the all-weeks line above.</p>}
          </WideTable>
        </Fold>
      ))}
      <Fold summary="Bitcoin 15 minutes by week" hint={`${int(card.btc15.total.graded)} graded windows, ${int(card.btc15.total.quoted)} with the exchange's price stored`}>
        <div className="px-4 pb-3 text-xs">
          <p className="text-muted">{card.btc15.why}</p>
          {card.btc15.weeks.length > 0 && (
            <WideTable className="mt-1 overflow-x-auto" ariaLabel="Bitcoin 15 minutes by week">
              <table className="w-full text-left text-xs">
                <thead className="uppercase tracking-wider text-muted">
                  <tr><th className="py-1 pr-3 font-medium">Week</th><th className="py-1 pr-3 text-right font-medium">Graded</th><th className="py-1 pr-3 text-right font-medium">With exchange price</th><th className="py-1 pr-3 text-right font-medium">No outcome</th><th className="py-1 text-right font-medium">Waiting</th></tr>
                </thead>
                <tbody className="font-mono">
                  {card.btc15.weeks.map((w) => (
                    <tr key={w.week} className="border-t border-border"><td className="py-1 pr-3">{w.week}</td><td className="py-1 pr-3 text-right">{int(w.graded)}</td><td className="py-1 pr-3 text-right">{int(w.quoted)}</td><td className="py-1 pr-3 text-right">{int(w.voided)}</td><td className="py-1 text-right">{int(w.waiting)}</td></tr>
                  ))}
                </tbody>
              </table>
            </WideTable>
          )}
          <p className="mt-1 text-muted">Read {BTC_GATE_WORDS}.</p>
        </div>
      </Fold>
      <Fold summary="Registered tests: judged, and waiting" hint={`${int(reg.judged)} judged, ${int(reg.waiting)} waiting (${int(reg.withDate)} with a date), ${int(reg.records)} records with no pass or fail`}>
        <div className="space-y-3 px-4 pb-3 text-xs">
          {reg.judgedByWeek.map((w) => (
            <div key={w.week}>
              <p className="font-medium">Judged in {w.week} ({w.from} to {w.to}): {int(w.items.length)}</p>
              <ul className="mt-1 space-y-0.5">
                {w.items.map((j) => <li key={j.id}><span className="font-mono">{j.date ?? "–"}</span> {j.verdict}: {j.name}{j.dateFrom && j.dateFrom !== "results file" ? <span className="text-muted"> (date: {j.dateFrom})</span> : null}</li>)}
              </ul>
            </div>
          ))}
          {reg.olderWeeks.length > 0 && (
            <ul className="space-y-0.5 text-muted">
              {reg.olderWeeks.map((w) => <li key={w.week}>Judged in {w.week}: {int(w.count)} ({w.byVerdict.map(([v, n]) => `${int(n)} ${v}`).join(", ")})</li>)}
            </ul>
          )}
          {reg.undated > 0 && <p className="text-muted">{int(reg.undated)} judged with no date stated.</p>}
          <p className="text-muted">Every entry and its full result is on the Tests tab.</p>
          {reg.nextWaiting.length > 0 && (
            <div>
              <p className="font-medium">Next to be judged (not a result yet)</p>
              <ul className="mt-1 space-y-0.5">{reg.nextWaiting.map((w) => <li key={w.id}><span className="font-mono">{w.words}</span>: {w.name}</li>)}</ul>
              <p className="mt-1 text-muted">{int(reg.waiting - reg.withDate)} more wait for a registered count with no fixed date.</p>
            </div>
          )}
        </div>
      </Fold>
      {card.notes.length > 0 && <p className="px-4 pb-3 text-xs text-muted">{card.notes.join(" ")}</p>}
    </section>
  );
}
