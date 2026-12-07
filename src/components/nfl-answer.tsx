// The plain answer every NFL game leads with: who is likely to win, by how much, and how far to trust it. The answer
// is always the betting market's (moneyline with the bookmaker's margin removed), because nothing this site has built
// beats it yet; the trust line is the market's own record at that price in the registered history test, and the two
// models being tested are named with their status, never as a pick.
import { Pill } from "@/components/ui/pill";
import type { Anchored, AnchoredTally, Matchup } from "@/lib/nfl-desk.functions";
import { nflGameResults } from "@/lib/nfl-game-results";
import { favouriteRecord, plainAnswer } from "@/lib/nfl-standings";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}%` : "–");
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");

export const MODEL_PASSED = nflGameResults.parts.find((p) => p.id === "A")?.pass === true;
const TEST_YEARS = `${nflGameResults.test[0]}–${nflGameResults.test[1]}`;
export const MARKET_RECORD = favouriteRecord(nflGameResults.reliability.market);

/** "ATL by 6.5" from the home side's spread (points the home team is favoured by). */
export function spreadText(m: Pick<Matchup, "home" | "away">, homeBy: number | null | undefined): string {
  if (!ok(homeBy)) return "–";
  if (Math.abs(homeBy) < 0.05) return "even";
  const by = Math.abs(homeBy).toFixed(1).replace(/\.0$/, "");
  return homeBy > 0 ? `${m.home.team} by ${by}` : `${m.away.team} by ${by}`;
}

/** A short form for lists: "ATL 64%" or "–". */
export function shortAnswer(m: Matchup): string {
  const a = plainAnswer(m, nflGameResults.reliability.market);
  if (m.played && ok(m.homeScore) && ok(m.awayScore)) return `Final ${m.away.team} ${m.awayScore}, ${m.home.team} ${m.homeScore}`;
  if (a.chance == null) return "No line yet";
  return a.favourite ? `${a.favourite} ${pct(a.chance)}` : `Toss-up (${pct(a.chance)})`;
}

/**
 * The lead of a game card. Before kickoff: "ATL is likely to win — 64%", the spread, and the trust line. After the
 * final: the result, and whether the market's favourite won.
 */
export function NflAnswer({ m, a, anchoredTally, compact = false }: { m: Matchup; a?: Anchored; anchoredTally?: AnchoredTally | null; compact?: boolean }) {
  const ans = plainAnswer(m, nflGameResults.reliability.market);
  const final = m.played && ok(m.homeScore) && ok(m.awayScore);
  const winner = final ? (m.homeScore! > m.awayScore! ? m.home.team : m.homeScore! < m.awayScore! ? m.away.team : null) : null;
  const tone = ans.strength === "strong" || ans.strength === "favourite" ? "text-fg" : "text-muted";
  return (
    <div className="space-y-1.5">
      {final ? (
        <p className="text-lg font-semibold leading-snug">
          {winner ? `${winner} won` : "A tie"}, {m.away.team} {m.awayScore} – {m.home.team} {m.homeScore}
        </p>
      ) : (
        <p className={`text-lg font-semibold leading-snug ${tone}`}>
          {ans.headline}
          {ans.chance != null && ans.favourite && <span className="font-mono"> · {pct(ans.chance)}</span>}
        </p>
      )}
      <p className="text-xs text-muted">
        {final
          ? ans.favourite
            ? `Before kickoff the betting market had ${ans.favourite} at ${pct(ans.chance)}: ${winner === ans.favourite ? "the favourite won" : winner ? "the underdog won" : "it ended level"}.`
            : "Before kickoff the betting market had no clear favourite."
          : ans.chance != null
            ? `The betting market's chance (moneyline, bookmaker's margin taken out)${ok(m.market.spread) ? `; spread ${spreadText(m, m.market.spread)}` : ""}${ok(m.market.total) ? `, total ${m.market.total} points` : ""}.`
            : "No moneyline is posted in nflverse's games file yet, so there is no market chance to show."}
      </p>
      {!final && ans.chance != null && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Pill tone="up" dot title={`Registered test 2026-12-05-nfl-game-model-history, ${whole(nflGameResults.games)} games`}>Market: tested, the benchmark</Pill>
          <Pill tone="muted" dot title="Neither of the site's own NFL models has beaten the market">{MODEL_PASSED ? "Our model: passed" : "Our models: not better than the market"}</Pill>
        </div>
      )}
      {!final && !compact && ans.chance != null && (
        <p className="text-xs text-muted">
          How far to trust it:{" "}
          {ans.track && ans.track.games >= 30
            ? `in ${TEST_YEARS}, when the market gave a side ${Math.round(ans.track.from * 100)}–${Math.round(ans.track.to * 100)}%, that side won ${pct(ans.track.favouriteWon)} of ${whole(ans.track.games)} games.`
            : `too few tested games at this price to say; across ${TEST_YEARS} the market's favourite won ${whole(MARKET_RECORD.won)} of ${whole(MARKET_RECORD.games)} games.`}{" "}
          {a && ok(a.home)
            ? `The market-anchored figure being tested says ${m.home.team} ${pct(a.home)} (${anchoredTally ? `${whole(anchoredTally.graded)} graded games so far, ` : ""}nothing decided yet); the frozen model lost to the market in its test.`
            : "The frozen model lost to the market in its test, so it is shown below for reference only."}
        </p>
      )}
    </div>
  );
}
