import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Block, Empty, FeedCard, SourceLine, day, deg, fixed, ok, signed, tone, useFeed, when } from "@/components/feed-bits";
import { loadWeatherLiveView, type WeatherLiveStation, type WeatherLiveView } from "@/lib/weather-live.functions";
import type { Amount } from "@/lib/outside/nws-climate";
import { NbmBlock } from "@/components/sources3-panels";
import { expectedCadenceMs } from "@/lib/feed-classes";

const inches = (x: Amount | undefined) => (x === "T" ? "trace" : ok(x) ? `${x.toFixed(2)} in` : "–");
const snowIn = (x: Amount | undefined) => (x === "T" ? "trace" : ok(x) ? `${x.toFixed(1)} in` : "–");

function ClimateReport({ s }: { s: WeatherLiveStation }) {
  const c = s.cli;
  if (!c) return <p className="text-xs text-muted">No daily climate report read for this station.</p>;
  const word = c.final ? `for ${day(c.date)}` : `for ${day(c.date)} so far${c.asOfTime ? ` (as of ${c.asOfTime})` : ""}`;
  return (
    <div className="text-sm">
      <p>
        Climate report {word}: high <span className={`font-mono ${s.kind === "high" ? "font-semibold" : ""}`}>{deg(c.high)}</span>
        {c.highTime ? <span className="text-xs text-muted"> at {c.highTime}</span> : null}, low <span className={`font-mono ${s.kind === "low" ? "font-semibold" : ""}`}>{deg(c.low)}</span>
        {c.lowTime ? <span className="text-xs text-muted"> at {c.lowTime}</span> : null}.
      </p>
      <p className="text-xs text-muted">
        Normal high {deg(c.normalHigh)}, normal low {deg(c.normalLow)}
        {ok(c.high) && ok(c.normalHigh) ? ` (high ${signed(c.high - c.normalHigh, 0, "°")} on normal)` : ""}. Record high {deg(c.recordHigh)}
        {ok(c.recordHighYear) ? ` (${c.recordHighYear})` : ""}, record low {deg(c.recordLow)}
        {ok(c.recordLowYear) ? ` (${c.recordLowYear})` : ""}. Rain {inches(c.precip)} (normal {inches(c.precipNormal)}); month to date {inches(c.precipMonth)} (normal {inches(c.precipMonthNormal)}). Snow {snowIn(c.snow)}. Issued {when(c.issued)}.
      </p>
    </div>
  );
}

