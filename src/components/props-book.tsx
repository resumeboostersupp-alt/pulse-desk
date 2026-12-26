import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ReadAt } from "@/components/ui/read-at";
import { loadPropsStored, type PropsBookPair, type PropsStored } from "@/lib/props-book.functions";
import { propsGate } from "@/lib/props-gate-results";
import { weeksWords } from "@/lib/src6/exam-injuries";
import { propsSportsbookLine } from "@/lib/props-sportsbook-line-results";
import { Fold } from "@/components/ui/fold";
import { PhoneList } from "@/components/ui/phone-list";
import { Figures } from "@/components/test-figures";

// What the site has stored for its two player-prop tests: a sportsbook's line beside the exchange's price for the
// same player and number (register 2026-12-02-props-sportsbook-line), and the frozen exchange quotes a fuller player
// model will be judged against (register 2026-12-02-props-model-gate). Stored rows and generated figures only.

const STAT_WORDS: Record<string, string> = { rush: "rushing yards", recyds: "receiving yards", rec: "receptions" };
const VERDICT_WORDS: Record<string, string> = { running: "Still running", void: "No verdict (voided)", passed: "Passed", "did not pass": "Did not pass" };

const whole = (x: number | null | undefined) => (x != null && Number.isFinite(x) ? Math.round(x).toLocaleString("en-US") : "–");
const centsOf = (x: number | null | undefined) => (x != null && Number.isFinite(x) ? `${(x * 100).toFixed(x > 0 && x < 1 && Math.abs(x * 100 - Math.round(x * 100)) > 0.05 ? 1 : 0)}¢` : "–");
const chance = (x: number | null | undefined) => (x != null && Number.isFinite(x) ? `${(x * 100).toFixed(1)} in 100` : "–");
const fig = (x: number | null | undefined, d = 3) => (x != null && Number.isFinite(x) ? x.toFixed(d) : "–");
const hours = (x: number | null | undefined) => (x != null && Number.isFinite(x) ? `${x.toFixed(1)} h` : "–");
const stamp = (iso: string | null | undefined) => (iso ? `${String(iso).slice(0, 16).replace("T", " ")} UTC` : "–");
const statWord = (s: string | null | undefined) => (s ? STAT_WORDS[s] ?? s : "–");
const text = (s: string | null | undefined) => (s ? s : "–");

const settledWord = (p: Pick<PropsBookPair, "graded" | "hit" | "result">) => (!p.graded ? "waiting" : p.hit === true ? "yes (reached it)" : p.hit === false ? "no (fell short)" : p.result === "unsettled" ? "never settled" : "not scored");

