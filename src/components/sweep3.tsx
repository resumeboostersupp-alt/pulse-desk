import { useServerFn } from "@tanstack/react-start";
import { FeedBlock, Panel, Table, day, num, tone, usd, useFeed } from "@/components/feed-panel";
import { loadSweep3EconomyView } from "@/lib/sweep3.functions";
import { FDIC_FAILURES_PAGE, FDIC_PAGE, annualRoa, type IndustryQuarter } from "@/lib/outside/fdic";
import { fmtSigned } from "@/components/ui/format";

// Free-source sweep 3 (2026-12-07), Economy tab: the FDIC's bank figures. Untested, context only, in no score.

const ok = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
const pct = (a: number | null | undefined, b: number | null | undefined) => (ok(a) && ok(b) && b !== 0 ? (a / b - 1) * 100 : null);
const signed = (x: number | null, d = 1) => (ok(x) ? fmtSigned(x, d, "%") : "–");
const money = (x: number | null | undefined) => (ok(x) ? usd(x) : "–");

export function Sweep3EconomyCard() {
  const v = useFeed(useServerFn(loadSweep3EconomyView));
  const fdic = v === undefined ? undefined : v === null ? null : v.fdic;
  return (
    <Panel title="Banks: failures and the industry's quarter (untested)" intro="From the FDIC's BankFind Suite. Shown as context; not used in any score.">
      <FeedBlock title="The banking industry, quarter by quarter" feed={fdic} href={FDIC_PAGE}>
        {(d) => {
          const ind = d.industry;
          if (!ind) return <p className="text-sm text-muted">– The FDIC's answer held no industry totals this time.</p>;
          const row = (label: string, pick: (q: IndustryQuarter) => number | null) => [
            label,
            money(pick(ind.latest)),
            ind.prior ? <span key="p" className={tone(pct(pick(ind.latest), pick(ind.prior)) ?? 0)}>{signed(pct(pick(ind.latest), pick(ind.prior)))}</span> : "–",
            ind.yearAgo ? <span key="y" className={tone(pct(pick(ind.latest), pick(ind.yearAgo)) ?? 0)}>{signed(pct(pick(ind.latest), pick(ind.yearAgo)))}</span> : "–",
          ];
          const roa = annualRoa(ind.latest);
          return (
            <div className="space-y-1">
              <Table
                head={[`Quarter to ${day(ind.latest.date)}`, "Total", "On the quarter", "On the year"]}
                rows={[row("Deposits", (q) => q.deposits), row("Loans (net)", (q) => q.loans), row("Assets", (q) => q.assets), row("Net income, the quarter", (q) => q.netIncome)]}
              />
              <p className="text-xs text-muted">
                {num(ind.latest.banks)} insured banks filed{ind.yearAgo ? ` (${num(ind.yearAgo.banks)} a year earlier)` : ""}. Return on assets, annualised: {ok(roa) ? `${(roa * 100).toFixed(2)}%` : "–"}. Call Report totals; the latest quarter can be revised and arrives about two months after it ends.
              </p>
            </div>
          );
        }}
      </FeedBlock>

      <FeedBlock title="Latest bank failures" feed={fdic} href={FDIC_FAILURES_PAGE}>
        {(d) =>
          d.failures?.length ? (
            <Table head={["Bank", "Place", "Closed", "Assets", "Estimated cost to the fund"]} rows={d.failures.map((f) => [f.name, `${f.city}, ${f.state}`, day(f.date), money(f.assets), money(f.cost)])} />
          ) : (
            <p className="text-sm text-muted">– The FDIC's answer listed no recent bank failures.</p>
          )
        }
      </FeedBlock>
    </Panel>
  );
}
