import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { shownChange, wholeShares } from "@/lib/desk-figures";
import { loadMacroExtraFn, type Auction, type MacroExtra, type SectionMeta } from "@/lib/macro-extra.functions";
import { useAskedAgain } from "@/lib/use-asked-again";
import { BlsDatesLines } from "@/components/sources3-panels";
import { signedMinus } from "@/lib/signed-text";
import { ReadAt } from "@/components/ui/read-at";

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
/** A moment in the reader's own time zone: "Dec 5, 3:04 PM". */
const moment = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : DASH;
};
/** A moment in New York time: "Thursday, Dec 10 at 8:30 AM Eastern". */
const eastern = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return DASH;
  const d = new Date(t);
  return `${d.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "short", day: "numeric", year: "numeric" })} at ${d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} Eastern`;
};
/** A change in percentage points, signed: "+0.07 pts". */
const points = (now: number | null, then: number | null) => {
  if (!ok(now) || !ok(then)) return DASH;
  const d = now - then;
  return `${signedMinus(d, 2)} pts`;
};
const change = (now: number | null | undefined, then: number | null | undefined, digits = 2) => {
  if (!ok(now) || !ok(then)) return DASH;
  const d = now - then;
  return `${signedMinus(d, digits)}`;
};
/** Indirect · dealers · direct as whole percents that add to 100, with "other" for a group the Treasury left out. */
const bidderText = (a: Auction) => {
  const w = wholeShares([a.indirectShare, a.dealerShare, a.directShare]);
  if (!w) return DASH;
  const cell = (x: number | null) => (x == null ? DASH : `${x}%`);
  return `${w.shown.map(cell).join(" · ")}${w.other != null ? ` · other ${w.other}%` : ""}`;
};
/** Dollars in billions: "$39.0 bn". */
const billions = (v: number | null | undefined) => (ok(v) ? `$${(v / 1e9).toFixed(1)} bn` : DASH);
/** "Oct 7, 2026 to Oct 22, 2026", or one day when both are the same. */
const span = (from: string | null | undefined, to: string | null | undefined) => {
  if (!from && !to) return DASH;
  if (!from || !to || from.slice(0, 10) === to.slice(0, 10)) return day(from ?? to);
  return `${day(from)} to ${day(to)}`;
};
const monthOf = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? `${MONTHS[new Date(t).getUTCMonth()]} ${new Date(t).getUTCFullYear()}` : DASH;
};
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const FACT = "A published fact, not this site's forecast. It has not been tested here as a signal.";

/** What a failed read got back, in words: "no answer" for a timeout or a dropped connection, else its HTTP status. */
const failedWhat = (status: number | null | undefined) => (status ? `answered HTTP ${status}` : "did not answer");

/**
 * The line under a card's title: when the figures shown were read, and, for kept ones past their refresh time, why
 * (tabs30). A page view never asks a source; the collector reads each section every half hour when it is due.
 */
function ReadLine({ meta, at }: { meta?: SectionMeta | null; at?: string | null }) {
  if (meta?.state === "stored" || (meta?.state === "none" && meta.due)) {
    const why = meta.pausedUntil
      ? null // PauseLine says it
      : meta.failedAt
        ? `The source ${failedWhat(meta.failedStatus)} when last asked, ${moment(meta.failedAt)}.`
        : "Due for a new read; the collector asks again within half an hour.";
    return (
      <p className="text-xs text-down">
        {meta.readAt ? <>Kept figures, read {moment(meta.readAt)}{meta.everyMs ? ` (read every ${everyText(meta.everyMs)} when the source answers)` : ""}.</> : "Nothing has been read yet."}
        {why ? ` ${why}` : ""}
      </p>
    );
  }
  if (meta?.state === "none") return <p className="text-xs text-muted">Read: {DASH}</p>;
  const when = meta?.readAt ?? at ?? null;
  return <p className="text-xs text-muted">{when ? <ReadAt at={when} every={meta?.everyMs} /> : `Read ${DASH}`}</p>;
}

