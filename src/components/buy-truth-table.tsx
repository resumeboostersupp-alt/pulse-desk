// buys1 (owner 2026-12-27): which BUYs have beaten their own base, on Sources › Research. Folded; read when opened, so a
// page view asks for nothing more. Every figure is a stored record's (src/lib/buys1/truth-table.ts).
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadBuyTruth, type TruthAnswer } from "@/lib/buys1/truth.functions";
import type { TruthRow } from "@/lib/buys1/truth-table";
import { fmtPct, fmtSigned } from "@/components/ui/format";

const pc = (x: number | null) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
const ret = (r: TruthRow["past"], x: number | null) => (x == null ? "–" : r?.dollars ? fmtSigned(x * 100, 1, "¢") : fmtPct(x, 2));
const WORD: Record<TruthRow["beats"], string> = { yes: "Yes", no: "No", "too few": "Too few to tell", "not measured": "No past record" };

export function BuyTruthTable() {
  const ask = useServerFn(loadBuyTruth);
  const [got, setGot] = useState<TruthAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  const open = (e: { currentTarget: HTMLDetailsElement }) => {
    if (!e.currentTarget.open || got) return;
    setFailed(false);
    ask().then(setGot).catch(() => setFailed(true));
  };
  return (
    <details id="buy-truth" className="scroll-mt-28 rounded-xl border border-border bg-surface px-4 py-3" data-buy-truth onToggle={open}>
      <summary className="min-h-11 cursor-pointer py-2 text-lg font-semibold">Has each BUY beaten its base?</summary>
      <p className="text-xs text-muted">
        Past dates and live grades, after costs. Yes needs a gap above zero and t of 2 or more against the comparison named. Past stock figures cover today&apos;s listings only, which flatters them.
      </p>
      {failed ? (
        <p className="mt-2 text-sm text-muted">Could not be read just now. Close and open this again.</p>
      ) : !got ? (
        <p className="mt-2 text-sm text-muted">Reading…</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="first-frozen w-full min-w-[720px] text-left text-xs">
            <thead className="text-muted">
              <tr><th className="py-1 pr-2">BUY on</th><th className="py-1 pr-2">Beat its base?</th><th className="py-1 pr-2 text-right">Past n</th><th className="py-1 pr-2 text-right">Hit vs base</th><th className="py-1 pr-2 text-right">After costs</th><th className="py-1 pr-2 text-right">t</th><th className="py-1 pr-2 text-right">Live graded</th><th className="py-1">Judged by</th></tr>
            </thead>
            <tbody>
              {got.rows.map((r) => {
                const p = r.past, t = p ? (p.gapT ?? p.meanT) : null;
                return (
                  <tr key={r.id} className="border-t border-border align-top" data-buy-truth-row={r.id} data-beats={r.beats}>
                    <td className="py-1.5 pr-2"><span className="font-medium">{r.surface}</span><span className="block text-[11px] text-muted">{r.rule}</span></td>
                    <td className="py-1.5 pr-2">{WORD[r.beats]}{r.beatsFrom && r.beats !== "too few" ? (r.beatsFrom === "live" ? ", live" : ", on past dates") : ""}{p ? <span className="block text-[11px] text-muted">against {p.against}</span> : <span className="block text-[11px] text-muted">{r.whyNoPast}</span>}{r.note ? <span className="block text-[11px] text-down">{r.note}</span> : null}{r.priceNote ? <span className="block text-[11px] text-muted" data-price-note>{r.priceNote}</span> : null}</td>
                    <td className="py-1.5 pr-2 text-right">{p ? <>{p.n.toLocaleString("en-US")}<span className="block text-[11px] text-muted">{p.from ? `${p.from} to ${p.to}` : `to ${p.to}`}</span></> : "–"}</td>
                    <td className="py-1.5 pr-2 text-right">{p?.hit != null ? <>{pc(p.hit)}{p.baseHit != null ? ` vs ${pc(p.baseHit)}` : ""}</> : "–"}</td>
                    <td className="py-1.5 pr-2 text-right">{p?.net != null ? ret(p, p.net) : p?.gap != null && p.hit == null ? <>{ret(p, p.gap)}<span className="block text-[11px] text-muted">gap to base</span></> : "–"}</td>
                    <td className="py-1.5 pr-2 text-right">{t == null ? "–" : t.toFixed(1)}</td>
                    <td className="py-1.5 pr-2 text-right">{r.live ? r.live.graded.toLocaleString("en-US") : "–"}{r.live?.net != null ? <span className="block text-[11px] text-muted">{ret(p, r.live.net)}, t {r.live.t == null ? "–" : r.live.t.toFixed(1)}</span> : null}</td>
                    <td className="py-1.5 text-muted">{r.judgedBy ?? "No judge date"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
