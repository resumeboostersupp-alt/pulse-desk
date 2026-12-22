import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { unreportedFunds, wholeDays } from "@/lib/outside/flow-days";
import { SourceLine } from "@/components/feed-bits";
import { loadCryptoMoodFn, type KeptCryptoMood as Mood } from "@/lib/macro-extra.functions";
import { flowsResults } from "@/lib/sentiment5/flows-results";

// Two outside readings the site already collects for its prediction-market cards, shown on the Crypto tab: a
// published mood index and the daily money in and out of the US bitcoin funds. Facts from their named sources.
// Neither is this site's forecast and neither has been tested here as a signal. Display only.

const DASH = "–";
const ok = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);
/** Millions of dollars, signed: "+$120.5M". */
const flow = (v: number | null | undefined) => (ok(v) ? `${v > 0 ? "+" : v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M` : DASH);
const flowTone = (v: number | null | undefined) => (!ok(v) || v === 0 ? "text-muted" : v > 0 ? "text-up" : "text-down");
const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const isoDay = (iso: string) => {
  const t = Date.parse(`${iso}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : DASH;
};

export function CryptoMood() {
  const fetchMood = useServerFn(loadCryptoMoodFn);
  const [data, setData] = useState<Mood | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchMood()
      .then((d) => alive && setData(d))
      .catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, [fetchMood]);

  const fng = data?.fng ?? null;
  const flows = data?.flows ?? null;
  const today = fng?.days[0];
  const weekAgo = today ? fng?.days.find((d) => Math.abs(today.time - d.time - 7 * 86400000) < 12 * 3600000) : undefined;
  const values = fng?.days.map((d) => d.value) ?? [];
  // A newest day with funds still at 0 is part-reported: it is named and left out of the totals (dataaudit M6).
  const flowHeld = flows ? unreportedFunds(flows.days) : [];
  const flowDays = flows ? wholeDays(flows.days) : [];
  const fiveDay = flows ? flowDays.slice(0, 5).reduce((sum, d) => sum + d.total, 0) : null;

  return (
    <section className="mb-4 rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Crypto mood and fund flows, from outside sources</h2>
        <p className="mt-1 max-w-3xl text-xs text-muted">
          Two published readings, each from its named source. They are facts about the recent past, not this site's forecast, and neither has been tested here as a signal. The mood index is mostly Bitcoin's own recent price moves restated, and fund flows tend to follow the price as much as lead it.
        </p>
      </div>
      {data === undefined && <p className="px-4 py-4 text-sm text-muted">Reading the kept copies…</p>}
      {data === null && <p className="px-4 py-4 text-sm text-down">The outside readings did not load.</p>}
      {data && (
        <div className="grid grid-cols-1 gap-3 px-4 py-3 lg:grid-cols-2">
          <div className="rounded-xl border border-border bg-bg px-4 py-3">
            <h3 className="text-sm font-medium">Crypto Fear and Greed Index</h3>
            <SourceLine source="alternative.me" href="https://alternative.me/crypto/fear-and-greed-index/" readAt={data.meta.fng.readAt} every={data.meta.fng.everyMs} note={data.meta.fng.note} />
            {fng && today ? (
              <>
                <p className="mt-2">
                  <span className="font-mono text-lg">{today.value}</span> <span className="text-sm">{today.label}</span> <span className="text-xs text-muted">on {dayOf(today.time)}</span>
                </p>
                <p className="font-mono text-xs text-muted">
                  a week earlier {weekAgo ? `${weekAgo.value} (${weekAgo.label})` : DASH} · lowest {values.length ? Math.min(...values) : DASH} and highest {values.length ? Math.max(...values) : DASH} over the {fng.days.length} days read
                </p>
                <Fold summary="Day by day" hint={`${fng.days.length} days, newest first`} className="mt-2" inset>
                  <table className="w-full text-left">
                    <thead className="text-xs uppercase tracking-wider text-muted">
                      <tr>
                        <th className="py-1 pr-3 font-medium">Day</th>
                        <th className="py-1 pr-3 text-right font-medium">Index</th>
                        <th className="py-1 font-medium">The source's word for it</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono text-xs">
                      {fng.days.map((d) => (
                        <tr key={d.time} className="border-t border-border">
                          <td className="py-1 pr-3 font-sans">{dayOf(d.time)}</td>
                          <td className="py-1 pr-3 text-right">{d.value}</td>
                          <td className="py-1 font-sans text-muted">{d.label}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Fold>
                <p className="mt-2 text-xs text-muted">One number a day from 0 (extreme fear) to 100 (extreme greed), built by alternative.me from Bitcoin's recent swings and momentum, trading volume, social-media activity, Bitcoin's share of the crypto market and search trends. A description of mood, not a forecast of price.</p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted">Not read yet: the site&apos;s collector reads it each half hour.</p>
            )}
          </div>

          <div className="rounded-xl border border-border bg-bg px-4 py-3">
            <h3 className="text-sm font-medium">Money into and out of the US bitcoin funds</h3>
            <SourceLine source="bitbo.io (BitcoinTreasuries.com)" href="https://bitbo.io/treasuries/etf-flows/" readAt={data.meta.flows.readAt} every={data.meta.flows.everyMs} note={data.meta.flows.note} />
            {flows && flowDays[0] ? (
              <>
                <p className="mt-2">
                  <span className={`font-mono text-lg ${flowTone(flowDays[0].total)}`}>{flow(flowDays[0].total)}</span> <span className="text-xs text-muted">net on {isoDay(flowDays[0].date)}, all funds together (bitbo.io&apos;s table)</span>
                </p>
                {flowHeld.length > 0 && (
                  <p className="text-xs text-muted">
                    {isoDay(flows.days[0].date)}: part-reported, not totalled. {flowHeld.slice(0, 4).join(", ")}{flowHeld.length > 4 ? ` and ${flowHeld.length - 4} more` : ""} {flowHeld.length === 1 ? "reads" : "read"} 0 on bitbo.io so far; the table below shows what is in.
                  </p>
                )}
                <p className="font-mono text-xs text-muted">last {Math.min(5, flowDays.length)} whole trading days together {flow(fiveDay)}</p>
                <Fold summary="By fund, day by day" hint={`${flows.days.length} trading days, ${flows.funds.length} funds`} className="mt-2" inset>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead className="text-xs uppercase tracking-wider text-muted">
                        <tr>
                          <th className="py-1 pr-3 font-medium">Fund</th>
                          {flows.days.map((d) => (
                            <th key={d.date} className="whitespace-nowrap py-1 pl-3 text-right font-medium">{isoDay(d.date)}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="font-mono text-xs">
                        {flows.funds.map((fund) => (
                          <tr key={fund} className="border-t border-border">
                            <td className="py-1 pr-3">{fund}</td>
                            {flows.days.map((d) => (
                              <td key={d.date} className={`whitespace-nowrap py-1 pl-3 text-right ${flowTone(d.byFund[fund])}`}>{flow(d.byFund[fund])}</td>
                            ))}
                          </tr>
                        ))}
                        <tr className="border-t border-border">
                          <td className="py-1 pr-3 font-sans font-medium">All funds</td>
                          {flows.days.map((d) => (
                            <td key={d.date} className={`whitespace-nowrap py-1 pl-3 text-right ${flowTone(d.total)}`}>{flow(d.total)}</td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </Fold>
                <p className="mt-2 text-xs text-muted">These funds hold bitcoin and trade like shares; each reports every trading day how much money came in (+) or went out (−), in millions of dollars. Money in means the fund bought bitcoin. The figures come out after the US market closes and issuers sometimes revise a day. Ethereum funds are not covered.</p>
                <p className="mt-1 text-xs text-muted" data-flows-test={flowsResults.status}>
                  {flowsResults.status === "scored" && flowsResults.verdict
                    ? `Tested on the funds' history (${flowsResults.registerId}, run ${flowsResults.generatedAt?.slice(0, 10) ?? DASH}): ${flowsResults.verdict}. ${flowsResults.headline.replace(/ Verdict: [^.]*\.$/, "")}`
                    : `Not tested yet as a signal: written down on Dec 22, 2026 (${flowsResults.registerId}) to be run once on the funds' daily history from Jan 2024; until then these figures are context only.`}
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted">Not read yet: the site&apos;s collector reads it each half hour.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
