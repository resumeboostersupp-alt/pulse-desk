import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadExploderForwardBoard, type ExploderForwardBoard, type ExploderForwardLoad } from "@/lib/exploder-forward.functions";
import { exploderResults } from "@/lib/exploder-results";
import { FORWARD, type ForwardTally, type Side } from "@/lib/exploder-forward";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";

// The forward test of the exploder score (register 2026-12-02-exploder-score-forward), for the
// study page only. Every figure is read from rows the collector and grader wrote, or from
// src/lib/exploder-results.ts for history; none is typed in. The fixed words below are the
// registered DEFINITIONS (rose 50%, fell 40%, 60 sessions, top tenth), not results.
// No pick is shown on any stock's own page, and this is not a buy list.

const RISE = "rose 50%";
const FALL = "fell 40%";
const WINDOW = "60 sessions";

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(digits)}%`);
const signed = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "n/a" : `${x > 0 ? "+" : ""}${(x * 100).toFixed(1)}%`);
const money = (x: number) => `$${x.toFixed(x < 2 ? 3 : 2)}`;
const count = (x: number) => x.toLocaleString();
const when = (iso: string) => new Date(iso).toUTCString().replace(":00 GMT", " UTC");

const STATUS_WORDS: Record<ForwardTally["status"], { text: string; tone: "up" | "muted" | "accent" }> = {
  collecting: { text: "Being tested forward", tone: "muted" },
  "HOLDS FORWARD": { text: "Held forward: finds stocks that move", tone: "accent" },
  "NO EDGE": { text: "No edge forward", tone: "muted" },
  VOID: { text: "Forward test void", tone: "muted" },
};

function statusLine(b: ExploderForwardBoard, now: number): string {
  const parts: string[] = [];
  if (b.refusal) parts.push(`The price feed refused a request (${b.refusal.status}), so reads are paused for a day.`);
  const s = b.stage;
  if (s && (s.phase === "market" || s.phase === "stocks") && now < Date.parse(s.shutsAt)) {
    parts.push(`Reading the list for ${s.day}: ${count(s.read)} stocks read, ${count(s.toGo)} to go; it must be written by ${when(s.shutsAt)} or the week is skipped.`);
  }
  if (b.grading) parts.push(`Grading the week of ${b.grading.day}: ${count(b.grading.read)} of ${count(b.grading.of)} stocks read.`);
  parts.push(`${count(b.weeksWritten)} week${b.weeksWritten === 1 ? "" : "s"} written down, ${count(b.weeksGraded)} graded, ${count(b.weeksSkipped)} skipped.`);
  return parts.join(" ");
}

/** Equal-weight pair: how often the group rose sharply AND how often it fell hard. */
function BothWays({ label, top, base }: { label: string; top: Pick<Side, "explodeRate" | "collapseRate">; base: Pick<Side, "explodeRate" | "collapseRate"> }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg border border-border p-3">
        <p className="text-xs uppercase tracking-wider text-muted">{label}: {RISE} within {WINDOW}</p>
        <p className="mt-1 font-mono text-lg">{pc(top.explodeRate)} <span className="text-sm text-muted">vs {pc(base.explodeRate)} any stock</span></p>
      </div>
      <div className="rounded-lg border border-border p-3">
        <p className="text-xs uppercase tracking-wider text-muted">{label}: {FALL} within {WINDOW}</p>
        <p className="mt-1 font-mono text-lg">{pc(top.collapseRate)} <span className="text-sm text-muted">vs {pc(base.collapseRate)} any stock</span></p>
      </div>
    </div>
  );
}

function ForwardRecord({ t }: { t: ForwardTally }) {
  if (!t.weeksUsed) return <p className="text-sm text-muted">No week has been graded yet: each week is graded {WINDOW} after its list was written.</p>;
  return (
    <div className="space-y-2">
      <BothWays label={`Forward picks, ${t.weeksUsed} week${t.weeksUsed === 1 ? "" : "s"}`} top={t.picks} base={t.base} />
      <p className="text-sm">
        Average {WINDOW} return {signed(t.picks.meanRet)} for picks against {signed(t.base.meanRet)} for every eligible stock; median {signed(t.picks.medianRet)} against {signed(t.base.medianRet)}.
      </p>
      <p className="text-xs text-muted">
        {count(t.picksCount)} picks ({count(t.distinctPicks)} different stocks) from {t.firstDay} to {t.lastDay}; {count(t.noPricePicks)} picks had no price at grading and count as failures, {count(t.stoppedPicks)} stopped trading and keep their last price
        {t.boughtOutLeftOut ? `, ${count(t.boughtOutLeftOut)} bought-out stocks left out` : ""}. With stocks under $5 left out: picks {pc(t.under5.picks.explodeRate)} {RISE} and {pc(t.under5.picks.collapseRate)} {FALL}, against {pc(t.under5.base.explodeRate)} and {pc(t.under5.base.collapseRate)}.
      </p>
      <p className="text-xs text-muted">{t.statusNote}{t.worth ? ` ${t.worth === "WORTH HOLDING" ? "Its picks' returns were also higher by the registered bar." : "Its picks' returns were not higher by the registered bar."}` : ""}</p>
    </div>
  );
}

/**
 * A section for the exploder study page: the frozen score's weekly pick list, written down
 * before the outcome exists, with its record. Being tested forward, not a buy list.
 */
export function ExploderForward() {
  const fetchBoard = useServerFn(loadExploderForwardBoard);
  const [load, setLoad] = useState<ExploderForwardLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchBoard()
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [fetchBoard]);

  const board = load?.board ?? null;
  const tally = board?.tally ?? null;
  const words = STATUS_WORDS[tally?.status ?? "collecting"];
  const history = exploderResults.score;

  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">Being tested forward, not a buy list</h3>
        <Pill tone={words.tone} dot>{words.text}</Pill>
      </div>
      <div className="mt-2 space-y-3 text-sm">
        <p>
          Once a week, after the week's last close, the score above (frozen, unchanged) ranks every US stock on the list priced $1 or more, trading at least $1 million a day and with at least a year of daily prices. Its top tenth is written down before the next session opens. {WINDOW.charAt(0).toUpperCase() + WINDOW.slice(1)} later each pick is graded, and so is every other eligible stock, so the picks are compared with the average stock on the same dates.
        </p>
        {history ? (
          <>
            <BothWays label="On history, top tenth" top={history.top} base={history.base} />
            <p className="text-xs text-muted">
              History, later half of the study ({exploderResults.halves.check.from} to {exploderResults.halves.check.to}): the score's picks rose sharply far more often than any stock, and fell hard far more often too. The typical pick ended the {WINDOW} at {signed(history.top.medianRet60)}, against {signed(history.base.medianRet60)} for any stock.
            </p>
          </>
        ) : (
          <p className="text-muted">The study built no score, so there is nothing to test forward.</p>
        )}

        {load === undefined && <p className="text-muted">Loading…</p>}
        {load === null && <p className="text-muted">The forward record did not load.</p>}
        {load && !board && <p className="text-muted">No forward record on this host: {load.unavailable}</p>}
        {board && <p className="text-xs text-muted">{statusLine(board, Date.now())}</p>}

        {board && (
          board.day ? (
            <Fold summary={`The list written for ${board.day}: ${count(board.picks.length)} picks of ${count(board.eligible)} eligible stocks`} hint="close that day and score" inset>
              <div className="overflow-x-auto px-4 pb-3">
                <table className="w-full min-w-[26rem] text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-muted">
                      <th className="py-1 pr-3 font-medium">#</th>
                      <th className="py-1 pr-3 font-medium">Symbol</th>
                      <th className="py-1 pr-3 font-medium">Name</th>
                      <th className="py-1 pr-3 text-right font-medium">Close {board.day}</th>
                      <th className="py-1 text-right font-medium">Score (rank only)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {board.picks.map((p) => (
                      <tr key={p.symbol} className="border-t border-border">
                        <td className="py-1.5 pr-3 font-mono text-muted">{p.rank}</td>
                        <td className="py-1.5 pr-3 font-mono">{p.symbol}</td>
                        <td className="max-w-[14rem] truncate py-1.5 pr-3" title={p.name}>{p.name}</td>
                        <td className="py-1.5 pr-3 text-right font-mono">{money(p.close)}</td>
                        <td className="py-1.5 text-right font-mono">{p.score.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-1 text-xs text-muted">
                  The score is a ranking, not a forecast for any one stock.{history ? ` On history, ${pc(history.top.collapseRate)} of picks like these ${FALL} within ${WINDOW}, and ${pc(history.top.explodeRate)} ${RISE}.` : ""}
                </p>
              </div>
            </Fold>
          ) : (
            <p className="text-muted">No weekly list has been written down yet.</p>
          )
        )}

        {tally && <ForwardRecord t={tally} />}

        <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
          <li>Judged once, when {FORWARD.judgeWeeks} weekly lists have been graded (or on {FORWARD.judgeDeadline} with at least {FORWARD.minWeeks}). Until then every figure here is a running count, not a result.</li>
          <li>
            The score was built to find stocks that swing hard, both ways.
            {history && history.base.collapseRate ? ` On history its picks ${FALL} ${(history.top.collapseRate! / history.base.collapseRate).toFixed(1)} times as often as the average stock.` : ""}
            {history && history.top.medianRet60 != null && history.base.medianRet60 != null && history.top.medianRet60 <= history.base.medianRet60 ? " Their typical return was no better than the average stock's." : ""} The fall is shown beside the rise for that reason.
          </li>
          <li>History has its own flaws: prices adjusted for later splits, and companies that failed are missing from it. The forward record has neither, which is why it decides.</li>
          <li>Closes are from Yahoo's daily chart; a stock that stops trading keeps its last price, and one with no price at grading counts as a failure.</li>
          <li>This page gives no advice and places no trades. It is a record of a test, not a recommendation to buy or sell anything.</li>
        </ul>
      </div>
    </section>
  );
}
