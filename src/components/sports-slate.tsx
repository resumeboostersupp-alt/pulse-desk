import { useEffect, useState } from "react";
import { Boxed, View, ViewBar } from "@/components/ui/page-views";
import { useServerFn } from "@tanstack/react-start";
import { DfsSalaries } from "@/components/dfs-salaries";
import { Fold } from "@/components/ui/fold";
import { AnswerLine } from "@/components/ui/answer-line";
import { nyTime } from "@/lib/feed-freshness";
import { Pill } from "@/components/ui/pill";
import { ReadAt } from "@/components/ui/read-at";
import { StaleBanner } from "@/components/ui/stale-banner";
import { loadSportsSlateView, type FavScore, type FavTally, type NhlPrices, type NhlWeekGame, type SlateGame, type SportsSlateView } from "@/lib/sports-slate.functions";
import { leagueView } from "@/lib/algo25/college-view";
import { bandFor, emptyLeagueLines, inSeason, inSeasonSports, LEAGUES, leagueName, lockedPrice, nhlFinal, nhlLive, type FavRow } from "@/lib/sports-slate";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (x: number | null | undefined) => (ok(x) ? `${Math.round(x * 100)}%` : "–");
const num = (x: number | null | undefined, d = 3) => (ok(x) ? x.toFixed(d) : "–");
const dayText = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const timeText = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const localDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

/** The record line every card's trust sentence quotes: the exchange's favourites in NHL games so far. */
function recordLine(s: FavScore | undefined, venue: string): string {
  if (!s || !s.favourites) return `${venue}: no NHL game graded yet (the record starts on 2026-12-08)`;
  return `${venue}'s favourite won ${s.favouriteWon} of ${s.favourites} NHL games so far (${pct(s.favouriteWon / s.favourites)})`;
}

/** The home side's chance from Kalshi when stored, else Polymarket; with the venue's name. */
function bestPrice(p: NhlPrices | undefined): { home: number; venue: "Kalshi" | "Polymarket"; seenAt: string | null; url: string } | null {
  if (p?.kalshi) return { home: p.kalshi.home, venue: "Kalshi", seenAt: p.kalshi.seenAt, url: p.kalshi.url };
  if (p?.polymarket) return { home: p.polymarket.home, venue: "Polymarket", seenAt: p.polymarket.seenAt, url: p.polymarket.url };
  return null;
}

