import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadExploderForwardBoard, type ExploderForwardBoard, type ExploderForwardLoad } from "@/lib/exploder-forward.functions";
import { exploderResults } from "@/lib/exploder-results";
import { FORWARD, type ForwardTally, type Side } from "@/lib/exploder-forward";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";
import { PhoneList } from "@/components/ui/phone-list";
import { loadSinceDay, type SinceDay } from "@/lib/board-trends.functions";
import { StockFactsFor } from "@/components/stock-facts";
import { fmtPct } from "@/components/ui/format";
import { signedFixed } from "@/lib/signed-text";
import { SCORE_TRADED } from "@/lib/tests3/round3e";

// The forward test of the exploder score (register 2026-12-02-exploder-score-forward), for the
// study page only. Every figure is read from rows the collector and grader wrote, or from
// src/lib/exploder-results.ts for history; none is typed in. The fixed words below are the
// registered DEFINITIONS (rose 50%, fell 40%, 60 sessions, top tenth), not results.
// No pick is shown on any stock's own page, and this is not a buy list.

/** The facts on record are asked for in one request, which carries at most this many stocks. */
const FACTS_FOR = 100;
const RISE = "rose 50%";
const FALL = "fell 40%";
const WINDOW = "60 sessions";

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(digits)}%`);
const signed = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "n/a" : fmtPct(x, 1));
const money = (x: number) => `$${x.toFixed(x < 2 ? 3 : 2)}`;
const count = (x: number) => x.toLocaleString("en-US");
const times = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${x.toFixed(2)}x`);
const plain = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : x.toFixed(1));
const points = (x: number | null | undefined, sign = true) => (x == null || !Number.isFinite(x) ? "–" : `${sign ? signedFixed(x * 100, 1) : signedFixed(x * 100, 1).replace(/^\+/, "")} pts`);
const when = (iso: string) => new Date(iso).toUTCString().replace(":00 GMT", " UTC");

// tabs3 (12-14): every "Since" cell read "–" (107 of 107) with no reason. The cell now says why it is empty (u10explode2).
type SinceLike = { day: string | null; rows: Record<string, unknown> } | null | undefined;
function sinceWord(since: SinceLike, listDay: string | null): string {
  if (since === undefined) return "loading";
  if (since === null) return "not read";
  if (!since.day || (listDay && since.day <= listDay)) return "no later close";
  return "not in scan";
}
function sinceWhy(since: SinceLike, listDay: string | null): string {
  const w = sinceWord(since, listDay);
  return w === "no later close" ? "The daily scan has no close after the list's day yet, so there is no move to show." : w === "not in scan" ? "The daily scan after the list's day has no close for this stock." : w === "not read" ? "The daily scan could not be read." : "Reading the daily scan.";
}

const STATUS_WORDS: Record<ForwardTally["status"], { text: string; tone: "up" | "muted" | "accent" }> = {
  collecting: { text: "Being tested forward", tone: "muted" },
  "HOLDS FORWARD": { text: "Held forward: finds stocks that move", tone: "accent" },
  "NO EDGE": { text: "No edge forward", tone: "muted" },
  VOID: { text: "Forward test void", tone: "muted" },
};

