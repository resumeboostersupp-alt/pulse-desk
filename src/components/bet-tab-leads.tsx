// The plain leads of the Weather and Politics tabs (tabs upgrade 2026-12-07, group "bets"): the shared answer line
// (no direction unless a test passed, how far to trust it, one sentence, source and as-of), then the comparison a
// visitor asks for next, each figure with its source and time. Read-only: nothing here is a pick or advice.
import { AnswerLine } from "@/components/ui/answer-line";
import { nyTime } from "@/lib/feed-freshness";
import type { WeatherCity } from "@/lib/weather.functions";
import type { Politics } from "@/lib/odds.functions";
import { weatherPick } from "@/lib/weather-pick-results";
import { biggestGaps, weatherDisagreements } from "@/lib/bet-tab-leads";

const pct = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) ? (x < 0.01 ? "<1%" : x > 0.99 ? ">99%" : `${Math.round(x * 100)}%`) : "–");
const stamp = (iso: string | null | undefined) => nyTime(iso ? Date.parse(iso) : null);

/** Weather: the crowd has been the better guide (a registered test our forecast lost), then where the two differ most. */
export function WeatherLead({ cities }: { cities: WeatherCity[] | null }) {
  const sum = weatherPick.halves.reduce((a, h) => ({ days: a.days + (h.days || 0), ours: a.ours + (h.oursRight || 0), crowd: a.crowd + (h.crowdRight || 0) }), { days: 0, ours: 0, crowd: 0 });
  const readAt = (cities ?? []).map((c) => c.readAt).filter(Boolean).sort()[0] ?? null;
  const gaps = weatherDisagreements(cities ?? []).slice(0, 3);
  return (
    <AnswerLine
      className="mt-3"
      trust="no edge"
      sentence={
        sum.days > 0
          ? `Read each range's price as the crowd's chance: on ${sum.days.toLocaleString("en-US")} past station-days our forecast's likeliest range was right ${sum.ours.toLocaleString("en-US")} times and the crowd's favourite ${sum.crowd.toLocaleString("en-US")}, so this site's own forecast is shown as context, not a call.`
          : "Read each range's price as the crowd's chance; this site's own forecast lost its test against the crowd and is shown as context only."
      }
      source="Kalshi prices; Open-Meteo models; the Weather Service"
      asOf={readAt ? stamp(readAt) : null}
      // tabs30: this line arrived with the cities, 64 px under the sentence, and pushed the page down (weather/all wide,
      // 0.096 of layout shift in the tabs29b live check); its place is held, and it never ends shorter than that.
      extra={
        <span className="block min-h-[4rem] sm:min-h-[3rem]" data-weather-lead-hold="">{cities == null ? null : gaps.length ? (
          <>
            <span className="font-medium text-fg">Where our forecast and the crowd differ most, next open day</span> (context, not a signal: where they differed in the past the crowd was right more often):{" "}
            {gaps.map((g, i) => (
              <span key={`${g.place}-${g.day}`}>
                {i ? "; " : ""}
                {g.place} {g.kind} {g.day}: crowd {g.crowdLabel} {pct(g.crowdChance)}, ours {g.oursLabel} {pct(g.oursChance)} ({g.gapPts} pts apart on the crowd's range)
              </span>
            ))}
            .
          </>
        ) : (
          "Our forecast and the crowd favour the same range at every station on the next open day."
        )}</span>
      }
    />
  );
}

/** Politics: no model of its own, outside figures unscored; then the widest gap between the two exchanges right now. */
export function PoliticsLead({ data }: { data: Politics | null }) {
  const gaps = data ? biggestGaps(data.matches).slice(0, 3) : [];
  return (
    <AnswerLine
      className="mt-3"
      trust="untested"
      sentence={`${gaps[0] ? `The two exchanges are furthest apart on ${gaps[0].name} (${gaps[0].title}): Kalshi ${pct(gaps[0].kalshi)}, Polymarket ${pct(gaps[0].poly)}. ` : ""}Each price is the crowd's chance for that name. This site has no politics model of its own; outside figures (PredictIt, Manifold, polls) are shown beside the price and are being scored, none has yet been shown to beat it.`}
      source="Kalshi and Polymarket"
      asOf={data?.readAt ? stamp(data.readAt) : null}
      extra={
        data == null ? null : gaps.length ? (
          <>
            <span className="font-medium text-fg">Next widest gaps</span> (questions worded differently can settle differently; read both rules):{" "}
            {gaps.length < 2 ? "none" : null}
            {gaps.slice(1).map((g, i) => (
              <span key={`${g.title}-${g.name}`}>
                {i ? "; " : ""}
                {g.name} ({g.title}): Kalshi {pct(g.kalshi)}, Polymarket {pct(g.poly)}
              </span>
            ))}
            .
          </>
        ) : (
          "No question is paired on both exchanges right now."
        )
      }
    />
  );
}
