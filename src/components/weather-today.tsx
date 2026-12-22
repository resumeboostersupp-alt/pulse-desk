import { useServerFn } from "@tanstack/react-start";
import type { WeatherCity } from "@/lib/weather.functions";
import { loadWeatherLiveView } from "@/lib/weather-live.functions";
import { RUNG_WORDS, rungState } from "@/lib/weather-rungs";
import { UNTESTED, dash, useFeed, when } from "@/components/feed-panel";
import { ReadAt } from "@/components/ui/read-at";
import { ExchangePauseNote } from "@/components/ui/exchange-pause-note";
import { VerdictLines } from "@/components/verdict-line";

const pc = (p: number | null | undefined) => (p == null || !Number.isFinite(p) ? dash : `${Math.round(p * 100)}%`);
const deg = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? dash : `${x.toFixed(1)}°F`);

/**
 * Weather tab: per station, today's ladder beside what the station has already recorded today (METAR), with the
 * Weather Service's forecast and the site's forecast chance per rung, each labelled with its tested status.
 */
export function WeatherToday({ cities }: { cities: WeatherCity[] | null }) {
  const read = useServerFn(loadWeatherLiveView);
  const live = useFeed(read, 10 * 60_000);
  const metarAt = live?.meta.metar.readAt ?? null;
  if (!cities) return null;
  const today = cities.map((c) => ({ c, d: c.days.find((d) => d.day === c.today) ?? null })).filter((x) => x.d);
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Today's ladders against what each station has recorded so far</h2>
          {metarAt ? <ReadAt at={metarAt} every="10 min" /> : null}
        </div>
        <p className="text-xs text-muted">
          "So far" is the highest (or lowest) airport report (METAR, aviationweather.gov) since midnight local standard time, the climate day the contracts settle on. The official figure is the Weather Service's climate report, which can differ by a degree, so a rung is only called out or reached with a one-degree margin. "Ours" is this site's three-model forecast, which lost its archive test against the crowd; the Weather Service's own forecast as a pick is being scored forward. {UNTESTED}
        </p>
        {live?.meta.metar.note ? <p className="mt-1 text-xs text-muted">{live.meta.metar.note}</p> : null}
      </div>
      {live === undefined && <p className="px-4 py-3 text-sm text-muted">Reading today's station reports…</p>}
      {live === null && <p className="px-4 py-3 text-sm text-muted">– The station reports could not be read just now, so no rung is marked.</p>}
      {today.length === 0 && (
        <>
          <p className="px-4 py-3 text-sm text-muted">– No station has an open contract for today's climate day right now (the next day's ladders are in the cards below).</p>
          <ExchangePauseNote className="px-4 pb-3" />
        </>
      )}
      <div className="grid grid-cols-1 gap-x-6 lg:grid-cols-2">
        {today.map(({ c, d }) => {
          const m = live?.stations.find((s) => s.station === c.station)?.metar ?? null;
          const extreme = m ? (c.kind === "high" ? m.highF : m.lowF) : null;
          const extremeAt = m ? (c.kind === "high" ? m.highAt : m.lowAt) : null;
          return (
            <div key={c.series} className="border-b border-border px-4 py-3">
              <p className="text-sm font-medium">{c.place} <span className="font-normal text-muted">({c.station}), daily {c.kind}, {d!.day}</span></p>
              <p className="font-mono text-xs text-muted" suppressHydrationWarning>
                {c.kind === "high" ? "High" : "Low"} so far {deg(extreme)}{extremeAt ? ` at ${when(extremeAt)}` : ""} · latest {deg(m?.latestF)}{m?.latestAt ? ` at ${when(m.latestAt)}` : ""} · {m?.reports ?? 0} reports
              </p>
              <p className="font-mono text-xs text-muted" suppressHydrationWarning>
                Weather Service forecast {d!.nws != null ? `${d!.nws}°F` : dash} · ours {deg(d!.center)} · prices read {when(c.readAt)}
              </p>
              <div className="overflow-x-auto">
                <table className="mt-1 w-full min-w-[340px] text-left text-xs">
                  <thead className="text-muted">
                    <tr><th className="py-0.5 pr-2 font-normal">Range</th><th className="py-0.5 pr-2 text-right font-normal">Crowd</th><th className="py-0.5 pr-2 text-right font-normal">Ours</th><th className="py-0.5 text-right font-normal">By the observation</th></tr>
                  </thead>
                  <tbody className="font-mono">
                    {d!.rows.map((r) => {
                      const st = rungState(r.strike ?? null, c.kind, extreme);
                      return (
                        <tr key={r.ticker} className={`border-t border-border ${st === "out" ? "text-muted grayscale" : ""}`}>
                          <td className="py-0.5 pr-2 font-sans">{r.label}</td>
                          <td className="py-0.5 pr-2 text-right">{r.loose ? "about " : ""}{pc(r.crowd)}</td>
                          <td className="py-0.5 pr-2 text-right text-muted">{pc(r.ours)}</td>
                          <td className={`py-0.5 text-right font-sans ${st === "reached" ? "text-up" : st === "out" ? "text-down" : "text-muted"}`}>{RUNG_WORDS[st]}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>
      <div className="px-4 py-3">
        <VerdictLines ids={["2026-12-02-weather-corrected-pick-hit", "2026-12-02-weather-forward-nbm"]} intro="Tested status of the forecast figures on this tab, as the register says. The season-to-date calibration of both is in 'Charts: model against market' above." />
      </div>
    </section>
  );
}