function MonthSoFar({ s }: { s: WeatherLiveStation }) {
  const m = s.cf6;
  if (!m) return null;
  return (
    <Fold summary={`${m.month} ${m.year} so far (monthly climate data)`} hint={`average ${fixed(m.avgTemp)}°, ${signed(m.avgDeparture, 1, "°")} on normal; rain ${inches(m.precipTotal)}`} className="mt-2" inset>
      <div className="overflow-x-auto px-3 pb-3">
        <p className="mb-1 text-xs text-muted">
          Highest {deg(m.highest)}{ok(m.highestDay) ? ` on the ${m.highestDay}` : ""}, lowest {deg(m.lowest)}{ok(m.lowestDay) ? ` on the ${m.lowestDay}` : ""}. Rain {signed(m.precipDeparture, 2, " in")} on normal. Preliminary figures; issued {when(m.issued)}.
        </p>
        <table className="w-full min-w-[420px] text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-2 font-normal">Day</th>
              <th className="py-1 pr-2 text-right font-normal">High</th>
              <th className="py-1 pr-2 text-right font-normal">Low</th>
              <th className="py-1 pr-2 text-right font-normal">Average on normal</th>
              <th className="py-1 pr-2 text-right font-normal">Rain</th>
              <th className="py-1 text-right font-normal">Snow</th>
            </tr>
          </thead>
          <tbody>
            {m.days.map((d) => (
              <tr key={d.day} className="border-t border-border">
                <td className="py-1 pr-2">{d.day}</td>
                <td className="py-1 pr-2 text-right font-mono">{deg(d.high)}</td>
                <td className="py-1 pr-2 text-right font-mono">{deg(d.low)}</td>
                <td className={`py-1 pr-2 text-right font-mono ${tone(d.departure)}`}>{signed(d.departure, 0, "°")}</td>
                <td className="py-1 pr-2 text-right font-mono">{inches(d.precip)}</td>
                <td className="py-1 text-right font-mono">{snowIn(d.snow)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Fold>
  );
}

/** How far the archive's newest day is behind today (UTC days), from the stored row itself. */
function behindText(date: string): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(t)) return "the archive runs days behind";
  const n = Math.floor((Date.now() - t) / 86_400_000);
  return n <= 1 ? "the archive is current" : `${n} days behind today (NOAA's archive lags)`;
}

function Archive({ s }: { s: WeatherLiveStation }) {
  if (!s.ncei.length) return null;
  return (
    <Fold summary="Official daily archive (NOAA GHCN-Daily)" hint={`newest day ${day(s.ncei[0].date)}; ${behindText(s.ncei[0].date)}`} className="mt-2" inset>
      <div className="overflow-x-auto px-3 pb-3">
        <table className="w-full min-w-[360px] text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-2 font-normal">Day</th>
              <th className="py-1 pr-2 text-right font-normal">High</th>
              <th className="py-1 pr-2 text-right font-normal">Low</th>
              <th className="py-1 pr-2 text-right font-normal">Rain</th>
              <th className="py-1 text-right font-normal">Snow</th>
            </tr>
          </thead>
          <tbody>
            {s.ncei.map((d) => (
              <tr key={d.date} className="border-t border-border">
                <td className="py-1 pr-2">{day(d.date, false)}</td>
                <td className="py-1 pr-2 text-right font-mono">{deg(d.high)}</td>
                <td className="py-1 pr-2 text-right font-mono">{deg(d.low)}</td>
                <td className="py-1 pr-2 text-right font-mono">{inches(d.precip)}</td>
                <td className="py-1 text-right font-mono">{snowIn(d.snow)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-muted">Station {s.ghcnd ?? "–"}.</p>
      </div>
    </Fold>
  );
}

function Station({ s }: { s: WeatherLiveStation }) {
  const m = s.metar;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm font-medium">{s.place}</span>
        <span className="font-mono text-xs text-muted">{s.station}</span>
        <span className="text-xs text-muted">· the market settles on the day's {s.kind}</span>
      </div>
      <p className="mt-1 text-sm">
        {m && m.latestAt ? (
          <>
            Now <span className="font-mono">{deg(m.latestF)}</span> <span className="text-xs text-muted">({when(m.latestAt)})</span>. Today so far: high <span className={`font-mono ${s.kind === "high" ? "font-semibold" : ""}`}>{deg(m.highF)}</span>, low{" "}
            <span className={`font-mono ${s.kind === "low" ? "font-semibold" : ""}`}>{deg(m.lowF)}</span>{" "}
            <span className="text-xs text-muted">from {m.reports} hourly reports since {when(m.dayStart)}</span>
          </>
        ) : (
          <span className="text-muted">No hourly airport report read for this station.</span>
        )}
      </p>
      <div className="mt-1">
        <ClimateReport s={s} />
      </div>
      <MonthSoFar s={s} />
      <Archive s={s} />
    </li>
  );
}

/** The settlement stations' official climate reports, hourly airport readings and the NOAA daily archive. Context only. */
export function WeatherLiveSources() {
  const read = useServerFn(loadWeatherLiveView);
  const view = useFeed<WeatherLiveView>(read, 10 * 60_000);
  return (
    <FeedCard
      title="Settlement stations: official reports and today's readings"
      blurb="For each station the temperature questions ask about: the Weather Service's daily climate report, the month so far, the running high and low from hourly airport reports, and NOAA's official daily archive. Kalshi's rules now name The Weather Company. We show the Weather Service's report and take the two to be the same. The climate day runs midnight to midnight in local standard time, all year."
    >
      {!view ? (
        <Empty view={view} what="the station reports" />
      ) : (
        <Block title="Stations">
          <ul className="divide-y divide-border">
            {view.stations.map((s) => (
              <Station key={s.station} s={s} />
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">
            The running high and low come from hourly reports, which can miss a peak between hours; the climate report is the official figure and can differ by a degree or so.
          </p>
          <SourceLine source="National Weather Service daily climate reports (CLI)" href="https://www.weather.gov/" readAt={view.meta.cli.readAt} every={expectedCadenceMs("weather-live:cli")} note={view.meta.cli.note} />
          <SourceLine source="National Weather Service monthly climate data (CF6)" href="https://www.weather.gov/" readAt={view.meta.cf6.readAt} every={expectedCadenceMs("weather-live:cf6")} note={view.meta.cf6.note} />
          <SourceLine source="Aviation Weather Center hourly reports (METAR)" href="https://aviationweather.gov/" readAt={view.meta.metar.readAt} every={expectedCadenceMs("weather-live:metar")} note={view.meta.metar.note} />
          <SourceLine source="NOAA NCEI daily summaries (GHCN-Daily)" href="https://www.ncei.noaa.gov/" readAt={view.meta.ncei.readAt} every={expectedCadenceMs("weather-live:ncei")} note={view.meta.ncei.note} />
        </Block>
      )}
      <NbmBlock />
    </FeedCard>
  );
}
