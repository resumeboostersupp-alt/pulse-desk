import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, day, num, pct, useFeed } from "@/components/feed-panel";
import { Fold } from "@/components/ui/fold";
import { loadHealthSignalsView } from "@/lib/health-signals.functions";
import { RespHospitalBlock } from "@/components/sources3-panels";

const level = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(0)}K` : x.toFixed(0));

/** Health/Science tab: FDA drug approvals and recalls, and CDC wastewater. Context only. */
export function HealthSignals() {
  const read = useServerFn(loadHealthSignalsView);
  const v = useFeed(read, 30 * 60_000);
  const f = <K extends "fda" | "wastewater">(k: K) => (v === undefined ? undefined : v === null ? null : v[k]);
  return (
    <Panel title="Health: drug approvals, recalls and wastewater" intro="New drug applications the FDA approved in the last 45 days, the newest drug recalls, and how much of the COVID-19 virus CDC's wastewater sites are finding week by week.">
      {/* tabs24: the approvals table arrived under "Reading…" (about 850 px; events/themes 0.43 wide after tabs23). */}
      <FeedBlock title="FDA drug approvals and recalls" feed={f("fda")} href="https://open.fda.gov/apis/drug/" hold="min-h-[50rem]" extra={<p className="mt-1 text-xs text-muted">From openFDA. FDA says: do not rely on openFDA to make decisions regarding medical care; assume all results are unvalidated.</p>}>
        {(d) => (
          <>
            <p className="text-sm">{num(d.approvals.length)} original applications approved in the last 45 days (data updated {day(d.updated)}).</p>
            {d.approvals.length > 0 && (
              <Table
                head={["Approved", "Brand", "Ingredient", "Sponsor", "Kind", "Priority review"]}
                min={760}
                rows={d.approvals.slice(0, 15).map((a) => [day(a.date), a.letter ? <a href={a.letter} target="_blank" rel="noreferrer" className="underline underline-offset-2">{a.brand}</a> : a.brand, a.ingredients, a.sponsor ?? "–", a.kind ?? "–", a.priority ? "yes" : "no"])}
              />
            )}
            <Fold summary="Newest drug recalls" hint={`${d.recalls.length} by report date`} className="mt-2" inset>
              <ul className="space-y-2 px-3 pb-2 text-xs">
                {d.recalls.map((r, i) => (
                  <li key={i}>
                    <span className="font-medium">{day(r.date)} · {r.classification ?? "–"} · {r.firm}</span>
                    <span className="text-muted"> ({r.status ?? "–"}{r.state ? `, ${r.state}` : ""})</span>: {r.product} <span className="text-muted">Reason: {r.reason}</span>
                  </li>
                ))}
              </ul>
            </Fold>
          </>
        )}
      </FeedBlock>
      <FeedBlock title="COVID-19 virus in wastewater (CDC)" feed={f("wastewater")} href="https://www.cdc.gov/nwss/">
        {(d) => (
          <>
            <Table
              head={["Week starting", "Samples", "Sites", "Share where found", "Median level"]}
              rows={d.weeks.map((w) => [day(w.weekStart), num(w.samples), num(w.sites), pct(w.detectedShare, 0, false), level(w.medianLevel)])}
            />
            <p className="mt-1 text-xs text-muted">
              From CDC's National Wastewater Surveillance System sample file. Level is virus copies per person per day, adjusted for flow and population; the median across samples is used so one large site does not dominate. Newest sample {day(d.newestSample)}; the newest week is still filling in as labs report.
            </p>
          </>
        )}
      </FeedBlock>
      <RespHospitalBlock />
    </Panel>
  );
}
