import { fmtSigned } from "@/components/ui/format";
import { ReadAt } from "@/components/ui/read-at";
import { Pill } from "@/components/ui/pill";
import { NflAnswer, spreadText } from "@/components/nfl-answer";
import type { Anchored, ExchangePrice, Matchup, NflDeskView, Side, TeamView, Weather } from "@/lib/nfl-desk.functions";
import { nflGameResults } from "@/lib/nfl-game-results";
import { divisionOf, orderTeams, recText, standings } from "@/lib/nfl-standings";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}%` : "–");
const epa = (x: number | null | undefined) => (ok(x) ? fmtSigned(x, 3) : "–");
const ord = (x: number | null | undefined) => (ok(x) ? `${x}${x % 100 >= 11 && x % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][x % 10] ?? "th"}` : "–");
const whole = (x: number | null | undefined) => (ok(x) ? Math.round(x).toLocaleString("en-US") : "–");
const kickoffText = (ms: number | null) => (ms == null ? "–" : new Date(ms).toLocaleString("en-US", { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }));

/** Who has the edge on one side of the ball, by EPA-per-play rank (1 is the league's best): plain words, not a forecast. */
function edgeWord(offRank: number | null, defRank: number | null, offense: string, defense: string): string {
  if (!ok(offRank) || !ok(defRank)) return "–";
  const gap = defRank - offRank; // positive: the offense ranks better than the defense it meets
  if (Math.abs(gap) < 6) return "Even match";
  return gap > 0 ? `${offense}'s offense ranks better` : `${defense}'s defense ranks better`;
}

function MatchRow({ label, off, offRank, def, defRank, offense, defense }: { label: string; off: number | null | undefined; offRank: number | null; def: number | null | undefined; defRank: number | null; offense: string; defense: string }) {
  return (
    <tr className="border-t border-border align-top">
      <td className="py-1 pr-2 text-sm">{label}</td>
      <td className="py-1 pr-2 text-right font-mono text-xs">{epa(off)} <span className="text-muted">({ord(offRank)})</span></td>
      <td className="py-1 pr-2 text-right font-mono text-xs">{epa(def)} <span className="text-muted">({ord(defRank)})</span></td>
      <td className="py-1 text-xs text-muted">{edgeWord(offRank, defRank, offense, defense)}</td>
    </tr>
  );
}

function Mismatch({ o, d, oSide, dSide }: { o: TeamView | undefined; d: TeamView | undefined; oSide: string; dSide: string }) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <h3 className="text-sm font-medium">When {oSide} has the ball</h3>
      <table className="mt-1 w-full text-left">
        <thead className="text-xs text-muted">
          <tr>
            <th className="py-1 pr-2 font-normal">Plays</th>
            <th className="py-1 pr-2 text-right font-normal">{oSide} offense</th>
            <th className="py-1 pr-2 text-right font-normal">{dSide} defense</th>
            <th className="py-1 font-normal">Edge</th>
          </tr>
        </thead>
        <tbody>
          <MatchRow label="All plays" off={o?.epa?.off} offRank={o?.ranks.off ?? null} def={d?.epa?.def} defRank={d?.ranks.def ?? null} offense={oSide} defense={dSide} />
          <MatchRow label="Passing" off={o?.epa?.passOff} offRank={o?.ranks.passOff ?? null} def={d?.epa?.passDef} defRank={d?.ranks.passDef ?? null} offense={oSide} defense={dSide} />
          <MatchRow label="Rushing" off={o?.epa?.rushOff} offRank={o?.ranks.rushOff ?? null} def={d?.epa?.rushDef} defRank={d?.ranks.rushDef ?? null} offense={oSide} defense={dSide} />
        </tbody>
      </table>
    </div>
  );
}

function SideFacts({ s, t, place, home }: { s: Side; t: TeamView | undefined; place: string; home: boolean }) {
  return (
    <div className="min-w-0 space-y-1 text-sm">
      <p className="text-xs uppercase tracking-wider text-muted">{home ? "Home" : "Away"} · {t?.name ?? s.team}</p>
      <p>
        {t ? `${recText(t.record)} overall` : "–"} · {place} · Elo {whole(s.elo)}
      </p>
      <p>
        QB <span className="font-medium">{s.qb.qb?.name ?? "–"}</span> <span className="text-xs text-muted">({s.qb.source}{s.qb.injury ? `, ${s.qb.injury.toLowerCase()}` : ""})</span>
        {s.qbChange && <span className="ml-1 rounded bg-down/10 px-1 text-xs text-down">new starter</span>}
      </p>
      <p className="text-xs text-muted">Rest {s.rest != null ? `${s.rest} days` : "–"} · travel {s.miles != null ? `${whole(s.miles)} miles` : "–"}</p>
      <p className="text-xs">
        <span className={s.out.length ? "text-down" : "text-muted"}>Out or doubtful:</span> {s.out.length ? s.out.map((i) => `${i.name} (${i.pos})`).join(", ") : "nobody listed"}
      </p>
      {s.questionable.length > 0 && <p className="text-xs text-muted">Questionable: {s.questionable.map((i) => `${i.name} (${i.pos})`).join(", ")}</p>}
      {t && (
        <p className="text-xs text-muted">
          Last five: {t.games.filter((g) => g.pts != null && g.oppPts != null).slice(-5).map((g) => `${g.pts! > g.oppPts! ? "W" : g.pts! < g.oppPts! ? "L" : "T"} ${g.home ? "vs" : "at"} ${g.opp} ${g.pts}-${g.oppPts}`).join(" · ") || "–"}
        </p>
      )}
    </div>
  );
}

function weatherLine(m: Matchup, w: Weather | undefined): string {
  if (/^(dome|closed)$/i.test(m.roof)) return "Indoors: weather does not apply.";
  if (m.played) return "Played.";
  if (!w) return /retractable/i.test(m.roof) || m.roof === "" ? "The roof may be open or closed; no forecast read yet." : "Outdoors; no forecast read yet (forecasts are read for games within 7 days).";
  const bits = [ok(w.tempF) ? `${Math.round(w.tempF)}°F` : null, ok(w.windMph) ? `wind ${Math.round(w.windMph)} mph${ok(w.gustMph) ? `, gusts ${Math.round(w.gustMph)}` : ""}` : null, ok(w.precipChance) ? `${Math.round(w.precipChance)}% chance of rain or snow` : null].filter(Boolean);
  return `${bits.join(", ") || "–"} at kickoff.`;
}

function priceLine(label: string, p: ExchangePrice | null | undefined, home: string) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border py-1">
      <span className="text-sm">{label}</span>
      <span className="font-mono text-sm">
        {p ? `${home} ${pct(p.home)}` : "–"}
        {p && ok(p.homeChangeDay) && Math.round(p.homeChangeDay * 100) !== 0 && <span className="ml-1 text-xs text-muted">{p.homeChangeDay > 0 ? "+" : "−"}{Math.abs(Math.round(p.homeChangeDay * 100))} pts in a day</span>}
        {p && <span className="ml-1 text-xs text-muted"><ReadAt at={p.seenAt} every="1 hour" /></span>}
      </span>
    </li>
  );
}

/** One game on its own page: the plain answer first, then the matchup, both sides, conditions, the lines and the models. */
export function NflGamePage({ view, m, onBack, onTeam }: { view: NflDeskView; m: Matchup; onBack: () => void; onTeam: (team: string) => void }) {
  const core = view.core.data!;
  const home = core.teams.find((t) => t.team === m.home.team);
  const away = core.teams.find((t) => t.team === m.away.team);
  const a: Anchored | undefined = view.anchored?.[m.id];
  const prices = view.exchanges.data?.[m.id];
  const rows = standings(core.teams);
  const placeOf = (team: string) => {
    const d = divisionOf(team);
    if (!d) return "–";
    const i = orderTeams(rows.filter((r) => r.division === d), core.teams).findIndex((r) => r.team === team);
    return i < 0 ? "–" : `${ord(i + 1)} in the ${d}`;
  };
  const earlier = home?.games.filter((g) => g.opp === m.away.team && g.gameId !== m.id && g.pts != null) ?? [];
  const frozenPassed = nflGameResults.parts.find((p) => p.id === "A")?.pass === true;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wider text-muted">Game page · {core.season} week {m.week}{m.div ? " · division game" : ""}</p>
          <h2 className="text-lg font-semibold">
            <button type="button" className="cell-tap underline-offset-2 hover:underline" onClick={() => onTeam(m.away.team)}>{away?.name ?? m.away.team}</button>
            {m.neutral ? " vs " : " at "}
            <button type="button" className="cell-tap underline-offset-2 hover:underline" onClick={() => onTeam(m.home.team)}>{home?.name ?? m.home.team}</button>
          </h2>
          <p className="text-xs text-muted" suppressHydrationWarning>{kickoffText(m.kickoff)} (your time) · {m.stadium || "–"}{m.neutral ? " (neutral site)" : ""}</p>
        </div>
        <button type="button" className="min-h-9 rounded-lg border border-border px-3 text-xs text-muted" onClick={onBack}>Back to this week's games</button>
      </div>

      <div className="border-b border-border px-4 py-3">
        <NflAnswer m={m} a={a} anchoredTally={view.anchoredForward} />
      </div>

      <div className="grid grid-cols-1 gap-4 border-b border-border px-4 py-3 lg:grid-cols-2">
        <Mismatch o={away} d={home} oSide={m.away.team} dSide={m.home.team} />
        <Mismatch o={home} d={away} oSide={m.home.team} dSide={m.away.team} />
        <p className="text-xs text-muted lg:col-span-2">
          Expected points added per play (nflverse's team statistics, last {whole(home?.epa?.games ?? away?.epa?.games)} games, recent ones weighted more); rank 1 is the league's best. Higher is better on offense, lower on defense. "Edge" says only which unit ranks better by six places or more; it is context, not tested as a predictor. Success rate is not shown: it needs nflverse's play-by-play files, too large to read in the desk's time budget.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 border-b border-border px-4 py-3 sm:grid-cols-2">
        <SideFacts s={m.away} t={away} place={placeOf(m.away.team)} home={false} />
        <SideFacts s={m.home} t={home} place={placeOf(m.home.team)} home />
      </div>

      <div className="grid grid-cols-1 gap-4 px-4 py-3 lg:grid-cols-2">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">The lines and how they moved</h3>
          <ul className="mt-1">
            <li className="flex flex-wrap items-baseline justify-between gap-2 py-1">
              <span className="text-sm">Spread now</span>
              <span className="font-mono text-sm">{spreadText(m, m.market.spread)}</span>
            </li>
            <li className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border py-1">
              <span className="text-sm">Spread when first read this week</span>
              <span className="font-mono text-sm">{spreadText(m, m.firstSpread)}</span>
            </li>
            <li className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border py-1">
              <span className="text-sm">Total points</span>
              <span className="font-mono text-sm">{ok(m.market.total) ? m.market.total : "–"}</span>
            </li>
            <li className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border py-1">
              <span className="text-sm">Betting market (moneyline)</span>
              <span className="font-mono text-sm">{m.home.team} {pct(m.market.home)}</span>
            </li>
            {priceLine("Kalshi", prices?.kalshi, m.home.team)}
            {priceLine("Polymarket", prices?.polymarket, m.home.team)}
          </ul>
          <p className="mt-1 text-xs text-muted">Lines from nflverse's games file <ReadAt at={view.core.readAt} every="6 hours" />; exchange prices as stored by this site <ReadAt at={view.exchanges.readAt} every="1 hour" />.</p>
          <h3 className="mt-3 text-sm font-medium">Weather at the stadium</h3>
          <p className="text-sm">{weatherLine(m, view.weather.data?.[m.id])}</p>
          <p className="text-xs text-muted">Open-Meteo forecast for the kickoff hour <ReadAt at={view.weather.readAt} every="3 hours" />.</p>
          {earlier.length > 0 && (
            <>
              <h3 className="mt-3 text-sm font-medium">Earlier this season</h3>
              <ul className="text-sm">
                {earlier.map((g) => (
                  <li key={g.gameId}>Week {g.week}: {m.home.team} {g.pts}, {m.away.team} {g.oppPts} ({g.home ? `at ${m.home.team}` : `at ${m.away.team}`})</li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-medium">Our numbers against the market</h3>
          <ul className="mt-1">
            <li className="flex flex-wrap items-baseline justify-between gap-2 py-1">
              <span className="text-sm">Market-anchored figure <Pill tone="muted" dot>being tested</Pill></span>
              <span className="font-mono text-sm text-muted">{m.home.team} {pct(a?.home)}</span>
            </li>
            <li className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border py-1">
              <span className="text-sm">Frozen game model <Pill tone={frozenPassed ? "up" : "down"} dot>{frozenPassed ? "passed" : "tested: lost to the market"}</Pill></span>
              <span className="font-mono text-sm text-muted">{m.home.team} {pct(m.model?.home)} · {spreadText(m, m.model?.margin)}</span>
            </li>
            <li className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border py-1">
              <span className="text-sm">Elo alone <Pill tone="muted" dot>context</Pill></span>
              <span className="font-mono text-sm text-muted">{m.home.team} {pct(m.eloHome)}</span>
            </li>
          </ul>
          {a && a.chips.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="What moved the market-anchored figure">
              {a.chips.map((c) => (
                <li key={c.key} className={`rounded-lg border border-border px-2 py-1 text-xs ${c.used ? "" : "border-dashed text-muted"}`} title={c.source}>
                  <span className="text-muted">{c.label}: </span>{c.value || "–"}
                  {c.used && c.points !== 0 && <span className="ml-1 font-mono text-muted">({c.points > 0 ? "+" : "−"}{Math.abs(c.points).toFixed(1)} pts home margin)</span>}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted">
            The frozen model lost to the market on {whole(nflGameResults.games)} games ({nflGameResults.test[0]}–{nflGameResults.test[1]}); the market-anchored figure is judged forward against the market ({whole(view.anchoredForward?.graded)} graded so far, nothing decided until {view.anchoredForward?.need ?? 400} games or {view.anchoredForward?.judgeDate ?? "2028-01-10"}). Neither is a pick or advice, and no stake size is suggested.
          </p>
          {m.notes.length > 0 && (
            <ul className="mt-2 text-xs text-muted">
              {m.notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
