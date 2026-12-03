import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { loadMacroExtraFn, type MacroExtra } from "@/lib/macro-extra.functions";

// Published figures the site already reads for its prediction-market cards, shown in one place on the Macro tab.
// Each is a fact from the body that publishes it, or another market's price. None is this site's forecast, and
// none has been tested here as a signal. Display only.

const DASH = "–";
const ok = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);
const pctText = (v: number | null | undefined, digits = 2) => (ok(v) ? `${v.toFixed(digits)}%` : DASH);
const dollars = (v: number | null | undefined, digits = 2) => (ok(v) ? `$${v.toFixed(digits)}` : DASH);
const whole = (v: number | null | undefined) => (ok(v) ? Math.round(v).toLocaleString("en-US") : DASH);
const day = (iso: string | null | undefined) => {
  if (!iso) return DASH;
  const t = Date.parse(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : DASH;
};
/** A change in percentage points, signed: "+0.07 pts". */
const points = (now: number | null, then: number | null) => {
  if (!ok(now) || !ok(then)) return DASH;
  const d = now - then;
  return `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(2)} pts`;
};
const change = (now: number | null | undefined, then: number | null | undefined, digits = 2) => {
  if (!ok(now) || !ok(then)) return DASH;
  const d = now - then;
  return `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(digits)}`;
};
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function Card({ title, source, page, children }: { title: string; source: string; page?: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-bg px-4 py-3">
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="text-xs text-muted">
        Source:{" "}
        {page ? (
          <a href={page} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">{source}</a>
        ) : (
          source
        )}
      </p>
      <div className="mt-2 text-sm">{children}</div>
    </div>
  );
}

const NotRead = ({ what }: { what: string }) => <p className="text-sm text-muted">{what} was not read this time.</p>;
const TH = "py-1 pr-3 font-medium";
const TD = "py-1 pr-3";

export function MacroExtraSection() {
  const fetchExtra = useServerFn(loadMacroExtraFn);
  const [data, setData] = useState<MacroExtra | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchExtra()
      .then((d) => alive && setData(d))
      .catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, [fetchExtra]);

  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Published figures from outside sources</h2>
        <p className="mt-1 max-w-3xl text-xs text-muted">
          The latest numbers from the bodies that publish them: prices, rates, jobs and travel. Each one is a fact from its named source, or another market's price. None is this site's forecast, none moves anything else on this page, and none has been tested here as a signal. A source that did not answer says "not read".
          {data ? ` Read ${new Date(data.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}; refreshed about every half hour.` : ""}
        </p>
      </div>
      {data === undefined && <p className="px-4 py-6 text-sm text-muted">Reading the outside sources…</p>}
      {data === null && <p className="px-4 py-6 text-sm text-down">The outside figures did not load.</p>}
      {data && (
        <div className="grid grid-cols-1 gap-3 px-4 py-3 lg:grid-cols-2">
          <Card title="Next Federal Reserve decision" source="Federal Reserve, published meeting calendar">
            {data.fomc ? (
              <>
                <p className="font-mono">{day(data.fomc.decision)}</p>
                <p className="text-xs text-muted" suppressHydrationWarning>
                  The meeting starts {day(data.fomc.start)}; the statement is due at {new Date(data.fomc.statementAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} New York time on the second day.
                  {data.fomc.projections ? " The Fed's own economic projections come out with this one." : ""}
                  {data.fomc.note ? ` ${data.fomc.note}.` : ""} The Fed calls each date tentative until the meeting before it. A date, not a forecast of what is decided.
                </p>
              </>
            ) : (
              <NotRead what="The meeting calendar" />
            )}
          </Card>

          <Card title="US Treasury yields" source="US Treasury, daily par yield curve rates">
            {data.yields ? (
              <>
                <table className="w-full text-left">
                  <thead className="text-xs uppercase tracking-wider text-muted">
                    <tr>
                      <th className={TH}>Loan length</th>
                      <th className={`${TH} text-right`}>{day(data.yields.date)}</th>
                      <th className={`${TH} text-right`}>{data.yields.weekAgoDate ? day(data.yields.weekAgoDate) : "A week before"}</th>
                      <th className="py-1 text-right font-medium">Change</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {data.yields.rows.map((row) => (
                      <tr key={row.tenor} className="border-t border-border">
                        <td className={`${TD} font-sans`}>{row.tenor} years</td>
                        <td className={`${TD} text-right`}>{pctText(row.now)}</td>
                        <td className={`${TD} text-right text-muted`}>{pctText(row.weekAgo)}</td>
                        <td className="py-1 text-right">{points(row.now, row.weekAgo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-muted">A yield is the yearly interest the US government pays to borrow for that long. "pts" are percentage points. These are the bond market's closing prices as the Treasury publishes them, not a forecast.</p>
              </>
            ) : (
              <NotRead what="The Treasury's table" />
            )}
          </Card>

          <Card title="Inflation estimate for months not yet published" source="Federal Reserve Bank of Cleveland, Inflation Nowcasting">
            {data.nowcast ? (
              <>
                <table className="w-full text-left">
                  <thead className="text-xs uppercase tracking-wider text-muted">
                    <tr>
                      <th className={TH}>Month</th>
                      <th className={TH}>Compared with</th>
                      <th className={`${TH} text-right`}>CPI</th>
                      <th className={`${TH} text-right`}>Core CPI</th>
                      <th className={`${TH} text-right`}>PCE</th>
                      <th className="py-1 text-right font-medium">Core PCE</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {data.nowcast.rows.map((row) => (
                      <tr key={`${row.measure}-${row.year}-${row.month}`} className="border-t border-border">
                        <td className={`${TD} font-sans`}>{MONTHS[row.month] ?? DASH} {row.year}</td>
                        <td className={`${TD} font-sans text-muted`}>{row.measure === "mom" ? "the month before" : "a year earlier"}</td>
                        <td className={`${TD} text-right`}>{pctText(row.values.cpi)}</td>
                        <td className={`${TD} text-right`}>{pctText(row.values.coreCpi)}</td>
                        <td className={`${TD} text-right`}>{pctText(row.values.pce)}</td>
                        <td className="py-1 text-right">{pctText(row.values.corePce)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-muted">
                  A nowcast is the Cleveland Fed's running estimate of an inflation figure before the official one comes out, updated daily from fuel and other prices{/^\d{4}-\d{2}-\d{2}/.test(data.nowcast.asOf) ? ` (latest update ${day(data.nowcast.asOf)})` : ""}. CPI and PCE are two official measures of consumer prices; "core" leaves out food and energy. This is the Cleveland Fed's estimate, not this site's.
                </p>
              </>
            ) : (
              <NotRead what="The Cleveland Fed's nowcast" />
            )}
          </Card>

          <Card title="Prices and jobs: the last published figures" source="US Bureau of Labor Statistics">
            {data.bls ? (
              <ul className="divide-y divide-border">
                {data.bls.map((line) => (
                  <li key={line.topic} className="py-1.5">
                    {line.summary ? (
                      <>
                        <p className="text-xs text-muted">{line.summary.label}</p>
                        <p className="font-mono text-sm">{line.summary.value}</p>
                        <p className="text-xs text-muted">{line.summary.detail}</p>
                      </>
                    ) : (
                      <p className="text-xs text-muted">{line.topic === "cpi" ? "CPI" : line.topic === "coreCpi" ? "Core CPI" : line.topic === "unemployment" ? "Unemployment rate" : "Payrolls"}: not read</p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <NotRead what="The Bureau of Labor Statistics" />
            )}
          </Card>

          <Card title="New claims for unemployment pay, weekly" source="US Department of Labor" page={data.claims?.page}>
            {data.claims ? (
              <>
                <p>
                  <span className="font-mono">{whole(data.claims.weeks[0].sa)}</span> <span className="text-xs text-muted">in the week ended {day(data.claims.weeks[0].weekEnded)}{ok(data.claims.weeks[0].sa4) ? `; four-week average ${whole(data.claims.weeks[0].sa4)}` : ""}</span>
                </p>
                <Fold summary="The last weeks" hint={`${data.claims.weeks.length} published`} className="mt-2" inset>
                  <table className="w-full text-left">
                    <thead className="text-xs uppercase tracking-wider text-muted">
                      <tr>
                        <th className={TH}>Week ended</th>
                        <th className={`${TH} text-right`}>New claims</th>
                        <th className="py-1 text-right font-medium">Four-week average</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono text-xs">
                      {data.claims.weeks.map((w) => (
                        <tr key={w.weekEnded} className="border-t border-border">
                          <td className={`${TD} font-sans`}>{day(w.weekEnded)}</td>
                          <td className={`${TD} text-right`}>{whole(w.sa)}</td>
                          <td className="py-1 text-right text-muted">{whole(w.sa4)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Fold>
                <p className="mt-2 text-xs text-muted">People filing for unemployment pay for the first time, adjusted for the usual seasonal swings. The newest week is an early count and is often revised. A published count, not a forecast.</p>
              </>
            ) : (
              <NotRead what="The Department of Labor's report" />
            )}
          </Card>

          <Card title="Central banks' interest rates" source="Bank of Canada, European Central Bank and Bank of England, each bank's own published data">
            {data.banks ? (
              <ul className="divide-y divide-border">
                {data.banks.map((b) => (
                  <li key={b.bank} className="py-1.5">
                    <p className="flex items-baseline justify-between gap-3">
                      <span>{b.name}</span>
                      <span className="font-mono">{ok(b.rate) ? pctText(b.rate) : "not read"}</span>
                    </p>
                    {ok(b.rate) && (
                      <p className="text-xs text-muted">
                        As of {day(b.asOf)}.{" "}
                        {b.changed ? `Last changed ${day(b.changed.date)}, ${b.changed.to > b.changed.from ? "up" : "down"} from ${pctText(b.changed.from)}.` : "No change in the three years read."}
                        {b.overnight ? ` Overnight lending between banks was at ${pctText(b.overnight.value, 3)} on ${day(b.overnight.date)}.` : ""}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <NotRead what="The central banks' data" />
            )}
            <p className="mt-2 text-xs text-muted">The rate each bank sets for lending to and from commercial banks (for the European Central Bank, its deposit rate). The rate in force now, not where it is heading.</p>
          </Card>

          <Card title="What the market prices for the Bank of England" source="Bank of England, overnight index swap forward curve">
            {data.boe ? (
              <>
                <p>
                  <span className="font-mono">{pctText(data.boe.rate)}</span> <span className="text-xs text-muted">priced on average from the {day(data.boe.decision)} decision until {day(data.boe.until)}</span>
                </p>
                <p className="mt-2 text-xs text-muted">
                  Read from swap prices on {day(data.boe.curveDate)}. An overnight index swap is a contract that pays the average overnight rate, so its price shows where traders expect the Bank's rate to sit. Compare it with the Bank of England rate in the card beside this one: lower means traders lean towards a cut, higher towards a rise. This is another market's price, not this site's forecast, and swap prices carry a small extra for risk.
                </p>
              </>
            ) : (
              <NotRead what="The Bank of England's curve" />
            )}
          </Card>

          <Card title="30-year mortgage rate, weekly" source="Freddie Mac, Primary Mortgage Market Survey">
            {data.mortgage ? (
              <>
                <p>
                  <span className="font-mono">{pctText(data.mortgage[0].rate30)}</span> <span className="text-xs text-muted">in the week of {day(data.mortgage[0].date)}{data.mortgage[1] ? `; ${change(data.mortgage[0].rate30, data.mortgage[1].rate30)} points on the week before` : ""}</span>
                </p>
                <Fold summary="The last weeks" hint={`${data.mortgage.length} surveys`} className="mt-2" inset>
                  <table className="w-full text-left">
                    <thead className="text-xs uppercase tracking-wider text-muted">
                      <tr>
                        <th className={TH}>Survey date</th>
                        <th className="py-1 text-right font-medium">Average 30-year fixed rate</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono text-xs">
                      {data.mortgage.map((row) => (
                        <tr key={row.date} className="border-t border-border">
                          <td className={`${TD} font-sans`}>{day(row.date)}</td>
                          <td className="py-1 text-right">{pctText(row.rate30)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Fold>
                <p className="mt-2 text-xs text-muted">The average rate lenders quoted that week on a 30-year fixed home loan in the US. A survey result, not a forecast.</p>
              </>
            ) : (
              <NotRead what="Freddie Mac's survey" />
            )}
          </Card>

          <Card title="Gasoline, US national average" source="AAA" page={data.gas?.page}>
            {data.gas ? (
              <>
                <p>
                  <span className="font-mono">{dollars(data.gas.current, 3)}</span> <span className="text-xs text-muted">a gallon of regular{data.gas.asOf ? `, as of ${day(data.gas.asOf)}` : ""}</span>
                </p>
                <p className="mt-1 font-mono text-xs text-muted">
                  yesterday {dollars(data.gas.yesterday, 3)} · a week ago {dollars(data.gas.weekAgo, 3)} · a month ago {dollars(data.gas.monthAgo, 3)} · a year ago {dollars(data.gas.yearAgo, 3)}
                </p>
                <p className="mt-2 text-xs text-muted">AAA's daily average of pump prices across the country. A published price, not a forecast.</p>
              </>
            ) : (
              <NotRead what="AAA's page" />
            )}
          </Card>

          <Card title="Air travellers screened, daily" source="Transportation Security Administration">
            {data.tsa ? (
              <>
                <p>
                  <span className="font-mono">{whole(data.tsa[0].count)}</span> <span className="text-xs text-muted">on {day(data.tsa[0].date)}</span>
                </p>
                <Fold summary="The last seven days" hint="with the same weekday a year earlier" className="mt-2" inset>
                  <table className="w-full text-left">
                    <thead className="text-xs uppercase tracking-wider text-muted">
                      <tr>
                        <th className={TH}>Day</th>
                        <th className={`${TH} text-right`}>People screened</th>
                        <th className="py-1 text-right font-medium">A year earlier</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono text-xs">
                      {data.tsa.map((d) => (
                        <tr key={d.date} className="border-t border-border">
                          <td className={`${TD} font-sans`}>{day(d.date)}</td>
                          <td className={`${TD} text-right`}>{whole(d.count)}</td>
                          <td className="py-1 text-right text-muted">{whole(d.yearAgo)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Fold>
                <p className="mt-2 text-xs text-muted">How many people passed through US airport security each day. "A year earlier" is the same weekday 52 weeks before. A published count, not a forecast.</p>
              </>
            ) : (
              <NotRead what="The TSA's page" />
            )}
          </Card>

          <Card title="Energy prices" source="US Energy Information Administration">
            {data.eia ? (
              <ul className="divide-y divide-border">
                {data.eia.map((line) => (
                  <li key={line.id} className="py-1.5">
                    <p className="flex items-baseline justify-between gap-3">
                      <a href={line.page} target="_blank" rel="noreferrer" className="min-w-0 text-xs hover:text-primary hover:underline">{line.name}</a>
                      <span className="shrink-0 font-mono">{line.latest ? `${dollars(line.latest.value, line.latest.value >= 20 ? 2 : 3)} ${line.unit}` : "not read"}</span>
                    </p>
                    {line.latest && (
                      <p className="text-xs text-muted">
                        {day(line.latest.period)}{line.prior ? `; ${dollars(line.prior.value, line.prior.value >= 20 ? 2 : 3)} on ${day(line.prior.period)}` : ""}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Not read. These prices need a free key from the Energy Information Administration set on this host; without one nothing is asked for.</p>
            )}
            <p className="mt-2 text-xs text-muted">The agency's weekly pump-price survey and its daily spot prices (what a barrel of oil or a unit of natural gas sold for that day). Published prices, not forecasts.</p>
          </Card>
        </div>
      )}
    </section>
  );
}
