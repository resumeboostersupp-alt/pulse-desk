// algo3 (the learning engine, round 3 of 175): the self-model's new notes, pure (owner 12-26 night: a self-aware engine
// in the engineering sense: what it got wrong, how sure it is, where it is blind, what it looks at next and why). Built
// from tonight's CLV, skeptic and edge blocks; each note carries its evidence. It proposes only.
//
// IMPORTS: none of the engine's servers, so the node test runs this file.
type Stats = { n: number; days: number; mean: number | null; ci95: [number | null, number | null] | null };
type Clv = { contracts: number; noClose: Record<string, number>; table: Array<{ group: string; cell: string; who: string; stats: Stats }>; history: Array<{ group: string; units: number; ties: number; agree: number | null; t: number | null; days: number }> };
type Skeptic = { proposals: number; clears: number; failedBy: Record<string, number>; verdicts: Array<{ key: string; verdict: string; failed: string[]; overlap: { why: string } }> };
type Edge = Array<{ who: string; group: string; cell: string; label: string }>;

export type SelfNote = { kind: "attention" | "blind spot" | "uncertainty" | "own record"; look: string; why: string };

export function selfNotes(input: { clv: Clv; skeptic: Skeptic; edge: Edge }): SelfNote[] {
  const out: SelfNote[] = [];
  const { clv, skeptic, edge } = input;
  // (a) its own record: what the skeptic says about the engine's own ideas.
  if (skeptic.proposals > 0) {
    const rule = skeptic.verdicts.filter((v) => /learning rule/.test(v.overlap.why)).length;
    out.push({
      kind: "own record",
      look: `${skeptic.clears} of ${skeptic.proposals} of its own proposals clear the skeptic`,
      why: `failed checks: ${Object.entries(skeptic.failedBy).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}; ${rule} repeat a member of the registered learning rule, which already tests that correction forward`,
    });
    if (skeptic.clears === 0 && rule >= skeptic.proposals / 2) out.push({ kind: "attention", look: "stop treating calibration cuts as new ideas", why: `${rule} of ${skeptic.proposals} proposals are the learning rule's own temper or recal correction seen through a cut; the gap to the price is resolution, so the next ideas need inputs ours does not use (role news, the station's own centre)` });
  }
  // (b) uncertainty: CLV history agreement, said with its t and the number of days.
  for (const h of clv.history) {
    if (h.agree == null) continue;
    const sure = h.t != null && Math.abs(h.t) >= 2;
    out.push({ kind: "uncertainty", look: `${h.group}: CLV sign agreed with our Brier gap on ${Math.round(h.agree * 100)}% of ${h.units - h.ties} units (history, before 2026-12-28)`, why: `t ${h.t} on ${h.days} due days: ${sure ? (h.agree < 0.5 ? "a move toward ours came before WORSE outcomes more often than not; CLV must not be read as a good sign here until the registered looks say otherwise" : "CLV and the gap move together on history") : "not distinguishable from a coin on history"}; the registered forward looks decide` });
  }
  // (c) blind spots: contracts CLV cannot see (one write before the start).
  const withClose: Record<string, number> = {};
  for (const t of clv.table) if (t.who === "ours" && t.cell === "all") withClose[t.group] = t.stats.n;
  for (const [g, n] of Object.entries(clv.noClose).sort((a, b) => b[1] - a[1])) {
    const w = withClose[g] ?? 0;
    if (n >= 20 && n >= w) out.push({ kind: "blind spot", look: `${g}: ${n} contracts have no close (one write before the start); ${w} with our chance have one`, why: "CLV is blind where the ledger writes a contract once; a later write (or another store) would be a new registered rule" });
  }
  // (d) edge: say plainly where no edge is proven.
  const proven = edge.filter((e) => e.label === "proven-edge");
  out.push({ kind: "attention", look: proven.length ? `proven edge: ${proven.map((e) => `${e.who} ${e.group} ${e.cell}`).join("; ")}` : "no cell has a proven edge over the price", why: `${edge.filter((e) => e.label === "no-edge").length} cells have enough rows and no edge; ${edge.filter((e) => e.label === "too-little-data").length} have too little data or a test still running` });
  return out;
}