function PairsTable({ pairs }: { pairs: PropsBookPair[] }) {
  return (
    <>
    {/* tabs41: on a phone each pair is a card (player and number, the exchange's price beside the sportsbook's chance,
        the game and whether it settled), the first ten with "Show all"; the eight-column table scrolled sideways there. */}
    <PhoneList first={10} total={pairs.length} noun="pairs" className="divide-y divide-border text-xs sm:hidden">
      {pairs.map((p) => (
        <li key={p.subject} className="py-1.5" data-phone-card="props-pair">
          <div className="flex items-baseline justify-between gap-2">
            <span className="min-w-0"><span className="font-medium">{text(p.player)}</span> <span className="text-muted">{[p.team, p.pos].filter(Boolean).join(" · ")}</span></span>
            <span className="shrink-0 text-muted">{settledWord(p)}</span>
          </div>
          <p>{p.threshold != null ? `${p.threshold} or more` : "–"} {statWord(p.stat)} <span className="text-muted">(book line {p.bookLine != null ? p.bookLine : "–"})</span></p>
          <p className="font-mono">
            exchange {centsOf(p.crowd)} <span className="text-muted">({centsOf(p.bid)} to {centsOf(p.ask)})</span><span className="font-sans"> · sportsbook </span>{chance(p.book)}
          </p>
          <p className="text-muted">{text(p.game)}, {p.week != null ? `week ${p.week}` : "–"}, {hours(p.hoursBefore)} before kickoff</p>
        </li>
      ))}
    </PhoneList>
    {/* tabs40: hundreds of player pairs (props/all, live check): the table scrolls in its own box with its header in view. */}
    <div className="hidden max-h-[70vh] overflow-auto sm:block" tabIndex={0} aria-label="Exchange and sportsbook pairs, scrolls">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 z-10 bg-surface text-muted">
          <tr>
            <th className="py-1 pr-3 font-medium">Player</th>
            <th className="py-1 pr-3 font-medium">Number</th>
            <th className="py-1 pr-3 text-right font-medium">Exchange price</th>
            <th className="py-1 pr-3 text-right font-medium">Sportsbook's chance</th>
            <th className="py-1 pr-3 font-medium">Sportsbook's odds</th>
            <th className="py-1 pr-3 font-medium">Game</th>
            <th className="py-1 pr-3 text-right font-medium">Before kickoff</th>
            <th className="py-1 pr-3 font-medium">Settled</th>
          </tr>
        </thead>
        <tbody>
          {pairs.map((p) => (
            <tr key={p.subject} className="border-t border-border align-top">
              <td className="py-1 pr-3">
                {text(p.player)}
                <span className="block text-muted">{[p.team, p.pos].filter(Boolean).join(" · ") || "–"}</span>
              </td>
              <td className="py-1 pr-3">
                {p.threshold != null ? `${p.threshold} or more` : "–"} {statWord(p.stat)}
                <span className="block text-muted">book line {p.bookLine != null ? p.bookLine : "–"}</span>
              </td>
              <td className="py-1 pr-3 text-right font-mono">
                {centsOf(p.crowd)}
                <span className="block text-muted">
                  {centsOf(p.bid)} to {centsOf(p.ask)}
                </span>
              </td>
              <td className="py-1 pr-3 text-right font-mono">
                {chance(p.book)}
                <span className="block text-muted">margin {p.overround != null ? `${(p.overround * 100).toFixed(1)}%` : "–"}</span>
              </td>
              <td className="py-1 pr-3 font-mono">
                over {text(p.overAmerican)}
                <span className="block">under {text(p.underAmerican)}</span>
              </td>
              <td className="py-1 pr-3">
                {text(p.game)}
                <span className="block text-muted">
                  {p.week != null ? `week ${p.week}` : "–"}, kickoff {stamp(p.kickoff)}
                </span>
              </td>
              <td className="py-1 pr-3 text-right font-mono">{hours(p.hoursBefore)}</td>
              <td className="py-1 pr-3">{settledWord(p)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

/**
 * The stored player-prop rows and both tests' own figures. Loads by itself; shows what is stored even when one half
 * could not be read. A record, not advice.
 */
export function PropsBook({ className = "" }: { className?: string }) {
  const fetchStored = useServerFn(loadPropsStored);
  const [stored, setStored] = useState<PropsStored | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setStored(undefined);
    fetchStored()
      .then((s) => live && setStored(s))
      .catch(() => live && setStored(null));
    return () => {
      live = false;
    };
  }, [fetchStored, attempt]);
  const book = stored?.book ?? null;
  const gate = stored?.gate ?? null;
  const line = propsSportsbookLine;
  return (
    <section className={`rounded-xl border border-border bg-surface px-5 py-4 ${className}`}>
      <p className="text-xs uppercase tracking-wider text-muted">A sportsbook's line beside the exchange's price, written down before each game</p>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        Every ten minutes, for games kicking off in the next day and a half, this site writes down the exchange's price that a player reaches a number (say 60 or more rushing yards) and one sportsbook's over/under line for the same player and number, with the sportsbook's built-in margin taken out. After the game the exchange's own settlement is recorded. The test asks whether the sportsbook's figure is a better guide than the exchange's price. A record, not advice.
      </p>
      <p className="mt-2 text-sm">
        <span className="font-medium">{VERDICT_WORDS[line.verdict] ?? line.verdict}.</span> <span className="text-muted">{line.headline}</span>
      </p>

      {stored === undefined ? (
        <p className="mt-2 text-sm text-muted">Reading the stored lines…</p>
      ) : stored === null ? (
        <p className="mt-2 text-sm text-muted">
          The stored lines could not be read just now.{" "}
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-1 inline-flex min-h-11 items-center rounded-md border border-border px-3 text-primary hover:bg-surface-2">
            Try again
          </button>
        </p>
      ) : !book ? (
        <p className="mt-2 text-sm text-muted">The stored sportsbook lines could not be read just now.</p>
      ) : (
        <>
          <p className="mt-2 text-sm">
            Stored so far: {whole(book.counts.rows)} readings of {whole(book.counts.units)} player lines{book.counts.firstAt ? `, from ${stamp(book.counts.firstAt)} to ${stamp(book.counts.lastAt)}` : ""}.{" "}
            {book.counts.lastAt ? <ReadAt prefix="Newest reading " at={book.counts.lastAt} className="mr-1" /> : null}
            <span className="text-muted">
              After their games: {whole(book.counts.yes)} settled yes (the player reached the number), {whole(book.counts.no)} settled no, {whole(book.counts.unsettled)} never settled, {whole(book.counts.waiting)} still waiting.
            </span>
          </p>
          {book.stopped && (
            <p className="mt-1 text-sm text-down">
              The sportsbook refused this site{book.stopped.status != null ? ` (status ${book.stopped.status})` : ""} on {stamp(book.stopped.at)}. It has not been asked since and is not asked again, so no new lines are being added.
            </p>
          )}
          {book.pairs.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No line has been stored yet. Lines are written only when a game is 2 to 36 hours away and both prices were read within ten minutes of each other.</p>
          ) : (
            <Fold summary="The newest stored lines" hint={`${book.pairs.length} of ${whole(book.counts.units)} player lines, each at its latest reading`} className="mt-3" inset>
              <p className="text-xs text-muted">
                "Exchange price" is the middle of the exchange's buy and sell prices, in cents on the dollar, with the two prices under it. "Sportsbook's chance" is the chance of the over that its odds imply once its margin is removed. "Margin" is how much the sportsbook's two prices add up to beyond a fair 100%. Odds are in the American style: a minus figure is the stake needed to win 100, a plus figure is the win on a stake of 100.
              </p>
              <div className="mt-2">
                <PairsTable pairs={book.pairs} />
              </div>
            </Fold>
          )}
          <Fold summary="What could not be paired" hint={`${whole(book.tallyTotals.paired)} paired of ${whole(book.tallyTotals.players)} players listed on the exchange, at each game's last reading`} className="mt-3" inset>
            <p className="text-xs text-muted">
              For each game and kind of number, at its last reading: players the exchange listed, how many were paired with a sportsbook line, how many had no sportsbook line at exactly the same number, how many were dropped because the exchange's buy and sell prices were more than 10 cents apart, and how many had sportsbook odds that could not be turned into a chance. {whole(book.counts.tallyRows)} tally readings stored across {whole(book.counts.tallyGames)} games.
            </p>
            <p className="mt-2 text-xs">
              In all: {whole(book.tallyTotals.players)} players listed, {whole(book.tallyTotals.paired)} paired, {whole(book.tallyTotals.noExactMatch)} with no line at the same number, {whole(book.tallyTotals.wideDrops)} dropped for a wide price, {whole(book.tallyTotals.oddBook)} with unusable odds.
            </p>
            {book.tallies.length > 0 && (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-muted">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Game</th>
                      <th className="py-1 pr-3 font-medium">Number</th>
                      <th className="py-1 pr-3 text-right font-medium">Players</th>
                      <th className="py-1 pr-3 text-right font-medium">Paired</th>
                      <th className="py-1 pr-3 text-right font-medium">No same number</th>
                      <th className="py-1 pr-3 text-right font-medium">Wide price</th>
                      <th className="py-1 pr-3 text-right font-medium">Unusable odds</th>
                      <th className="py-1 text-right font-medium">Before kickoff</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {book.tallies.map((t) => (
                      <tr key={t.subject} className="border-t border-border">
                        <td className="py-1 pr-3 font-sans">
                          {text(t.game)}
                          {t.week != null ? <span className="text-muted"> · week {t.week}</span> : null}
                        </td>
                        <td className="py-1 pr-3 font-sans">{statWord(t.stat)}</td>
                        <td className="py-1 pr-3 text-right">{whole(t.players)}</td>
                        <td className="py-1 pr-3 text-right">{whole(t.paired)}</td>
                        <td className="py-1 pr-3 text-right">{whole(t.noExactMatch)}</td>
                        <td className="py-1 pr-3 text-right">{whole(t.wideDrops)}</td>
                        <td className="py-1 pr-3 text-right">{whole(t.oddBook)}</td>
                        <td className="py-1 text-right">{hours(t.hoursBefore)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Fold>
        </>
      )}
      <Fold summary="The sportsbook-line test's own figures" hint={`results file written ${String(line.generatedAt).slice(0, 10)}`} className="mt-3" inset>
        <p className="text-xs text-muted">
          {line.reason} The results file is rebuilt from an export of the stored rows, so it can be behind the counts above: it holds {whole(line.units)} lines, {whole(line.settledUnits)} settled and {whole(line.scoredUnits)} scored.
        </p>
        <div className="mt-2">
          <Figures value={line} />
        </div>
      </Fold>

      <p className="mt-4 text-xs uppercase tracking-wider text-muted">A fuller player model, to be judged against the exchange's price</p>
      <p className="mt-2 text-sm">
        <span className="font-medium">{VERDICT_WORDS[propsGate.verdict] ?? propsGate.verdict}.</span> <span className="text-muted">{propsGate.headline}</span>
      </p>
      <p className="mt-1 text-xs text-muted">
        {propsGate.reason} Model fixed in advance: {propsGate.modelFrozen ? "yes" : "no, not yet"}. Mixing weight (called b: how much of the model is blended into the exchange's price, fitted on the practice weeks only): {propsGate.fittedB != null ? fig(propsGate.fittedB) : "– (not fitted yet)"}. In the results file: {whole(propsGate.counts.frozenUnits)} frozen quotes ({whole(propsGate.counts.learnUnits)} from the practice weeks {propsGate.learnWeeks.join(", ")}, {whole(propsGate.counts.examUnits)} from the exam weeks), {whole(propsGate.counts.addedThisRun)} added in its last run, {whole(propsGate.counts.conflicts)} that conflicted with an earlier copy.
      </p>
      {stored && gate && (
        <>
          <p className="mt-2 text-sm">
            Stored now: {whole(gate.counts.units)} frozen quotes from {whole(gate.counts.eventsDone)} finished game listings.{" "}
            <span className="text-muted">
              {whole(gate.counts.priced)} have a usable price, {whole(gate.counts.wide)} are marked wide (buy and sell prices too far apart to use); settled yes {whole(gate.counts.yes)}, no {whole(gate.counts.no)}, other {whole(gate.counts.unsettled)}
              {stored.gateSettle ? (
                <>
                  {" "}
                  <span title={`Kalshi's own settlement value of each unit (${stored.gateSettle.source}), read once and kept beside the frozen quotes, which are not changed. Not scored yet: how a part-value settlement counts is the test's next registered step.`}>
                    (Kalshi settled {whole(stored.gateSettle.partValue)} of the {whole(stored.gateSettle.units)} it was asked about at a part value between 0 and 1, not yes or no{stored.gateSettle.notAnswered ? `; ${whole(stored.gateSettle.notAnswered)} not answered` : ""}; <ReadAt at={stored.gateSettle.asOf} />)
                  </span>
                </>
              ) : null}
              . {whole(gate.counts.t6AfterGameDay)} have a quote time that falls after the game's own date, which the test counts as a warning. Exam weeks are {gate.frozen ? `open: a model and b (${fig(gate.frozen.b)}) were frozen ${stamp(gate.frozen.frozenAt)}` : "closed: they are not read until a model and b are frozen"}.
              {stored.examInjuries ? (
                <>
                  {" "}
                  <span title={`${stored.examInjuries.source}. Read by the site itself once each exam week's games are over, only after the freeze; a week once kept is never rewritten${stored.examInjuries.differing ? ` (a later read differed on ${whole(stored.examInjuries.differing)} team-weeks; the first copy is kept)` : ""}. Lists committed by hand for a week come first.`}>
                    Exam weeks' injury report read for week{stored.examInjuries.weeks.length === 1 ? "" : "s"} {weeksWords(stored.examInjuries.weeks)}: {whole(stored.examInjuries.players)} players listed out or doubtful across {whole(stored.examInjuries.teamWeeks)} team-weeks (<ReadAt at={stored.examInjuries.asOf} />).
                  </span>
                </>
              ) : null}
            </span>
          </p>
          {(gate.byPhase.length > 0 || gate.byWeekStat.length > 0) && (
            <Fold summary="Frozen quotes by week" hint={gate.byPhase.map((p) => `${p.phase}: ${whole(p.units)}`).join(", ") || undefined} className="mt-3" inset>
              <p className="text-xs text-muted">"Learn" weeks are practice weeks the model may be fitted on; "exam" weeks are the ones it is judged on.</p>
              <table className="mt-2 w-full text-left text-xs">
                <thead className="text-muted">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Season</th>
                    <th className="py-1 pr-3 font-medium">Week</th>
                    <th className="py-1 pr-3 font-medium">Number</th>
                    <th className="py-1 pr-3 text-right font-medium">Quotes</th>
                    <th className="py-1 text-right font-medium">Marked wide</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {gate.byWeekStat.map((w) => (
                    <tr key={`${w.season}|${w.week}|${w.stat}`} className="border-t border-border">
                      <td className="py-1 pr-3">{w.season ?? "–"}</td>
                      <td className="py-1 pr-3">{w.week ?? "–"}</td>
                      <td className="py-1 pr-3 font-sans">{statWord(w.stat)}</td>
                      <td className="py-1 pr-3 text-right">{whole(w.units)}</td>
                      <td className="py-1 text-right">{whole(w.wide)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Fold>
          )}
          {gate.units.length > 0 && (
            <Fold summary="The newest frozen quotes" hint={`${gate.units.length} of ${whole(gate.counts.units)}`} className="mt-3" inset>
              <p className="text-xs text-muted">Each line is one player's number nearest an even chance, with the exchange's price six hours before the contract closed. "Rungs" is how many numbers the exchange listed for that player.</p>
              {/* tabs40: the frozen quotes, the same: their own box, header in view. */}
              <div className="mt-2 max-h-[70vh] overflow-auto" tabIndex={0} aria-label="The newest frozen quotes, scrolls">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-surface text-muted">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Player</th>
                      <th className="py-1 pr-3 font-medium">Number</th>
                      <th className="py-1 pr-3 text-right font-medium">Exchange price</th>
                      <th className="py-1 pr-3 font-medium">Game</th>
                      <th className="py-1 pr-3 font-medium">Weeks</th>
                      <th className="py-1 pr-3 text-right font-medium">Rungs</th>
                      <th className="py-1 pr-3 font-medium">Settled</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gate.units.map((u) => (
                      <tr key={u.subject} className="border-t border-border align-top">
                        <td className="py-1 pr-3">{text(u.player)}</td>
                        <td className="py-1 pr-3">
                          {u.threshold != null ? `${u.threshold} or more` : "–"} {statWord(u.stat)}
                        </td>
                        <td className="py-1 pr-3 text-right font-mono">
                          {u.wide ? "wide" : centsOf(u.crowd)}
                          <span className="block text-muted">
                            {centsOf(u.bid)} to {centsOf(u.ask)}
                          </span>
                        </td>
                        <td className="py-1 pr-3">
                          {text(u.game)}
                          <span className="block text-muted">
                            {text(u.kickoffDay)}
                            {u.t6AfterGameDay ? " · quote time after the game's date" : ""}
                          </span>
                        </td>
                        <td className="py-1 pr-3">
                          {u.week != null ? `week ${u.week}` : "–"}
                          <span className="block text-muted">{text(u.phase)}</span>
                        </td>
                        <td className="py-1 pr-3 text-right font-mono">{whole(u.rungs)}</td>
                        <td className="py-1 pr-3">{text(u.result)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Fold>
          )}
        </>
      )}
      {stored && !gate && <p className="mt-2 text-sm text-muted">The stored frozen quotes could not be read just now.</p>}
      <Fold summary="The model gate's own figures" hint={`results file written ${String(propsGate.generatedAt).slice(0, 10)}`} className="mt-3" inset>
        <p className="text-xs text-muted">Everything the results file holds. The "yardstick" is the exchange's own accuracy on the practice weeks, which the model has to improve on; a Brier score is the squared distance between a stated chance and what happened, lower is better.</p>
        <div className="mt-2">
          <Figures value={propsGate} />
        </div>
      </Fold>
    </section>
  );
}
