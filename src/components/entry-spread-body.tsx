import { signedMinus } from "@/lib/signed-text";
import { entrySpreadResults, type EntrySpreadCell, type EntrySpreadGroupId, type EntrySpreadVerdict } from "@/lib/entry-spread-results";
import { Pill, type PillTone } from "@/components/ui/pill";

const pc = (x: number | null | undefined, digits = 0) => (x == null || !Number.isFinite(x) ? "n/a" : `${signedMinus(x * 100, digits, { plus: false })}%`);
/** A ratio of all at once over spread, as a signed gap. */
const gap = (r: number | null | undefined) => (r == null || !Number.isFinite(r) ? "n/a" : `${signedMinus((r - 1) * 100, 1)}%`);
/** A 24-month value multiple, as a signed change. */
const change = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "n/a" : `${signedMinus((x - 1) * 100, 0)}%`);

const WORDS: Record<EntrySpreadVerdict, { text: string; tone: PillTone }> = {
  PASSES: { text: "Passes", tone: "accent" },
  "DOES NOT PASS": { text: "Does not pass", tone: "muted" },
  "TOO FEW TO TELL": { text: "Too few to tell", tone: "muted" },
  VOID: { text: "Void: method check failed", tone: "muted" },
};

function Row({ c }: { c: EntrySpreadCell }) {
  const w = WORDS[c.verdict];
  return (
    <tr className="border-t border-border">
      <td className="py-1.5 pr-3 font-mono">{c.n} mo</td>
      <td className="py-1.5 pr-3 text-right font-mono">{pc(c.whole.shareAhead)}</td>
      <td className="py-1.5 pr-3 text-right font-mono" title={`Average ${gap(c.whole.avgRatio)}`}>{gap(c.whole.medianRatio)}</td>
      <td className="py-1.5 pr-3 text-right font-mono">{change(c.whole.p10All)}</td>
      <td className="py-1.5 pr-3 text-right font-mono">{change(c.whole.p10Spread)}</td>
      <td className="py-1.5 pr-3 text-right font-mono" title={`Worst case: all at once ${change(c.whole.worstAll)}, spread ${change(c.whole.worstSpread)}`}>{change(c.whole.worstAll)} / {change(c.whole.worstSpread)}</td>
      <td className="py-1.5 text-right">
        <Pill tone={w.tone} dot title={`Earlier half z ${c.first.z?.toFixed(1) ?? "n/a"} (${c.first.blocks} blocks), later half z ${c.second.z?.toFixed(1) ?? "n/a"} (${c.second.blocks} blocks)`}>{w.text}</Pill>
      </td>
    </tr>
  );
}

/**
 * Going in all at once against spreading the same sum over 3, 6 or 12 months, from the registered history test.
 * Pass `group` to show only the kind of asset being looked at; leave it out to show every kind.
 */
export function EntrySpread({ group }: { group?: EntrySpreadGroupId }) {
  const r = entrySpreadResults;
  const groups = r.groups.filter((g) => !group || g.id === group);
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h3 className="text-base font-semibold">All at once, or a bit at a time?</h3>
      <p className="mt-1 text-sm text-muted">
        Past starts compared two ways of putting in the same sum: all at the start, or in equal parts over the first 3, 6 or 12 months. Both were valued 24 months after the start, with dividends.
      </p>
      {r.void ? (
        <p className="mt-3 text-sm text-muted">No result: {r.void}</p>
      ) : (
        <div className="mt-3 space-y-4">
          {groups.map((g) => {
            const cells = r.cells.filter((c) => c.group === g.id);
            return (
              <div key={g.id}>
                <p className="text-sm">{g.finding}</p>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[34rem] text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-wider text-muted">
                        <th className="py-1 pr-3 font-medium">Spread</th>
                        <th className="py-1 pr-3 text-right font-medium">All at once ahead</th>
                        <th className="py-1 pr-3 text-right font-medium">Typical gap</th>
                        <th className="py-1 pr-3 text-right font-medium">Bad 1 in 10, all at once</th>
                        <th className="py-1 pr-3 text-right font-medium">Bad 1 in 10, spread</th>
                        <th className="py-1 pr-3 text-right font-medium">Worst, each way</th>
                        <th className="py-1 text-right font-medium">Test</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cells.map((c) => (
                        <Row key={c.n} c={c} />
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {g.used.length} {g.used.length === 1 ? "market" : "markets"}, starts {g.from ?? "n/a"} to {g.to ?? "n/a"}
                  {cells[0] ? `, ${cells[0].whole.starts.toLocaleString("en-US")} market-starts in ${cells[0].whole.blocks} separate 24-month stretches` : ""}.
                </p>
              </div>
            );
          })}
        </div>
      )}
      <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-muted">
        <li>Typical gap is the median of all at once's end value over spreading's. The bad 1 in 10 is the gain or loss after 24 months that one start in ten did worse than, for each way.</li>
        <li>Starts overlap, so a few bad years count many times. The test asked for a lead of 2 standard errors in both halves of history, measured over separate 24-month stretches.</li>
        <li>Cash waiting to go in earned nothing here; a real cash rate would help spreading a little.</li>
        <li>Single stocks are today's 200 largest, so firms that shrank or vanished are missing, which flatters going in at once. Coins have only about ten years of history.</li>
        <li>Past results only. The same for everyone: it knows nothing about your money or plans, and it is not advice.</li>
      </ul>
      <p className="mt-2 text-xs text-muted">
        Test <span className="font-mono">{r.registerId}</span>, written down before it was run; run {r.generatedAt.slice(0, 10)} on prices to {r.lastMonth}.
      </p>
    </section>
  );
}
