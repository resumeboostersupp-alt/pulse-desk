import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, day, num, pct, useFeed, when } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { loadWeatherOutlooksView } from "@/lib/weather-outlooks.functions";
import { CPC_PAGE_610, CPC_PAGE_814, type CpcAt } from "@/lib/outside/cpc-outlooks";
import { TWO_NAME, twoPage } from "@/lib/outside/nhc-outlook";
import { afdPage } from "@/lib/outside/nws-alerts-afd";

type Key = "alerts" | "discussions" | "cpc" | "tropics" | "tides";

const ft = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${num(x, 2)} ft`);
const cpcWords = (a: CpcAt | undefined, what: "temperature" | "precipitation") => {
  if (!a) return "–";
  if (!a.category) return `equal chances for ${what}`;
  const side = a.category === "near" ? "near normal" : `${a.category} normal`;
  return `${pct(a.prob, 0, false)} chance ${what} is ${side}`;
};
const period = (p: { validFrom: string | null; validTo: string | null } | undefined) => (p ? `${day(p.validFrom)} to ${day(p.validTo)}` : "–");

/** Weather tab: NWS alerts and forecast discussions, CPC 6-10 and 8-14 day outlooks, NHC tropical outlooks and NOAA tide gauges. Context only. */
export function WeatherOutlooks() {
  const read = useServerFn(loadWeatherOutlooksView);
  const v = useFeed(read);
  const f = <K extends Key>(k: K) => (v === undefined ? undefined : v === null ? null : v[k]);
  return (
    <Panel title="Alerts, discussions and outlooks" intro="What the Weather Service has in force at each station today, what its forecasters are watching, the two-week outlook, tropical storms and coastal water levels.">
      <FeedBlock title="Watches, warnings and advisories" feed={f("alerts")} href="https://www.weather.gov/alerts">
        {(d) => {
          const quiet = d.filter((s) => s.alerts && s.alerts.length === 0).map((s) => s.place);
          const unread = d.filter((s) => !s.alerts).map((s) => s.place);
          const busy = d.filter((s) => s.alerts && s.alerts.length > 0);
          return (
            <div className="space-y-2 text-sm">
              {busy.map((s) => (
                <div key={s.station}>
                  <p className="font-medium">{s.place}</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {s.alerts!.slice(0, 6).map((a) => (
                      <li key={a.id} className="break-words">
                        {a.event}
                        <span className="text-muted"> · until {when(a.ends)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {quiet.length > 0 && <p className="text-muted">Nothing in force at {quiet.join(", ")}.</p>}
              {unread.length > 0 && <p className="text-xs text-muted">Not read just now: {unread.join(", ")}.</p>}
            </div>
          );
        }}
      </FeedBlock>

      <FeedBlock title="Forecasters' discussions" feed={f("discussions")} href="https://www.weather.gov/">
        {(d) => (
          <div className="space-y-2">
            {d.map((s) => (
              <Fold key={s.station} summary={s.place} hint={s.discussion ? `${s.office} office, ${when(s.discussion.issued)}` : "not read"} inset>
                {s.discussion ? (
                  <>
                    <p className="text-xs text-muted">{s.discussion.section}</p>
                    <p className="mt-1 whitespace-pre-line break-words text-sm">{s.discussion.excerpt}</p>
                    <a className="mt-1 inline-block text-xs underline underline-offset-2" href={afdPage(s.discussion.wfo)} target="_blank" rel="noreferrer">
                      Full discussion
                    </a>
                  </>
                ) : (
                  <p className="text-sm text-muted">The latest discussion could not be read.</p>
                )}
              </Fold>
            ))}
            <p className="text-xs text-muted">An excerpt of each office's key messages or synopsis, in the forecasters' own words.</p>
          </div>
        )}
      </FeedBlock>

      <FeedBlock title="6-10 and 8-14 day outlooks" feed={f("cpc")} href={CPC_PAGE_610}>
        {(d) => (
          <div className="space-y-2 text-sm">
            <p className="text-xs text-muted">
              Days 6-10: {period(d.periods["610temp"])}. Days 8-14: {period(d.periods["814temp"])}. The chance of the period being warmer or wetter than the 1991-2020 normal, read at each station.{" "}
              <a className="underline underline-offset-2" href={CPC_PAGE_814} target="_blank" rel="noreferrer">8-14 day maps</a>
            </p>
            <ul className="space-y-2">
              {d.stations.map((s) => (
                <li key={s.station}>
                  <p className="font-medium">{s.place}</p>
                  <p className="break-words">Days 6-10: {cpcWords(s.at["610temp"], "temperature")}; {cpcWords(s.at["610prcp"], "precipitation")}.</p>
                  <p className="break-words">Days 8-14: {cpcWords(s.at["814temp"], "temperature")}; {cpcWords(s.at["814prcp"], "precipitation")}.</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </FeedBlock>

      <FeedBlock title="Tropical weather outlooks" feed={f("tropics")} href="https://www.nhc.noaa.gov/gtwo.php">
        {(d) => (
          <ul className="space-y-2 text-sm">
            {d.map((o) => (
              <li key={o.basin}>
                <p className="font-medium">
                  {TWO_NAME[o.basin]} <span className="text-xs font-normal text-muted">· issued {when(o.issued)} · <a className="underline underline-offset-2" href={twoPage(o.basin)} target="_blank" rel="noreferrer">map</a></span>
                </p>
                {o.systems.length > 0 ? (
                  <ul className="mt-0.5 space-y-1">
                    {o.systems.map((s, i) => (
                      <li key={i} className="break-words">
                        {s.title || "A system"}: chance of forming {pct(s.chance48h, 0, false)} within 48 hours, {pct(s.chance7d, 0, false)} within 7 days.
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="break-words">{o.summary || "No systems listed."}</p>
                )}
                {o.offSeason && <p className="text-xs text-muted">Outside the hurricane season the outlook is issued only when something develops.</p>}
              </li>
            ))}
          </ul>
        )}
      </FeedBlock>

      <FeedBlock title="Coastal water levels" feed={f("tides")} href="https://tidesandcurrents.noaa.gov/">
        {(d) => (
          <div className="space-y-2 text-sm">
            <ul className="space-y-2">
              {d.map((t) => (
                <li key={t.id}>
                  <p className="font-medium">
                    {t.name} <span className="text-xs font-normal text-muted">({t.city})</span>
                  </p>
                  <p className="break-words">
                    {t.observed ? (
                      <>
                        {ft(t.observed.feet)} at {when(t.observed.at)}
                        {t.departure != null ? <>, {ft(Math.abs(t.departure))} {t.departure >= 0 ? "above" : "below"} the tide predicted for that time</> : <>; predicted level –</>}.
                      </>
                    ) : (
                      "Latest reading –."
                    )}{" "}
                    Next high {ft(t.nextHigh?.feet)} at {when(t.nextHigh?.at)}, next low {ft(t.nextLow?.feet)} at {when(t.nextLow?.at)}.
                  </p>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">Heights in feet above mean lower low water. Readings are preliminary. A level well above the prediction usually means wind or a storm is pushing water ashore.</p>
          </div>
        )}
      </FeedBlock>
    </Panel>
  );
}