/** "30 min", "3 h". */
const everyText = (ms: number) => (ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 3_600_000)} h`);

function PauseLine({ meta, host }: { meta?: SectionMeta | null; host: string }) {
  if (!meta?.pausedUntil) return null;
  return (
    <p className="mt-1 text-xs text-down">
      {meta.pauseWhy === "limit" ? `${host} said this site's daily allowance of requests is used up` : `${host} refused a request`}, so it is not being asked again until {moment(meta.pausedUntil)}.
    </p>
  );
}

function Card({ title, source, page, meta, at, period, host, children }: { title: string; source: string; page?: string; meta?: SectionMeta | null; at?: string | null; period?: ReactNode; host?: string; children: ReactNode }) {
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
      <ReadLine meta={meta} at={at} />
      {period != null && <p className="text-xs text-muted">Covers: {period}</p>}
      {host && <PauseLine meta={meta} host={host} />}
      <div className="mt-2 text-sm">{children}</div>
      <p className="mt-2 text-xs text-muted">{FACT}</p>
    </div>
  );
}

/** Nothing was ever kept for this section, and the source did not answer. */
const NotRead = ({ what }: { what: string }) => <p className="text-sm text-muted">{what} has not been read yet: it did not answer, and no earlier figures are kept.</p>;
const TH = "py-1 pr-3 font-medium";
const TD = "py-1 pr-3";

const RATE_NAME = { yield: "high yield", discount: "high discount rate", margin: "high margin over the 13-week bill rate" } as const;
const FLAVOUR = { tips: "inflation-protected", frn: "floating-rate", cmb: "cash management" } as const;
const securityName = (a: Auction) => `${a.term} ${a.kind}${a.flavour ? ` (${FLAVOUR[a.flavour]})` : ""}${a.reopening ? ", reopened" : ""}`;