function statusLine(b: ExploderForwardBoard, now: number): string {
  const parts: string[] = [];
  if (b.stopped) parts.push(`The forward test stopped on ${b.stopped.at.slice(0, 10)}: ${b.stopped.reason}. The counts below are as they stood then.`);
  if (b.refusal) parts.push(`The price feed refused a request (${b.refusal.status}), so reads are paused for a day.`);
  const s = b.stage;
  if (s && (s.phase === "market" || s.phase === "stocks") && now < Date.parse(s.shutsAt)) {
    parts.push(`Reading the list for ${s.day}: ${count(s.read)} stocks read, ${count(s.toGo)} to go; it must be written by ${when(s.shutsAt)} or the week is skipped.`);
  }
  if (s?.note) parts.push(`The reader's last note: ${s.note}.`);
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
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-xs">
          <thead>
            <tr className="text-left uppercase tracking-wider text-muted">
              <th className="py-1 pr-3 font-medium">The comparison, picks against any stock</th>
              <th className="py-1 pr-3 text-right font-medium">All eligible stocks</th>
              <th className="py-1 text-right font-medium">Leaving out stocks under $5</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-border">
              <td className="py-1 pr-3">Picks counted / every eligible stock counted</td>
              <td className="py-1 pr-3 text-right font-mono">{count(t.picks.n)} / {count(t.base.n)}</td>
              <td className="py-1 text-right font-mono">{count(t.under5.picks.n)} / {count(t.under5.base.n)}</td>
            </tr>
            <tr className="border-t border-border">
              <td className="py-1 pr-3">How many times as often picks {RISE}</td>
              <td className="py-1 pr-3 text-right font-mono">{times(t.explode.lift)}</td>
              <td className="py-1 text-right font-mono">{times(t.under5.explode.lift)}</td>
            </tr>
            <tr className="border-t border-border">
              <td className="py-1 pr-3">Gap in the share that {RISE}, with its margin of error</td>
              <td className="py-1 pr-3 text-right font-mono">{points(t.explode.excess)} ± {points(t.explode.se, false)}</td>
              <td className="py-1 text-right font-mono">{points(t.under5.explode.excess)} ± {points(t.under5.explode.se, false)}</td>
            </tr>
            <tr className="border-t border-border">
              <td className="py-1 pr-3">That gap divided by its margin of error ({t.explode.months} months)</td>
              <td className="py-1 pr-3 text-right font-mono">{plain(t.explode.z)}</td>
              <td className="py-1 text-right font-mono">{plain(t.under5.explode.z)}</td>
            </tr>
            <tr className="border-t border-border">
              <td className="py-1 pr-3">Gap in average {WINDOW} return, with its margin of error</td>
              <td className="py-1 pr-3 text-right font-mono">{points(t.ret.diff)} ± {points(t.ret.se, false)}</td>
              <td className="py-1 text-right font-mono">{points(t.under5.ret.diff)} ± {points(t.under5.ret.se, false)}</td>
            </tr>
            <tr className="border-t border-border">
              <td className="py-1 pr-3">That return gap divided by its margin of error</td>
              <td className="py-1 pr-3 text-right font-mono">{plain(t.ret.z)}</td>
              <td className="py-1 text-right font-mono">{plain(t.under5.ret.z)}</td>
            </tr>
            <tr className="border-t border-border">
              <td className="py-1 pr-3">Average / median {WINDOW} return of picks, under $5 left out</td>
              <td className="py-1 pr-3 text-right font-mono text-muted">shown above</td>
              <td className="py-1 text-right font-mono">{signed(t.under5.picks.meanRet)} / {signed(t.under5.picks.medianRet)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        Chance check: {t.placebo.draws ? <>against {count(t.placebo.draws)} random picks of the same number of stocks on the same dates, the score's gap was at least as large as {pc(t.placebo.beatShare, 0)} of them; {pc(t.placebo.clearShare, 0)} of the random picks would have cleared the bar themselves{t.placebo.void ? ", too many for the test to be trusted" : ""}.</> : "not run yet; it is run when the test is judged."}{" "}
        {t.judged ? "These are the judged figures." : "Running counts until the test is judged; a large gap now is not a result."} Worked out {t.computedAt.slice(0, 10)}.
      </p>
      <p className="text-xs text-muted">{t.statusNote}{t.worth ? ` ${t.worth === "WORTH HOLDING" ? "Its picks' returns were also higher by the registered bar." : "Its picks' returns were not higher by the registered bar."}` : ""}</p>
    </div>
  );
}

type GradedWeek = ExploderForwardBoard["gradedWeeks"][number];

/** One graded week. Its rows are only drawn once the week is opened. */
function GradedWeekFold({ w }: { w: GradedWeek }) {
  const [open, setOpen] = useState(false);
  const n = w.picks.length;
  const rose = w.picks.filter((p) => p.explode).length;
  const fell = w.picks.filter((p) => p.collapse).length;
  const rets = w.picks.map((p) => p.ret60).filter((x): x is number => x != null);
  const avg = rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : null;
  return (
    <Fold summary={`List of ${w.day}`} hint={`${count(n)} picks: ${count(rose)} ${RISE}, ${count(fell)} ${FALL}, average ${signed(avg)}`} open={open} onToggle={setOpen} className="border-t border-border">
      <p className="text-xs text-muted">{w.gradedThrough ? `Graded on prices through ${w.gradedThrough}. ` : ""}A pick can both rise 50% and fall 40% inside the same {WINDOW}. A pick with no price at grading counts as a fall.</p>
      {open && (
        <>
        {/* tabs41: on a phone each pick is one card (stock, its move over the window, rose or fell), the first ten with
            "Show all"; the eight-column table (30rem) scrolled sideways there. */}
        <PhoneList first={10} total={n} noun="picks" className="mt-2 divide-y divide-border text-xs sm:hidden">
          {w.picks.map((p) => {
            const moved = p.status !== "n" && p.ret60 != null;
            return (
              <li key={p.symbol} className="py-1.5" data-phone-card="exploder-graded">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate"><span className="font-mono text-muted">{p.rank ?? "–"}</span> <span className="font-mono font-semibold">{p.symbol}</span> <span className="text-muted">{p.name}</span></span>
                  <span className={`shrink-0 font-mono ${!moved ? "text-muted" : (p.ret60 ?? 0) >= 0 ? "text-up" : "text-down"}`}>{moved ? signed(p.ret60) : "–"}</span>
                </div>
                <p className="text-muted">
                  {p.close != null ? `${money(p.close)} at the list` : "no close at the list"} · {RISE}: {p.explode ? "yes" : "no"} · {FALL}: {p.collapse ? "yes" : "no"}
                  {p.status === "n" ? " · no price at grading, counted as a failure" : p.status === "s" ? " · stopped trading, last price kept" : ""}
                </p>
              </li>
            );
          })}
        </PhoneList>
        <div className="mt-2 hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[30rem] text-xs">
            <thead>
              <tr className="text-left uppercase tracking-wider text-muted">
                <th className="py-1 pr-3 font-medium">#</th>
                <th className="py-1 pr-3 font-medium">Stock</th>
                <th className="py-1 pr-3 font-medium">Name</th>
                <th className="py-1 pr-3 text-right font-medium">Close at the list</th>
                <th className="py-1 pr-3 text-right font-medium">After {WINDOW}</th>
                <th className="py-1 pr-3 font-medium">{RISE}?</th>
                <th className="py-1 pr-3 font-medium">{FALL}?</th>
                <th className="py-1 font-medium">Note</th>
              </tr>
            </thead>
            <tbody>
              {w.picks.map((p) => (
                <tr key={p.symbol} className="border-t border-border">
                  <td className="py-1 pr-3 font-mono text-muted">{p.rank ?? "–"}</td>
                  <td className="py-1 pr-3 font-mono">{p.symbol}</td>
                  <td className="max-w-[12rem] truncate py-1 pr-3" title={p.name}>{p.name}</td>
                  <td className="py-1 pr-3 text-right font-mono">{p.close != null ? money(p.close) : "–"}</td>
                  <td className={`py-1 pr-3 text-right font-mono ${p.ret60 == null || p.status === "n" ? "" : p.ret60 >= 0 ? "text-up" : "text-down"}`}>{p.status === "n" || p.ret60 == null ? "–" : signed(p.ret60)}</td>
                  <td className="py-1 pr-3">{p.explode ? "yes" : "no"}</td>
                  <td className="py-1 pr-3">{p.collapse ? "yes" : "no"}</td>
                  <td className="py-1 text-muted">{p.status === "n" ? "no price at grading, counted as a failure" : p.status === "s" ? "stopped trading, last price kept" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </Fold>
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

  // This week's list opens first (audit upgrade); the graded weeks stay folded below it.
  const [listOpen, setListOpen] = useState(true);
  const board = load?.board ?? null;
  // Each pick's move since the list's close, compounded from the daily scan's stored moves (no outside request).
  const fetchSince = useServerFn(loadSinceDay);
  const [since, setSince] = useState<SinceDay | null | undefined>(undefined);
  const pickKey = board?.day ? `${board.day}|${board.picks.map((p) => p.symbol).join(",")}` : "";
  useEffect(() => {
    if (!pickKey) return;
    const [day, list] = pickKey.split("|");
    let alive = true;
    fetchSince({ data: { symbols: list.split(",").filter(Boolean), after: day } }).then((got) => alive && setSince(got)).catch(() => alive && setSince(null));
    return () => {
      alive = false;
    };
  }, [fetchSince, pickKey]);
  const tally = board?.tally ?? null;
  // A test the collector has stopped is not "being tested", whatever its last tally says.
  const words = board?.stopped && (tally?.status ?? "collecting") === "collecting" ? { text: "Forward test stopped", tone: "muted" as const } : STATUS_WORDS[tally?.status ?? "collecting"];
  const history = exploderResults.score;

  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">Being tested forward, not a buy list</h3>
        <Pill tone={words.tone} dot>{words.text}</Pill>
      </div>
      <div className="mt-2 space-y-3 text-sm">
        <p className="text-muted">The frozen score's latest weekly top tenth, written down before the next open. Not a buy list.</p>
        {load === undefined && <p className="text-muted">Loading…</p>}
        {load === null && <p className="text-muted">The forward record did not load.</p>}
        {load && !board && <p className="text-muted">No forward record on this host: {load.unavailable}</p>}

        {board && (
          board.day ? (
            <Fold summary={`The list written for ${board.day}: ${count(board.picks.length)} picks of ${count(board.eligible)} eligible stocks`} hint="close that day and score" open={listOpen} onToggle={setListOpen} inset>
              <div className="px-4 pb-3">
                {/* tabs41: on a phone each pick is a card (rank, stock, name, its move since the list, the close), with the
                    facts under the first ones; the six-column table (26rem) scrolled sideways there. */}
                <ul className="divide-y divide-border text-sm sm:hidden" data-phone-cards="exploder-list">
                  {board.picks.map((p) => {
                    const move = since?.rows[p.symbol];
                    return (
                      <li key={p.symbol} className="py-1.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 truncate"><span className="font-mono text-xs text-muted">{p.rank}</span> <span className="font-mono font-semibold">{p.symbol}</span> <span className="text-xs text-muted">{p.name}</span></span>
                          <span className={`shrink-0 font-mono ${move == null ? "text-xs text-muted" : move.change >= 0 ? "text-up" : "text-down"}`} title={move ? undefined : sinceWhy(since, board.day)}>{move ? signed(move.change) : sinceWord(since, board.day)}</span>
                        </div>
                        <p className="text-xs text-muted">{money(p.close)} at the {board.day} close<span className="detail-only"> · score {p.score.toFixed(2)} (rank only)</span></p>
                        {listOpen && p.rank <= FACTS_FOR && <StockFactsFor symbol={p.symbol} className="mt-0.5" />}
                      </li>
                    );
                  })}
                </ul>
                <div className="hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[26rem] text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-muted">
                      <th className="py-1 pr-3 font-medium">#</th>
                      <th className="py-1 pr-3 font-medium">Stock</th>
                      <th className="py-1 pr-3 font-medium">Name</th>
                      <th className="py-1 pr-3 text-right font-medium">Close {board.day}</th>
                      <th className="py-1 pr-3 text-right font-medium">Since{since?.day ? ` (to ${since.day})` : ""}</th>
                      <th className="py-1 text-right font-medium">Score (rank only)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {board.picks.map((p) => (
                      <tr key={p.symbol} className="border-t border-border align-top">
                        <td className="py-1.5 pr-3 font-mono text-muted">{p.rank}</td>
                        <td className="py-1.5 pr-3 font-mono">{p.symbol}</td>
                        <td className="max-w-[18rem] py-1.5 pr-3">
                          <span className="block truncate" title={p.name}>{p.name}</span>
                          {listOpen && p.rank <= FACTS_FOR && <StockFactsFor symbol={p.symbol} className="mt-0.5" />}
                        </td>
                        <td className="py-1.5 pr-3 text-right font-mono">{money(p.close)}</td>
                        <td className={`py-1.5 pr-3 text-right font-mono ${since?.rows[p.symbol] == null ? "text-muted" : since.rows[p.symbol].change >= 0 ? "text-up" : "text-down"}`}>{since?.rows[p.symbol] ? signed(since.rows[p.symbol].change) : <span className="font-sans text-xs" title={sinceWhy(since, board.day)}>{sinceWord(since, board.day)}</span>}</td>
                        <td className="py-1.5 text-right font-mono">{p.score.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {board.picks.length > FACTS_FOR ? `The facts this site has on record (halts, short interest, analysts, options) are shown under the first ${FACTS_FOR} picks only. ` : ""}The score is a ranking, not a forecast for any one stock. "Since" is each pick's move after the list's close, from the daily scan; it is not the grade, which comes after the full window.{history ? ` On history, ${pc(history.top.collapseRate)} of picks like these ${FALL} within ${WINDOW}, and ${pc(history.top.explodeRate)} ${RISE}.` : ""}
                </p>
              </div>
            </Fold>
          ) : (
            <p className="text-muted">No weekly list has been written down yet.</p>
          )
        )}

        {board && board.gradedWeeks.length > 0 && (
          <Fold summary="Graded picks, week by week" hint={`${count(board.gradedWeeks.length)} graded week${board.gradedWeeks.length === 1 ? "" : "s"}`} inset>
            <p className="text-xs text-muted">
              Each graded list with what every pick did over its {WINDOW}. One week, or one stock, proves nothing; the test is judged once on all weeks together. Open a week to list its picks.
            </p>
            <div className="mt-2">
              {board.gradedWeeks.map((w) => (
                <GradedWeekFold key={w.day} w={w} />
              ))}
            </div>
          </Fold>
        )}
        <Fold summary="How this test works" hint="method, record so far and limits" inset>
          <div className="space-y-3">
        <p>
          Once a week, after the week's last close, the study's score (frozen, unchanged) ranks every US stock on the list priced $1 or more, trading at least $1 million a day and with at least a year of daily prices. Its top tenth is written down before the next session opens. {WINDOW.charAt(0).toUpperCase() + WINDOW.slice(1)} later each pick is graded, and so is every other eligible stock, so the picks are compared with every other eligible stock on the same dates.
        </p>
        {history ? (
          <>
            <BothWays label="On history, top tenth" top={history.top} base={history.base} />
            <p className="text-xs text-muted">
              History, later half of the study ({exploderResults.halves.check.from} to {exploderResults.halves.check.to}): the score's picks rose sharply far more often than any stock, and fell hard far more often too. The typical pick ended the {WINDOW} at {signed(history.top.medianRet60)}, against {signed(history.base.medianRet60)} for any stock.
            </p>
            <p className="text-xs text-muted">{SCORE_TRADED}</p>
          </>
        ) : (
          <p className="text-muted">The study built no score, so there is nothing to test forward.</p>
        )}

        {board && <p className="text-xs text-muted">{statusLine(board, Date.now())}</p>}
        {tally && <ForwardRecord t={tally} />}

        <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
          <li>Judged once, when {FORWARD.judgeWeeks} weekly lists have been graded (or on {FORWARD.judgeDeadline} with at least {FORWARD.minWeeks}). Until then every figure here is a running count, not a result.</li>
          <li>
            The score was built to find stocks that swing hard, both ways.
            {history && history.base.collapseRate ? ` On history its picks ${FALL} ${(history.top.collapseRate! / history.base.collapseRate).toFixed(1)} times as often as any stock.` : ""}
            {history && history.top.medianRet60 != null && history.base.medianRet60 != null && history.top.medianRet60 <= history.base.medianRet60 ? " Their typical (median) return was no better than the typical stock's." : ""} The fall is shown beside the rise for that reason.
          </li>
          <li>History has its own flaws: prices adjusted for later splits, and companies that failed are missing from it. The forward record has neither, which is why it decides.</li>
          <li>Closes are from Yahoo's daily chart; a stock that stops trading keeps its last price, and one with no price at grading counts as a failure.</li>
          <li>This page gives no advice and places no trades. It is a record of a test, not a recommendation to buy or sell anything.</li>
        </ul>
          </div>
        </Fold>
        {board && board.skipped.length > 0 && (
          <Fold summary="Skipped weeks" hint={`${count(board.skipped.length)}, never written late`} inset>
            <ul className="space-y-1 text-xs">
              {board.skipped.map((x) => (
                <li key={x.day}>
                  <span className="font-mono">{x.day}</span> <span className="text-muted">{x.reason || "no reason stored"}</span>
                </li>
              ))}
            </ul>
          </Fold>
        )}

      </div>
    </section>
  );
}
