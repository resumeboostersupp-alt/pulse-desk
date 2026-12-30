// kpm151: "How good are these BUYs so far" on the Kalshi and Polymarket tabs. The rows and their words come from the
// server (kpm151/so-far.ts); while a kind's test is open nothing here hints at how it is going.
import { TestLink } from "@/components/ui/site-link";
import { WideTable } from "@/components/ui/wide-table";
import { VERDICT_ID } from "@/lib/bet-verdict";
import type { SoFar } from "@/lib/kpm151/so-far";

const n0 = (n: number) => n.toLocaleString("en-US");

export function BuysSoFar({ part }: { part: SoFar }) {
  return (
    <section aria-label="How good are these BUYs so far" className="space-y-1" data-buys-so-far="">
      <h3 className="text-sm font-medium">How good are these BUYs so far</h3>
      <p className="text-sm">{part.line} <TestLink id={VERDICT_ID}>How they are tested</TestLink></p>
      <WideTable className="overflow-x-auto" ariaLabel="How good are these BUYs so far, by kind">
        <table className="w-full text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Why it says BUY</th>
              <th className="py-1 pr-3 text-right font-medium">On the board now</th>
              <th className="py-1 pr-3 text-right font-medium">Written down</th>
              <th className="py-1 pr-3 text-right font-medium">Settled</th>
              <th className="py-1 pr-3 font-medium">Right or wrong</th>
            </tr>
          </thead>
          <tbody>
            {part.rows.map((r) => (
              <tr key={r.kind} className="border-t border-border align-top">
                <td className="py-1.5 pr-3">{r.name}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{n0(r.now)}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{r.written == null ? "–" : n0(r.written)}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{n0(r.settled)}{r.both ? <span className="block font-sans text-muted">both exchanges</span> : null}</td>
                <td className="py-1.5 pr-3">{r.answer}{r.past ? <span className="block text-muted">{r.past}</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </WideTable>
    </section>
  );
}
