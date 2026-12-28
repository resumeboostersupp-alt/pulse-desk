import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { loadRuleForwardView } from "@/lib/model.functions";
import type { RuleForward } from "@/lib/rule-forward.server";
import { Pill } from "@/components/ui/pill";
import { ruleSweepResults as R } from "@/lib/rule-sweep-results";
import { wordIs } from "@/lib/verdict-words";
import { RULE_CAVEATS, SURVIVOR_PRONE, type RuleFlags } from "@/lib/rule-flags";
import { fmtPct } from "@/components/ui/format";
import { correctionSentence } from "@/lib/sig1/correction";
import { sureHalves } from "@/lib/buys13/sure";

const pc = (x: number | null, d = 1) => (x == null ? "–" : fmtPct(x, d));
const share = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)}%`);

/** The passed rules that flag one stock, inside its price-target card. Shows nothing while loading; says so when none flag it. */
export function RuleFlagLines({ rules }: { rules: RuleFlags | null | undefined }) {
  const passed = R.rules.filter((r) => wordIs(r.verdict, "passNoEdgeVoid", "PASS"));
  if (!passed.length) return <p className="mt-3 text-sm text-muted">Buy and sell rules: {R.rules.length} were tested on history and none cleared the bar, so no rule flags any stock.</p>;
  if (!rules) return null;
  const sellPassed = R.passed.sell.length;
  return (
    <div className="mt-3 border-t border-border pt-3">
      <h3 className="text-sm font-semibold">Tested rules that flag this stock</h3>
      {rules.flags.length === 0 ? (
        <p className="mt-1 text-sm text-muted">None of the {rules.tested} rules that cleared the bar on history flags this stock at its {rules.month} month-end.</p>
      ) : (
        <ul className="mt-1 space-y-1 text-sm">
          {rules.flags.map((f) => (
            <li key={f.id}>
              <Pill tone={f.side === "buy" ? "accent" : "muted"}>{f.side === "buy" ? "Buy rule" : "Sell rule"}</Pill> {f.label}. On history stocks it flagged beat the average stock by {pc(f.gapMonthly)} a month after costs{f.t != null ? ` (${sureHalves(f.t, f.t)}; one of many rules tried)` : ""}, but only {share(f.hitRate)} of them beat it: a few big winners carried the rest.
              {f.survivorProne && <span className="text-muted"> This kind of rule is the most flattered by failed companies being missing from the history.</span>}
            </li>
          ))}
        </ul>
      )}
      {rules.readings && rules.readings.length > 0 && (
        <Fold summary="All price readings for this stock" hint={`as of its ${rules.month} month-end`} className="mt-2" inset>
          <table className="w-full text-left text-sm">
            <tbody>
              {rules.readings.map((r) => (
                <tr key={r.label} className="border-t border-border">
                  <th scope="row" className="text-left font-normal py-1 pr-2 text-muted">{r.label}</th>
                  <td className="py-1 pr-2 text-right font-mono">{r.value}</td>
                  <td className="py-1 text-right text-xs text-muted">{r.place ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">These are the readings all {R.rules.length} tested rules use, from month-end prices with payouts folded in. Facts about the past: most rules built on them failed their test, so a reading on its own says nothing about what comes next.</p>
        </Fold>
      )}
      <p className="mt-1 text-xs text-muted">
        {R.rules.length} rules were tested together; {passed.length} cleared the bar{sellPassed === 0 ? ", and no sell rule did, so the site names no sell targets from rules" : ""}. Passed on history only; flags are not yet proven forward.{correctionSentence(R.registerId)} {RULE_CAVEATS[0]}
      </p>
    </div>
  );
}

/** Every tested rule with its verdict and figures, passed or not. */
export function RuleSweepTable() {
  const fetchForward = useServerFn(loadRuleForwardView);
  const [forward, setForward] = useState<RuleForward | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetchForward()
      .then((v) => alive && setForward(v))
      .catch(() => alive && setForward(null));
    return () => {
      alive = false;
    };
  }, [fetchForward]);
  const fwd = (id: string) => {
    const f = forward?.rules[id];
    if (!f || !f.graded) return "none yet";
    return `${pc(f.meanGap, 2)} over ${f.graded} ${f.graded === 1 ? "month" : "months"}`;
  };
  const buy = R.rules.filter((r) => r.side === "buy"), sell = R.rules.filter((r) => r.side === "sell");
  const table = (rows: typeof R.rules[number][], side: "buy" | "sell") => (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th className="py-1 pr-2 font-normal">Rule</th>
            <th className="py-1 pr-2 font-normal">Verdict</th>
            <th className="py-1 pr-2 text-right font-normal">Gap a month, first half</th>
            <th className="py-1 pr-2 text-right font-normal">Second half</th>
            <th className="py-1 pr-2 text-right font-normal">Last 5 years</th>
            <th className="py-1 pr-2 text-right font-normal">{side === "buy" ? "Flagged that beat" : "Flagged that trailed"}</th>
            <th className="py-1 pr-2 text-right font-normal">Stocks flagged</th>
            <th className="py-1 text-right font-normal">Forward gap a month</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-border align-top">
              <td className="py-1 pr-2">{r.label}{wordIs(r.verdict, "passNoEdgeVoid", "PASS") && SURVIVOR_PRONE.has(r.id) && <span className="text-xs text-muted"> (most flattered by missing failed companies)</span>}</td>
              <td className="py-1 pr-2"><Pill tone={wordIs(r.verdict, "passNoEdgeVoid", "PASS") ? "accent" : "muted"}>{wordIs(r.verdict, "passNoEdgeVoid", "PASS") ? "Passed on history" : wordIs(r.verdict, "passNoEdgeVoid", "VOID") ? "Void" : "No edge"}</Pill></td>
              <td className="py-1 pr-2 text-right font-mono">{pc(r.gap.first, 2)}</td>
              <td className="py-1 pr-2 text-right font-mono">{pc(r.gap.second, 2)}</td>
              <td className="py-1 pr-2 text-right font-mono">{pc(r.gap.last5, 2)}</td>
              <td className="py-1 pr-2 text-right font-mono">{share(r.hitRate)}</td>
              <td className="py-1 pr-2 text-right font-mono">{forward?.rules[r.id]?.flaggedNow ?? r.avgFlagged}</td>
              <td className="py-1 text-right font-mono">{fwd(r.id)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Buy and sell rules, tested together</h2>
        <Pill tone="muted">{R.passed.buy.length} of {buy.length} buy rules passed, {R.passed.sell.length} of {sell.length} sell rules</Pill>
      </div>
      <p className="mt-2 text-sm">
        {R.rules.length} rules written down before any was run, tested on month-end prices from {R.from.slice(0, 4)} to {R.to.slice(0, 4)}. A rule passes only if it was ahead by 2 standard errors in both halves and beat what the luckiest of {R.rules.length} rules scored on shuffled returns. {R.passed.buy.length} buy rules passed. {R.passed.sell.length === 0 ? "No sell rule passed: stocks the sell rules flagged did not go on to trail the average stock, so the site names no sell targets from rules." : `${R.passed.sell.length} sell rules passed.`}
      </p>
      <p className="mt-2 text-sm">
        Read the passes with care. In every passing rule fewer than half of the flagged stocks beat the average stock; the gap came from a few very large winners. Three of the four passes pick wild or fallen stocks, which is exactly where the missing failed companies flatter the result most. A stock flagged by these rules lost to the average more often than it won.
      </p>
      <Fold summary="Buy rules" hint={`${buy.length} tested`} className="mt-3" inset>{table(buy, "buy")}</Fold>
      <Fold summary="Sell rules" hint={`${sell.length} tested`} className="mt-2" inset>{table(sell, "sell")}</Fold>
      <div className="mt-3 space-y-1 text-xs text-muted">
        <p>Gap: for a buy rule, the flagged stocks' return the next month less a 0.10% trading cost, minus the average stock's; for a sell rule, the average stock's return minus the flagged stocks'. At the plain bar (2 standard errors in both halves) {R.plainPasses} rules pass; on shuffled returns {share(R.shuffleAnyPlain)} of runs had any rule pass it.</p>
        <p>
          Forward record: {forward === undefined ? "loading." : forward === null ? "did not load." : forward.firstMonth ? `every rule's flags have been stored at each month-end since ${forward.firstMonth}, before the next month's prices existed, and graded a month later.` : "nothing stored yet. Every rule's flags are stored at each month-end from the next one, before the following month's prices exist, and graded a month later."} A passed rule keeps its flag only if its forward gap is above zero after 24 graded months.
        </p>
        {RULE_CAVEATS.map((c) => <p key={c}>{c}</p>)}
        <p>Register entry {R.registerId}.</p>
      </div>
    </section>
  );
}
