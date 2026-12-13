// One event, many copies: the 8-K, the company's release, and the news stories that repeat it. foldEvents keeps one
// CatalystEvent per (stock, type) within a day of each other, reading from the best source and listing the rest.
import type { CatalystEvent, Identified, SourceKind } from "./types.ts";

/** Which copy to believe: a filing over the company's own release, a release over a news story, an announcement over a reaction story. */
export const SOURCE_RANK: Record<SourceKind, number> = { filing: 5, halt: 5, registry: 4, calendar: 4, press: 3, regulator: 3, news: 1 };
const rank = (e: Identified) => SOURCE_RANK[e.sourceKind] * 2 + (e.echo ? 0 : 1);

const dayNumber = (day: string | null) => (day ? Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) : NaN);

/** Fold copies. Items with no stock are never folded with each other (there is nothing to say they are the same event). */
export function foldEvents(items: readonly Identified[]): CatalystEvent[] {
  const out: CatalystEvent[] = [];
  const open = new Map<string, CatalystEvent>();
  const sorted = [...items].sort((a, b) => (a.day ?? "").localeCompare(b.day ?? "") || rank(b) - rank(a));
  for (const item of sorted) {
    const group = item.symbol ? `${item.symbol}|${item.type}` : null;
    const prior = group ? open.get(group) : undefined;
    const near = prior && Math.abs(dayNumber(item.day) - dayNumber(prior.sources[prior.sources.length - 1].day)) <= 1;
    if (prior && near) {
      prior.sources.push({ kind: item.sourceKind, id: item.sourceId, day: item.day });
      if (rank(item) > rank(prior)) {
        const { key, sources } = prior;
        Object.assign(prior, item, { key, sources, magnitude: { ...prior.magnitude, ...item.magnitude } });
      } else {
        prior.magnitude = { ...item.magnitude, ...prior.magnitude };
        if (prior.subtype === "" || prior.subtype === "echo") { prior.subtype = item.subtype || prior.subtype; if (prior.direction === "unknown") prior.direction = item.direction; }
      }
      continue;
    }
    const event: CatalystEvent = { ...item, key: `${item.symbol ?? "-"}|${item.type}|${item.day ?? "-"}|${group ? "" : item.sourceId}`, sources: [{ kind: item.sourceKind, id: item.sourceId, day: item.day }] };
    out.push(event);
    if (group) open.set(group, event);
  }
  return out;
}
