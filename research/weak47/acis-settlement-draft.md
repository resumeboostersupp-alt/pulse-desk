# Draft, not registered: settle the forward weather log from ACIS

Not in `research/register.json`. For the integrator and the owner to accept, change or drop. It takes effect only for
climate days whose rows are written after it is registered, so no outcome it uses can have been seen first.

**Why.** The forward weather log reads its results only from api.weather.gov. Whenever that host refuses, no voice is
settled, and all three voices' looks slip a day per day. A second source for results protects the log.

**How alike the two readings are.** The dry compare of 2026-12-27 19:31 UTC, over the last 30 days at the stations that
held both a final climate report and an ACIS day: the same high on 107 of 107 station-days and the same low on 107 of
107. These days end on 12-21 (12-22 at Austin), because no report has been stored since. All seven stations of the log
are among them, about 15 days each. The other two stations ACIS is stored for in this correction (Denver and Philadelphia) held no
report to compare.
With 107 of 107 the true rate of disagreement could still be up to about 3 in 100 (95% bound), more if days with a
late correction are the ones that differ.

```json
{
  "id": "weak47-weather-forward-acis-settlement",
  "amends": "2026-12-02-weather-forward-nbm (the source of the outcome, only). Through the settled misses it also reaches 2026-12-24-models2-weather-voices-station-shift-forward.",
  "source": "ACIS (data.rcc-acis.org, NOAA Regional Climate Centers), as already stored in climate_acis; no new request.",
  "rule": "For a climate day whose rows were written after this entry's registration: the outcome is the final climate report where the existing settler has one; else the ACIS high (the low at KNYC), only from a stored read made at least 12 hours after the climate day ended at the station. A day with neither within the registered 6 days closes as missing, as now. Each settled row stores settledBy: 'cli' or 'acis'. A settled row is never read again, and a later report never changes it.",
  "effective": "Climate days written after registration. Rows already written, settled or closed keep what they hold; 2026-12-28 to the registration date is not filled in from ACIS.",
  "unchanged": "The voices, the write window, the range pick, the 2.5 F spread, the 300 station-days on 45 dates, the 80% coverage rule, the pass and kill clauses. The Weather Service voice is not written on a day its host refuses, so its missing days still count against its coverage.",
  "check": "Where the exchange's own settlement of the same tickers is in the ledger, a day whose ACIS reading falls in another range is excluded and counted, as the entry already does for the report.",
  "kill": "If a stored final report and a stored ACIS day differ on more than 1% of the days that hold both, counted at each look from at least 100 days, ACIS stops settling and the days it settled are reported apart.",
  "mustAlsoReport": "At each voice's look, the same count on days settled by the report only and on days settled by ACIS only, with no verdict of their own.",
  "expected": "Written first: under 1 in 100 days settle in a different range than the report would give; no change in which voice leads the crowd."
}
```

Open point for the integrator: the registered text names the climate report from api.weather.gov as the outcome. This
changes the outcome's source part way through a test that is running, which is why days are kept apart by `settledBy`.

# Second draft, not registered: the log's stop rule on the short wait

The entry's kill condition (5) stops its collector at a host's first refusal, with no retry. The rest of the site now
waits an hour and asks once (`src/lib/ingest/stored-pauses.ts`). If the integrator wants the log to do the same, this has
to be registered before the first refusal it applies to:

```json
{
  "id": "weak47-weather-forward-short-wait",
  "amends": "2026-12-02-weather-forward-nbm, kill condition (5), for api.weather.gov only and only for a 403.",
  "rule": "After a 403 the collector and the settler stop at once and record it, as now. They may ask again when the site-wide wait has run (an hour, doubling with each refusal in a row, a day at most), with the same client and address. A 429 is obeyed for its Retry-After or an hour. A bot check, a 451 or any refusal by open-meteo.com keeps the rule as registered.",
  "unchanged": "The write window: a row not written inside it stays missing and counts against coverage. Every bar, count and date.",
  "mustAlsoReport": "Every refusal with its time, and the days lost to it."
}
```
