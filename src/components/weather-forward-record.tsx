import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadWeatherForward, type WeatherForwardLoad } from "@/lib/weather-forward.functions";
import { END_DATE, MIN_DATES, MIN_STATION_DAYS, type VoiceScore } from "@/lib/weather-forward";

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
    </li>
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
  const { record, refusals } = load.result;
  const stopped = Object.keys(refusals);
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
      <p className="mt-2 text-xs text-muted">
        {record.admitted} settled station-days counted, {record.pending} waiting for the day's report
        {record.excluded.length ? `, ${record.excluded.reduce((a, e) => a + e.count, 0)} left out (${record.excluded.slice(0, 3).map((e) => `${e.reason}: ${e.count}`).join("; ")})` : ""}.
        {stopped.length ? ` Stopped asking ${stopped.join(" and ")} after it refused this site.` : ""}
      </p>
    </section>
  );
}
