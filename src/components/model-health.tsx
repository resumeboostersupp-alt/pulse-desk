// Data status › Model health (dataaudit10 stage B, brief item 4): every graded model and rule, its forward record
// against its history test, its calibration drift, and whether its writer or its inputs went quiet. One store read.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadModelHealth, type ModelHealthView } from "@/lib/model-health.functions";
import { Fold } from "@/components/ui/fold";
import { ReadAt } from "@/components/ui/read-at";

const LEVEL_STYLE: Record<string, string> = { red: "text-down", amber: "text-primary", green: "text-muted" };
const LEVEL_WORDS: Record<string, string> = { red: "look now", amber: "watch", green: "fine" };
const GROUP_WORDS: Record<string, string> = { model: "model", chance: "chance", record: "record" };

export function ModelHealthBlock() {
  const fetchView = useServerFn(loadModelHealth);
  const [view, setView] = useState<ModelHealthView | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    fetchView()
      .then((v) => on && setView(v))
      .catch(() => on && setView(null));
    return () => {
      on = false;
    };
  }, [fetchView]);
  const hint = view === undefined ? "reading…" : view === null ? "could not be read just now" : view.summary;
  return (
    <Fold summary="Model health" hint={hint} className="rounded-xl border border-border bg-surface">
      <p className="mb-2 text-xs text-muted">
        Every model and rule the site grades: its history test's verdict against its live record (a model whose live record fell below its baseline is marked), how far its said chances sit from what happened, and whether a reading stopped being written or one of its inputs is not fresh. Built from the Track record's stored grades and the data-status check; nothing is scored here.
      </p>
      {view && <ReadAt prefix="Built from the stored grades " at={view.at} className="mb-1 block" />}
      {view && (
        <div className="max-h-[32rem] overflow-auto">
          {/* tabs37: the model's name comes first and stays in view while its state, test and record scroll sideways on a
              phone (the one-word state was first, so a frozen first column would have kept the wrong one). */}
          <table className="first-frozen w-full min-w-[44rem] text-left text-xs">
            <thead className="sticky top-0 z-10 bg-surface text-muted">
              <tr>
                <th className="py-1 pr-2 font-medium">Model or record</th>
                <th className="py-1 pr-2 font-medium">State</th>
                <th className="py-1 pr-2 font-medium">History test</th>
                <th className="py-1 pr-2 font-medium">Live record</th>
                <th className="py-1 font-medium">What needs a look</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r) => (
                <tr key={r.id} className="border-t border-border align-top">
                  <td className="py-1 pr-2 max-sm:max-w-[9rem]">
                    {r.name}
                    <div className="text-muted">{GROUP_WORDS[r.group]}</div>
                  </td>
                  <td className={`py-1 pr-2 ${LEVEL_STYLE[r.level] ?? ""}`}>{LEVEL_WORDS[r.level]}</td>
                  <td className="py-1 pr-2 text-muted">{r.history}</td>
                  <td className="py-1 pr-2 tabular-nums">{r.forward}</td>
                  <td className="py-1 text-muted">{r.flags.length ? r.flags.join("; ") : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Fold>
  );
}
