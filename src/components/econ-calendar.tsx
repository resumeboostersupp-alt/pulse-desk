import { useMemo, useState } from "react";
import { fmtSigned } from "@/components/ui/format";
import { useServerFn } from "@tanstack/react-start";
import { loadEconCalendar } from "@/lib/econ-calendar.functions";
import { loadMacroExtraFn, type BlsLine } from "@/lib/macro-extra.functions";
import { useAskedAgain } from "@/lib/use-asked-again";
import type { EconEvent } from "@/lib/odds.functions";
import { buildEconCalendar, decisionLabel, moveSplit, thisWeekRows, type CalendarMarket } from "@/lib/econ-calendar";
import { UNTESTED, dash, useFeed, when } from "@/components/feed-panel";
import { ReadAt } from "@/components/ui/read-at";
import { Fold } from "@/components/ui/fold";
import { VerdictLines } from "@/components/verdict-line";
import { shownGapPts } from "@/lib/desk-figures";
import { MptBlock } from "@/components/sources3-panels";

/** A signed whole count with separators and a true minus: +12,000 / −3,500 / 0. */
const signedCount = (n: number) => (n === 0 ? "0" : `${n > 0 ? "+" : "−"}${Math.abs(n).toLocaleString("en-US")}`);
const pctTxt = (p: number) => `${Math.round(p * 100)}%`;
const fmtNum = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 });

/** The crowd's pick on a card, in words: the ladder's middle, or the favourite and its price. */
function pickOf(e: EconEvent): string | null {
  const c = e.crowdPick;
  if (!c) return null;
  return c.kind === "middle" ? `even money at ${fmtNum(c.value)}` : `${c.label} ${pctTxt(c.chance)}`;
}

const NAMES: Record<BlsLine["topic"], string> = { cpi: "CPI, % from a year earlier", coreCpi: "Core CPI, % from a year earlier", unemployment: "Unemployment rate, %", payrolls: "Nonfarm payrolls, monthly change (thousands)" };

