// buys2: what the two company-figure results say, in words made from the stored results (no figure is typed here).
/* eslint-disable @typescript-eslint/no-explicit-any */
const pts = (x: number) => `${Math.abs(x * 100).toFixed(1)} points`;
const side = (x: number) => (x >= 0 ? "ahead of" : "behind");

export function revenueSaid(r: Record<string, any> | null): string {
  if (!r) return "Written down in advance with its expected answer (does not pass); not run yet.";
  const cells = (r.cells as any[]).map((c) => {
    const d = c.confirmation.d, g = c.confirmation.g;
    return `${c.h} sessions: ${pts(d.mean)} ${side(d.mean)} SPY (t ${d.t.toFixed(1)}) and ${pts(g.mean)} ${side(g.mean)} other liquid companies (t ${g.t.toFixed(1)}) over ${c.confirmation.dates} dates in ${d.blocks} separate stretches from 2019, ${Math.round(c.confirmation.hit * 100)} in 100 beat SPY against ${Math.round(c.confirmation.baseHit * 100)} in 100 of any liquid company; ${c.verdict}`;
  });
  return `Buying liquid companies whose reported revenue is up at least 10% and speeding up, after costs. ${cells.join(". ")}. They did a little better than the average liquid company, which is not clear of chance once every idea tried is counted, and they did not beat SPY, so this is no BUY reason. Today's listings only.`;
}

export function learn7Said(r: Record<string, any> | null): string {
  if (!r) return "Registered; not run yet.";
  const h = (r.horizons as any[]).map((x) => `${x.h} sessions: its picks against its avoids came to ${(x.report.spreadAfterCosts.mean * 100).toFixed(2)}% after costs (t ${x.report.spreadAfterCosts.t.toFixed(1)}, ${x.report.dates} dates), and its chances were no clearer than the current model's (t ${x.headToHead.t.toFixed(1)})`);
  return `A stock model given the companies' own quality and value figures does not replace the current one. ${h.join(". ")}. The current model stays.`;
}
