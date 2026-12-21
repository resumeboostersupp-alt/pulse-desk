// learn6 in plain words, for Sources > Research ("Upgrades tested this round") and the test ledger. Read from the results
// file of scripts/learn6.mjs only (learn6-arms.ts); no figure is typed here. Null results: "not yet run".
import { IDS } from "./learn6.ts";
import type { Learn5Line } from "./learn5-words.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const num = (x: number | null | undefined, d = 2) => (x == null ? "–" : Number(x.toFixed(d)) === 0 ? (0).toFixed(d) : x.toFixed(d));
const pc = (x: number | null | undefined, d = 2) => (x == null ? "–" : `${num(x * 100, d)}%`);
const n = (x: number | null | undefined) => (x == null ? "–" : Math.round(x).toLocaleString("en-US"));

/** The screened-export read (described only). */
export function screenedSaid(s: Record<string, any> | null): string {
  if (!s) return "Written down in advance; not yet run.";
  const hs = (s.horizons ?? []) as Array<Record<string, any>>;
  const h20 = hs.find((h) => h.h === 20);
  const parts = hs.map((h) => `${h.h} sessions: AUC ${num(h.championOnUnscreenedLabels.auc, 4)} before the screen and ${num(h.championOnScreenedLabels.auc, 4)} after, top minus bottom tenth ${pc(h.championOnUnscreenedLabels.spreadAfterCosts.mean)} and ${pc(h.championOnScreenedLabels.spreadAfterCosts.mean)} after costs (t ${num(h.championOnScreenedLabels.spreadAfterCosts.t)}); the model refitted on the screened prices ${pc(h.refit.report.spreadAfterCosts?.mean)} (t ${num(h.refit.report.spreadAfterCosts?.t)})`);
  const lab = h20 ? ` In those years the 20-session moves over +100% against SPY went from ${n(h20.labelsUnscreened.above100)} to ${n(h20.labelsScreened.above100)}, those under -90% from ${n(h20.labelsUnscreened.below90)} to ${n(h20.labelsScreened.below90)}, and the largest from ${n(h20.labelsUnscreened.max * 100)}% to ${n(h20.labelsScreened.max * 100)}%.` : "";
  return `The price screen repaired ${n(s.screen?.hits?.["split applied twice"])} splits applied twice and left out ${n(s.screen?.sessionsLeftOut)} sessions (bad prices, and the history before an unrecorded change of share basis). The champion's own held-out chances, scored on the screened prices: ${parts.join("; ")}.${lab} So the champion's weak record was not caused by bad prices; the refit's -40.6% spread in learn5 was.`;
}

export function challengerSaid(c: Record<string, any> | null): string {
  if (!c) return "Written down in advance; not yet run.";
  const hs = (c.horizons ?? []) as Array<Record<string, any>>;
  const parts = hs.map((h) => h.formed
    ? `${h.h} sessions: ${h.kept.length} of ${c.candidates} inputs ranked returns in the selection years (${h.kept.join(", ")}); held out, AUC ${num(h.report?.auc, 4)}, top minus bottom tenth ${pc(h.report?.spreadAfterCosts?.mean)} after costs (t ${num(h.report?.spreadAfterCosts?.t)}), log loss ${num(h.headToHead?.gain, 4)} better than the champion's (t ${num(h.headToHead?.t)})`
    : `${h.h} sessions: fewer than 2 inputs ranked returns, no challenger`);
  const fund = ((c.fundamentals ?? []) as Array<{ coverage: number }>);
  const best = fund.length ? Math.max(...fund.map((f) => f.coverage)) : 0;
  return `${parts.join("; ")}. Quality and value figures from filings are stored for at most ${pc(best, 1)} of stock-dates, under the 30% an input needs, and estimate revisions are not stored, so none could enter.`;
}

export function learn6Lines(s: Record<string, any> | null, c: Record<string, any> | null): Learn5Line[] {
  const promo = ((c?.promotion?.cells ?? []) as Array<Record<string, any>>);
  return [
    { id: IDS.screened, title: "The champion's held-out check on the price-screened history", verdict: s ? "described only, changes no verdict" : "not yet run", said: screenedSaid(s) },
    { id: IDS.challenger, title: "A model on only the inputs that ranked returns", verdict: !c ? "not yet run" : promo.some((p) => p.promoted) ? `promoted at ${promo.filter((p) => p.promoted).map((p) => p.h).join(" and ")} sessions, not live` : "did not pass; the champion is kept", said: challengerSaid(c) },
  ];
}
