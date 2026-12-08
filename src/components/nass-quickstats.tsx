// USDA NASS Quick Stats on the Commodities tab (feeds round 2, 2026-12-08): prices received by farmers, quarterly
// grain stocks and the hog and cattle-on-feed counts. Kept copies only; the collector reads the source. Context, in no score.
import { useServerFn } from "@tanstack/react-start";
import { Block, Empty, SourceLine, fixed, ok, signed, useFeed } from "@/components/feed-bits";
import { loadNassView, type NassGroup, type NassMeta, type NassView } from "@/lib/nass-quickstats.functions";
import { NASS_NOTICE, NASS_PAGE, periodText, type NassLine } from "@/lib/outside/nass-quickstats";

const big = (x: number) => (x >= 1e9 ? `${(x / 1e9).toFixed(2)} billion` : x >= 1e6 ? `${(x / 1e6).toFixed(1)} million` : x.toLocaleString("en-US"));
const unitText = (u: string) => u.replace(/^\$ \/ /, "$ per ").replace(/^BU$/, "bushels").replace(/^HEAD$/, "head").toLowerCase();
const valueText = (l: NassLine, v: number | null) => (v == null ? "–" : /^\$/.test(l.unit) ? `$${fixed(v, 2)}` : big(v));

function Lines({ title, group, meta, what, extra }: { title: string; group: NassGroup | null; meta: NassMeta; what: string; extra: string }) {
  return (
    <Block title={title}>
      {!group ? (
        <p className="text-sm text-muted">No reading kept yet.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-xs text-muted">
              <th className="py-1 pr-2 font-normal">{what}</th>
              <th className="py-1 pr-2 text-right font-normal">Latest</th>
              <th className="py-1 pr-2 text-right font-normal">Period before</th>
              <th className="py-1 pr-2 text-right font-normal">A year earlier</th>
              <th className="py-1 text-right font-normal">On the year</th>
            </tr>
          </thead>
          <tbody>
            {group.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="py-1 pr-2">
                  {l.label} <span className="text-xs text-muted">{unitText(l.unit)}</span>
                </td>
                <td className="py-1 pr-2 text-right font-mono">
                  {valueText(l, l.latest.value)} <span className="text-xs text-muted">{periodText(l.latest)}</span>
                </td>
                <td className="py-1 pr-2 text-right font-mono">{l.prior ? valueText(l, l.prior.value) : "–"}</td>
                <td className="py-1 pr-2 text-right font-mono">{l.yearAgo ? valueText(l, l.yearAgo.value) : "–"}</td>
                <td className="py-1 text-right font-mono">{ok(l.change) ? signed(l.change * 100, 1) + "%" : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {group?.missing.length ? <p className="mt-1 text-xs text-muted">Not read this time: {group.missing.join(", ")}.</p> : null}
      <SourceLine source="USDA NASS Quick Stats" href={NASS_PAGE} readAt={meta.readAt} note={meta.note} extra={extra} />
    </Block>
  );
}

export function NassQuickStats() {
  const read = useServerFn(loadNassView);
  const view = useFeed<NassView>(read, 30 * 60_000);
  if (!view) return <Empty view={view} what="the USDA NASS figures" />;
  return (
    <div className="space-y-4 p-4">
      <p className="text-sm text-muted">
        Official US farm figures: what farmers were paid, how much grain is in storage, and how many hogs and cattle on feed there are, each against the same period a year
        earlier. Context beside the futures prices above; withheld or unavailable figures show as “–”, never as zero.
      </p>
      <Lines title="Prices received by farmers (monthly)" group={view.prices} meta={view.meta.prices} what="Commodity" extra="NASS Agricultural Prices, published at the end of the month it covers; the newest month is preliminary and revised the next month." />
      <Lines title="Grain stocks, all positions (quarterly)" group={view.stocks} meta={view.meta.stocks} what="Grain" extra="NASS Grain Stocks: on the first of March, June, September and December, published about four weeks later (the September report closes the old crop year)." />
      <Lines title="Hogs and cattle on feed" group={view.herds} meta={view.meta.herds} what="Herd" extra="NASS Quarterly Hogs and Pigs (first of March, June, September, December, published about four weeks later) and monthly Cattle on Feed (feedlots of 1,000 head or more, published about three weeks after the first of the month)." />
      <p className="text-xs text-muted">{NASS_NOTICE}</p>
    </div>
  );
}
