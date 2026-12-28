// algo6 (the learning engine, round 6 of 175): the self-model's notes for this slice, pure: which kinds of idea have
// passed, whether any of the engine's own proposals has been judged, buys7's record and impossible company figures.
//
// IMPORTS: types only, so the node test runs this file.
import type { SelfNote } from "../algo3/self.ts";
import type { KindLine } from "./kinds.ts";
import type { InputsLine, ListLine } from "./watch.ts";

/** The engine's own proposals, counted apart from the builders' tests. */
export type Proposals = { made: number; cleared: number; registered: number; judged: number };

export function selfNotes6(input: { kinds: KindLine[]; proposals: Proposals; list: ListLine; inputs: InputsLine[] }): SelfNote[] {
  const { kinds, proposals: p, list, inputs } = input;
  const out: SelfNote[] = [];
  const said = (k: KindLine) => `${k.history.passed + k.forward.passed} of ${k.history.judged + k.forward.judged}`;
  const tried = kinds.filter((k) => k.history.judged + k.forward.judged > 0);
  const best = tried.filter((k) => k.history.passed + k.forward.passed > 0).sort((a, b) => b.passShare - a.passShare)[0];
  const none = tried.filter((k) => k.history.passed + k.forward.passed === 0);
  const forward = kinds.reduce((a, k) => a + k.forward.judged, 0);
  if (best) out.push({ kind: "attention", look: `ideas of the kind "${best.kind}" first: ${said(best)} judged passed`, why: `${Object.entries(best.byGroup).map(([g, v]) => `${g} ${v}`).join(", ")}; the true share is between ${Math.round(best.ci95[0] * 100)}% and ${Math.round(best.ci95[1] * 100)}% (95%). ${forward ? `${forward} of them judged forward` : "All judged on history, a study's variants one by one: none forward yet"}` });
  if (none.length) out.push({ kind: "own record", look: `kinds that have never passed: ${none.map((k) => `${k.kind} (${said(k)})`).join(", ")}`, why: "few tries each, so this orders attention and rules nothing out" });
  out.push({ kind: "own record", look: p.judged ? `${p.judged} of its own ${p.made} proposals judged` : `none of its own ${p.made} proposals has been judged`, why: `${p.cleared} cleared the skeptic, ${p.registered} registered: an idea of the engine is judged only after a builder registers it and its date comes` });
  if (list.flags.length) out.push({ kind: "blind spot", look: `stock record "${list.name}": ${list.flags.join(", ")}`, why: `${list.written} lists written, newest ${list.newest ?? "none"}, next due with the session of ${list.nextDue}` });
  for (const r of inputs.filter((x) => x.flagged)) out.push({ kind: "blind spot", look: `stock record "${r.name}": inputs look impossible for ${r.flagged} of ${r.checked} companies checked`, why: `${Object.entries(r.by).map(([k, n]) => `${k} ${n}`).join(", ")}: ${r.symbols.join(", ")}${r.flagged > r.symbols.length ? " and others" : ""}. The list is not changed; its own track decides` });
  return out;
}
