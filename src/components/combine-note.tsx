import type { CombineResult } from "@/lib/combine";

/** What the mix-and-temper test found, in plain words, for a page that shows the crowd's odds beside this site's. */
export function CombineNote({ result, ours, unit }: { result: CombineResult; ours: string; unit: string }) {
  const score = (x: number | null) => (x == null ? "—" : x.toFixed(3));
  const gapText = (gap: number | null, se: number | null) => (gap == null || se == null ? "" : `${gap > 0 ? "worse" : "better"} by ${Math.abs(gap).toFixed(4)}, give or take ${se.toFixed(4)}`);
  const mixWon = result.mix.verdict === "better than the crowd";
  const temperWon = result.temper.verdict === "better than the crowd";
  if (result.mix.verdict === "too few") {
    return <p className="mt-2 max-w-3xl text-sm text-muted">Too few settled {unit} yet to test whether {ours} adds anything to the crowd's price.</p>;
  }
  return (
    <div className="mt-3 max-w-3xl rounded-xl border border-border bg-bg px-4 py-3 text-sm">
      <p className="text-[11px] uppercase tracking-wider text-muted">Best single estimate</p>
      <p className="mt-1">
        {mixWon
          ? `A mix: ${Math.round((1 - result.mix.share) * 100)}% the crowd's price and ${Math.round(result.mix.share * 100)}% ${ours}. On ${result.judged.toLocaleString("en-US")} ${unit} it had not seen, the mix scored ${score(result.mix.miss)} against ${score(result.crowd)} for the crowd alone.`
          : `The crowd's price, on its own. Mixing ${ours} into it did not help: the best share found on the older half was ${Math.round(result.mix.share * 100)}%, and on ${result.judged.toLocaleString("en-US")} newer ${unit} that scored ${score(result.mix.miss)} against ${score(result.crowd)} for the crowd alone (${gapText(result.mix.gap, result.mix.gapSe)}).`}
      </p>
      <p className="mt-1 text-xs text-muted">
        {temperWon
          ? `The crowd's price was also improved by pushing it ${result.temper.by < 1 ? "toward" : "away from"} 50% (${score(result.temper.miss)}).`
          : `Pushing the crowd's price toward or away from 50% did not help either (${score(result.temper.miss)}), so the price is not systematically too sure or too timid.`}{" "}
        {mixWon ? "" : `So where this page's two columns disagree, the crowd's is the one to believe. This site's own column scored ${score(result.ours)} on the same ${unit}.`}
      </p>
    </div>
  );
}
