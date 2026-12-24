// The Model tab's scorecard: every model or score the site shows, its standing on history, its forward record, when
// it was last tested and how many variants were tried. Verdicts come from the register through the ledger; the list of
// models and their entries is src/lib/model-scorecard.ts. Nothing here is typed in by hand.
import type { RegisteredTest } from "@/lib/model.functions";
import { SCORECARD, forwardHeld, forwardOf, lastTested, standingOf } from "@/lib/model-scorecard";

const DASH = "–";
const READING = "reading…";
const TONE: Record<"pass" | "part" | "fail" | "open", string> = {
  pass: "border-up/50 text-up",
  part: "border-primary/50 text-primary",
  fail: "border-border text-muted",
  open: "border-dashed border-border text-muted",
};

export function ModelScorecard({ tests }: { tests: RegisteredTest[] | null }) {
  const byId = new Map((tests ?? []).map((t) => [t.id, t]));
  const tried = SCORECARD.reduce((s, m) => s + m.history.length, 0);
  const reading = !tests;
  return (
    <section id="model-scorecard" className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Model scorecard</h2>
      <p className="mt-1 text-sm text-muted">
        Every model the site shows, in plain words. A model may be read as a forecast only where a test passed, and only for what that test checked. {SCORECARD.length} models, {tried} tests of them and their variants on history; the more variants of one idea are tried, the more likely one passes by luck, so each row says how many.
      </p>
      {/* tabs42: the table is drawn from the first paint (its rows are the fixed list of models); only the three cells
         read from the register say "reading…" until it arrives. A one-line placeholder held a screen and the table
         replaced it (model/scorecard 0.134 and model/all 0.116 wide, live check 51589205865). */}
      <div className="mt-3 overflow-x-auto" aria-busy={reading || undefined}>
          {/* tabs43: fixed column widths, so the register's words arriving in three cells no longer re-share the columns
             (live: each "each test" fold went 40 -> 20 px and the rows 1,694 -> 1,826 px, run 51640437766). */}
          <table className="w-full min-w-[40rem] table-fixed text-left text-xs">
            <colgroup>
              <col className="w-[34%]" />
              <col className="w-[24%]" />
              <col className="w-[22%]" />
              <col className="w-[11%]" />
              <col className="w-[9%]" />
            </colgroup>
            <thead className="uppercase tracking-wider text-muted">
              <tr>
                <th className="py-1 pr-2 font-medium">Model</th>
                <th className="px-2 py-1 font-medium">On history</th>
                <th className="px-2 py-1 font-medium">Forward record</th>
                <th className="px-2 py-1 font-medium">Last tested</th>
                <th className="py-1 pl-2 text-right font-medium" title="Registered tests of this model or a variant of it on history">Variants tried</th>
              </tr>
            </thead>
            <tbody>
              {SCORECARD.map((m) => {
                const st = standingOf(m, byId);
                return (
                  <tr key={m.id} className="border-t border-border align-top">
                    <td className="py-1.5 pr-2">
                      <span className="font-medium text-fg">{m.name}</span>
                      <span className="block text-muted">
                        {m.says}. Shown on: {m.tab}.
                      </span>
                    </td>
                    <td className="px-2 py-1.5" data-scorecard-cell>
                      {reading ? <span className="inline-flex rounded-full border border-dashed border-border px-2 py-0.5 text-muted">{READING}</span> : <span className={`inline-flex rounded-full border px-2 py-0.5 ${TONE[st.tone]}`}>{st.words}</span>}
                      <details className="mt-1 text-muted">
                        <summary className="cursor-pointer whitespace-nowrap">each test</summary>
                        <ul className="mt-1 space-y-0.5">
                          {m.history.map((id) => (
                            <li key={id}>
                              <span className="font-mono">{id}</span>: {reading ? READING : byId.get(id)?.verdict ?? DASH}
                            </li>
                          ))}
                        </ul>
                      </details>
                    </td>
                    <td className="px-2 py-1.5 text-muted">{reading ? forwardHeld(m) : forwardOf(m, byId)}</td>
                    <td className="px-2 py-1.5 font-mono">{reading ? <span className="font-sans text-muted">{READING}</span> : lastTested(m, byId) ?? DASH}</td>
                    <td className="py-1.5 pl-2 text-right font-mono">{m.history.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
      </div>
    </section>
  );
}
