import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, day, num, pct, tone, useFeed, when } from "@/components/feed-panel";
import { loadCensusView, loadCropsView, loadFilmsView, loadFinraOtcView, loadFootballView } from "@/lib/keyed-sources.functions";
import { BUILT_FROM_DOCS, FINRA_NOTICE, NASS_NOTICE, TMDB_NOTICE } from "@/lib/outside/keyed-sources";

// Four free-key sources and FINRA (keyless since 2026-12-07), one small panel each so each can sit on its own tab. Each says how to switch it on when its
// key is not set, and is marked as built from the provider's documentation until a first read succeeds.

const docsNote = (readAt: string | null | undefined, off: string | null | undefined) => (!readAt && !off ? <p className="mt-1 text-xs text-muted">{BUILT_FROM_DOCS}</p> : null);
const month = (m: string | null | undefined) => {
  if (!m || !/^\d{4}-\d{2}$/.test(m)) return "–";
  return new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
};
const ml = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${x > 0 ? "+" : ""}${x}`);

/** Macro tab: retail sales, housing starts and new-home sales from the Census Bureau (CENSUS_API_KEY). */
export function CensusIndicators() {
  const v = useFeed(useServerFn(loadCensusView), 30 * 60_000);
  return (
    <Panel title="Census: retail sales and housing" intro="The latest monthly figures from the Census Bureau's economic indicators, seasonally adjusted, with the change on the month before and on a year earlier.">
      <FeedBlock title="Economic indicators" feed={v} href="https://www.census.gov/economic-indicators/" extra={docsNote(v?.readAt, v?.off)}>
        {(rows) => (
          <Table
            head={["Series", "Month", "Latest", "On the month before", "On a year earlier"]}
            min={620}
            rows={rows.map((r) => [`${r.label} (${r.unit})`, month(r.latest?.month), num(r.latest?.value), <span className={tone(r.change)}>{pct(r.change)}</span>, <span className={tone(r.yearChange)}>{pct(r.yearChange)}</span>])}
          />
        )}
      </FeedBlock>
    </Panel>
  );
}

/** Futures tab: national crop condition and progress from USDA NASS (NASS_API_KEY). */
export function CropProgress() {
  const v = useFeed(useServerFn(loadCropsView), 30 * 60_000);
  return (
    <Panel title="Crop condition and progress (USDA)" intro="The latest weekly national crop ratings for corn, soybeans and winter wheat: the share rated good or excellent, the share rated poor or very poor, and how far planting or harvest has got.">
      <FeedBlock title="Crop Progress report" feed={v} href="https://www.nass.usda.gov/Publications/National_Crop_Progress/" extra={<><p className="mt-1 text-xs text-muted">{NASS_NOTICE}</p>{docsNote(v?.readAt, v?.off)}</>}>
        {(rows) => (
          <Table
            head={["Crop", "Week ending", "Good or excellent", "Poor or very poor", "Progress"]}
            min={640}
            rows={rows.map((r) => [r.crop, day(r.weekEnding), r.goodExcellent == null ? "–" : `${r.goodExcellent}%`, r.poorVeryPoor == null ? "–" : `${r.poorVeryPoor}%`, r.progress.length ? r.progress.map((p) => `${p.stage} ${p.pct}%`).join(", ") : "–"])}
          />
        )}
      </FeedBlock>
    </Panel>
  );
}

/** Entertainment tab: films now playing and coming soon in the US from TMDB (TMDB_API_KEY). */
export function FilmCalendar() {
  const v = useFeed(useServerFn(loadFilmsView), 30 * 60_000);
  return (
    <Panel title="Films now playing and coming soon (TMDB)" intro="US cinema releases from The Movie Database, most popular on TMDB first, with release date and the TMDB user rating.">
      <FeedBlock title="Release calendar" feed={v} href="https://www.themoviedb.org" extra={<><p className="mt-1 text-xs text-muted">{TMDB_NOTICE}</p>{docsNote(v?.readAt, v?.off)}</>}>
        {(d) => (
          <div className="grid gap-4 md:grid-cols-2">
            {([["Now playing", d.nowPlaying], ["Coming soon", d.upcoming]] as const).map(([label, list]) => (
              <div key={label}>
                <h4 className="text-xs font-medium">{label}</h4>
                <Table
                  head={["Film", "Release", "Rating", "Votes"]}
                  min={360}
                  rows={list.map((m) => [<a href={m.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{m.title}</a>, day(m.release), m.rating == null ? "–" : m.rating.toFixed(1), num(m.votes)])}
                />
              </div>
            ))}
          </div>
        )}
      </FeedBlock>
    </Panel>
  );
}

/** Sports tab: this week's college football lines and the AP Top 25 from CollegeFootballData (CFBD_API_KEY). */
export function CollegeFootball() {
  const v = useFeed(useServerFn(loadFootballView), 30 * 60_000);
  return (
    <Panel title="College football: lines and rankings" intro="This week's college football betting lines (one sportsbook per game, as CollegeFootballData lists them) and the top of the AP poll.">
      <FeedBlock title="CollegeFootballData" feed={v} href="https://collegefootballdata.com" extra={docsNote(v?.readAt, v?.off)}>
        {(d) => (
          <>
            <p className="text-sm">{d.season} season, {d.week ? `${d.week.seasonType} week ${d.week.week}` : "week –"}.</p>
            {d.games.length > 0 && (
              <Table
                head={["Game", "Kick-off", "Line", "Total", "Home / away moneyline", "Book"]}
                min={720}
                rows={d.games.map((g) => [`${g.away} at ${g.home}`, when(g.start), g.spread ?? "–", g.overUnder == null ? "–" : String(g.overUnder), `${ml(g.homeMoneyline)} / ${ml(g.awayMoneyline)}`, g.provider ?? "–"])}
              />
            )}
            {d.poll && (
              <p className="mt-2 text-xs">
                <span className="font-medium">{d.poll.poll}{d.poll.week != null ? `, week ${d.poll.week}` : ""}:</span> {d.poll.ranks.map((r) => `${r.rank}. ${r.school}`).join(" · ")}
              </p>
            )}
          </>
        )}
      </FeedBlock>
    </Panel>
  );
}

/** Stocks tab: the stocks most traded on dark pools (ATSs) in FINRA's latest published week (keyless since 2026-12-07). */
export function FinraOtcWeekly() {
  const v = useFeed(useServerFn(loadFinraOtcView), 30 * 60_000);
  return (
    <Panel title="Dark-pool volume by stock (FINRA)" intro="The listed stocks with the most shares traded on alternative trading systems (dark pools) in the latest week FINRA has published. FINRA publishes NMS Tier 1 stocks two weeks after the week and Tier 2 stocks four weeks after. Each stock's page shows its own dark-pool share of volume for its week.">
      <FeedBlock title="OTC Transparency weekly summary" feed={v} href="https://otctransparency.finra.org" extra={<p className="mt-1 text-xs text-muted">{FINRA_NOTICE}</p>}>
        {(d) => (
          <>
            <p className="text-sm">{d.tierWords} stocks, week starting {day(d.week)}{d.published ? `, published ${day(d.published)}` : ""}.</p>
            <Table head={["Stock", "Name", "Shares on dark pools", "Trades"]} min={560} rows={d.rows.map((r) => [r.symbol, r.name ?? "–", num(r.shares), num(r.trades)])} />
          </>
        )}
      </FeedBlock>
    </Panel>
  );
}
