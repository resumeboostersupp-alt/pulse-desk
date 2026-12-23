// outside1: the ladder of one board card (the Kalshi, Polymarket and both-exchanges boards). Pure.
// Focus: the stored outside view's outcome when another venue or a forecast prices one of the card's outcomes; else the
// market's pick (the side the price puts first), so the figure sits beside the pick it is about. outside3: the card's
// family, and the disagreement sentence when the two forecasting views disagree by more than their own error. The base rate for a
// side priced q is the class rate for q (both sides of every settled bet are counted, so a No side reads its own band).
import type { EventCard } from "../bet-value.ts";
import type { ViewRow } from "../bet-outside/view-board.ts";
import { costOf } from "../bet-outside/outside-view.ts";
import { familyOf, ladderOf, type BaseRates, type Ladder } from "./ladder.ts";
import { addedRecordLine, passesFor } from "./ladder-record.ts";
import { disagreeLine, disagreeOf } from "../outside3/record.ts";

export function cardLadder(c: Pick<EventCard, "venue" | "title" | "exclusive" | "outcomes" | "outcomeCount" | "pick">, row: ViewRow | undefined, rates: BaseRates | null, categoryOf: (id: string) => string, now: number): Ladder {
  const viewed = row && row.chance != null && row.sources > 0 ? c.outcomes.find((o) => o.id === row.outcomeId) : undefined;
  let focus: { id: string; label: string; price: number | null; bid: number | null; ask: number | null } | null = null;
  if (viewed) focus = { id: viewed.id, label: viewed.label, price: viewed.price, bid: viewed.bid, ask: viewed.ask };
  else if (c.pick) {
    const o = c.outcomes.find((x) => x.id === c.pick!.marketId);
    const yes = c.pick.side === "yes";
    focus = { id: c.pick.marketId, label: c.pick.label, price: c.pick.chance, bid: o ? (yes ? o.bid : o.ask != null ? 1 - o.ask : null) : null, ask: o ? (yes ? o.ask : o.bid != null ? 1 - o.bid : null) : null };
  } else if (c.outcomes[0]) {
    const o = c.outcomes[0];
    focus = { id: o.id, label: o.label, price: o.price, bid: o.bid, ask: o.ask };
  }
  const category = focus ? categoryOf(focus.id) : "";
  const f = focus;
  const family = familyOf(category, c.title);
  const l = ladderOf({
    venue: c.venue,
    family,
    outcome: f ? { id: f.id, label: f.label, price: f.price, category } : null,
    view: viewed && row ? { chance: row.chance, sources: row.sources, at: row.at, cost: row.cost, beyond: row.beyond, proxies: row.proxies, stale: row.stale } : null,
    rates,
    field: c.exclusive && c.outcomeCount >= 2 ? { n: c.outcomeCount } : null,
    passes: passesFor,
    added: addedRecordLine,
    cost: f ? (sign) => costOf(c.venue, { id: f.id, label: f.label, price: f.price, bid: f.bid, ask: f.ask }, sign).cost : undefined,
    now,
  });
  // outside3 (register 2026-12-22-outside3-disagreement): say so plainly when the two forecasting views disagree.
  const a = l.rungs.find((r) => r.id === "a");
  const b = l.rungs.find((r) => r.id === "c");
  const d = a && b ? disagreeOf(a.chance, b.chance, b.n) : null;
  return { ...l, family, ...(d && a && b ? { disagree: disagreeLine(a.name, a.chance!, b.chance!, d) } : {}) };
}