function NhlRow({ g, p, record, locked }: { g: NhlWeekGame; p: NhlPrices | undefined; record: FavTally | null; locked?: FavRow }) {
  // A finished game quotes the price locked before its start, never the newest (in-play) one (dataaudit6 G10).
  const best = nhlFinal(g) ? lockedPrice(locked) : bestPrice(p);
  const fav = best ? (best.home > 0.5 ? g.home : best.home < 0.5 ? g.away : null) : null;
  const favP = best ? Math.max(best.home, 1 - best.home) : null;
  const final = nhlFinal(g);
  const live = nhlLive(g);
  const winner = final ? (g.home.score! > g.away.score! ? g.home : g.away) : null;
  const score = record ? (best?.venue === "Kalshi" ? record.kalshi : record.polymarket) : null;
  const band = score && favP != null ? bandFor(score, favP) : null;
  return (
    <li className="border-t border-border py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-sm">
          <span className="inline-block w-20 font-mono text-xs text-muted" suppressHydrationWarning>{final ? "Final" : live ? "Live" : timeText(g.start)}</span>
          {g.away.place} {g.away.common} {final || live ? <span className="font-mono">{g.away.score}</span> : null} at {g.home.place} {g.home.common} {final || live ? <span className="font-mono">{g.home.score}</span> : null}
          {final && g.ending && <span className="text-xs text-muted"> ({g.ending === "SO" ? "shootout" : "overtime"})</span>}
          {g.scheduleState && g.scheduleState !== "OK" && <span className="ml-1 text-xs text-down">{g.scheduleState === "PPD" ? "postponed" : g.scheduleState.toLowerCase()}</span>}
        </p>
        <p className="text-sm font-medium">
          {fav && favP != null ? (
            final ? (
              <span className={winner?.abbrev === fav.abbrev ? "text-up" : "text-down"}>{fav.common} were favoured ({pct(favP)}): {winner?.abbrev === fav.abbrev ? "favourite won" : "underdog won"}</span>
            ) : (
              <>{fav.common} favoured · <span className="font-mono">{pct(favP)}</span></>
            )
          ) : best ? (
            "Toss-up"
          ) : (
            <span className="text-muted">No exchange price stored</span>
          )}
        </p>
      </div>
      {best && !final && (
        <p className="mt-0.5 text-xs text-muted">
          {best.venue} price <ReadAt at={best.seenAt} every="30 min" from="bet-price" />
          {p?.kalshi && p?.polymarket ? ` · Polymarket ${g.home.abbrev} ${pct(p.polymarket.home)}` : ""}
          {" · "}
          {band ? `when ${best.venue} priced a favourite at ${Math.round(band.from * 100)}–${Math.round(band.to * 100)}%, it won ${pct(band.won)} of ${band.n} graded games` : "too few graded games at this price yet to say how often it holds"}
        </p>
      )}
      {/* tabs11: the game's own market on each exchange that lists it, one press from the row. */}
      {(p?.kalshi?.url || p?.polymarket?.url) && (
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs" data-nhl-markets={g.id}>
          {p?.kalshi?.url && <a href={p.kalshi.url} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center text-primary underline underline-offset-2">Kalshi market</a>}
          {p?.polymarket?.url && <a href={p.polymarket.url} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center text-primary underline underline-offset-2">Polymarket market</a>}
        </p>
      )}
    </li>
  );
}

function NhlWeek({ view }: { view: SportsSlateView }) {
  const games = view.nhl.data?.games ?? [];
  const shown = games.filter((g) => g.gameType === 2 || g.gameType === 3 || g.gameType === 1);
  const days: Array<{ day: string; games: NhlWeekGame[] }> = [];
  for (const g of shown) {
    const day = localDay(g.start);
    const last = days[days.length - 1];
    if (last && last.day === day) last.games.push(g);
    else days.push({ day, games: [g] });
  }
  const season = inSeason("NHL", view.now);
  // Days whose games are all over go into one fold at the foot (tabs upgrade 2026-12-07): the week leads with what is
  // still to play, and yesterday's finals with no stored price said nothing up top.
  const done = (d: { games: NhlWeekGame[] }) => d.games.every((g) => nhlFinal(g));
  const ahead = days.filter((d) => !done(d));
  const past = days.filter(done);
  // The oldest stored price on a game still to play: the collector reads Kalshi's long list in stretches, so a price
  // can be hours older than the list's newest read, and the line above said "read 3 min ago" while rows said 3 hours.
  const upcoming = shown.filter((g) => !nhlFinal(g));
  const seen = (venue: "kalshi" | "polymarket") => upcoming.map((g) => Date.parse(view.nhlPrices[g.id]?.[venue]?.seenAt ?? "")).filter(Number.isFinite);
  const oldest = (venue: "kalshi" | "polymarket") => (seen(venue).length ? Math.min(...seen(venue)) : null);
  const dayBlock = (d: { day: string; games: NhlWeekGame[] }) => (
    <div key={d.day} className="mt-2">
      <p className="text-xs font-medium uppercase tracking-wider text-muted" suppressHydrationWarning>{d.day}</p>
      <ul>
        {d.games.map((g) => <NhlRow key={g.id} g={g} p={view.nhlPrices[g.id]} record={view.record} locked={view.locked?.[g.id]} />)}
      </ul>
    </div>
  );
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">NHL: this week's games and who the exchanges favour</h2>
        <Pill tone="muted" dot>exchange price, not a model</Pill>
      </div>
      <p className="text-xs text-muted" suppressHydrationWarning>
        Schedule and scores from the NHL's own site <ReadAt at={view.nhl.readAt} every="30 min" />; times in your time zone. Prices are the site's stored Kalshi and Polymarket prices; each game says when its own price was stored
        {oldest("kalshi") != null ? `, the oldest Kalshi one at ${nyTime(oldest("kalshi"))}` : ""}
        {oldest("polymarket") != null ? `, the oldest Polymarket one at ${nyTime(oldest("polymarket"))}` : ""}.
      </p>
      <StaleBanner at={view.nhl.readAt} every="30 min" what="NHL schedule" />
      {view.nhl.note && <p className="mt-1 text-xs text-down">{view.nhl.note}</p>}
      {!view.nhl.data ? (
        <p className="mt-2 text-sm text-muted">The NHL schedule has not been read yet.</p>
      ) : !shown.length ? (
        <p className="mt-2 text-sm text-muted">{season === false ? "The NHL is in its off-season: no games are scheduled this week." : "No NHL games are scheduled in this week (a break in the schedule)."}</p>
      ) : (
        <div className="mt-1">
          <Boxed label="NHL games still to play" max={60}>{ahead.map(dayBlock)}</Boxed>
          {past.length > 0 && (
            <Fold summary="Earlier this week" hint={`${past.reduce((n, d) => n + d.games.length, 0)} finished games, with the favourite where a price was stored`} className="mt-3 rounded-xl border border-border">
              {past.map(dayBlock)}
            </Fold>
          )}
        </div>
      )}
    </section>
  );
}

function SlateRow({ g }: { g: SlateGame }) {
  const fav = g.favourite;
  return (
    <li className="border-t border-border py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-sm">
          <span className="inline-block w-20 font-mono text-xs text-muted" suppressHydrationWarning>{g.startsAt ? timeText(g.startsAt) : "–"}</span>
          {g.title}
        </p>
        <p className="text-sm font-medium">
          {fav ? <>{fav.label} favoured · <span className="font-mono">{pct(fav.price)}</span></> : "Too close to call"}
        </p>
      </div>
      <p className="mt-0.5 text-xs text-muted">
        {g.sides.map((s) => `${s.label} ${pct(s.price)}`).join(" · ")} · {g.venue === "kalshi" ? "Kalshi" : "Polymarket"} <ReadAt at={g.seenAt} every="30 min" />
        {g.url && (
          <>
            {" · "}
            <a href={g.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">market page</a>
          </>
        )}
      </p>
    </li>
  );
}

function Slate({ view }: { view: SportsSlateView }) {
  const kalshi = view.slate.filter((g) => g.venue === "kalshi" && g.league !== "NHL");
  const poly = view.slate.filter((g) => g.venue === "polymarket");
  const leagues = [...new Set([...LEAGUES.map((l) => l.code), ...kalshi.map((g) => g.league)])].filter((c) => c !== "NHL");
  const empty = leagues.filter((c) => !kalshi.some((g) => g.league === c) && inSeason(c, view.now) != null);
  // tabs1 stage A: leagues out of season are named in one short line of their own, apart from those with no games.
  const emptyLines = emptyLeagueLines(empty, view.now);
  return (
    <section className="rounded-xl border border-border bg-surface px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium">Every other game the exchanges price, next three days</h2>
        <Pill tone="muted" dot>exchange price, not a model</Pill>
      </div>
      <p className="text-xs text-muted">
        The favourite is the side priced highest (by two points or more). There is no record yet of how often these favourites win, so treat each price as the crowd's view, nothing more. Scores are not shown here: the free scoreboards checked for these leagues turned the site down (see the note at the foot of the tab).
      </p>
      {view.pricesNote && <p className="mt-1 text-xs text-down">{view.pricesNote}</p>}
      {leagues.filter((c) => kalshi.some((g) => g.league === c)).map((c) => {
        const games = kalshi.filter((g) => g.league === c);
        const days = [...new Set(games.map((g) => g.day))];
        return (
          <Fold key={c} summary={leagueName(c)} hint={`${games.length} game${games.length === 1 ? "" : "s"} on Kalshi`} className="mt-2 rounded-xl border border-border">
            {leagueView(c) && <p className="text-xs text-muted" data-league-view={c}>{leagueView(c)}</p>}
            {days.map((d) => (
              <div key={d}>
                <p className="text-xs font-medium uppercase tracking-wider text-muted">{dayText(d)} (US Eastern date)</p>
                <ul>{games.filter((g) => g.day === d).map((g) => <SlateRow key={g.key} g={g} />)}</ul>
              </div>
            ))}
          </Fold>
        );
      })}
      {poly.length > 0 && (
        <Fold summary="Polymarket games" hint={`${poly.length} game${poly.length === 1 ? "" : "s"}, times are when the market closes (the start)`} className="mt-2 rounded-xl border border-border">
          <ul>{poly.map((g) => <SlateRow key={g.key} g={g} />)}</ul>
        </Fold>
      )}
      {emptyLines.noGames && <p className="mt-2 text-xs text-muted">{emptyLines.noGames}</p>}
      {emptyLines.offSeason && <p className="mt-1 text-xs text-muted">{emptyLines.offSeason}</p>}
    </section>
  );
}

function ScoreRow({ name, s }: { name: string; s: FavScore }) {
  return (
    <tr className="border-t border-border">
      <td className="py-1 pr-3 font-sans text-sm">{name}</td>
      <td className="py-1 pr-3 text-right">{s.n}</td>
      <td className="py-1 pr-3 text-right">{s.favourites ? `${s.favouriteWon} of ${s.favourites} (${pct(s.favouriteWon / s.favourites)})` : "–"}</td>
      <td className="py-1 pr-3 text-right">{num(s.logLoss)}</td>
      <td className="py-1 text-right">{num(s.brier)}</td>
    </tr>
  );
}

function RecordCard({ view }: { view: SportsSlateView }) {
  const r = view.record;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="px-4 py-3">
        <h2 className="text-sm font-medium">How far to trust an exchange favourite: the NHL record</h2>
        <p className="mt-1 text-sm">
          {r ? `${recordLine(r.kalshi, "Kalshi")}; ${recordLine(r.polymarket, "Polymarket")}.` : "The record could not be read just now."}
        </p>
        <p className="mt-1 text-xs text-muted">
          Register entry 2026-12-07-sports-exchange-favourites-forward, written before any row: from 2026-12-08 each NHL game's stored prices are written down before the start and graded on the NHL's final score. A descriptive record with no pass or fail, published whatever it shows. NHL only, because it is the one league here whose results the site reads itself.
        </p>
      </div>
      {r && (
        <Fold summary="The record in full" hint={`${r.written} written, ${r.graded} graded`} className="border-t border-border">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-3 font-normal">Exchange</th>
                  <th className="py-1 pr-3 text-right font-normal">Graded</th>
                  <th className="py-1 pr-3 text-right font-normal">Favourite won</th>
                  <th className="py-1 pr-3 text-right font-normal" title="Lower is better; a 50-50 guess scores 0.693">Log loss</th>
                  <th className="py-1 text-right font-normal" title="Lower is better; a 50-50 guess scores 0.250">Brier</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                <ScoreRow name="Kalshi" s={r.kalshi} />
                <ScoreRow name="Polymarket" s={r.polymarket} />
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            For comparison, a 50-50 guess scores log loss {num(r.coinLogLoss)}; the home side won {r.homeWon} of {r.graded} graded games. {r.both} graded games had both prices. {r.dropped ? `${r.dropped} written games never showed a final score (postponed or gone from the schedule).` : ""}
          </p>
          {[{ name: "Kalshi", s: r.kalshi }, { name: "Polymarket", s: r.polymarket }].map(({ name, s }) =>
            s.favourites ? (
              <div key={name} className="mt-2 overflow-x-auto">
                <p className="text-xs text-muted">{name} favourites by price band</p>
                <table className="w-full min-w-[320px] text-left text-sm">
                  <tbody className="font-mono text-xs">
                    {s.bands.filter((b) => b.n).map((b) => (
                      <tr key={b.from} className="border-t border-border">
                        <th scope="row" className="text-left font-normal py-1 pr-3 font-sans">{Math.round(b.from * 100)}–{Math.round(b.to * 100)}%</th>
                        <td className="py-1 text-right">{b.n} games · priced {pct(b.said)} · won {pct(b.won)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null,
          )}
        </Fold>
      )}
    </section>
  );
}

/**
 * The tab's lead (tabs upgrade 2026-12-07): no direction (no sports model, and the favourites' record starts on
 * 2026-12-08 with no pass or fail), then the clearest favourites still to play in the next two days, by price.
 */
function SportsLead({ view }: { view: SportsSlateView }) {
  const soon = (view.nhl.data?.games ?? [])
    .filter((g) => !nhlFinal(g) && !nhlLive(g) && Date.parse(g.start) - view.now < 48 * 3600000)
    .map((g) => {
      const best = bestPrice(view.nhlPrices[g.id]);
      if (!best || best.home === 0.5) return null;
      const fav = best.home > 0.5 ? g.home : g.away;
      return { g, fav, p: Math.max(best.home, 1 - best.home), venue: best.venue, seenAt: best.seenAt };
    })
    .filter((x): x is NonNullable<typeof x> => x != null)
    .sort((a, b) => b.p - a.p || a.g.start.localeCompare(b.g.start))
    .slice(0, 3);
  const r = view.record;
  return (
    <AnswerLine
      className="mt-3"
      trust="untested"
      sentence={`${soon[0] ? `Clearest NHL favourite in the next two days: ${soon[0].fav.place} ${soon[0].fav.common}, ${pct(soon[0].p)} on ${soon[0].venue}. ` : ""}Each price is the exchanges' chance that side wins; this site has no model for these sports. ${r ? `${recordLine(r.kalshi, "Kalshi")}.` : ""}`}
      source="Kalshi and Polymarket stored prices; NHL schedule from nhl.com"
      asOf={view.nhl.readAt ? nyTime(Date.parse(view.nhl.readAt)) : null}
      extra={
        soon.length ? (
          <>
            <span className="font-medium text-fg">Next clearest</span>:{" "}
            {soon.length < 2 ? "no other priced game" : null}
            {soon.slice(1).map((x, i) => (
              <span key={x.g.id} suppressHydrationWarning>
                {i ? "; " : ""}
                {x.fav.place} {x.fav.common} {pct(x.p)} ({x.venue}, stored {nyTime(Date.parse(x.seenAt ?? ""))})
              </span>
            ))}
            . The price is the chance, so even the clearest favourite here is priced to lose some of the time.
          </>
        ) : null
      }
    />
  );
}

/** The Other sports tab: who is favoured in each game, with the exchanges' own record as the measure of trust. */
export function SportsSlate() {
  const fetchView = useServerFn(loadSportsSlateView);
  const [view, setView] = useState<SportsSlateView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v ?? null))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);
  if (view === undefined) return <p className="text-sm text-muted">Reading this week's games…</p>;
  if (view === null) return <p className="text-sm text-muted">The sports games could not be read just now.</p>;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface px-4 py-4">
        <p className="text-xs uppercase tracking-wider text-muted">Other sports</p>
        <h1 className="mt-1 text-xl font-semibold">Who is favoured in each game, and how far to trust it</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Each game leads with the exchanges' favourite and its price: the crowd's chance that side wins. This site has no model of its own for these sports, so nothing here is a pick. How far to trust a favourite is the exchanges' own record, which the site keeps for NHL games from 2026-12-08. NFL games have their own tab.
        </p>
        <SportsLead view={view} />
      </section>
      <ViewBar />
      <View k="nhl"><NhlWeek view={view} /></View>
      <View k="record"><RecordCard view={view} /></View>
      <View k="slate"><Slate view={view} /></View>
      <View k="fantasy">
        {/* tabs1 stage A: a slate out of season is named in one line, not opened as an empty tab. */}
        {(() => {
          const dfs = inSeasonSports(["nhl", "nba", "mlb"] as const, view.now);
          return (
            <>
              <DfsSalaries sports={dfs.shown} />
              {dfs.off.length ? <p className="mt-2 text-xs text-muted">Out of season, so not shown: {dfs.off.map((s) => s.toUpperCase()).join(", ")}.</p> : null}
            </>
          );
        })()}
      </View>
      <View k="record">
      <Fold summary="Where these figures come from" hint="sources and what was left out" className="rounded-xl border border-border bg-surface">
        <div className="space-y-1 text-xs text-muted">
          <p>NHL schedule and scores: api-web.nhle.com (the NHL's public site, no key), one request for the week from yesterday, at most every 30 minutes; its robots file allows reading. A refusal pauses it for a day.</p>
          <p>Prices: the Kalshi and Polymarket prices the site already stores for its prediction-market tabs; nothing is asked of either exchange here. Live prices are on the exchanges' own pages.</p>
          <p>Not read: ESPN's public scoreboard (site.api.espn.com) and the NBA's own (cdn.nba.com) both answered "access denied" when their robots files were checked on 2026-12-07, so this tab does not ask them for scores. MLB's public stats site answers, but it is the off-season, so it was left for now.</p>
          <p>Nothing on this tab is advice, and no stake size is suggested.</p>
        </div>
      </Fold>
      </View>
    </div>
  );
}
