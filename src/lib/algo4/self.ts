// algo4 (the learning engine, round 4 of 175): the self-model's notes for this slice, pure: what the engine stopped
// repeating, how sure it is of an ordinary day, and where its closing line value cannot see and why. It proposes only.
//
// IMPORTS: types only, so the node test runs this file.
import type { SelfNote } from "../algo3/self.ts";
import type { Replay, StoredQ } from "./conformal.ts";
import type { censoring, forwardCountsV2 } from "./clv2.ts";

type Search = { tries: number; repeats: Array<{ key: string; kind: string }>; worthALook: number } | null;

export function selfNotes4(input: { search: Search; conformal: { replay: Replay[]; tonight: StoredQ[] }; censor: ReturnType<typeof censoring> | null; clv2: ReturnType<typeof forwardCountsV2> }): SelfNote[] {
  const out: SelfNote[] = [];
  const { search, conformal, censor, clv2 } = input;
  if (search) {
    const by = new Map<string, number>();
    for (const r of search.repeats) by.set(r.kind, (by.get(r.kind) ?? 0) + 1);
    out.push({ kind: "own record", look: `${search.repeats.length} cuts skipped as repeats, ${search.tries} scored, ${search.worthALook} worth a look`, why: `skipped before any held-out row was read: ${[...by].map(([k, n]) => `${k} ${n}`).join(", ") || "none"}` });
    if (search.worthALook === 0) out.push({ kind: "attention", look: "transforms of our own chance are used up on this history", why: "every cut either repeats an idea already under test or does not help on held-out days; a new idea needs an input our chance does not use (role news, the station's own centre)" });
  }
  for (const q of conformal.tonight) {
    const r = conformal.replay.find((x) => x.group === q.group && x.level === "unit" && x.nominal === 0.8);
    const spoke = q.q["80"] != null;
    const off = r?.covered != null && Math.abs(r.covered - 0.8) > 0.1;
    out.push({
      kind: "uncertainty", look: spoke ? `${q.group}: an ordinary ${q.group === "Weather" ? "station" : "stat"}-day's gap lies within ${(q.q["80"] as number).toFixed(2)} expected spreads of what the price implies (80%)` : `${q.group}: no interval yet`,
      why: `${q.calUnits} units on ${q.calDays} due days${r?.covered != null ? `; on held-out history the 80% interval covered ${Math.round(r.covered * 1000) / 10}% of ${r.units}${off ? ": do not trust its level here" : ""}` : ""}`,
    });
  }
  if (censor && censor.oneWrite > 0) {
    out.push({
      kind: "blind spot", look: `Props: ${censor.oneWrite} history contracts have one write before kickoff; ${censor.laterRung} were replaced on the board by another rung`,
      why: `only ${censor.knownDirection} of the replaced show a price move; the rest were early quotes away from even that a nearer rung replaced, so their later prices are unknown, not large. From now on the board read keeps them (props-offline)`,
    });
  }
  if (clv2.started > 0 && (clv2.share ?? 0) < 0.9) out.push({ kind: "blind spot", look: `Props closing line value v2 sees ${clv2.withClose} of ${clv2.started} started contracts since ${clv2.since.slice(0, 10)}`, why: "its entry expects at least 90%: check the props-offline rows" });
  return out;
}
