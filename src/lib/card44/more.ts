// card44: what stands behind "Show me more" on a card, as words, in the parts and the order the page draws them (CardMore in
// components/bet-cards.tsx). It is put down once, when a card is first shown, so that a later change of our words does not change an
// old card. more.test.ts holds these words to the drawn card for every switch. Pure.
import { KNOW_LABEL, knowOf, knowWords } from "../card15/know.ts";
import { madeUpRun, RUN_LABEL, runCaption, runChance, WINTER_LABEL, winterWords } from "../card18/winter.ts";
import { partsOf, runEasy, winterEasy } from "../card20/card-words.ts";
import { withEnd } from "../card33/ends.ts";
import type { Card } from "../kpm157/card.ts";
import { isNba } from "../kpm157/kinds.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { moreOf, type More } from "../kpm157/words.ts";

export type Section = { group: string | null; lines: More[] };
type View = Pick<CardsView, "soFar" | "coinsSoFar" | "nbaSoFar" | "wxSoFar" | "linesSoFar" | "ends" | "rules" | "winter" | "know" | "easy">;

export function sectionsOf(card: Card, view: View, now: number): Section[] {
  const all = moreOf(card, now, card.coin ? (view.coinsSoFar ?? null) : isNba(card.kind) ? (view.nbaSoFar ?? null) : card.weather ? (view.wxSoFar ?? null) : card.line ? (view.linesSoFar ?? null) : view.soFar, null);
  const end = view.ends ? withEnd(card, all, view.rules, now) : null, more = end?.rest ?? all, done = card.state === "DONE";
  const run = view.winter ? madeUpRun(runChance(card)) : null, caption = run ? (view.easy ? runEasy(runCaption(run), card) : runCaption(run)) : null;
  // The small picture of made-up bets is left out; the line under it is kept.
  const said = (m: More): More => (caption && m.label === RUN_LABEL ? { label: m.label, text: `${m.text} ${caption}` } : m);
  const winter: More[] = view.winter ? [{ label: WINTER_LABEL, text: view.easy ? winterEasy(card.kind) : winterWords(card.kind) }] : [];
  const know: More[] = view.know ? [{ label: KNOW_LABEL, text: knowWords(knowOf(card.kind)) }] : [];
  if (!view.easy) return [{ group: null, lines: [...(end ? [...end.first, end.rule] : []), ...more, ...winter, ...know].map(said) }];
  const parts = partsOf(card, more, view.rules, now).map((p): Section => ({ group: p.group, lines: !end ? p.lines : done ? p.lines.filter((m) => m.label !== end.rule.label) : p.lines.map((m) => (m.label === end.rule.label ? end.rule : m)) })).filter((p) => !end || p.lines.length > 0);
  return [
    ...(end ? [{ group: null, lines: [...end.first, ...(done ? [end.rule] : [])] }] : []),
    ...parts.map((p) => ({ group: p.group, lines: [...p.lines, ...(p.group === "What could go wrong" ? winter : []), ...(p.group === "When we check" ? know : [])] })),
  ].map((p) => ({ ...p, lines: p.lines.map(said) }));
}