/** Economy tab: the next 14 days of releases with the market on each, the last six prints, and the Fed path from futures against Kalshi. */
export function EconCalendar({ events }: { events: EconEvent[] | null }) {
  const read = useServerFn(loadEconCalendar);
  const readMacro = useServerFn(loadMacroExtraFn);
  const data = useFeed(read, 30 * 60_000);
  const macro = useAskedAgain(useFeed(readMacro, 30 * 60_000), readMacro);
  const markets: CalendarMarket[] = useMemo(() => (events ?? []).map((e) => ({ id: e.id, series: e.series, title: e.title, when: e.when, volume: e.volume, readAt: e.readAt, pick: pickOf(e) })), [events]);
  // backlog (from audit-bets-sports-weather:102): "This week" keeps only the releases before the New York week ends.
  const [span, setSpan] = useState<"week" | "all">("all");
  const allRows = useMemo(() => {
    if (!data) return null;
    return buildEconCalendar({ now: Date.now(), fomc: data.fomc, bea: data.schedules.data?.bea ?? null, census: data.schedules.data?.census ?? [], claims: data.claims, markets });
  }, [data, markets]);
  const rows = useMemo(() => (allRows && span === "week" ? thisWeekRows(allRows, Date.now()) : allRows), [allRows, span]);
  const fed = data?.fed.data ?? null;
  const fedCard = (events ?? []).find((e) => e.series === "KXFEDDECISION") ?? null;
  const next = fed?.rows[0] ?? null;
  const split = next ? moveSplit(next.moveBp) : [];
  const kalshiBy = new Map<string, number>();
  for (const r of fedCard?.rows ?? []) {
    const l = decisionLabel(r.label);
    if (l) kalshiBy.set(l, r.crowd);
  }
  const fedCardMonth = fedCard?.when ? fedCard.when.slice(0, 7) : null;
  const sameMeeting = next && fedCardMonth ? next.decision.slice(0, 7) === fedCardMonth : false;
  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">Release calendar: {span === "week" ? "this week" : "the next 14 days"}</h2>
          <span className="flex items-center gap-2">
            <span className="inline-flex overflow-hidden rounded border border-border text-xs" role="group" aria-label="Which releases">
              {([["week", "This week"], ["all", "Next 14 days"]] as const).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={span === k} onClick={() => setSpan(k)} className={`min-h-8 px-2 ${span === k ? "bg-primary/10 text-primary" : "text-muted"}`}>
                  {label}
                </button>
              ))}
            </span>
            {data ? <ReadAt at={data.schedules.readAt} every="12 h" /> : null}
          </span>
        </div>
        <p className="text-xs text-muted">
          Dates from each agency's own schedule (Federal Reserve, Census Bureau), from FRED's copy of BEA's dates, or the Labor Department's weekly rule. The Bureau of Labor Statistics' schedule page refuses this site's reader, so a CPI or jobs release shows only when a listed Kalshi market closes on it, at the market's close time. Markets are the Economy cards below (Kalshi; Polymarket's economic questions are not read on this tab).
        </p>
      </div>
      <div className="px-4 py-3">
        {data === undefined && <p className="min-h-[36rem] text-sm text-muted">Reading the agency schedules…</p>}
        {data === null && <p className="text-sm text-muted">– The schedules could not be read just now.</p>}
        {data?.schedules.note ? <p className="mb-2 text-xs text-muted">{data.schedules.note}</p> : null}
        {rows && rows.length === 0 && span === "week" && allRows && allRows.length > 0 && <p className="text-sm text-muted">No scheduled release falls in the rest of this week; {allRows.length} {allRows.length === 1 ? "falls" : "fall"} in the next 14 days.</p>}
        {rows && rows.length === 0 && (span === "all" || !allRows?.length) && <p className="text-sm text-muted">– No scheduled release falls in the next 14 days in the schedules read{data?.schedules.data ? "" : " (the agency schedules were not read, so only the Fed table and the weekly claims rule were checked)"}.</p>}
        {rows && rows.length > 0 && (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id} className="py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="min-w-0 text-sm">
                    {r.name}
                    {r.period ? <span className="text-muted"> · {r.period}</span> : null}
                  </span>
                  <span className="font-mono text-xs text-muted" suppressHydrationWarning>{when(r.at)}{r.basis === "market" ? " (market close)" : ""}</span>
                </div>
                <p className="text-xs text-muted">
                  {r.agency} · <a href={r.url} target="_blank" rel="noreferrer" className="hover:text-primary hover:underline">{r.basis === "market" ? "time source" : r.source}</a>
                  {r.basis === "market" ? <span> — {r.source}</span> : null}
                </p>
                {r.markets.length > 0 ? (
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {r.markets.map((m) => (
                      <li key={m.id} className="flex flex-wrap justify-between gap-x-3">
                        <span className="min-w-0">Kalshi: {m.title}</span>
                        <span className="font-mono text-muted" suppressHydrationWarning>
                          {m.pick ?? dash}
                          {Number.isFinite(m.volume) && m.volume > 0 ? ` · ${Math.round(m.volume).toLocaleString("en-US")} traded` : ""} · read {when(m.readAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-0.5 text-xs text-muted">– No listed market on this release.</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-border px-4 py-3">
        <h3 className="text-sm font-medium">The last six prints</h3>
        <p className="text-xs text-muted">
          Published figures from the Bureau of Labor Statistics' data API (api.bls.gov; its schedule pages are not read). "Change" is the gap to the print before. No consensus forecast is read, so this is not a surprise against forecasts.{" "}
          {macro?.meta?.bls?.readAt ? <ReadAt at={macro.meta.bls.readAt} every="6 h" /> : null}
        </p>
        {macro === undefined && <p className="mt-2 text-sm text-muted">Reading…</p>}
        {macro === null && <p className="mt-2 text-sm text-muted">– Could not be read just now.</p>}
        {macro && !macro.bls?.some((l) => l.prints?.length) && <p className="mt-2 text-sm text-muted">– No prints kept yet: the copy kept before this update has only the latest figure; the next refresh (every 6 hours) adds the six months.</p>}
        <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
          {(macro?.bls ?? []).filter((l) => l.prints?.length).map((l) => (
            <div key={l.topic} className="overflow-x-auto">
              <p className="text-xs font-medium">{NAMES[l.topic]}</p>
              <table className="mt-1 w-full text-left text-xs">
                <thead className="text-muted">
                  <tr><th className="py-0.5 pr-2 font-normal">Month</th><th className="py-0.5 pr-2 text-right font-normal">Print</th><th className="py-0.5 text-right font-normal">Change</th></tr>
                </thead>
                <tbody className="font-mono">
                  {(l.prints ?? []).map((p) => (
                    <tr key={p.month} className="border-t border-border">
                      <td className="py-0.5 pr-2">{p.month}{p.preliminary ? " (prelim.)" : ""}</td>
                      <td className="py-0.5 pr-2 text-right">{l.topic === "payrolls" ? signedCount(p.value) : p.value.toFixed(1)}</td>
                      <td className="py-0.5 text-right text-muted">{p.change == null ? dash : l.topic === "payrolls" ? signedCount(p.change) : fmtSigned(p.change, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-border px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-medium">The Fed path in fed funds futures, against Kalshi</h3>
          {data?.fed.readAt ? <ReadAt at={data.fed.readAt} every="2 h" /> : null}
        </div>
        <p className="text-xs text-muted">{UNTESTED} Futures prices carry a small risk premium; the split into quarter-point steps cannot price a surprise move the other way.</p>
        {data?.fed.note ? <p className="mt-1 text-xs text-muted">{data.fed.note}</p> : null}
        {data && !fed && <p className="mt-2 text-sm text-muted">– The futures were not read{data.fed.note ? "" : " yet"}, so no path is shown.</p>}
        {fed && (
          <>
            <p className="mt-1 text-xs text-muted">
              Effective fed funds rate {fed.effr.toFixed(2)}% on {fed.effrDate} (New York Fed){fed.upper != null ? `, target range top ${fed.upper.toFixed(2)}%` : ""}. Contract prices {fed.quotedAt ? `as of ${when(fed.quotedAt)}` : "time not given"} (CME via Yahoo Finance).
            </p>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-xs">
                <thead className="text-muted">
                  <tr>
                    <th className="py-1 pr-2 font-normal">Decision</th>
                    <th className="py-1 pr-2 text-right font-normal">Rate before</th>
                    <th className="py-1 pr-2 text-right font-normal">Rate after</th>
                    <th className="py-1 pr-2 text-right font-normal">Move priced</th>
                    <th className="py-1 pr-2 text-right font-normal">From today</th>
                    <th className="py-1 text-right font-normal">Contract</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {fed.rows.map((r) => (
                    <tr key={r.decision} className="border-t border-border">
                      <td className="py-1 pr-2 font-sans">{r.decision}</td>
                      <td className="py-1 pr-2 text-right">{r.pre.toFixed(3)}%</td>
                      <td className="py-1 pr-2 text-right">{r.post.toFixed(3)}%</td>
                      <td className="py-1 pr-2 text-right">{fmtSigned(r.moveBp, 0, " bp")}</td>
                      <td className="py-1 pr-2 text-right">{fmtSigned(r.fromTodayBp, 0, " bp")}</td>
                      <td className="py-1 text-right text-muted">{r.contract}{r.method === "next-month" ? "*" : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {fed.rows.some((r) => r.method === "next-month") && <p className="mt-1 text-xs text-muted">* Fewer than 7 days follow the decision, so the next month's contract is read as the rate after it (it assumes no move in that month).</p>}
            {next && (
              <div className="mt-3">
                <p className="text-xs font-medium">Next decision ({next.decision}): futures split against the Kalshi decision market</p>
                {!fedCard && <p className="text-xs text-muted">– The Kalshi Fed decision card is not loaded, so there is nothing to set beside the futures.</p>}
                {fedCard && !sameMeeting && <p className="text-xs text-muted">– The Kalshi Fed card is for another meeting ({fedCard.title}), so the two are not set side by side.</p>}
                {split.length === 0 && <p className="text-xs text-muted">– The move priced is beyond 50 basis points, too large to split into quarter-point steps.</p>}
                {sameMeeting && split.length > 0 && (
                  <table className="mt-1 w-full max-w-md text-left text-xs">
                    <thead className="text-muted"><tr><th className="py-0.5 pr-2 font-normal">Outcome</th><th className="py-0.5 pr-2 text-right font-normal">Futures</th><th className="py-0.5 pr-2 text-right font-normal">Kalshi</th><th className="py-0.5 text-right font-normal">Gap</th></tr></thead>
                    <tbody className="font-mono">
                      {split.map((s) => {
                        const k = kalshiBy.get(s.label);
                        return (
                          <tr key={s.label} className="border-t border-border">
                            <td className="py-0.5 pr-2 font-sans">{s.label}</td>
                            <td className="py-0.5 pr-2 text-right">{pctTxt(s.p)}</td>
                            <td className="py-0.5 pr-2 text-right">{k == null ? dash : pctTxt(k)}</td>
                            <td className="py-0.5 text-right text-muted">{k == null ? dash : `${shownGapPts(s.p, k)} pts`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {sameMeeting && fedCard ? <p className="mt-1 text-xs text-muted" suppressHydrationWarning>Kalshi prices read {when(fedCard.readAt)}. A gap is two markets disagreeing, not an opening: neither has been shown to beat the other here.</p> : null}
              </div>
            )}
          </>
        )}
      </div>
      <div className="border-t border-border px-4 py-3"><MptBlock /></div>
      <div className="border-t border-border px-4 py-3">
        <Fold summary="Tested status of the picks on this tab" hint="as the register says" inset>
          <VerdictLines
            ids={["2026-12-02-outside-forward", "2026-12-02-our-pick-rule"]}
            intro="'Our pick' on an Economy card is an outside source's call (futures, a nowcast) where one speaks. Whether outside sources beat the exchange is being settled forward; nothing reliably predicts these releases."
          />
        </Fold>
      </div>
    </section>
  );
}
