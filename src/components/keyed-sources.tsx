import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, day, num, pct, useFeed, when } from "@/components/feed-panel";
import { loadCensusView, loadCropsView, loadFilmsView, loadFinraOtcView, loadFootballView } from "@/lib/keyed-sources.functions";
import { BUILT_FROM_DOCS, FINRA_NOTICE, TMDB_NOTICE } from "@/lib/outside/keyed-sources";
import { CENSUS_PAGE } from "@/lib/outside/census-currentdata";
import { CROPS, CROP_CREDIT, CROP_PROGRESS_PAGE, type CropStage } from "@/lib/outside/esmis-crop-progress";

// Three free-key sources and FINRA (keyless since 2026-12-07), one small panel each so each can sit on its own tab. Each
// keyed one says how to switch it on when its key is not set, and is marked as built from the provider's documentation
// until a first read succeeds. Census indicators and USDA crop progress need no key (public downloads since 2026-12-08).

const docsNote = (readAt: string | null | undefined, off: string | null | undefined) => (!readAt && !off ? <p className="mt-1 text-xs text-muted">{BUILT_FROM_DOCS}</p> : null);
const month = (m: string | null | undefined) => {
  if (!m || !/^\d{4}-\d{2}$/.test(m)) return "–";
  return new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
};
const ml = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${x > 0 ? "+" : ""}${x}`);

const pp = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${x}%`);
const stageRow = (p: CropStage) => `${p.stage} ${pp(p.pct)} (week before ${pp(p.prevWeek)}, last year ${pp(p.lastYear)}, 5-year average ${pp(p.avg5)})`;

/** Macro tab: retail sales, housing starts, permits and new-home sales from the Census Bureau's public downloads (no key). */
export function CensusIndicators() {
  const v = useFeed(useServerFn(loadCensusView), 30 * 60_000);
  return (
    <Panel title="Census: retail sales and housing" intro="The latest monthly figures from the Census Bureau's economic indicators, seasonally adjusted, national, with the month before, the change on it and the change on a year earlier. Context only: these figures are in no score.">
      <FeedBlock title="Economic indicators" feed={v} href={CENSUS_PAGE} extra={<p className="mt-1 text-xs text-muted">Read from the Census Bureau's public "Download all data" files for each report, every 12 hours. Figures are revised in later releases.</p>}>
        {(rows) => (
          <>
            <Table
              head={["Series", "Month", "Latest", "Month before", "Change on the month", "Change on a year earlier", "Census data updated"]}
              min={760}
              rows={rows.map((r) => [`${r.label} (${r.unit})`, month(r.latest?.month), num(r.latest?.value), num(r.prior?.value), pct(r.change), pct(r.yearChange), day(r.updated)])}
            />
            {rows.some((r) => r.note) && <p className="mt-1 text-xs text-muted">{rows.filter((r) => r.note).map((r) => `${r.label}: ${r.note}`).join(" ")}</p>}
          </>
        )}
      </FeedBlock>
    </Panel>
  );
}

/** Futures and Commodities tabs: national crop condition and progress from USDA NASS's weekly Crop Progress report (no key). */
export function CropProgress() {
  const v = useFeed(useServerFn(loadCropsView), 30 * 60_000);
  return (
    <Panel title="Crop condition and progress (USDA)" intro="The latest weekly national crop ratings for corn, soybeans and winter wheat: the share rated in each condition class, good or excellent against the week before and a year before, and how far planting, development or harvest has got against last year and the 5-year average. Context only: these figures are in no score.">
      <FeedBlock title="Crop Progress report" feed={v} href={CROP_PROGRESS_PAGE} extra={<p className="mt-1 text-xs text-muted">{CROP_CREDIT}</p>}>
        {(crops) => {
          const d = { crops, released: crops[0]?.released ?? null, url: crops[0]?.reportUrl ?? null, seasonNote: crops[0]?.seasonNote ?? null, notIn: CROPS.map((c) => c.label as string).filter((l) => !crops.some((r) => r.crop === l)) };
          return (
          <>
            <p className="text-sm">Released {day(d.released)}{d.url ? <> (<a href={d.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">text file</a>)</> : null}.{d.seasonNote ? ` This was the last weekly report of the season. ${d.seasonNote}` : ""}</p>
            <Table
              head={["Crop", "Week ending", "Very poor / poor / fair / good / excellent", "Good or excellent", "Week before", "Year before", "Poor or very poor"]}
              min={760}
              rows={d.crops.map((r) => [
                r.crop,
                day(r.weekEnding ?? r.progressWeek),
                r.classes ? [r.classes.veryPoor, r.classes.poor, r.classes.fair, r.classes.good, r.classes.excellent].map(pp).join(" / ") : "No condition rating this week",
                pp(r.goodExcellent),
                pp(r.goodExcellentPrevWeek),
                pp(r.goodExcellentYearAgo),
                pp(r.poorVeryPoor),
              ])}
            />
            {d.crops.some((r) => r.progress.length) && (
              <ul className="mt-2 space-y-0.5 text-xs">
                {d.crops.filter((r) => r.progress.length).map((r) => (
                  <li key={r.crop}><span className="font-medium">{r.crop}:</span> {r.progress.map(stageRow).join("; ")}.</li>
                ))}
              </ul>
            )}
            {d.notIn.length > 0 && <p className="mt-1 text-xs text-muted">Not in this report (out of season): {d.notIn.join(", ")}.</p>}
          </>
          );
        }}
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
