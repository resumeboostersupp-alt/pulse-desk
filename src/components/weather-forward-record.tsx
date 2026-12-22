import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ReadAt } from "@/components/ui/read-at";
import { loadWeatherForward, type WeatherForwardLoad } from "@/lib/weather-forward.functions";
import { loadWeatherForwardLog, type WeatherForwardDay } from "@/lib/model.functions";
import { END_DATE, FORWARD_STATIONS, MIN_DATES, MIN_STATION_DAYS, MISS_NEAR, VOICE_NAMES, type MissLine, type Tally, type VoiceScore } from "@/lib/weather-forward";
import { Fold } from "@/components/ui/fold";

const placeOf = (station: string) => FORWARD_STATIONS.find((s) => s.station === station)?.place ?? station;
const pct = (x: number | null | undefined) => (x != null && Number.isFinite(x) ? `${Math.round(x * 100)}%` : "–");
const fig = (x: number | null | undefined, d = 3) => (x != null && Number.isFinite(x) ? x.toFixed(d) : "–");
const voiceName = (voice: string) => (VOICE_NAMES as Record<string, string>)[voice] ?? voice;

/** The fuller count behind one line: dates, days decided one way, the average gap and how sure it is. */
function TallyDetail({ t, who }: { t: Tally; who: string }) {
  return (
    <p className="text-xs text-muted">
      {t.events} station-days over {t.dates} {t.dates === 1 ? "date" : "dates"}. {who} right on {t.voiceRight}, the crowd's favourite on {t.crowdRight}. They named different ranges on {t.differed}; on {t.decisive} of those exactly one was right ({who.toLowerCase()} {t.voiceWins}, the crowd {t.crowdWins}), and on {t.bothWrongWhenDiffered} neither was. Average gap (1 when only {who.toLowerCase()} was right, −1 when only the crowd was): {fig(t.meanD)}, give or take {fig(t.se)} (the standard error, a measure of how much luck could move it); t {fig(t.t, 2)} (the gap divided by that error; about 2 or more is hard to put down to luck). Sign test p {fig(t.signP)} (the chance of a split this lopsided if the two were equally good).
    </p>
  );
}

const VERDICT_WORDS: Record<VoiceScore["verdict"], string> = {
  "NOT YET": "Not decided yet",
  BEAT: "Beat the crowd",
  TIE: "About level with the crowd",
  LOSES: "Did worse than the crowd",
  VOID: "No verdict (the test was voided)",
};

