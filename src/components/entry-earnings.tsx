import { entryEarningsResults, type EntryEarningsArm, type EntryEarningsResults } from "@/lib/entry-earnings-results";
import { Pill } from "@/components/ui/pill";
import { fmtPct } from "@/components/ui/format";

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : fmtPct(x, digits));
const share = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "n/a" : `${Math.round(x * 100)}%`);
const tval = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "n/a" : x.toFixed(2));

const WORDS: Record<EntryEarningsArm["verdict"], { text: string; tone: "accent" | "muted" }> = {
  PASS: { text: "Passed on history", tone: "accent" },
  "NO EDGE": { text: "No edge", tone: "muted" },
  VOID: { text: "No valid result", tone: "muted" },
};

/**
 * The history test of entering the day after a strong (or weak) earnings report.
 * A record, not a recommendation: it gives no advice and places no trades.
 */
export function EntryEarnings({ results = entryEarningsResults }: { results?: EntryEarningsResults }) {
  const r = results;
  const up = r.arms.find((a) => a.id === "UP") ?? null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">Buying after an earnings jump: what history shows</h3>
        {up && <Pill tone={WORDS[up.verdict].tone} dot>{up.verdict === "PASS" ? "Strong reports kept drifting up" : "Not a better entry here"}</Pill>}
      </div>
      <p className="mt-1 text-sm text-muted">
        When a large US stock moved 5% or more beyond the market on its earnings report, did it keep going the same way over the next 20 trading days, compared with the average stock?
      </p>

      {r.void ? (
        <p className="mt-3 text-sm text-muted">No result: {r.void}</p>
      ) : (
        <>
          <ul className="mt-3 space-y-1.5 text-sm">
            {r.arms.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline gap-2">
                <Pill tone={WORDS[a.verdict].tone}>{WORDS[a.verdict].text}</Pill>
                <span>{a.plain}</span>
              </li>
            ))}
          </ul>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-muted">
                  <th className="py-1 pr-3 font-medium">On the report</th>
                  <th className="py-1 pr-3 text-right font-medium">Cases</th>
                  <th className="py-1 pr-3 text-right font-medium">5 days</th>
                  <th className="py-1 pr-3 text-right font-medium">20 days</th>
                  <th className="py-1 pr-3 text-right font-medium">Median 20</th>
                  <th className="py-1 pr-3 text-right font-medium">Ahead at 20</th>
                  <th className="py-1 pr-3 text-right font-medium">60 days</th>
                  <th className="py-1 pr-3 text-right font-medium">After cost</th>
                  <th className="py-1 text-right font-medium">Strength, each half</th>
                </tr>
              </thead>
              <tbody>
                {r.arms.map((a) => (
                  <tr key={a.id} className="border-t border-border">
                    <td className="py-1.5 pr-3">{a.id === "UP" ? "Jumped 5%+" : "Fell 5%+"}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{a.n.toLocaleString("en-US")}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{pc(a.horizons.h5.avg)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{pc(a.horizons.h20.avg)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{pc(a.horizons.h20.median)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{share(a.horizons.h20.sharePositive)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{pc(a.horizons.h60.avg)}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">{pc(a.netOfCost20)}</td>
                    <td className="py-1.5 text-right font-mono">{tval(a.first.t)} / {tval(a.second.t)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-muted">
              Each figure is the stock's return minus the average stock's over the same days, starting at the close of the report day. Ahead at 20 is the share of cases that beat the average stock over 20 days. After cost takes 0.20% off the 20-day figure. Strength is the average divided by its error, by half ({r.from} to {r.cut}, then to {r.to}); a pass needed 2.3 in the right direction in both halves.
            </p>
          </div>

          <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-muted">
            <li>
              Earnings dates checked: {share(r.counts.dateCheckShare)} of {r.counts.checked.toLocaleString("en-US")} listed report days showed the volume jump a real report brings (70% was needed).
            </li>
            {r.arms.map((a) => (
              <li key={a.id}>
                {a.id === "UP" ? "Jumps" : "Falls"}: the same stocks 30 days earlier, with no report, averaged {pc(a.placeboShift.avg20)}; big moves of the same size on days with no report averaged {pc(a.placeboDraws.p50)} over the next 20 days.
              </li>
            ))}
            {r.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </>
      )}

      <p className="mt-3 text-xs text-muted">
        Test {r.registerId}, written down before the data was read. Run {r.generatedAt.slice(0, 10)}. {r.span}
      </p>
    </section>
  );
}
