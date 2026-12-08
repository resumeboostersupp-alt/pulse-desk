import { archiveAtlas } from "@/lib/archive-atlas-results";
import { WideTable } from "@/components/ui/wide-table";
import { archiveDiscover } from "@/lib/archive-discover-results";
import { archiveSameQuestion } from "@/lib/archive-same-question-results";

const HORIZON: Record<string, string> = { "1d": "a day ahead", "7d": "a week ahead", "30d": "a month ahead", G: "an hour before the game", S: "shortly before the close" };
const pc = (x: number | null) => (x == null ? "—" : (x * 100).toFixed(1));

/**
 * Three tests on a third party's archive of both exchanges' trades, registered and frozen before any outcome was
 * read: Kalshi's first accuracy record, a search for mispriced kinds of bet, and the two exchanges on the same game.
 */
export function ArchiveTests() {
  const groups = new Map<string, typeof archiveAtlas.cells>();
  for (const c of archiveAtlas.cells) {
    if (!c.shown) continue;
    const key = `${c.category}|${c.horizon}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(c);
  }
  const shown = [...groups.entries()].sort((a, b) => b[1].reduce((n, c) => n + c.markets, 0) - a[1].reduce((n, c) => n + c.markets, 0));
  const gate = archiveAtlas.integrityGate;
  return (
    <div className="space-y-4">
      <div>
        <p className="font-medium">7. Kalshi's first accuracy record, from its own trade history</p>
        <p className="mt-1 text-muted">
          {archiveAtlas.counts ? "" : ""}How often Kalshi bets came true against their price, by kind of question and how far ahead, on {shown.reduce((n, [, cells]) => n + cells.reduce((m, c) => m + c.markets, 0), 0).toLocaleString("en-US")} past bets ({archiveAtlas.archiveDateRange ? `${String((archiveAtlas.archiveDateRange as { from?: string }).from ?? "2021").slice(0, 7)} to ${String((archiveAtlas.archiveDateRange as { to?: string }).to ?? "2025-11").slice(0, 7)}` : "2021 to 2025"}). It is a record, not a test: with {archiveAtlas.cells.filter((c) => c.shown).length} rows, a handful will look off by luck alone. A gap is marked only where it is wider than two standard errors for that row.
        </p>
        <div className="mt-2 space-y-1.5">
          {shown.map(([key, cells]) => {
            const [category, horizon] = key.split("|");
            return (
              <details key={key} className="rounded-lg border border-border">
                <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-1 px-3 py-2 text-xs">
                  {category} <span className="text-muted">· {HORIZON[horizon] ?? horizon} · {cells.reduce((n, c) => n + c.markets, 0).toLocaleString("en-US")} bets</span>
                </summary>
                <WideTable className="overflow-x-auto border-t border-border px-2 pt-2 sm:p-0">
                  <table className="w-full text-left text-sm">
                    <thead className="text-xs uppercase tracking-wider text-muted">
                      <tr>
                        <th className="px-3 py-1.5 font-medium">Priced at</th>
                        <th className="px-2 py-1.5 text-right font-medium">Bets</th>
                        <th className="px-2 py-1.5 text-right font-medium">Price said</th>
                        <th className="px-2 py-1.5 text-right font-medium">Came true</th>
                        <th className="px-3 py-1.5 font-medium">Gap</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono text-xs">
                      {cells.map((c) => (
                        <tr key={c.id} className="border-t border-border">
                          <td className="px-3 py-1">{c.band.replace(/[[\]()]/g, "").replace(",", " to ")}</td>
                          <td className="px-2 py-1 text-right">{c.markets.toLocaleString("en-US")}</td>
                          <td className="px-2 py-1 text-right">{pc(c.avgPrice)}%</td>
                          <td className="px-2 py-1 text-right">{pc(c.cameTrue)}%</td>
                          <td className={`px-3 py-1 ${c.z != null && Math.abs(c.z) >= 2 ? "text-fg" : "text-muted"}`}>
                            {c.gap == null ? "—" : `${c.gap >= 0 ? "+" : "−"}${pc(Math.abs(c.gap))}`}
                            {c.z != null && Math.abs(c.z) >= 2 ? " (more than chance)" : ""}
                            {c.seen ? " · used in an earlier test" : ""}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </WideTable>
              </details>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted">
          Polymarket has no such record from this archive. In {(100 * (1 - gate.winnerShare)).toFixed(1)}% of {gate.markets.toLocaleString("en-US")} settled Polymarket markets the last trades did not clearly match the declared winner, short of the standard fixed beforehand, so by that rule none of it was scored. The trades are a third party's collection, not checked against either exchange.
        </p>
      </div>
      <div>
        <p className="font-medium">8. A search for mispriced kinds of bet on Kalshi: none confirmed</p>
        <p className="mt-1 text-muted">{archiveDiscover.verdict.siteHeader ?? archiveDiscover.verdict.kalshi} Candidates were found on the earlier half of the history and tested only on the later half, at the price a buyer actually paid and after fees. {archiveDiscover.counts.kalshiCarried} of {archiveDiscover.counts.kalshiCellsSearched} was carried forward, and it did not repeat.</p>
      </div>
      <div>
        <p className="font-medium">9. The same game on both exchanges: neither was the better forecast</p>
        <p className="mt-1 text-muted">{archiveSameQuestion.verdict.siteWords.replace(/\b(\d{4,})\b/g, (m) => Number(m).toLocaleString("en-US"))} The two prices were usually within a point of each other, and averaging them did not help. Fed decisions: {archiveSameQuestion.verdict.fed}.</p>
      </div>
    </div>
  );
}