function VoiceLine({ v }: { v: VoiceScore }) {
  const r = v.running;
  return (
    <li className="rounded-lg border border-border px-3 py-2">
      <p className="text-sm">
        <span className="font-medium">{v.name}</span>{" "}
        <span className="text-muted">· {VERDICT_WORDS[v.verdict]}</span>
      </p>
      {r.events === 0 ? (
        <p className="mt-1 text-xs text-muted">No settled days yet.</p>
      ) : (
        <>
          <p className="mt-1 text-sm">
            Right on {r.voiceRight} of {r.events} days. The crowd's favourite on the same days: {r.crowdRight} of {r.events}.
          </p>
          <p className="mt-1 text-xs text-muted">
            They picked different ranges on {r.differed} {r.differed === 1 ? "day" : "days"}: this one was right on {r.voiceWins}, the crowd on {r.crowdWins}
            {r.bothWrongWhenDiffered ? `, and neither on ${r.bothWrongWhenDiffered}` : ""}.
          </p>
        </>
      )}
      {v.decided ? (
        <p className="mt-1 text-xs text-muted">
          The verdict is taken on the days through {v.decided.through} only: right on {v.decided.voiceRight} of {v.decided.events}, the crowd's favourite {v.decided.crowdRight} of {v.decided.events}. Later days are shown above but do not change it.
        </p>
      ) : null}
      <p className="mt-1 text-xs text-muted">{v.why}</p>
      <Fold summary="More on this forecast" hint="by station, how often it was there, and the check that should lose" className="mt-2" inset>
        <p className="text-xs text-muted">
          How often it was there: {v.coverage == null ? "– (no counted days yet)" : `${pct(v.coverage)} of the counted days have this forecast's pick`}. Below 80% the verdict is void.
        </p>
        <p className="mt-2 text-xs font-medium">All days so far</p>
        <TallyDetail t={r} who="This forecast" />
        {v.decided && (
          <>
            <p className="mt-2 text-xs font-medium">The days the verdict is taken on (through {v.decided.through})</p>
            <TallyDetail t={v.decided} who="This forecast" />
          </>
        )}
        <p className="mt-2 text-xs font-medium">The check that should lose (a placebo)</p>
        {v.placebo ? (
          <>
            <p className="text-xs text-muted">The same forecast's figure for the day before, picked on today's ranges. A stale forecast should do worse than the crowd; if it does not, the scoring is suspect and the verdict is void.</p>
            <TallyDetail t={v.placebo} who="The day-before figure" />
          </>
        ) : (
          <p className="text-xs text-muted">Not run yet: it is scored on the same fixed days as the verdict, once the minimum count is reached.</p>
        )}
        <p className="mt-2 text-xs font-medium">Station by station</p>
        <table className="mt-1 w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 font-medium">Station</th>
              <th className="py-1 text-right font-medium">Days</th>
              <th className="py-1 text-right font-medium">This forecast right</th>
              <th className="py-1 text-right font-medium">Crowd right</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {v.byStation.map((s) => (
              <tr key={s.station} className="border-t border-border">
                <td className="py-1 font-sans">{placeOf(s.station)}</td>
                <td className="py-1 text-right">{s.events}</td>
                <td className="py-1 text-right">{s.events ? s.voiceRight : "–"}</td>
                <td className="py-1 text-right">{s.events ? s.crowdRight : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Fold>
    </li>
  );
}

const deg = (x: number | null) => (x == null ? "–" : `${x.toFixed(1)}°F`);
const lean = (x: number | null) => (x == null ? "–" : Math.abs(x) < 0.05 ? "none" : `${x > 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}°F ${x > 0 ? "warm" : "cold"}`);

/**
 * tabs11: how far each forecast's figure was from the Weather Service's report, in degrees, so a range can be judged
 * against the forecast's usual miss. Arithmetic on the stored log, not a test.
 */
function Misses({ all, byStation }: { all: MissLine[]; byStation: MissLine[] }) {
  if (!all.length) return <p className="mt-3 text-xs text-muted">How far off each forecast was: no settled day has both a forecast figure and the report yet.</p>;
  const row = (m: MissLine, name: string) => (
    <tr key={`${m.voice}|${m.station ?? "all"}`} className="border-t border-border">
      <td className="py-1 pr-3 font-sans">{name}</td>
      <td className="py-1 pr-3 text-right">{m.days}</td>
      <td className="py-1 pr-3 text-right">{deg(m.medianAbs)}</td>
      <td className="py-1 pr-3 text-right">{lean(m.bias)}</td>
      <td className="py-1 text-right">{pct(m.within2)}</td>
    </tr>
  );
  const head = (
    <thead className="text-muted">
      <tr>
        <th className="py-1 pr-3 font-medium">Forecast</th>
        <th className="py-1 pr-3 text-right font-medium" title="Settled station-days with both the forecast's figure and the report">Days</th>
        <th className="py-1 pr-3 text-right font-medium" title="The middle of the gaps between the forecast's figure and the report, either way">Typical miss</th>
        <th className="py-1 pr-3 text-right font-medium" title="The average of forecast minus report: + ran warm, − ran cold">Lean</th>
        <th className="py-1 text-right font-medium" title={`Days the figure was within ${MISS_NEAR}°F of the report; most listed ranges are ${MISS_NEAR}°F wide`}>Within {MISS_NEAR}°F</th>
      </tr>
    </thead>
  );
  const span = all.map((m) => m.first).filter(Boolean).sort()[0];
  return (
    <div className="mt-3" data-weather-misses="">
      <p className="text-xs font-medium">How far off each forecast was, in degrees</p>
      <p className="text-xs text-muted">Each forecast&apos;s figure written the day before, against the Weather Service&apos;s daily report{span ? `, settled days since ${span}` : ""}. Arithmetic on the stored log, not a test: use it to judge how wide a range has to be to hold a forecast&apos;s usual miss.</p>
      <div className="mt-1 overflow-x-auto">
        <table className="w-full text-left text-xs">
          {head}
          <tbody className="font-mono">{all.map((m) => row(m, voiceName(m.voice)))}</tbody>
        </table>
      </div>
      <Fold summary="Station by station" hint="the same figures at each of the seven stations" className="mt-1" inset>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            {head}
            <tbody className="font-mono">{byStation.map((m) => row(m, `${voiceName(m.voice)}, ${placeOf(m.station ?? "")}`))}</tbody>
          </table>
        </div>
      </Fold>
    </div>
  );
}

const OUTCOME = (d: WeatherForwardDay) => (d.missing ? "no report found" : !d.graded ? "waiting" : d.hit === true ? "right" : d.hit === false ? "wrong" : "not scored");

/** The newest stored rows of the log, one per station, day and forecast. Read only once the fold is opened. */
function DayLog() {
  const fetchRows = useServerFn(loadWeatherForwardLog);
  const [opened, setOpened] = useState(false);
  const [rows, setRows] = useState<WeatherForwardDay[] | null | undefined>(undefined);
  useEffect(() => {
    if (!opened) return;
    let live = true;
    fetchRows()
      .then((r) => live && setRows(r))
      .catch(() => live && setRows(null));
    return () => {
      live = false;
    };
  }, [fetchRows, opened]);
  return (
    <Fold summary="The log, day by day" hint="the newest 120 lines as they were written down" className="mt-3" inset onToggle={(open) => open && setOpened(true)}>
      {rows === undefined ? (
        <p className="text-xs text-muted">Reading the log…</p>
      ) : rows === null ? (
        <p className="text-xs text-muted">The log could not be read right now.</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-muted">Nothing has been written down yet.</p>
      ) : (
        <>
          <p className="text-xs text-muted">
            One line per station, day and forecast, newest day first. "Figure" is the forecast's single temperature (°F); the crowd has none. "Reading" is the Weather Service's daily report, and "settled range" the listed range it falls in. "Exchange" is the range the exchange itself paid out, where this site has it; "differs" marks a day the two do not match.
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 pr-3 font-medium">Day</th>
                  <th className="py-1 pr-3 font-medium">Station</th>
                  <th className="py-1 pr-3 font-medium">Who</th>
                  <th className="py-1 pr-3 text-right font-medium">Figure</th>
                  <th className="py-1 pr-3 font-medium">Range picked</th>
                  <th className="py-1 pr-3 text-right font-medium">Reading</th>
                  <th className="py-1 pr-3 font-medium">Settled range</th>
                  <th className="py-1 pr-3 font-medium">Exchange</th>
                  <th className="py-1 pr-3 font-medium">Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={`${d.station}|${d.date}|${d.voice}`} className="border-t border-border align-top">
                    <td className="py-1 pr-3 font-mono">{d.date || "–"}</td>
                    <td className="py-1 pr-3">{placeOf(d.station)}</td>
                    <td className="py-1 pr-3">{voiceName(d.voice)}</td>
                    <td className="py-1 pr-3 text-right font-mono">{d.center != null ? d.center.toFixed(1) : "–"}</td>
                    <td className="py-1 pr-3">
                      {d.pick ?? "–"}
                      {d.excluded ? <span className="block text-muted">left out: {d.excluded}</span> : null}
                      {d.ranges.length > 0 && (
                        <span className="block text-muted">
                          Listed: {d.ranges.map((c) => `${c.label}${d.voice === "crowd" && c.crowd != null ? ` ${Math.round(c.crowd * 100)}¢` : ""}`).join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className="py-1 pr-3 text-right font-mono">{d.reading != null ? d.reading : "–"}</td>
                    <td className="py-1 pr-3">{d.settled ?? "–"}</td>
                    <td className="py-1 pr-3">
                      {d.exchange ?? "–"}
                      {d.disagrees === true ? <span className="block text-down">differs</span> : null}
                    </td>
                    <td className="py-1 pr-3">{OUTCOME(d)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">Showing the newest {rows.length} lines. Prices beside the crowd's ranges are the crowd's price for each range when the line was written, in cents on the dollar.</p>
        </>
      )}
    </Fold>
  );
}

/**
 * The forward weather log in plain words: for each outside forecast, how often the range it named the day before
 * turned out right, against the crowd's favourite on the same days. A record, not advice.
 */
export function WeatherForwardRecord() {
  const fetchLog = useServerFn(loadWeatherForward);
  const [load, setLoad] = useState<WeatherForwardLoad | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchLog()
      .then((l) => live && setLoad(l))
      .catch(() => live && setLoad(null));
    return () => {
      live = false;
    };
  }, [fetchLog]);
  if (load === undefined) return null;
  if (!load || !load.result) return <p className="mt-2 text-sm text-muted">The forward forecast log could not be read right now.</p>;
  const { record, refusals, misses } = load.result;
  const stopped = Object.keys(refusals);
  const leftOut = record.excluded.reduce((a, e) => a + e.count, 0);
  return (
    <section className="rounded-xl border border-border bg-surface px-5 py-4">
      <p className="text-xs uppercase tracking-wider text-muted">Forecasts against the crowd, written down the day before</p>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        Each day at the same hour, this site writes down the range the crowd favours for tomorrow at each of seven stations, and the range each forecast below points to. After the day, the Weather Service's own daily report decides which was right.{" "}
        {record.registeredOn
          ? `Counting since ${record.registeredOn}. A verdict is taken once, at ${MIN_STATION_DAYS} settled days spread over at least ${MIN_DATES} dates, or not at all by ${END_DATE}.`
          : "The log has not started: the rules for scoring it have to be written down first."}
      </p>
      <ul className="mt-3 grid gap-2">
        {record.voices.map((v) => (
          <VoiceLine key={v.voice} v={v} />
        ))}
      </ul>
      {misses && <Misses all={misses.all} byStation={misses.byStation} />}
      <p className="mt-2 text-xs text-muted">
        {record.admitted} settled station-days counted, {record.pending} waiting for the day's report
        {record.excluded.length ? `, ${leftOut} left out (${record.excluded.slice(0, 3).map((e) => `${e.reason}: ${e.count}`).join("; ")})` : ""}.
        {stopped.length ? ` Stopped asking ${stopped.join(" and ")} after it refused this site.` : ""}
        {load.result.newestAt ? <> <ReadAt prefix="Newest row written " at={load.result.newestAt} every="1 day" /></> : null}
      </p>
      <Fold summary="The log's own counts" hint="lines stored, days left out and why, and any source that refused" className="mt-3" inset>
        <p className="text-xs text-muted">
          {record.rows.toLocaleString("en-US")} lines stored in all (one per station, day and forecast, the crowd included). {record.admitted} settled station-days counted, {record.pending} waiting for the day's report, {leftOut} left out.
        </p>
        <p className="mt-2 text-xs text-muted">
          Days where the exchange paid out a different range from the Weather Service's report: {record.disagreeShare == null ? "– (no settled day has both yet)" : `${(record.disagreeShare * 100).toFixed(1)}% of settled days`}. Above 3% the verdicts are void, because the two would not be scoring the same thing.
        </p>
        <p className="mt-2 text-xs font-medium">Left out, and why</p>
        {record.excluded.length ? (
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted">
            {record.excluded.map((e) => (
              <li key={e.reason}>
                {e.reason}: {e.count}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted">Nothing has been left out.</p>
        )}
        <p className="mt-2 text-xs font-medium">Sources that refused this site</p>
        {stopped.length ? (
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted">
            {stopped.map((host) => (
              <li key={host}>
                <span className="font-mono">{host}</span>: {typeof refusals[host] === "string" && refusals[host] ? `refused at ${refusals[host].replace("T", " ").replace(/\.\d+Z/, " UTC")}` : "refused (no detail stored)"}. It has not been asked since.
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted">None. No source has refused this log.</p>
        )}
      </Fold>
      <DayLog />
    </section>
  );
}
