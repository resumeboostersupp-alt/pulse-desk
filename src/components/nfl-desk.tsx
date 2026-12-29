import { nflLead } from "@/lib/tab-leads";
import { PhoneList } from "@/components/ui/phone-list";
import { useEffect, useMemo, useState } from "react";
import { View, ViewBar } from "@/components/ui/page-views";
import { AnswerLine } from "@/components/ui/answer-line";
import { DfsSalaries } from "@/components/dfs-salaries";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { ReadAt } from "@/components/ui/read-at";
import { NflTeamPage } from "@/components/nfl-team";
import { InjuryNews } from "@/components/nfl-injury";
import { loadNflDeskView, type Anchored, type Chip, type ExchangePrice, type Matchup, type NflDeskView, type Side, type Weather } from "@/lib/nfl-desk.functions";
import { ANCHOR, ANCHORED_ID } from "@/lib/nfl-anchored";
import { CLV_ID, clvLine } from "@/lib/nfl-clv";
import { nflGameResults } from "@/lib/nfl-game-results";
import { NflModelVsMarket } from "@/components/model-vs-market";
import { MARKET_RECORD, NflAnswer, shortAnswer } from "@/components/nfl-answer";
import { NflGamePage } from "@/components/nfl-game";
import { NflStandings } from "@/components/nfl-standings";
import { Pill } from "@/components/ui/pill";
import { byDay, byeTeams, weekFavourites } from "@/lib/nfl-standings";
import { splitWeek } from "@/lib/tabs2-a";
import { nyTime } from "@/lib/feed-freshness";
import { loadRoleNewsView, type ForwardTally, type RoleNewsView, type UsageLine } from "@/lib/nfl-role-news.functions";
import { FORWARD_ID, HISTORY_ID, SPEAKER_SHORT, isCoach, paraphrase, type RoleItem } from "@/lib/nfl-role-news";
import { nflRoleNewsResults } from "@/lib/nfl-role-news-results";
import { fmtSigned } from "@/components/ui/format";
import { signedMinus } from "@/lib/signed-text";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}%` : "–");
const num = (x: number | null | undefined, d = 1) => (ok(x) ? x.toFixed(d) : "–");
const ord = (x: number | null | undefined) => (ok(x) ? `${x}${x % 100 >= 11 && x % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][x % 10] ?? "th"}` : "–");
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const kickoffText = (ms: number | null) => (ms == null ? "–" : new Date(ms).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }));

/** "ATL by 6.5" from the home side's spread (points the home team is favoured by). */
function spreadText(m: Pick<Matchup, "home" | "away">, homeBy: number | null | undefined): string {
  if (!ok(homeBy)) return "–";
  if (Math.abs(homeBy) < 0.05) return "even";
  return homeBy > 0 ? `${m.home.team} by ${num(Math.abs(homeBy), 1).replace(/\.0$/, "")}` : `${m.away.team} by ${num(Math.abs(homeBy), 1).replace(/\.0$/, "")}`;
}

const MODEL_PASSED = nflGameResults.parts.find((p) => p.id === "A")?.pass === true;
const CALIBRATED = nflGameResults.parts.find((p) => p.id === "B")?.pass === true;

/** The model's standing in one line, read from its results file. */
function modelStanding(): string {
  const r = nflGameResults;
  if (MODEL_PASSED) return r.headline;
  return `Tested: did not pass. On ${whole(r.games)} games from ${r.test[0]} to ${r.test[1]}, the betting market's win chances were better than this model's (log loss ${num(r.overall.market.logLoss, 3)} against ${num(r.overall.model.logLoss, 3)}; lower is better). So the model's figure is shown beside the market's for reference, never as a pick or an edge.`;
}

function PriceRow({ label, home, sub, tone = "" }: { label: string; home: number | null | undefined; sub?: React.ReactNode; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 py-0.5">
      <span className="text-xs text-muted">{label}</span>
      <span className={`font-mono text-sm ${tone}`}>
        {pct(home)}
        {sub && <span className="ml-1 text-xs text-muted">{sub}</span>}
      </span>
    </div>
  );
}

function exchangeSub(p: ExchangePrice | null | undefined) {
  if (!p) return null;
  return (
    <>
      {/* The move of the HOME chance shown beside it (a stored away-side market's move is flipped), over the last day. */}
      {ok(p.homeChangeDay) && Math.round(p.homeChangeDay * 100) !== 0 ? `${p.homeChangeDay > 0 ? "+" : "−"}${Math.abs(Math.round(p.homeChangeDay * 100))} pts in a day · ` : ""}
      <ReadAt at={p.seenAt} every="1 hour" />
    </>
  );
}

function weatherText(m: Matchup, w: Weather | undefined): string {
  if (/^(dome|closed)$/i.test(m.roof)) return "Indoors";
  if (m.played) return m.roof === "outdoors" ? "Played outdoors" : m.roof === "open" ? "Played with the roof open" : "–";
  const maybeShut = /retractable/i.test(m.roof) || m.roof === "";
  if (!w) return maybeShut ? "Roof may be open or closed; no forecast read yet" : "Outdoors; no forecast read yet";
  const bits = [ok(w.tempF) ? `${Math.round(w.tempF)}°F` : null, ok(w.windMph) ? `wind ${Math.round(w.windMph)} mph${ok(w.gustMph) ? ` (gusts ${Math.round(w.gustMph)})` : ""}` : null, ok(w.precipChance) ? `${Math.round(w.precipChance)}% chance of rain or snow` : null].filter(Boolean);
  return `${maybeShut ? "If the roof is open: " : ""}${bits.join(", ") || "–"} at kickoff`;
}

function SideLine({ s, home }: { s: Side; home: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-xs uppercase tracking-wider text-muted">{home ? "Home" : "Away"} · {s.team}</p>
      <p className="text-sm">
        QB <span className="font-medium">{s.qb.qb?.name ?? "–"}</span>
        <span className="text-xs text-muted"> ({s.qb.source}{s.qb.injury ? `, ${s.qb.injury.toLowerCase()}` : ""})</span>
        {s.qbChange && <span className="ml-1 rounded bg-down/10 px-1 text-xs text-down">new starter</span>}
      </p>
      <p className="text-xs text-muted">
        Rest {s.rest != null ? `${s.rest} days` : "–"} · travel {s.miles != null ? `${whole(s.miles)} mi` : "–"} · Elo {whole(s.elo)}
      </p>
      <p className="text-xs text-muted">
        EPA ranks: net {ord(s.netRank)}, pass O {ord(s.passOffRank)}, rush O {ord(s.rushOffRank)}, pass D {ord(s.passDefRank)}, rush D {ord(s.rushDefRank)}
      </p>
      {s.out.length > 0 && (
        <p className="text-xs">
          <span className="text-down">Out or doubtful:</span> {s.out.slice(0, 6).map((i) => `${i.name} (${i.pos})`).join(", ")}
          {s.out.length > 6 ? ` and ${s.out.length - 6} more` : ""}
        </p>
      )}
      {s.questionable.length > 0 && <p className="text-xs text-muted">Questionable: {s.questionable.map((i) => `${i.name} (${i.pos})`).join(", ")}</p>}
    </div>
  );
}

const UNTESTED = "Untested — shown as context, not used in any score.";

function ChipView({ c }: { c: Chip }) {
  const fired = c.used && c.points !== 0;
  const tone = !c.used ? "border-dashed text-muted" : fired ? (c.tone === "home" ? "border-up/40" : "border-down/40") : "";
  return (
    <li className={`rounded-lg border border-border px-2 py-1 text-xs ${tone}`} title={`${c.source}${c.used ? "" : `. ${UNTESTED}`}`}>
      <span className="text-muted">{c.label}: </span>
      <span>{c.value || "–"}</span>
      {fired && <span className="ml-1 font-mono text-muted">({c.points > 0 ? "+" : "−"}{Math.abs(c.points).toFixed(1)} pts home margin)</span>}
    </li>
  );
}

/** The lead of each card: the market's chance, the market-anchored figure being tested, and the gap. */
function Lead({ m, a }: { m: Matchup; a: Anchored | undefined }) {
  const gap = a?.gap;
  const gapText = ok(gap) ? `${signedMinus(gap * 100, 1)} pts` : "–";
  return (
    <div className="grid grid-cols-3 gap-2">
      <div>
        <p className="text-xs text-muted">Market: {m.home.team} wins</p>
        <p className="font-mono text-lg">{pct(m.market.home)}</p>
      </div>
      <div>
        <p className="text-xs text-muted">Model: {m.home.team} wins (market-anchored, being tested)</p>
        <p className="font-mono text-lg text-muted">{pct(a?.home)}</p>
      </div>
      <div>
        <p className="text-xs text-muted" title="The model's home-win chance less the market's, in percentage points, from the unrounded chances">Gap, {m.home.team} (pct pts)</p>
        <p className="font-mono text-lg text-muted">{gapText}</p>
      </div>
    </div>
  );
}

export function MatchupCard({ m, weather, prices, anchored, anchoredTally, onTeam, onGame }: { m: Matchup; weather?: Weather; prices?: { kalshi: ExchangePrice | null; polymarket: ExchangePrice | null }; anchored?: Anchored; anchoredTally?: NflDeskView["anchoredForward"]; onTeam: (team: string) => void; onGame?: (id: string) => void }) {
  const used = anchored?.chips.filter((c) => c.used) ?? [];
  const context = anchored?.chips.filter((c) => !c.used) ?? [];
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">
            <button type="button" className="cell-tap underline-offset-2 hover:underline" onClick={() => onTeam(m.away.team)}>{m.away.team}</button>
            {m.neutral ? " vs " : " at "}
            <button type="button" className="cell-tap underline-offset-2 hover:underline" onClick={() => onTeam(m.home.team)}>{m.home.team}</button>
            {m.div && <span className="ml-2 text-xs font-normal text-muted">division game</span>}
          </h2>
          <p className="font-mono text-xs text-muted" suppressHydrationWarning>
            {m.played ? `Final: ${m.away.team} ${m.awayScore}, ${m.home.team} ${m.homeScore}` : kickoffText(m.kickoff)}
          </p>
        </div>
        <p className="mt-1 text-xs text-muted">{m.stadium || "–"}{m.neutral ? " (neutral site)" : ""} · {weatherText(m, weather)}</p>
      </div>
      <div className="border-b border-border px-4 py-3">
        <NflAnswer m={m} a={anchored} anchoredTally={anchoredTally} />
        {onGame && (
          <button type="button" className="mt-2 min-h-9 rounded-lg border border-border px-3 text-xs" onClick={() => onGame(m.id)}>
            Game page: matchup, injuries, weather, line moves
          </button>
        )}
      </div>
      <div className="space-y-2 border-b border-border px-4 py-3">
        <p className="text-xs uppercase tracking-wider text-muted">The numbers behind it</p>
        <Lead m={m} a={anchored} />
        {used.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Variables used in the market-anchored figure">
            {used.map((c) => (
              <ChipView key={c.key} c={c} />
            ))}
          </ul>
        )}
        {context.length > 0 && (
          <div>
            <ul className="flex flex-wrap gap-1.5" aria-label="Context variables">
              {context.map((c) => (
                <ChipView key={c.key} c={c} />
              ))}
            </ul>
            <p className="mt-1 text-xs text-muted">Dashed chips: {UNTESTED}</p>
          </div>
        )}
        {anchored?.capped && <p className="text-xs text-muted">The rules would have moved it further; it is held to {Math.round(ANCHOR.cap * 100)} percentage points of win chance from the market.</p>}
      </div>
      <Fold summary="Other prices and ratings" hint="exchanges, the frozen model, Elo, spread, total">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted">Chance {m.home.team} wins</p>
          <PriceRow label="Betting market (moneyline, margin removed)" home={m.market.home} />
          <PriceRow label="Kalshi" home={prices?.kalshi?.home} sub={exchangeSub(prices?.kalshi)} />
          <PriceRow label="Polymarket" home={prices?.polymarket?.home} sub={exchangeSub(prices?.polymarket)} />
          <PriceRow label={MODEL_PASSED ? "Model" : CALIBRATED ? "Model (being tested)" : "Model rating (being tested)"} home={m.model?.home} tone="text-muted" />
          <PriceRow label="Elo alone (being tested)" home={m.eloHome} tone="text-muted" />
          <div className="mt-1 flex items-baseline justify-between gap-2 border-t border-border pt-1">
            <span className="text-xs text-muted">Spread: market / model</span>
            <span className="font-mono text-sm">{spreadText(m, m.market.spread)} <span className="text-muted">/ {spreadText(m, m.model?.margin)}</span></span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs text-muted">Total points (market)</span>
            <span className="font-mono text-sm">{num(m.market.total, 1)}</span>
          </div>
          {m.firstSpread != null && m.market.spread != null && m.firstSpread !== m.market.spread && (
            <p className="text-xs text-muted">The spread moved from {spreadText(m, m.firstSpread)} since the site first read it this week.</p>
          )}
        </div>
      </Fold>
      <div className="grid grid-cols-1 gap-3 border-t border-border px-4 py-3 sm:grid-cols-2">
        <SideLine s={m.away} home={false} />
        <SideLine s={m.home} home />
      </div>
      {m.notes.length > 0 && (
        <ul className="border-t border-border px-4 py-2 text-xs text-muted">
          {m.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Moved({ view }: { view: NflDeskView }) {
  const mv = view.core.data?.moved;
  if (!mv) return null;
  const list = (title: string, rows: Array<{ text: string }>) => (
    <div className="min-w-0 rounded-xl border border-border bg-bg px-3 py-2">
      <p className="text-xs text-muted">{title}</p>
      {rows.length ? (
        <ul className="mt-1 space-y-0.5 text-sm">
          {rows.map((r) => (
            <li key={r.text}>{r.text}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">Nothing to show.</p>
      )}
    </div>
  );
  const exchanges = Object.entries(view.exchanges.data ?? {})
    .flatMap(([id, p]) => (["kalshi", "polymarket"] as const).map((venue) => ({ id, venue, p: p[venue] })))
    .filter((x) => x.p && ok(x.p.changeDay) && Math.abs(x.p.changeDay) >= 0.03)
    .sort((a, b) => Math.abs(b.p!.changeDay!) - Math.abs(a.p!.changeDay!))
    .slice(0, 6)
    .map((x) => {
      const m = view.core.data?.matchups.find((g) => g.id === x.id);
      return { text: `${m ? `${m.away.team} at ${m.home.team}` : x.id}: ${x.venue === "kalshi" ? "Kalshi" : "Polymarket"} ${x.p!.side} ${x.p!.changeDay! > 0 ? "up" : "down"} ${Math.abs(Math.round(x.p!.changeDay! * 100))} pts in a day` };
    });
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3">
      <h2 className="text-sm font-medium">What moved this week</h2>
      <p className="text-xs text-muted">Since week {mv.week ?? "–"}'s games and since the site first read this week's lines. Facts, not forecasts.</p>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {list("Biggest Elo changes from the last game", mv.elo)}
        {list("EPA-per-play rank changes", mv.epa)}
        {list("Point spreads that moved", mv.lines)}
        {list("Quarterback changes and flags", mv.qb)}
        {list("Skill players out or doubtful", mv.injuries.slice(0, 10))}
        {list("Exchange prices that moved 3 points or more in the last 24 hours", exchanges)}
      </div>
    </section>
  );
}

function Record({ view }: { view: NflDeskView }) {
  const r = nflGameResults;
  const f = view.forward;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="px-4 py-3">
        <h2 className="text-sm font-medium">The model's record against the betting market</h2>
        <p className="mt-1 text-sm">{r.headline}</p>
        <p className="mt-1 text-xs text-muted">Register entries 2026-12-05-nfl-game-model-history (history) and 2026-12-05-nfl-game-model-forward (from week 14 of 2026, written before each kickoff). Fitted on {r.train[0]}–{r.train[1]}, tested on {r.test[0]}–{r.test[1]}, never shuffled.</p>
      </div>
      <Fold summary="The four registered parts" hint={r.passed.length ? `${r.passed.length} passed` : "none passed"} className="border-t border-border">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-3 font-normal">Part</th>
                <th className="py-1 pr-3 font-normal">Verdict</th>
                <th className="py-1 font-normal">Numbers</th>
              </tr>
            </thead>
            <tbody>
              {r.parts.map((p) => (
                <tr key={p.id} className="border-t border-border align-top">
                  <td className="py-1 pr-3">{p.id}. {p.label}</td>
                  <td className={`py-1 pr-3 ${p.pass ? "text-up" : "text-down"}`}>{p.verdict}</td>
                  <td className="py-1 font-mono text-xs">
                    {p.id === "A" && `market minus model log loss ${num(r.partA.mean, 4)} (t ${num(r.partA.t, 1)}); halves ${num(r.partA.firstHalf, 4)} / ${num(r.partA.secondHalf, 4)}`}
                    {p.id === "B" && `slope ${num(r.partB.slope, 2)}, intercept ${num(r.partB.intercept, 2)} (market: ${num(r.partB.marketSlope, 2)}, ${num(r.partB.marketIntercept, 2)})`}
                    {p.id === "C" && `${whole(r.partC.picks)} picks, ${whole(r.partC.wins)} won, ${num(r.partC.mean * 100, 1)}% per unit (t ${num(r.partC.t, 1)})`}
                    {p.id === "D" && `${whole(r.partD.picks)} picks, ${whole(r.partD.wins)} won, ${whole(r.partD.pushes)} pushes, ${num(r.partD.mean * 100, 1)}% per unit (t ${num(r.partD.t, 1)})`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">Where the model's and the market's favourites differed ({whole(r.favouritesDiffer.games)} games), the market's was right {whole(r.favouritesDiffer.marketRight)} times and the model's {whole(r.favouritesDiffer.modelRight)}.</p>
      </Fold>
      <Fold summary="Season by season" hint={`${r.bySeason.length} seasons`} className="border-t border-border">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-3 font-normal">Season</th>
                <th className="py-1 pr-3 text-right font-normal">Games</th>
                <th className="py-1 pr-3 text-right font-normal">Market log loss</th>
                <th className="py-1 pr-3 text-right font-normal">Model log loss</th>
                <th className="py-1 text-right font-normal">Elo alone</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {r.bySeason.map((s) => (
                <tr key={s.season} className="border-t border-border">
                  <td className="py-1 pr-3 font-sans">{s.season}</td>
                  <td className="py-1 pr-3 text-right">{s.games}</td>
                  <td className="py-1 pr-3 text-right">{num(s.market.logLoss, 3)}</td>
                  <td className="py-1 pr-3 text-right">{num(s.model.logLoss, 3)}</td>
                  <td className="py-1 text-right">{num(s.elo.logLoss, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Fold>
      <Fold summary="Charts: model against market" hint="calibration and the running log-loss gap" className="border-t border-border">
        <div className="px-4 pb-3">
          <NflModelVsMarket />
        </div>
      </Fold>
      <Fold summary="Calibration: when it said X%, how often the home side won" hint="ten bands" className="border-t border-border">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[460px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-3 font-normal">Chance band</th>
                <th className="py-1 pr-3 text-right font-normal">Model: games, said, happened</th>
                <th className="py-1 text-right font-normal">Market: games, said, happened</th>
              </tr>
            </thead>
            <tbody className="font-mono text-xs">
              {r.reliability.model.map((b, i) => {
                const k = r.reliability.market[i];
                return (
                  <tr key={b.from} className="border-t border-border">
                    <td className="py-1 pr-3 font-sans">{Math.round(b.from * 100)}–{Math.round(b.to * 100)}%</td>
                    <td className="py-1 pr-3 text-right">{b.n} · {pct(b.said)} · {pct(b.happened)}</td>
                    <td className="py-1 text-right">{k.n} · {pct(k.said)} · {pct(k.happened)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Fold>
      <Fold summary="Forward record from week 14 of 2026" hint={f ? `${f.graded} graded, filling in` : "not read"} className="border-t border-border">
        {f ? (
          <p className="text-sm">
            {whole(f.written)} games written before kickoff; {whole(f.graded)} graded ({whole(f.withMarket)} with a market price). Log loss so far: model {num(f.modelLogLoss, 3)}, market {num(f.marketLogLoss, 3)}. Filling in: nothing is decided until {f.need} graded games or the end of the 2027 regular season.
            {" "}<span title={`Register ${CLV_ID}`}>{clvLine(f.clv)}</span>
          </p>
        ) : (
          <p className="text-sm text-muted">The forward record could not be read just now.</p>
        )}
      </Fold>
      <Fold summary="Market-anchored figure: forward record from week 14 of 2026" hint={view.anchoredForward ? `${view.anchoredForward.graded} graded, filling in` : "not read"} className="border-t border-border">
        {view.anchoredForward ? (
          <div className="space-y-2">
            <p className="text-sm">
              {whole(view.anchoredForward.written)} games written before kickoff; {whole(view.anchoredForward.graded)} graded, {whole(view.anchoredForward.moved)} where it differed from the market. Log loss so far: market-anchored {num(view.anchoredForward.anchoredLogLoss, 3)}, market {num(view.anchoredForward.marketLogLoss, 3)}; Brier {num(view.anchoredForward.anchoredBrier, 3)} against {num(view.anchoredForward.marketBrier, 3)} (lower is better). Filling in: nothing is decided until {view.anchoredForward.need} graded games or {view.anchoredForward.judgeDate}.
              {" "}<span title={`Register ${CLV_ID}`}>{clvLine(view.anchoredForward.clv)}</span>
            </p>
            {view.anchoredForward.graded > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[360px] text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="py-1 pr-3 font-normal">Chance band</th>
                      <th className="py-1 text-right font-normal">Games, said, happened</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {view.anchoredForward.bands.filter((b) => b.n > 0).map((b) => (
                      <tr key={b.from} className="border-t border-border">
                        <td className="py-1 pr-3 font-sans">{Math.round(b.from * 100)}–{Math.round(b.to * 100)}%</td>
                        <td className="py-1 text-right">{b.n} · {pct(b.said)} · {pct(b.happened)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">The forward record could not be read just now.</p>
        )}
      </Fold>
      <Fold summary="How the market-anchored figure is made" className="border-t border-border">
        <div className="space-y-1 text-xs text-muted">
          <p>Register entry {ANCHORED_ID}, written down before any game was graded. It starts from the betting market's own chance (the two moneylines with the bookmaker's margin removed), turns it into a point margin (spread of outcomes {ANCHOR.sd} points), and adds small fixed amounts: a new starting quarterback {ANCHOR.qbChange} points against that side; each starting RB, top-two WR or top TE listed Out or Doubtful {ANCHOR.skillOut} (at most {ANCHOR.skillCap} a side); a short week (5 days or fewer against 6 or more) {ANCHOR.shortWeek}; a bye (13 days or more against 9 or fewer) {ANCHOR.bye}; an away side crossing two or more time zones east to a kickoff before 2 p.m. local {ANCHOR.eastEarly}. Wind of {ANCHOR.windMph} mph or more, or a {ANCHOR.precipChance}% chance of rain or snow, at an outdoor kickoff shrinks the margin by {Math.round((1 - ANCHOR.weatherShrink) * 100)}% toward even. The result is never more than {Math.round(ANCHOR.cap * 100)} percentage points of win chance from the market.</p>
          <p>None of these amounts was fitted to results; they are fixed and will not be re-tuned. The closing line is very hard to beat and the market has priced most of this news already, so the expected outcome is that this figure loses to the market or ties it. It is judged forward on log loss and Brier against the market, and shown beside it only as "being tested". Nothing here is advice and no stake size is suggested.</p>
          <p>Missing inputs count as zero and show "–". EPA per play, Elo and the line move are shown for context only. Success rate is not shown: it needs nflverse's play-by-play files, too large to read within the desk's time budget.</p>
        </div>
      </Fold>
      <Fold summary="What the model uses, and what it leaves out" className="border-t border-border">
        <div className="space-y-1 text-xs text-muted">
          <p>Inputs: an Elo rating (every game since 1999, home field 48 points, a third of the way back to average each summer), EPA per play for offense and defense (nflverse's team statistics, which it sums from its play-by-play; the last 20 games, recent games weighted more), the rest gap, the away team's travel, a change of starting quarterback, and home field. Fitted coefficients: {r.fit.names.map((n, i) => `${n} ${num(r.fit.coef[i], 2)}`).join(", ")}; spread of outcomes {num(r.fit.s, 1)} points.</p>
          <p>{r.note}</p>
          <p>Weather, injuries other than the quarterback, and the exchange prices are shown for context only; the frozen model does not use them (the market-anchored figure above uses some of them, within its 5-point cap).</p>
          <p>Nothing on this page is advice, and no stake size is suggested anywhere.</p>
        </div>
      </Fold>
    </section>
  );
}

/** "How far to trust each number": the market, the two models, each with its test status and its record so far. */
function TrustCard({ view }: { view: NflDeskView }) {
  const r = nflGameResults;
  const af = view.anchoredForward;
  const f = view.forward;
  const row = (name: string, pill: React.ReactNode, said: React.ReactNode) => (
    <li className="grid grid-cols-1 gap-1 border-t border-border py-2 sm:grid-cols-[13rem_1fr] sm:gap-3">
      <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">{name} {pill}</span>
      <span className="text-xs text-muted">{said}</span>
    </li>
  );
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3">
      <h2 className="text-sm font-medium">How far to trust each number</h2>
      <ul className="mt-1">
        {row(
          "Betting market",
          <Pill tone="up" dot>tested</Pill>,
          `The answer on every card. In ${r.test[0]}–${r.test[1]} its favourite won ${whole(MARKET_RECORD.won)} of ${whole(MARKET_RECORD.games)} games (${pct(MARKET_RECORD.games ? MARKET_RECORD.won / MARKET_RECORD.games : null)}), with log loss ${num(r.overall.market.logLoss, 3)} and a calibration slope of ${num(r.partB.marketSlope, 2)} (1 means its chances came true exactly as often as they said).`,
        )}
        {row(
          "Frozen game model",
          <Pill tone={MODEL_PASSED ? "up" : "down"} dot>{MODEL_PASSED ? "passed" : "tested: lost to the market"}</Pill>,
          `Elo, EPA per play, rest, travel and quarterback changes. On the same ${whole(r.games)} games its log loss was ${num(r.overall.model.logLoss, 3)} against the market's ${num(r.overall.market.logLoss, 3)} (lower is better). Forward from week 14 of 2026: ${f ? `${whole(f.graded)} graded, model ${num(f.modelLogLoss, 3)} vs market ${num(f.marketLogLoss, 3)}` : "not read"}; nothing decided until ${f?.need ?? 400} games.`,
        )}
        {row(
          "Market-anchored figure",
          <Pill tone="muted" dot>being tested</Pill>,
          af
            ? `The market's chance moved at most 5 points for quarterback changes, starters out, rest, travel and weather. ${whole(af.graded)} ${af.graded === 1 ? "game" : "games"} graded so far: log loss ${num(af.anchoredLogLoss, 3)} against the market's ${num(af.marketLogLoss, 3)}, Brier ${num(af.anchoredBrier, 3)} against ${num(af.marketBrier, 3)}. Nothing decided until ${af.need} games or ${af.judgeDate}.`
            : "Its forward record could not be read just now.",
        )}
      </ul>
      <p className="mt-1 text-xs text-muted">The full record, by season and by chance band, is at the foot of this tab. Nothing here is advice, and no stake size is suggested.</p>
    </section>
  );
}

