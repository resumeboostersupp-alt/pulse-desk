import { entryOpenCloseResults, type EntryOcGroup, type EntryOcVerdict } from "@/lib/entry-open-close-results";
import { fmtSigned } from "@/components/ui/format";

const bp = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "n/a" : fmtSigned(x, 1));
const share = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "n/a" : `${(x * 100).toFixed(0)}%`);

const READING: Record<EntryOcVerdict, string> = {
  "the close is the better entry": "Close was better",
  "the open is the better entry": "Open was better",
  "no difference": "No clear difference",
  "no clear reading": "Halves disagree",
  "too few to tell": "Too few days",
  VOID: "No valid result",
};

function Row({ g }: { g: EntryOcGroup }) {
  return (
    <tr className="border-t border-border">
      <td className="py-1.5 pr-3">{g.label}</td>
      <td className="py-1.5 pr-3">
        {READING[g.verdict]}
        {g.possiblyLuck ? <span className="text-muted"> (possibly luck)</span> : null}
      </td>
      <td className="py-1.5 pr-3 text-right font-mono">{bp(g.whole.dayBp)}</td>
      <td className="py-1.5 pr-3 text-right font-mono">{bp(g.whole.overBp)}</td>
      <td className="py-1.5 pr-3 text-right font-mono">{bp(g.latest5.whole.dayBp)}</td>
      <td className="py-1.5 pr-3 text-right font-mono">{share(g.whole.closeBelowOpenShare)}</td>
      <td className="py-1.5 text-right font-mono">{g.markets}</td>
    </tr>
  );
}

/**
 * The registered test of buying at the day's open against buying at its close, per kind of asset.
 * A record of what history showed, not advice.
 */
export function EntryOpenClose() {
  const r = entryOpenCloseResults;
  const coins = r.groups.find((g) => g.id === "coins");
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-base font-semibold">Buying at the open or at the close</h3>
      <p className="mt-1 text-sm text-muted">
        Every buyer picks a time of day. This checks, per kind of asset, whether the price has tended to be lower at the day's open or at its close, over up to 20 years of daily prices.
      </p>
      {r.void ? (
        <p className="mt-3 text-sm text-muted">No result: {r.void}</p>
      ) : (
        <>
          <p className="mt-3 text-sm">{r.headline}</p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-sm">
            {r.groups.map((g) => (
              <li key={g.id}>{g.plain}</li>
            ))}
          </ul>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-muted">
                  <th className="py-1 pr-3 font-medium">Kind</th>
                  <th className="py-1 pr-3 font-medium">Reading</th>
                  <th className="py-1 pr-3 text-right font-medium">Open to close</th>
                  <th className="py-1 pr-3 text-right font-medium">Close to next open</th>
                  <th className="py-1 pr-3 text-right font-medium">Open to close, last 5 years</th>
                  <th className="py-1 pr-3 text-right font-medium">Days closing below open</th>
                  <th className="py-1 text-right font-medium">Markets</th>
                </tr>
              </thead>
              <tbody>
                {r.groups.map((g) => (
                  <Row key={g.id} g={g} />
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-muted">
              Average change in basis points a day (100 basis points is 1%). A typical bid-ask cost for large stocks and funds is about 2 basis points. Each kind was judged in two halves of its history and had to clear 2 standard errors in both.
            </p>
          </div>
        </>
      )}
      <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-muted">
        {r.caveats.map((c) => (
          <li key={c}>{c}</li>
        ))}
        {coins && !r.void && coins.verdict === "the open is the better entry" ? (
          <li>
            For coins the daily bar starts at midnight UTC, right where the last one ended (close to next open {bp(coins.whole.overBp)} basis points), so "open to close" is the whole day's change: it mostly says coin prices rose on average over these years, weighted equally across {coins.markets} coins, large and small.
            {coins.dependsOn.length
              ? ` The reading rests on ${coins.dependsOn.map((d) => `${d.symbol}, whose own average was ${bp(d.ownDayBp)} basis points a day`).join(" and ")}; without it the reading is "${coins.dependsOn[0].verdictWithout}".`
              : null}
          </li>
        ) : null}
      </ul>
      <p className="mt-3 text-xs text-muted">
        Test {r.registerId}, written down before any opening price was read. Run {r.generatedAt.slice(0, 10)}; {r.source}.
      </p>
    </section>
  );
}
