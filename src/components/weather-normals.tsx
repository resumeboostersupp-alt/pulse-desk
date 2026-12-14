import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { loadWeatherNormalsView, type NormalsDay, type NormalsStation, type WeatherNormalsView } from "@/lib/weather-normals.functions";
import { signedMinus } from "@/lib/signed-text";

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const deg = (x: number | null | undefined) => (ok(x) ? `${Math.round(x)}°` : "–");
const off = (x: number | null | undefined) => (ok(x) ? (Math.round(x) === 0 ? "0°" : `${x > 0 ? "+" : "−"}${Math.abs(Math.round(x))}°`) : "–");
const sds = (x: number | null | undefined) => (ok(x) ? `${signedMinus(x, 1)} sd` : "–");
const tone = (x: number | null | undefined) => (!ok(x) || Math.round(x) === 0 ? "" : x > 0 ? "text-up" : "text-down");
const day = (iso: string) => {
  const t = /^\d{4}-\d\d-\d\d$/.test(iso) ? Date.parse(`${iso}T12:00:00Z`) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : "–";
};
const when = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–";
};

function Pair({ forecast, normal, diff, sd, settles }: { forecast: number | null; normal: number | null; diff: number | null; sd: number | null; settles: boolean }) {
  return (
    <>
      <td className={`py-1 pr-2 text-right font-mono ${settles ? "font-semibold" : ""}`}>{deg(forecast)}</td>
      <td className="py-1 pr-2 text-right font-mono text-muted">{deg(normal)}</td>
      <td className={`py-1 pr-3 text-right font-mono whitespace-nowrap ${tone(diff)}`}>
        {off(diff)} <span className="text-xs text-muted">{sds(sd)}</span>
      </td>
    </>
  );
}

function StationTable({ s }: { s: NormalsStation }) {
  const line = (d: NormalsDay) => (s.kind === "high" ? d.highReading : d.lowReading);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm font-medium">{s.place}</span>
        <span className="font-mono text-xs text-muted">{s.station}</span>
        <span className="text-xs text-muted">· the market settles on the day's {s.kind}</span>
      </div>
      {!s.hasNormals && <p className="mt-1 text-xs text-muted">No 30-year normals have been read for this station yet, so only the forecast is shown.</p>}
      {s.days.length === 0 ? (
        <p className="mt-1 text-sm text-muted">No blend forecast to show for this station just now.</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-3 font-normal">Day</th>
                <th className="py-1 pr-2 text-right font-normal" title="The National Blend of Models' forecast high">Blend high</th>
                <th className="py-1 pr-2 text-right font-normal" title="The 1991-2020 average high for this date at this station">Normal high</th>
                <th className="py-1 pr-3 text-right font-normal" title="Forecast minus normal, in degrees and in standard deviations of that date's highs over 1991-2020">Difference</th>
                <th className="py-1 pr-2 text-right font-normal" title="The National Blend of Models' forecast low">Blend low</th>
                <th className="py-1 pr-2 text-right font-normal" title="The 1991-2020 average low for this date at this station">Normal low</th>
                <th className="py-1 pr-3 text-right font-normal" title="Forecast minus normal, in degrees and in standard deviations of that date's lows over 1991-2020">Difference</th>
                <th className="py-1 font-normal">In plain words ({s.kind})</th>
              </tr>
            </thead>
            <tbody>
              {s.days.map((d) => (
                <tr key={d.date} className="border-t border-border">
                  <td className="py-1 pr-3 whitespace-nowrap">{day(d.date)}</td>
                  <Pair forecast={d.high} normal={d.normalHigh} diff={d.highOff.diff} sd={d.highOff.sds} settles={s.kind === "high"} />
                  <Pair forecast={d.low} normal={d.normalLow} diff={d.lowOff.diff} sd={d.lowOff.sds} settles={s.kind === "low"} />
                  <td className="py-1 text-xs text-muted">{line(d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {s.normalsName && <p className="mt-1 text-xs text-muted">Normals station: {s.normalsName}{s.ghcnd ? ` (${s.ghcnd})` : ""}.</p>}
    </li>
  );
}

/** The National Blend of Models' next seven days beside the 1991-2020 normals, for each Weather-page station. Context only. */
export function WeatherNormals() {
  const fetchView = useServerFn(loadWeatherNormalsView);
  const [view, setView] = useState<WeatherNormalsView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchView()
      .then((v) => alive && setView(v ?? null))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView]);

  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">The blend against the normal</h2>
        <p className="text-xs text-muted">
          For each station: the National Blend of Models' high and low for the next seven days, beside the 30-year normal for that date, and how far apart they are in degrees and in standard deviations.
        </p>
      </div>
      <div className="px-4 py-3">
        {view === undefined && <p className="text-sm text-muted">Reading the blend and the normals…</p>}
        {view === null && <p className="text-sm text-muted">The blend and the normals could not be read just now.</p>}
        {view && (
          <>
            <p className="text-sm">
              {view.model}, read {when(view.forecastAt)}. Days run midnight to midnight local standard time, the same day the climate report uses.
            </p>
            {view.notes.map((n) => (
              <p key={n} className="mt-1 text-xs text-muted">{n}</p>
            ))}
            <ul className="mt-1 divide-y divide-border">
              {view.stations.map((s) => (
                <StationTable key={s.station} s={s} />
              ))}
            </ul>
            <Fold summary="How to read the standard deviations" className="mt-2" inset>
              <p className="text-xs text-muted">
                Over 1991-2020, about two days in three at a station fell within one standard deviation of that date's normal, and about one in twenty fell more than two away. So “ordinary” means within one, “on the warm side” or “on the cold side” between one and two, “unusual” between two and three, and “rare” beyond three. Where NOAA gives no standard deviation the difference is shown in degrees only.
              </p>
            </Fold>
          </>
        )}
        <div className="mt-3 space-y-1 text-xs text-muted">
          <p>This is context. Earlier tests on this site found that blended forecasts did not beat the market's favourite, so this table does not change the weather pick.</p>
          <p>Normals are averages over 1991-2020, not a forecast; "normal" here means that 30-year average and nothing more.</p>
          <p>Sources: the National Blend of Models through Open-Meteo (read at most once an hour) and NOAA's 1991-2020 daily climate normals (read once and kept 90 days).</p>
        </div>
      </div>
    </section>
  );
}
