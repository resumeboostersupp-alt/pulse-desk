// The closes-only big-move version on Explosive's Today's 10 (register 2026-12-14-explosive-closes-only): a fold that
// reads its stored view only when opened. New version, not tested yet: its chances are shown only here and only with
// that label (the entry's display rule). No up or down word, no order, no size.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadExplosiveCloses, type ClosesLoad } from "@/lib/explosive-closes.functions";
import { CLOSES_FIRST_DAY, CLOSES_ID, tallyLine } from "@/lib/explosive-closes";
import { explosiveClosesOnly } from "@/lib/explosive-closes-results";
import { CLOSES_TRADED } from "@/lib/tests3/round3c";
import { inHundred } from "@/lib/explosive4";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { ReadFailed } from "@/components/ui/states";

const H = explosiveClosesOnly.history;
const pc = (x: number | null | undefined) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);

function Body() {
  const ask = useServerFn(loadExplosiveCloses);
  const [load, setLoad] = useState<ClosesLoad | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    ask().then((l) => alive && setLoad(l)).catch(() => alive && setLoad(null));
    return () => {
      alive = false;
    };
  }, [ask]);
  const view = load?.view ?? null;
  return (
    <div className="space-y-2 text-xs" data-testid="closes-only">
      <p>
        A second version of the big-move chance, built from daily closes and stored earnings dates alone, so it can score every one of the
        site's scanned stocks (about 2,400 worth $1 billion or more), not only the board's charted shortlist. It is not tested yet: its test is
        a live record that starts with the {CLOSES_FIRST_DAY} close, so it does not replace the list above.
      </p>
      {load === undefined ? <p className="text-muted">Loading…</p> : null}
      {/* tabs34: a failed read (load null) said "Nothing is stored yet". */}
      {load === null || (load && !view && load.unavailable) ? <ReadFailed what="The closes-only list" detail={load?.unavailable ?? null} className="text-xs" /> : load && !view ? <p className="text-muted">Nothing is stored yet: the new step writes its first list after the next stored session.</p> : null}
      {view ? (
        <>
          <p className="font-semibold">Highest chances of a 25% move either way within 10 trading days, {view.day} close ({view.scored.toLocaleString("en-US")} stocks scored):</p>
          <ol className="list-decimal space-y-0.5 pl-5">
            {view.top.map((r) => (
              <li key={r.s}>
                <span className="font-mono">{r.s}</span> <span className="text-muted">{r.n}</span> · {inHundred(r.p)} · ${r.close.toFixed(2)}
              </li>
            ))}
          </ol>
          <p>{tallyLine(view.tally)}</p>
        </>
      ) : null}
      <p className="text-muted" title={`Register ${CLOSES_ID}. Fit on history, not this version's test.`}>
        Fit on history (not its test): on {H.rows.toLocaleString("en-US")} held-out stock-days from {H.judgedFrom}, its top tenth moved 25% {pc(H.closes.top10Rate)} of the time, against {pc(H.full.top10Rate)} for the full model and {pc(H.swingsAlone.top10Rate)} for recent swings alone; any stock {pc(H.closes.rate)}. {CLOSES_TRADED}
        Two checks with made-up inputs found nothing. Stocks that failed are missing from that history.
      </p>
    </div>
  );
}

export function ClosesOnlyFold() {
  return (
    <Fold summary="New version: every scanned stock, from closes alone" hint={<Pill tone="muted">not tested yet</Pill>} className="rounded-xl border border-border bg-surface" lazy>
      <Body />
    </Fold>
  );
}