function AuctionTable({ rows }: { rows: Auction[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead className="text-xs uppercase tracking-wider text-muted">
          <tr>
            <th className={TH}>Security</th>
            <th className={TH}>Auction day</th>
            <th className={`${TH} text-right`}>Rate</th>
            <th className={`${TH} text-right`}>Bid-to-cover</th>
            <th className={`${TH} text-right`}>Offered</th>
            <th className={`${TH} text-right`}>Sold</th>
            <th className="py-1 text-right font-medium" title="Shares of the competitive amount sold, rounded so they add to 100%. When the Treasury leaves a group out, the rest is shown as other.">Indirect · dealers · direct</th>
          </tr>
        </thead>
        <tbody className="font-mono text-xs">
          {rows.map((a) => (
            <tr key={`${a.kind}-${a.term}-${a.auctionDate}-${a.flavour ?? ""}`} className="border-t border-border">
              <td className={`${TD} font-sans`}>
                {securityName(a)}
                {a.remaining ? <span className="text-muted"> ({a.remaining} left)</span> : null}
                {a.via ? <span className="text-muted"> · {a.via}</span> : null}
              </td>
              <td className={`${TD} font-sans`}>{day(a.auctionDate)}</td>
              <td className={`${TD} text-right`} title={a.rateKind ? RATE_NAME[a.rateKind] : undefined}>
                {pctText(a.rate, 3)}
                {a.rateKind === "discount" && ok(a.investmentRate) ? <span className="text-muted"> ({pctText(a.investmentRate, 3)} as a yield)</span> : null}
              </td>
              <td className={`${TD} text-right`}>{ok(a.bidToCover) ? `${a.bidToCover.toFixed(2)}×` : DASH}</td>
              <td className={`${TD} text-right`}>{billions(a.offered)}</td>
              <td className={`${TD} text-right`}>{billions(a.accepted)}</td>
              <td className="py-1 text-right">
                {bidderText(a)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MacroExtraSection() {
  const fetchExtra = useServerFn(loadMacroExtraFn);
  const [first, setData] = useState<MacroExtra | null | undefined>(undefined);
  const data = useAskedAgain(first, fetchExtra);
  useEffect(() => {
    let alive = true;
    fetchExtra()
      .then((d) => alive && setData(d))
      .catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, [fetchExtra]);

  const meta = data?.meta;
  const blsMonths = (data?.bls ?? []).map((line) => line.summary?.asOf).filter((x): x is string => typeof x === "string").sort();
  const auctionsShown = data?.auctions ? data.auctions.bills.length + data.auctions.notes.length + data.auctions.bonds.length : 0;

  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-medium">Published figures from outside sources</h2>
        <p className="mt-1 max-w-3xl text-xs text-muted">
          The latest numbers from the bodies that publish them: prices, rates, jobs, government borrowing and travel. Each one is a fact from its named source, or another market's price. None is this site's forecast, none moves anything else on this page, and none has been tested here as a signal. When a source does not answer, the figures from its last good answer are shown with the time they were read.
          {data ? ` Gathered ${moment(data.at)}.` : ""}
        </p>
      </div>
      {data === undefined && <p className="px-4 py-6 text-sm text-muted">Reading the outside sources…</p>}
      {data === null && <p className="px-4 py-6 text-sm text-down">The outside figures did not load.</p>}
      {data && (
        <div className="grid grid-cols-1 gap-3 px-4 py-3 lg:grid-cols-2">
          <Card title="Next Federal Reserve decision" source="Federal Reserve, published meeting calendar" page="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" at={data.at} period={data.fomc ? `the meeting of ${span(data.fomc.start, data.fomc.decision)}` : DASH}>
            {data.fomc ? (
              <>
                <p className="font-mono">{day(data.fomc.decision)}</p>
                <p className="text-xs text-muted">
                  The meeting starts {day(data.fomc.start)}; the statement is due {eastern(data.fomc.statementAt)}.
                  {data.fomc.projections ? " The Fed's own economic projections come out with this one." : ""}
                  {data.fomc.note ? ` ${data.fomc.note}.` : ""} The Fed calls each date tentative until the meeting before it. A date, not a forecast of what is decided.
                </p>
              </>
            ) : (
              <p className="text-sm text-muted">No scheduled meeting is listed ahead in the site's copy of the calendar.</p>
            )}
          </Card>

          <Card title="Next scheduled releases" source="Bureau of Economic Analysis release schedule; Labor Department's weekly claims timetable" page={data.releases?.[0]?.url} meta={meta?.releases?.state === "none" ? null : meta?.releases} at={data.at} period="releases still to come">
            <ul className="divide-y divide-border">
              {data.claimsRelease && (
                <li className="py-1.5">
                  <p className="text-xs text-muted">Weekly claims for unemployment pay, for the week ended {day(data.claimsRelease.weekEnded)}</p>
                  <p className="font-mono text-sm">{eastern(data.claimsRelease.at)}</p>
                  <p className="text-xs text-muted">By the Labor Department's usual rule: the Thursday after the week ends, a day earlier when that Thursday is a federal holiday.</p>
                </li>
              )}
              {(data.releases ?? []).map((line) => (
                <li key={line.id} className="py-1.5">
                  <p className="text-xs text-muted">{line.name}, for {line.period}</p>
                  <p className="font-mono text-sm">{line.when || DASH}</p>
                </li>
              ))}
              {!data.releases && <li className="py-1.5 text-xs text-muted">FRED's copy of the Bureau of Economic Analysis's schedule has not been read, so its next release times are not shown.</li>}
              <BlsDatesLines fallback={data.blsScheduleNote} />
            </ul>
            <p className="mt-2 text-xs text-muted">BEA's dates come from FRED, the St. Louis Fed's data service, which gives the day without the time or the period: 8:30 a.m. Eastern is BEA's standing time, and the period is matched by the usual gap between its end and the release. Schedules can move, for example during a government shutdown. When, not what.</p>
          </Card>

          <Card title="US Treasury yields" source="US Treasury, daily par yield curve rates" meta={meta?.yields} period={data.yields ? `${day(data.yields.date)}, against ${data.yields.weekAgoDate ? day(data.yields.weekAgoDate) : "a week before"}` : DASH}>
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
                <p className="mt-2 text-xs text-muted">A yield is the yearly interest the US government pays to borrow for that long. "pts" are percentage points. These are the bond market's closing prices as the Treasury publishes them.</p>
              </>
            ) : (
              <NotRead what="The Treasury's table" />
            )}
          </Card>

          <Card title="US Treasury auctions" source="US Treasury, Fiscal Data: Treasury Securities Auctions Data" page={data.auctions?.page ?? "https://fiscaldata.treasury.gov/datasets/treasury-securities-auctions-data/"} meta={meta?.auctions} host="api.fiscaldata.treasury.gov" period={data.auctions && auctionsShown ? `auctions held ${span(data.auctions.oldest, data.auctions.newest)}` : DASH}>
            {data.auctions ? (
              <>
                {auctionsShown > 0 ? (
                  <>
                    {data.auctions.notes.length > 0 && (
                      <>
                        <p className="text-xs font-medium">Notes (2 to 10 years)</p>
                        <AuctionTable rows={data.auctions.notes} />
                      </>
                    )}
                    {data.auctions.bonds.length > 0 && (
                      <>
                        <p className="mt-2 text-xs font-medium">Bonds (20 and 30 years)</p>
                        <AuctionTable rows={data.auctions.bonds} />
                      </>
                    )}
                    {data.auctions.bills.length > 0 && (
                      <Fold summary="Bills (a year or less)" hint={`${data.auctions.bills.length} newest`} className="mt-2" inset>
                        <AuctionTable rows={data.auctions.bills} />
                      </Fold>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-muted">No results are in the data yet.</p>
                )}
                {[...data.auctions.bills, ...data.auctions.notes, ...data.auctions.bonds].some((a) => a.via) && (
                  <p className="mt-2 text-xs text-muted">Rows marked TreasuryDirect take their result from the Treasury's own auction site, because the dataset does not hold it yet. The amount sold and the dealer and direct shares are not kept from there, so they are empty.</p>
                )}
                <p className="mt-2 text-xs font-medium">Announced, still to come</p>
                {data.auctions.upcoming.length ? (
                  <ul className="text-xs">
                    {data.auctions.upcoming.map((a) => (
                      <li key={`${a.kind}-${a.term}-${a.auctionDate}-${a.flavour ?? ""}`} className="flex justify-between gap-3 border-t border-border py-1">
                        <span>{securityName(a)}</span>
                        <span className="font-mono">{day(a.auctionDate)}{a.closes ? `, bids close ${a.closes} New York time` : ""} · {billions(a.offered)} offered</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted">None announced in the data read.</p>
                )}
                {data.auctions.awaiting.length > 0 && (
                  <Fold summary="Held, result not in the data yet" hint={`${data.auctions.awaiting.length}`} className="mt-2" inset>
                    <ul className="text-xs">
                      {data.auctions.awaiting.map((a) => (
                        <li key={`${a.kind}-${a.term}-${a.auctionDate}-${a.flavour ?? ""}`} className="flex justify-between gap-3 border-t border-border py-1">
                          <span>{securityName(a)}</span>
                          <span className="font-mono">{day(a.auctionDate)} · {billions(a.offered)} offered</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-xs text-muted">The Treasury's dataset can run weeks behind its auction calendar; these sales were announced and their day has passed. TreasuryDirect's results are kept for the last two weeks only, so an older one waits for the dataset.</p>
                  </Fold>
                )}
                <Fold summary="How this is worked out" hint="the rate, bid-to-cover and who the bidders are" className="mt-2" inset>
                <p className="text-xs text-muted">
                  The rate is the highest one the Treasury accepted: a yield for notes and bonds, a discount rate for bills (with the same rate as a yearly yield beside it), and for floating-rate notes the margin paid over the 13-week bill rate. Bid-to-cover is the dollars bid for each dollar sold: 2.5× means buyers asked for two and a half times what was on offer, so a higher number means more demand. Indirect bidders are mostly foreign central banks and funds bidding through a dealer; primary dealers are the banks that must bid at every auction; direct bidders bid for themselves. Their shares are of the amount sold to competitive bidders.
                </p>
                </Fold>
              </>
            ) : (
              <NotRead what="The Treasury's auction data" />
            )}
          </Card>

          <Card title="Inflation estimate for months not yet published" source="Federal Reserve Bank of Cleveland, Inflation Nowcasting" meta={meta?.nowcast} period={data.nowcast?.rows.length ? [...new Set(data.nowcast.rows.map((r) => `${MONTHS[r.month] ?? DASH} ${r.year}`))].join(", ") : DASH}>
            {data.nowcast ? (
              <>
                <div className="overflow-x-auto">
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
                </div>
                <p className="mt-2 text-xs text-muted">
                  A nowcast is the Cleveland Fed's running estimate of an inflation figure before the official one comes out, updated daily from fuel and other prices{/^\d{4}-\d{2}-\d{2}/.test(data.nowcast.asOf) ? ` (latest update ${day(data.nowcast.asOf)})` : ""}. CPI and PCE are two official measures of consumer prices; "core" leaves out food and energy. This is the Cleveland Fed's estimate, not this site's.
                </p>
              </>
            ) : (
              <NotRead what="The Cleveland Fed's nowcast" />
            )}
          </Card>

          <Card title="Prices and jobs: the last published figures" source="US Bureau of Labor Statistics" page="https://www.bls.gov/" meta={meta?.bls} host="The Bureau of Labor Statistics" period={blsMonths.length ? (blsMonths[0] === blsMonths.at(-1) ? monthOf(blsMonths[0]) : `${monthOf(blsMonths[0])} to ${monthOf(blsMonths.at(-1))}`) : DASH}>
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
                      <p className="text-xs text-muted">{line.topic === "cpi" ? "CPI" : line.topic === "coreCpi" ? "Core CPI" : line.topic === "unemployment" ? "Unemployment rate" : "Payrolls"}: {DASH}</p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <NotRead what="The Bureau of Labor Statistics" />
            )}
            <p className="mt-2 text-xs text-muted">
              All four series are asked for in one request{data.keys.bls.set ? " with the site's registered key." : `, which the Bureau counts as one of the 25 it allows a day without a key. A free key set on the host as ${data.keys.bls.env} raises that to 500.`} Next release: {DASH}. {data.blsScheduleNote}
            </p>
          </Card>

          <Card title="New claims for unemployment pay, weekly" source={data.claims?.weeks.some((w) => w.via) ? "US Department of Labor; newest weeks from FRED (St. Louis Fed)" : "US Department of Labor"} page={data.claims?.page ?? "https://oui.doleta.gov/unemploy/claims.asp"} meta={meta?.claims} host="The Labor Department's claims database" period={data.claims?.weeks.length ? `weeks ended ${span(data.claims.weeks.at(-1)!.weekEnded, data.claims.weeks[0].weekEnded)}` : DASH}>
            {data.claims && data.claims.weeks.length ? (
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
                          <td className={`${TD} font-sans`}>{day(w.weekEnded)}{w.via ? <span className="text-muted"> · {w.via}</span> : null}</td>
                          <td className={`${TD} text-right`}>{whole(w.sa)}</td>
                          <td className="py-1 text-right text-muted">{whole(w.sa4)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Fold>
                <p className="mt-2 text-xs text-muted">People filing for unemployment pay for the first time, adjusted for the usual seasonal swings. This database holds the figures as later revised and can run weeks behind the Labor Department's Thursday news release.{data.claims.weeks.some((w) => w.via) ? " Weeks marked FRED are newer than the database and come from the St. Louis Fed's copy of the same series; their four-week average is worked out here from the four weeks listed." : ""}</p>
              </>
            ) : (
              <NotRead what="The Department of Labor's claims database" />
            )}
            <p className="mt-1 text-xs text-muted">
              Next release: {data.claimsRelease ? `${eastern(data.claimsRelease.at)}, for the week ended ${day(data.claimsRelease.weekEnded)}` : DASH}.
            </p>
          </Card>

          <Card title="Central banks' interest rates" source="European Central Bank and Bank of England, each bank's own published data; Canada from the Bank for International Settlements" meta={meta?.banks} period={data.banks ? `rates in force as of ${data.banks.map((b) => day(b.asOf)).filter((d) => d !== DASH).join(", ") || DASH}` : DASH}>
            {data.banks ? (
              <ul className="divide-y divide-border">
                {data.banks.map((b) => (
                  <li key={b.bank} className="py-1.5">
                    <p className="flex items-baseline justify-between gap-3">
                      <span>{b.name}</span>
                      <span className="font-mono">{pctText(b.rate)}</span>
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
            <p className="mt-2 text-xs text-muted">The rate each bank sets for lending to and from commercial banks (for the European Central Bank, its deposit rate). The rate in force now, not where it is heading. Canada's comes from a table updated about weekly, so a decision after its date is not in it yet.</p>
          </Card>

          <Card title="What the market prices for the Bank of England" source="Bank of England, overnight index swap forward curve" meta={meta?.boe} period={data.boe ? `${day(data.boe.decision)} to ${day(data.boe.until)}, priced ${day(data.boe.curveDate)}` : DASH}>
            {data.boe ? (
              <>
                <p>
                  <span className="font-mono">{pctText(data.boe.rate)}</span> <span className="text-xs text-muted">priced on average from the {day(data.boe.decision)} decision until {day(data.boe.until)}</span>
                </p>
                <p className="mt-2 text-xs text-muted">
                  Read from swap prices on {day(data.boe.curveDate)}. An overnight index swap is a contract that pays the average overnight rate, so its price shows where traders expect the Bank's rate to sit. Compare it with the Bank of England rate in the card above: lower means traders lean towards a cut, higher towards a rise. This is another market's price, not this site's forecast, and swap prices carry a small extra for risk.
                </p>
              </>
            ) : (
              <NotRead what="The Bank of England's curve" />
            )}
          </Card>

          <Card title="30-year mortgage rate, weekly" source="Freddie Mac, Primary Mortgage Market Survey" meta={meta?.mortgage} period={data.mortgage?.length ? `surveys of ${span(data.mortgage.at(-1)!.date, data.mortgage[0].date)}` : DASH}>
            {data.mortgage && data.mortgage.length ? (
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
                <p className="mt-2 text-xs text-muted">The average rate lenders quoted that week on a 30-year fixed home loan in the US. A survey result.</p>
              </>
            ) : (
              <NotRead what="Freddie Mac's survey" />
            )}
          </Card>

          <Card title="Gasoline, US national average" source="AAA" page={data.gas?.page} meta={data.gas ? meta?.gas : null} period={data.gas?.asOf ? day(data.gas.asOf) : DASH}>
            {data.gas ? (
              <>
                <p>
                  <span className="font-mono">{dollars(data.gas.current, 3)}</span> <span className="text-xs text-muted">a gallon of regular{data.gas.asOf ? `, as of ${day(data.gas.asOf)}` : ""}</span>
                </p>
                <p className="mt-1 font-mono text-xs text-muted">
                  yesterday {dollars(data.gas.yesterday, 3)} · a week ago {dollars(data.gas.weekAgo, 3)} · a month ago {dollars(data.gas.monthAgo, 3)} · a year ago {dollars(data.gas.yearAgo, 3)}
                </p>
                <p className="mt-2 text-xs text-muted">AAA's daily average of pump prices across the country.</p>
              </>
            ) : (
              <p className="text-sm text-muted">AAA refuses automated reads of its page, so its daily average is not shown. EIA's weekly average for regular gasoline is in the energy prices card.</p>
            )}
          </Card>

          <Card title="Air travellers screened, daily" source="Transportation Security Administration" meta={meta?.tsa} period={data.tsa?.length ? span(data.tsa.at(-1)!.date, data.tsa[0].date) : DASH}>
            {data.tsa && data.tsa.length ? (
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
                <p className="mt-2 text-xs text-muted">How many people passed through US airport security each day. "A year earlier" is the same weekday 52 weeks before.</p>
              </>
            ) : (
              <NotRead what="The TSA's page" />
            )}
          </Card>

          <Card title="Oil and fuel in storage, weekly" source={data.stocks?.via ? "US Energy Information Administration, Weekly Petroleum Status Report, read through FRED while EIA does not answer this site" : "US Energy Information Administration, Weekly Petroleum Status Report"} page={data.stocks?.page ?? "https://www.eia.gov/petroleum/supply/weekly/"} meta={meta?.stocks} host="The Energy Information Administration" period={(() => {
            const latest = data.stocks?.lines.map((l) => l.latest?.period).filter((p): p is string => typeof p === "string").sort().at(-1);
            return latest ? `the week ended ${day(latest)}` : DASH;
          })()}>
            {data.stocks ? (
              <table className="w-full text-left">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className={TH}>US stocks</th>
                    <th className={`${TH} text-right`}>Million barrels</th>
                    <th className="py-1 text-right font-medium">Change on the week</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-xs">
                  {data.stocks.lines.map((line) => (
                    <tr key={line.id} className="border-t border-border">
                      <td className={`${TD} font-sans`}>{line.name}</td>
                      <td className={`${TD} text-right`}>{line.latest ? (line.latest.value / 1000).toFixed(1) : DASH}</td>
                      <td className="py-1 text-right" title={line.latest && line.prior ? `Unrounded: ${change(line.latest.value, line.prior.value, 0)} thousand barrels` : undefined}>{line.latest && line.prior ? (shownChange(line.latest.value / 1000, line.prior.value / 1000, 1) ?? DASH) : DASH}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : data.keys.eia.set ? (
              <NotRead what="The Energy Information Administration's weekly report" />
            ) : (
              <p className="text-sm text-muted">
                Not shown: these need a free key from the Energy Information Administration (eia.gov/opendata). The owner sets it on the host as the environment variable <code className="font-mono">{data.keys.eia.env}</code>; without it nothing is asked for.
              </p>
            )}
            <p className="mt-2 text-xs text-muted">How much crude oil, gasoline and distillate fuel was held in US storage at the end of each week. A rise means more was put into storage than taken out that week.</p>
          </Card>

          <Card title="Energy prices" source={data.eia?.some((l) => l.via) ? "US Energy Information Administration, read through FRED while EIA does not answer this site" : "US Energy Information Administration"} page={data.eia?.some((l) => l.via) ? "https://fred.stlouisfed.org/series/DCOILWTICO" : "https://www.eia.gov/petroleum/"} meta={meta?.eia} period={(() => {
            const ps = (data.eia ?? []).map((l) => l.latest?.period).filter((p): p is string => typeof p === "string").sort();
            return ps.length ? span(ps[0], ps.at(-1)) : DASH;
          })()}>
            {data.eia ? (
              <ul className="divide-y divide-border">
                {data.eia.map((line) => (
                  <li key={line.id} className="py-1.5">
                    <p className="flex items-baseline justify-between gap-3">
                      <a href={line.page} target="_blank" rel="noreferrer" className="min-w-0 text-xs hover:text-primary hover:underline">{line.name}</a>
                      <span className="shrink-0 font-mono">{line.latest ? `${dollars(line.latest.value, line.latest.value >= 20 ? 2 : 3)} ${line.unit}` : DASH}</span>
                    </p>
                    {line.latest && (
                      <p className="text-xs text-muted">
                        {day(line.latest.period)}{line.prior ? `; ${dollars(line.prior.value, line.prior.value >= 20 ? 2 : 3)} on ${day(line.prior.period)}` : ""}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            ) : data.keys.eia.set ? (
              <NotRead what="The Energy Information Administration" />
            ) : (
              <p className="text-sm text-muted">
                Not shown: these prices need a free key from the Energy Information Administration, set on the host as the environment variable <code className="font-mono">{data.keys.eia.env}</code>. Without one nothing is asked for.
              </p>
            )}
            <p className="mt-2 text-xs text-muted">The agency's weekly pump-price survey and its daily spot prices (what a barrel of oil or a unit of natural gas sold for that day).</p>
          </Card>
        </div>
      )}
    </section>
  );
}
