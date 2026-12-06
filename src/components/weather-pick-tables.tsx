import { weatherPick, type WeatherPickStat, type WeatherPickSummary } from "@/lib/weather-pick-results";
import { Fold } from "@/components/ui/fold";

// The past test of this site's weather pick against the crowd's favourite range (register entry
// 2026-12-02-weather-corrected-pick-hit). Every figure here is read from the generated results file; none is typed in.

const VERDICT_WORDS: Record<string, string> = {
  BEAT: "Beat the crowd's favourite",
  TIE: "About level with the crowd's favourite",
  LOSES: "Did worse than the crowd's favourite",
  VOID: "No verdict (the test was voided)",
};

const whole = (x: number | null | undefined) => (x != null && Number.isFinite(x) ? Math.round(x).toLocaleString("en-US") : "–");
const fig = (x: number | null | undefined, d = 3) => (x != null && Number.isFinite(x) ? x.toFixed(d) : "–");
const pct = (x: number | null | undefined) => (x != null && Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : "–");
const range = (r: [number, number] | null | undefined) => (r && Number.isFinite(r[0]) && Number.isFinite(r[1]) ? `${r[0].toFixed(3)} to ${r[1].toFixed(3)}` : "–");
const day = (iso: string | null | undefined) => (iso ? String(iso).slice(0, 10) : "–");

/** The whole-test totals, added up from the file's two halves. */
function weatherPickTotals() {
  const sum = (pick: (h: (typeof weatherPick.halves)[number]) => number) => weatherPick.halves.reduce((a, h) => a + (Number.isFinite(pick(h)) ? pick(h) : 0), 0);
  const days = sum((h) => h.days);
  return {
    days,
    oursRight: sum((h) => h.oursRight),
    crowdRight: sum((h) => h.crowdRight),
    picksDiffer: sum((h) => h.picksDiffer),
    oursOnlyRight: sum((h) => h.oursOnlyRight),
    crowdOnlyRight: sum((h) => h.crowdOnlyRight),
    stationDays: sum((h) => h.stationDays),
    leftOutThin: sum((h) => h.excludedSumBelow80),
    leftOutTie: sum((h) => h.excludedCrowdTie),
    modelTies: sum((h) => h.modelTies),
    from: weatherPick.halves[0]?.from ?? null,
    to: weatherPick.halves[weatherPick.halves.length - 1]?.to ?? null,
  };
}