/** One list of the week's games, by day (tabs2 A: drawn twice, for games to play and finished games). */
function WeekDays({ list, onGame }: { list: Array<{ day: string; games: Matchup[] }>; onGame: (id: string) => void }) {
  return (
    <>
      {list.map((d) => (
        <div key={d.day}>
          <p className="text-xs font-medium uppercase tracking-wider text-muted" suppressHydrationWarning>{d.day}</p>
          <ul>
            {d.games.map((m) => (
              <li key={m.id}>
            <button type="button" onClick={() => onGame(m.id)} className="flex min-h-10 w-full flex-wrap items-baseline justify-between gap-x-3 border-t border-border py-1 text-left hover:bg-surface-2">
              <span className="text-sm">
                <span className="inline-block w-20 font-mono text-xs text-muted" suppressHydrationWarning>{m.kickoff == null ? "–" : new Date(m.kickoff).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
                {m.away.team} {m.neutral ? "vs" : "at"} {m.home.team}
              </span>
              <span className="font-mono text-xs">{shortAnswer(m)}</span>
            </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** The week at a glance: every game by day in the viewer's own time zone, with its plain answer, and the teams on a bye. */
function WeekView({ core, onGame }: { core: NonNullable<NflDeskView["core"]["data"]>; onGame: (id: string) => void }) {
  // tabs2 A: games still to play lead; finished ones wait in one fold under them (a week read on Sunday night opened on
  // Thursday's final). A week with nothing left to play, or nothing played, shows as it always did.
  const { toPlay, finished } = splitWeek(core.matchups);
  const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const days = byDay(toPlay, dayOf);
  const doneDays = byDay(finished, dayOf);
  const byes = byeTeams(core);
  const zone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return "your time zone";
    }
  })();
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3">
      <h2 className="text-sm font-medium">Week {core.week} at a glance</h2>
      <p className="text-xs text-muted" suppressHydrationWarning>Kickoffs in your time ({zone}). Each line names the betting market's favourite and its chance.</p>
      {!core.matchups.length ? (
        <p className="mt-2 text-sm text-muted">No games are on this week's schedule{core.week > 18 ? " (the season may be over)" : ""}.</p>
      ) : (
        <div className="mt-2 space-y-2">
          <WeekDays list={days} onGame={onGame} />
          {doneDays.length > 0 && (
            <Fold summary={`Finished this week (${finished.length})`} hint="final scores" inset>
              <WeekDays list={doneDays} onGame={onGame} />
            </Fold>
          )}
        </div>
      )}
      {byes.length > 0 && <p className="mt-2 text-xs text-muted">On a bye this week: {byes.join(", ")}.</p>}
    </section>
  );
}

// ---------------------------------------------------------------- role news (2026-12-07)

/** The one plain-words statement of what role news may do on the site, shown once per page. */
export const ROLE_NEWS_UNTESTED = "Role news is context only: it has not yet been shown to move a player's usage or a prop's result, so no model number and no Up/Down lean on the site changes because of it.";
const ROLE_PASSED = (nflRoleNewsResults.history.verdict as string) === "passed";

export function roleArrow(it: Pick<RoleItem, "claim" | "injury">): { mark: string; word: string; tone: "up" | "down" | "muted" } {
  if (it.claim === "bigger") return { mark: "▲", word: "bigger role", tone: "up" };
  if (it.claim === "smaller") return { mark: "▼", word: "smaller role", tone: "down" };
  if (it.claim === "position") return { mark: "◆", word: "new position or package", tone: "muted" };
  if (it.claim === "injury") return { mark: "✚", word: it.injury === "out" ? "injury: out" : it.injury === "returning" ? "injury: returning" : "injury: limited or uncertain", tone: it.injury === "returning" ? "muted" : "down" };
  return { mark: "", word: "no role claim", tone: "muted" };
}
const shortDay = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "–";
};
export const roleWhen = shortDay;

/** "Snap share 31% last game, 22% last 3, 40% season; target share 12% last 3, 15% season (nflverse through week 13)." */
export function usageWords(u: UsageLine | null | undefined): string {
  if (!u) return "No nflverse usage record matched him yet.";
  return `Snap share ${pct(u.snapLast)} last game, ${pct(u.snapLast3)} over the last 3, ${pct(u.snapSeason)} this season; target share ${pct(u.tShareLast3)} over the last 3, ${pct(u.tShareSeason)} this season${u.throughWeek ? ` (nflverse through week ${u.throughWeek})` : ""}.`;
}

function RoleLine({ it }: { it: RoleItem & { usage: UsageLine | null } }) {
  const a = roleArrow(it);
  return (
    <li className="border-t border-border py-1.5 text-sm">
      <span className={a.tone === "up" ? "text-up" : a.tone === "down" ? "text-down" : "text-muted"}>{a.mark}</span> <span className="font-medium">{it.player ?? "–"}</span>
      <span className="text-xs text-muted"> {it.pos ?? ""} · {a.word} · said by {SPEAKER_SHORT[it.speaker]}{isCoach(it.speaker) ? "" : it.speaker === "reporter" ? " (not a coach)" : ""} · <span suppressHydrationWarning>{shortDay(it.published)}</span> · </span>
      <a href={it.url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline-offset-2 hover:underline">{it.outlet}: {it.title}</a>
      <p className="text-xs text-muted">{paraphrase(it)} Usage so far: {usageWords(it.usage)}</p>
    </li>
  );
}

/** The NFL tab's live list: role claims of the last 7 days by team, coaches first, each with the player's usage beside it. */
function RoleNewsWeek() {
  const fetchView = useServerFn(loadRoleNewsView);
  const [view, setView] = useState<RoleNewsView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v ?? null))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const lines = view?.week.reduce((a, t) => a + t.items.length, 0) ?? 0;
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3">
      <h2 className="text-sm font-medium">This week's role news</h2>
      <p className="text-xs text-muted">
        What head coaches, coordinators and reporters said about a player's role in the last 7 days (▲ bigger, ▼ smaller, ◆ new position or package), with his snap and target share beside it, so you can see whether his usage has already moved. Headlines from CBS Sports' fantasy news and Google News{view?.lastRun ? <>, <ReadAt at={view.lastRun} every="30 min" /></> : ""}. {ROLE_NEWS_UNTESTED}
      </p>
      {view === undefined && <p className="mt-2 text-sm text-muted">Reading role news…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">Role news could not be read just now.</p>}
      {view && !lines && <p className="mt-2 text-sm text-muted">No role claims stored in the last 7 days yet{view.lastRun ? "" : " (the collector has not run this step yet)"}.</p>}
      {view && lines > 0 && (
        <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 lg:grid-cols-2">
          {view.week.map((t) => (
            <div key={t.team} className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wider text-muted">{t.team}</p>
              <ul>
                {t.items.map((it) => (
                  <RoleLine key={it.url} it={it} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {view?.paused.map((p) => (
        <p key={p.host} className="mt-1 text-xs text-down">{p.host} refused the site's reader on {p.at.slice(0, 10)} ({p.why}); it is not asked again until {p.until && !p.off ? `${p.until.slice(0, 16).replace("T", " ")} UTC` : "a person clears it"}.</p>
      ))}
      <p className="mt-2 text-xs text-muted">Being tested: {HISTORY_ID} ({nflRoleNewsResults.history.verdict}) and {FORWARD_ID} ({view ? `${view.forward.gradedCoach} coach statements graded of ${view.forward.need} needed` : "filling in"}). The research is on the NFL props tab, under "Research behind this tab".</p>
    </section>
  );
}

const share = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}%` : "–");
const signedPts = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : fmtSigned(x * 100, 1, " pts"));

/** The research behind role news: the claim rules' accuracy, the history test and the forward record. For a "Research behind this tab" fold. */
export function RoleNewsResearch({ forward }: { forward?: ForwardTally | null }) {
  const r = nflRoleNewsResults;
  const h = r.history;
  const held = r.classifier.parts["held-out/all"];
  const claims = ["bigger", "smaller", "position", "injury", "neutral"] as const;
  return (
    <div className="space-y-3 text-sm">
      <div>
        <p className="font-medium">Role news: does a coach's word about a player's role come true? ({HISTORY_ID}: {h.verdict})</p>
        <p className="mt-1 text-muted">{h.headline}</p>
        <div className="mt-1 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-1 pr-3 font-normal">Group</th>
                <th className="py-1 pr-3 text-right font-normal">Events</th>
                <th className="py-1 pr-3 text-right font-normal">Snap share, claimed way, beyond similar players</th>
                <th className="py-1 pr-3 text-right font-normal">t</th>
                <th className="py-1 text-right font-normal">Raw move</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {([["All", h.all], ...Object.entries(h.byClaim).map(([k, v]) => [`Claim: ${k}`, v]), ...Object.entries(h.bySpeaker).map(([k, v]) => [`Said by: ${k}`, v])] as Array<[string, { n: number; excessSnap: number | null; t: number | null; rawSignedSnap: number | null }]>).map(([label, v]) => (
                <tr key={label} className="border-t border-border">
                  <td className="py-1 pr-3 font-sans">{label}</td>
                  <td className="py-1 pr-3 text-right">{v.n}</td>
                  <td className="py-1 pr-3 text-right">{signedPts(v.excessSnap)}</td>
                  <td className="py-1 pr-3 text-right">{num(v.t, 2)}</td>
                  <td className="py-1 text-right">{signedPts(v.rawSignedSnap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-xs text-muted">
          {whole(h.counts.headlines)} CBS Sports headlines (the 2-day news sitemap and each item page's list of the player's earlier updates); {whole(h.counts.events)} bigger or smaller claims about a back, receiver or tight end could be graded against at least three similar players (same position, same week, a snap share within 5 points over his last three games, no role headline that week). Dropped: {whole(h.counts.noMatch)} about a player with no back, receiver or tight end snap row (most are quarterbacks), {whole(h.counts.nextNotPlayed)} whose next game is not played yet, {whole(h.counts.ambiguousDay)} whose date could not be placed before his next kickoff, {whole(h.counts.fewPrior)} with fewer than two earlier games, {whole(h.counts.fewControls)} with too few similar players. Placebo (each event moved to another of the player's games): passed {h.placebo.passed} of {h.placebo.draws} draws. Most archive headlines carry no speaker; who said it is read from the item page only going forward.
        </p>
      </div>
      <div>
        <p className="font-medium">The claim rules on {r.classifier.labelled} hand-labelled headlines</p>
        <p className="mt-1 text-xs text-muted">Rules written on the development part only; the held-out part ({held.n} headlines, every third or so by a fixed hash of the link) was scored once. Role claims together (bigger, smaller, new position): precision {share(held.roleClaims.precision)}, recall {share(held.roleClaims.recall)} on {held.roleClaims.support} held-out role claims.</p>
        <div className="mt-1 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-xs">
            <thead className="text-muted">
              <tr>
                <th className="py-1 pr-3 font-normal">Held-out claim</th>
                <th className="py-1 pr-3 text-right font-normal">Labelled</th>
                <th className="py-1 pr-3 text-right font-normal">Precision</th>
                <th className="py-1 text-right font-normal">Recall</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {claims.map((c) => {
                const v = (held.perClaim as Record<string, { support: number; precision: number | null; recall: number | null }>)[c];
                return (
                  <tr key={c} className="border-t border-border">
                    <td className="py-1 pr-3 font-sans">{c}</td>
                    <td className="py-1 pr-3 text-right">{v?.support ?? 0}</td>
                    <td className="py-1 pr-3 text-right">{share(v?.precision)}</td>
                    <td className="py-1 text-right">{share(v?.recall)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {r.classifier.speaker && <p className="mt-1 text-xs text-muted">{r.classifier.speaker.note}</p>}
      </div>
      <div>
        <p className="font-medium">Forward record ({FORWARD_ID})</p>
        <p className="mt-1 text-xs text-muted">
          {forward
            ? `${whole(forward.written)} claims written before kickoff (${whole(forward.coach)} by a coach, coordinator or GM, ${whole(forward.reporter)} by reporters or unnamed); ${whole(forward.gradedCoach)} coach claims graded${forward.excess.n ? `, snap share ${signedPts(forward.excess.mean)} beyond similar players so far (t ${num(forward.excess.t, 2)})` : ""}. Filling in: nothing is decided until ${forward.need} graded coach claims or ${forward.judgeBy}.`
            : "Filling in from week 14 of 2026: each coach or coordinator claim is written down before kickoff with the player's usage, and graded on his next game's snap share and opportunities against similar players, and on his props' settlement against the exchange's price."}
        </p>
      </div>
      {ROLE_PASSED && <p className="text-xs text-muted">The history test passed; a new register entry must say how a model may use role news before any number changes.</p>}
    </div>
  );
}

/** The NFL desk: this week's matchups, what moved, team pages and the model's record against the market. */
export function NflDesk() {
  const fetchView = useServerFn(loadNflDeskView);
  const [view, setView] = useState<NflDeskView | null | undefined>(undefined);
  const [team, setTeam] = useState<string | null>(null);
  const [game, setGame] = useState<string | null>(null);
  const openTeam = (t: string | null) => {
    setGame(null);
    setTeam(t);
  };
  const openGame = (id: string | null) => {
    setTeam(null);
    setGame(id);
  };
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v ?? null))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  const core = view?.core.data ?? null;
  // tabs27: games still to play lead the cards, as they lead the week list; finished ones follow.
  const inOrder = useMemo(() => splitWeek(core?.matchups ?? []), [core]);
  const teams = useMemo(() => (core?.teams ?? []).map((t) => t.team).sort(), [core]);

  if (view === undefined) return <p className="text-sm text-muted">Reading this week's matchups…</p>;
  if (view === null) return <p className="text-sm text-muted">The NFL matchups could not be read just now.</p>;
  return (
    <div className="space-y-4">
      <section data-page-header="" className="pb-2">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight">
          NFL matchups <span className="font-normal text-muted">· {core ? `${core.season} week ${core.week}` : "–"}</span>
        </h1>
        <p className="mt-1 max-w-3xl text-base text-fg">Who is likely to win each game, and how far to trust it</p>
        <AnswerLine
          className="mt-2"
          trust={MODEL_PASSED ? "passed" : "no edge"}
          sentence={<>{core ? nflLead(core.matchups, Date.now(), (t) => new Date(t).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })) : null} Nothing this site has built beats the market yet, so each card leads with the market's favourite. {MODEL_PASSED ? nflGameResults.headline : "Our own models are shown underneath as \"being tested\" or \"lost to the market\", never as picks."}</>}
          source="the exchanges' prices and the site's game model"
          // A time, not a week number (tabs upgrade 2026-12-07): when the stored exchange prices were read, else the schedule.
          asOf={view.exchanges.readAt ? nyTime(Date.parse(view.exchanges.readAt)) : view.core.readAt ? nyTime(Date.parse(view.core.readAt)) : null}
          extra={(() => {
            if (!core) return null;
            const w = weekFavourites(core.matchups, nflGameResults.reliability.market);
            if (!w.games) return null;
            return (
              <>
                <span className="font-medium text-fg">Week {core.week} so far</span>: the market's favourite won {w.won} of {w.games} finished games
                {w.upsets.length ? ` (upsets: ${w.upsets.map((u) => `${u.winner} over ${u.favourite}, priced ${Math.round(u.chance * 100)}%`).join("; ")})` : ""}
                {w.toPlay ? `; ${w.toPlay} still to play` : ""}. Across {`${nflGameResults.test[0]}–${nflGameResults.test[1]}`} the favourite won {Math.round((MARKET_RECORD.games ? MARKET_RECORD.won / MARKET_RECORD.games : 0) * 100)}% of games, so one week says little.
              </>
            );
          })()}
        />
        {[view.core.note, view.weather.note, view.exchanges.note].filter(Boolean).map((n) => (
          <p key={n!} className="mt-1 text-xs text-down">{n}</p>
        ))}
        <Fold summary="How this works" hint="the model's test and where the data comes from" className="mt-3" inset>
          <p className="text-sm text-muted">{modelStanding()}</p>
          <div className="mt-2 space-y-0.5 text-xs text-muted">
            <p>Schedule, lines, team statistics, injury report and depth charts from nflverse <ReadAt at={view.core.readAt} every="6 hours" />{core?.depthAt ? ` (depth chart of ${core.depthAt.slice(0, 10)}, injury report week ${core.injuryWeek ?? "–"})` : ""}.</p>
            <p>Stadium forecasts from Open-Meteo <ReadAt at={view.weather.readAt} every="3 hours" />. Kalshi and Polymarket prices as stored by this site <ReadAt at={view.exchanges.readAt} every="1 hour" />.</p>
            {core && core.leftOut.length > 0 && <p>Left out of the last read: {core.leftOut.join("; ")}.</p>}
          </div>
        </Fold>
        {teams.length > 0 && (
          <label className="mt-3 block text-xs text-muted">
            Team page{" "}
            <select value={team ?? ""} onChange={(e) => openTeam(e.target.value || null)} className="ml-1 min-h-9 rounded-lg border border-border bg-bg px-2 text-sm text-fg">
              <option value="">This week's games</option>
              {teams.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </label>
        )}
      </section>

      {/* nav2: the week's parts as sub-tabs (src/lib/page-views.ts); a team's or a game's own page shows under the first four. */}
      <ViewBar />
      {core && team && <View k="week games news standings"><NflTeamPage core={core} team={team} onClose={() => openTeam(null)} onTeam={openTeam} onGame={openGame} /></View>}

      {core && game && !team && (() => {
        const m = core.matchups.find((x) => x.id === game);
        return <View k="week games news standings">{m ? <NflGamePage view={view} m={m} onBack={() => openGame(null)} onTeam={openTeam} /> : <p className="text-sm text-muted">That game is no longer on this week's schedule.</p>}</View>;
      })()}

      {core && !team && !game && (
        <>
          <View k="week" className="space-y-4">
          <WeekView core={core} onGame={openGame} />
          <TrustCard view={view} />
          </View>
          <View k="news" className="space-y-4">
          <RoleNewsWeek />
          <InjuryNews />
          </View>
          <View k="games" className="space-y-4">
          {!core.matchups.length && <p className="text-sm text-muted">No games are on this week's schedule.</p>}
          <PhoneList as="div" first={4} total={core.matchups.length} noun="games" className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {[...inOrder.toPlay, ...inOrder.finished].map((m) => (
              <MatchupCard key={m.id} m={m} weather={view.weather.data?.[m.id]} prices={view.exchanges.data?.[m.id] ?? undefined} anchored={view.anchored?.[m.id]} anchoredTally={view.anchoredForward} onTeam={openTeam} onGame={openGame} />
            ))}
          </PhoneList>
          </View>
          <View k="standings" className="space-y-4">
          <NflStandings core={core} readAt={view.core.readAt} onTeam={openTeam} />
          <Moved view={view} />
          </View>
          <View k="more"><DfsSalaries sports={["nfl"]} /></View>
        </>
      )}
      <View k="model"><Record view={view} /></View>
    </div>
  );
}
