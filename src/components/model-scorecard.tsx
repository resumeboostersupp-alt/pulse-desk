// The Model tab's scorecard: every model or score the site shows, its standing on history, its forward record, when
// it was last tested and how many variants were tried. Verdicts come from the register through the ledger; the list of
// models and their entries is src/lib/model-scorecard.ts. Nothing here is typed in by hand.
import type { RegisteredTest } from "@/lib/model.functions";
import { SCORECARD, forwardOf, lastTested, standingOf } from "@/lib/model-scorecard";

const DASH = "–";
const TONE: Record<"pass" | "part" | "fail" | "open", string> = {
  pass: "border-up/50 text-up",
  part: "border-primary/50 text-primary",
  fail: "border-border text-muted",
  open: "border-dashed border-border text-muted",
};

export function ModelScorecard({ tests }: { tests: RegisteredTest[] | null }) {
  const byId = new Map((tests ?? []).map((t) => [t.id, t]));
  const tried = SCORECARD.reduce((s, m) => s + m.history.length, 0);
  return (
    <section id="model-scorecard" className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Model scorecard</h2>
      <p className="mt-1 text-sm text-muted">
        Every model the site shows, in plain words. A model may be read as a forecast only where a test passed, and only for what that test checked. {SCORECARD.length} models, {tried} tests of them and their variants on history; the more variants of one idea are tried, the more likely one passes by luck, so each row says how many.
      </p>
      {!tests ? (
        // tabs24: the register's table (about 1,850 px wide, 2,630 px on a phone) replaced this one line and pushed
        // the rest of the Model page down (model/all 0.35 wide, live check 50734319098); the line holds a screen.
        <p className="mt-3 min-h-[100dvh] text-sm text-muted" data-scorecard-held>Loading the register…</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-xs">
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
                    <td className="px-2 py-1.5">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 ${TONE[st.tone]}`}>{st.words}</span>
                      <details className="mt-1 text-muted">
                        <summary className="cursor-pointer">each test</summary>
                        <ul className="mt-1 space-y-0.5">
                          {m.history.map((id) => (
                            <li key={id}>
                              <span className="font-mono">{id}</span>: {byId.get(id)?.verdict ?? DASH}
                            </li>
                          ))}
                        </ul>
                      </details>
                    </td>
                    <td className="px-2 py-1.5 text-muted">{forwardOf(m, byId)}</td>
                    <td className="px-2 py-1.5 font-mono">{lastTested(m, byId) ?? DASH}</td>
                    <td className="py-1.5 pl-2 text-right font-mono">{m.history.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