function SummaryTable({ first, rows }: { first: string; rows: Array<WeatherPickSummary & { name: string }> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-muted">
          <tr>
            <th className="py-1 pr-3 font-medium">{first}</th>
            <th className="py-1 pr-3 text-right font-medium">Days</th>
            <th className="py-1 pr-3 text-right font-medium">Ours right</th>
            <th className="py-1 pr-3 text-right font-medium">Crowd right</th>
            <th className="py-1 pr-3 text-right font-medium">Picks differed</th>
            <th className="py-1 pr-3 text-right font-medium">Only ours right</th>
            <th className="py-1 pr-3 text-right font-medium">Only crowd right</th>
            <th className="py-1 text-right font-medium">Average gap</th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {rows.map((r) => (
            <tr key={r.name} className="border-t border-border">
              <td className="py-1 pr-3 font-sans">{r.name}</td>
              <td className="py-1 pr-3 text-right">{whole(r.days)}</td>
              <td className="py-1 pr-3 text-right">{whole(r.oursRight)}</td>
              <td className="py-1 pr-3 text-right">{whole(r.crowdRight)}</td>
              <td className="py-1 pr-3 text-right">
                {whole(r.picksDiffer)} ({pct(r.shareDiffer)})
              </td>
              <td className="py-1 pr-3 text-right">{whole(r.oursOnlyRight)}</td>
              <td className="py-1 pr-3 text-right">{whole(r.crowdOnlyRight)}</td>
              <td className="py-1 text-right">{fig(r.meanD)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatLine({ label, s }: { label: string; s: WeatherPickStat }) {
  return (
    <p className="text-xs text-muted">
      {label}: {fig(s.mean)} on {whole(s.n)} station-days over {whole(s.dates)} dates, give or take {fig(s.se)}; t {fig(s.t, 2)}; 90% range {range(s.interval90)}.
    </p>
  );
}

/**
 * The weather pick's past test, from its results file: the totals in a sentence, then (folded) each half with its
 * error bar, every station, every month, days near a range edge, the two checks that should fail, and the file's notes.
 */
export function WeatherPickTables({ className = "" }: { className?: string }) {
  const w = weatherPick;
  const t = weatherPickTotals();
  const everyStationBehind = w.byStation.length > 0 && w.byStation.every((s) => s.oursRight < s.crowdRight);
  const everyMonthBehind = w.byMonth.length > 0 && w.byMonth.every((m) => m.oursRight < m.crowdRight);
  const shuffled = w.placebos.shuffledStations;
  const previous = w.placebos.previousDate;
  return (
    <section className={`rounded-xl border border-border bg-surface px-5 py-4 ${className}`}>
      <p className="text-xs uppercase tracking-wider text-muted">Our weather pick against the crowd's favourite, tested on the past</p>
      <p className="mt-2 max-w-3xl text-sm">
        On {whole(t.days)} station-days from {day(t.from)} to {day(t.to)}, our forecast's likeliest range was right {whole(t.oursRight)} times and the crowd's favourite {whole(t.crowdRight)}.{" "}
        <span className="text-muted">
          Result: {VERDICT_WORDS[w.verdict] ?? w.verdict}. {w.plain}
          {everyStationBehind ? " It was behind at every station" : ""}
          {everyStationBehind && everyMonthBehind ? " and in every month." : everyStationBehind ? "." : everyMonthBehind ? " It was behind in every month." : ""}
        </span>
      </p>
      <p className="mt-1 text-xs text-muted">
        A station-day is one weather station on one day. The two picks named different ranges on {whole(t.picksDiffer)} of those days: only ours was right on {whole(t.oursOnlyRight)}, only the crowd's on {whole(t.crowdOnlyRight)}. A test of the past, not advice.
      </p>
      <Fold summary="The two halves, with how sure each figure is" hint="the test is split in two by date and must hold in both" className="mt-3" inset>
        <SummaryTable first="Half" rows={w.halves.map((h) => ({ ...h, name: `${h.half}: ${day(h.from)} to ${day(h.to)}` }))} />
        <p className="mt-2 text-xs text-muted">
          "Average gap" is 1 on a day only ours was right, −1 on a day only the crowd's was, 0 otherwise, averaged; below zero means the crowd did better. "Give or take" is the standard error (how far luck alone could move the figure), "t" is the gap divided by it (about 2 or more is hard to put down to luck), and the 90% range is where the true gap most likely sits.
        </p>
        {w.halves.map((h) => (
          <div key={h.half} className="mt-2">
            <p className="text-xs font-medium">
              Half {h.half}: {day(h.from)} to {day(h.to)}
            </p>
            <p className="text-xs text-muted">
              {whole(h.stationDays)} station-days priced; {whole(h.admitted)} counted, {whole(h.excludedSumBelow80)} left out because the listed ranges' prices added to under 80 cents, {whole(h.excludedCrowdTie)} left out because the crowd had two equal favourites; our forecast had two equal favourites on {whole(h.modelTies)} (kept).
            </p>
            <StatLine label="Average gap in being right" s={h.d} />
            <StatLine label="Gap in miss score (Brier: the squared distance between a stated chance and what happened; above zero means ours was better)" s={h.brierGap} />
          </div>
        ))}
        <p className="mt-2 text-xs text-muted">
          Verdict before the two checks below were applied: {VERDICT_WORDS[w.verdictBeforePlacebos] ?? w.verdictBeforePlacebos}.{w.voidReasons.length ? ` Reasons it is void: ${w.voidReasons.join("; ")}.` : ""}
        </p>
      </Fold>
      <Fold summary="Station by station" hint={`${w.byStation.length} stations`} className="mt-3" inset>
        <SummaryTable first="Station" rows={w.byStation.map((s) => ({ ...s, name: `${s.station} (${s.icao})` }))} />
      </Fold>
      <Fold summary="Month by month" hint={`${w.byMonth.length} months`} className="mt-3" inset>
        <SummaryTable first="Month" rows={w.byMonth.map((m) => ({ ...m, name: m.month }))} />
      </Fold>
      <Fold summary="Days where our forecast sat on the edge of a range" hint="a forecast within half a degree of an edge, against the rest" className="mt-3" inset>
        <SummaryTable first="Days" rows={[{ ...w.boundary.boundary, name: "Near an edge" }, { ...w.boundary.notBoundary, name: "Not near an edge" }]} />
        <div className="mt-2 space-y-1">
          <StatLine label="Near an edge, average gap" s={w.boundary.boundary.d} />
          <StatLine label="Not near an edge, average gap" s={w.boundary.notBoundary.d} />
        </div>
      </Fold>
      <Fold summary="Two checks that should fail (placebos)" hint={`${shuffled.passed && previous.passed ? "both came out as they should" : "at least one did not come out as it should"}`} className="mt-3" inset>
        <p className="text-xs text-muted">A placebo runs the same scoring on a forecast that should be useless. If a useless forecast "beat" the crowd, the scoring itself would be broken and the test void.</p>
        <p className="mt-2 text-xs font-medium">1. Each station given another station's forecast</p>
        <p className="text-xs text-muted">
          {whole(shuffled.shuffles)} random shuffles among the stations priced on the same date (seed {shuffled.seed}, {whole(shuffled.dates)} dates, {whole(shuffled.datesWithOneStation)} of them with one station, which keep their own forecast). Outcomes: beat the crowd {whole(shuffled.verdicts.BEAT)}, level {whole(shuffled.verdicts.TIE)}, worse {whole(shuffled.verdicts.LOSES)}, void {whole(shuffled.verdicts.VOID)}; share that beat the crowd {pct(shuffled.beatShare)}. {shuffled.passed ? "As it should be." : "Not as it should be."}
        </p>
        <table className="mt-1 w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Half</th>
              <th className="py-1 pr-3 text-right font-medium">Average gap across shuffles</th>
              <th className="py-1 pr-3 text-right font-medium">Low (5th in 100)</th>
              <th className="py-1 text-right font-medium">High (95th in 100)</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {shuffled.meanDByHalf.map((m, i) => (
              <tr key={i} className="border-t border-border">
                <td className="py-1 pr-3 font-sans">{i + 1}</td>
                <td className="py-1 pr-3 text-right">{fig(m.average)}</td>
                <td className="py-1 pr-3 text-right">{fig(m.p05)}</td>
                <td className="py-1 text-right">{fig(m.p95)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs font-medium">2. Each day scored with the day before's forecast</p>
        <p className="text-xs text-muted">
          Outcome: {VERDICT_WORDS[previous.verdict] ?? previous.verdict}. {previous.passed ? "As it should be." : "Not as it should be."} {whole(previous.admitted)} station-days counted, {whole(previous.missingPreviousForecast)} with no forecast for the day before; the picks differed from the crowd's on {pct(previous.shareDiffer)}.
        </p>
        {previous.halves.map((h, i) => (
          <StatLine key={i} label={`Half ${i + 1}, average gap`} s={h} />
        ))}
      </Fold>
      <Fold summary="How it was scored, and where the data came from" hint={`registered ${w.registered}`} className="mt-3" inset>
        <p className="text-xs text-muted">
          <span className="font-medium">The rule, as written before the data was read:</span> {w.rule}
        </p>
        <p className="mt-2 text-xs text-muted">
          <span className="font-medium">Data:</span> {w.source}
        </p>
        <p className="mt-2 text-xs font-medium">A check that the data matches the earlier test it builds on</p>
        <div className="overflow-x-auto">
        <table className="mt-1 w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Dates</th>
              <th className="py-1 pr-3 text-right font-medium">Station-days</th>
              <th className="py-1 pr-3 text-right font-medium">Contracts</th>
              <th className="py-1 pr-3 text-right font-medium">Score found</th>
              <th className="py-1 pr-3 text-right font-medium">Score expected</th>
              <th className="py-1 font-medium">Matches</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {w.reproduction.map((r) => (
              <tr key={`${r.from}-${r.to}`} className="border-t border-border">
                <td className="py-1 pr-3 font-sans">
                  {day(r.from)} to {day(r.to)}
                </td>
                <td className="py-1 pr-3 text-right">{whole(r.stationDays)}</td>
                <td className="py-1 pr-3 text-right">{whole(r.contracts)}</td>
                <td className="py-1 pr-3 text-right">{fig(r.brierMean, 5)}</td>
                <td className="py-1 pr-3 text-right">{fig(r.expectedBrierMean, 5)}</td>
                <td className="py-1 font-sans">{r.ok ? "yes" : "no"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted">
          {w.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">
          Register entry <span className="font-mono">{w.registerId}</span>; results written {day(w.generatedAt)}. Of {whole(t.stationDays)} priced station-days, {whole(t.days)} were counted; {whole(t.leftOutThin)} were left out for thin prices and {whole(t.leftOutTie)} for a tie in the crowd's favourite.
        </p>
      </Fold>
    </section>
  );
}
