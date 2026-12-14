// Entity resolution for sentiment4 stage c: which listed companies, coins and markets a headline is ABOUT, across a
// whole universe at once. Pure. Built on sentiment-core's single-asset matcher (relevance.ts: companyEntity, coinEntity,
// macroEntity, relevanceOf), adding what a universe-wide pass needs:
//   groups     share classes and dual listings are ONE entity (GOOG + GOOGL = Alphabet; BRK.A + BRK.B = Berkshire)
//   renames    a former name maps to the current entity, only for headlines dated after... never: a former name is kept
//              as an alias because old and new stories both use it ("Facebook" for Meta, "Square" for Block)
//   ordinary   common-word tickers (ALL, IT, NOW, ON, A, T) match only in listing form: "(ALL)", "$ALL", "NYSE: ALL"
//              (companyEntity already refuses them bare)
//   ambiguity  when the same matched words name two different entities ("Delta" for Delta Air Lines and Delta Apparel),
//              both are DROPPED, never guessed
// A token index keeps it fast: an entity is tried only when the headline shares a word with one of its names.
import { coinEntity, companyEntity, relevanceOf, type EntityProfile, type Level } from "../sentiment-core/relevance.ts";

export const ENTITY_VERSION = 1;
export type UniverseRow = { symbol: string; name: string; kind?: "equity" | "crypto" };
export type Resolved = { entity: string; symbols: string[]; level: Level; matched: string; at: number };

/** Share classes and dual listings: every symbol in a group resolves to the group's first symbol. */
export const GROUPS: readonly (readonly string[])[] = [["GOOGL", "GOOG"], ["BRK.B", "BRK.A"], ["FOXA", "FOX"], ["NWSA", "NWS"], ["LBRDK", "LBRDA"], ["UA", "UAA"], ["Z", "ZG"], ["LEN", "LEN.B"], ["HEI", "HEI.A"], ["BF.B", "BF.A"]];
/** Former and other names headlines use, by the entity's lead symbol. */
export const RENAMES: Readonly<Record<string, readonly string[]>> = {
  META: ["Facebook"], XYZ: ["Square", "Block Inc"], GOOGL: ["Google", "Alphabet"], MSTR: ["MicroStrategy", "Strategy Inc"], PARA: ["ViacomCBS"], WBD: ["Warner Bros. Discovery", "WarnerMedia"], RTX: ["Raytheon"], ELV: ["Anthem"], CI: ["Cigna"], CVS: ["CVS Health", "Aetna"], ORCL: ["Oracle"], LIN: ["Linde"], DELL: ["Dell"], X: ["U.S. Steel", "US Steel"], CHTR: ["Charter Communications", "Spectrum"], BKNG: ["Booking Holdings", "Priceline"],
};

const groupOf = new Map<string, string>(GROUPS.flatMap((g) => g.map((s) => [s, g[0]] as const)));
export const leadSymbol = (symbol: string): string => groupOf.get(symbol.toUpperCase().replace(/-/g, ".")) ?? symbol.toUpperCase().replace(/-/g, ".");

type Entry = { id: string; symbols: string[]; profile: EntityProfile; tokens: string[] };
export type EntityIndex = { entries: Entry[]; byToken: Map<string, number[]> };

const tokensOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9&.$]+/g, " ").split(" ").map((w) => w.replace(/^\$/, "").replace(/\.$/, "")).filter((w) => w.length >= 1);

/** Builds the index once per universe. */
export function buildIndex(universe: readonly UniverseRow[]): EntityIndex {
  const byLead = new Map<string, { symbols: string[]; name: string; kind: "equity" | "crypto" }>();
  for (const r of universe) {
    const lead = r.kind === "crypto" ? r.symbol.toUpperCase() : leadSymbol(r.symbol);
    const cur = byLead.get(lead);
    if (cur) cur.symbols.push(r.symbol.toUpperCase());
    else byLead.set(lead, { symbols: [r.symbol.toUpperCase()], name: r.name, kind: r.kind ?? "equity" });
  }
  const entries: Entry[] = [];
  for (const [lead, v] of byLead) {
    const extra = [...(RENAMES[lead] ?? [])];
    const profile = v.kind === "crypto" ? coinEntity(lead, v.name) : companyEntity(lead, v.name, extra);
    // Every class symbol may also appear in listing form ("(GOOG)"): add the other classes' listing matchers.
    if (v.kind !== "crypto") for (const s of v.symbols) if (s !== lead) profile.res.push(...companyEntity(s, v.name).res.filter((re) => re.source.includes(s.replace(/\./g, "\\."))));
    const words = new Set<string>([...v.symbols.map((s) => s.toLowerCase()), ...tokensOf(v.name), ...extra.flatMap(tokensOf), ...tokensOf(profile.short)]);
    entries.push({ id: lead, symbols: v.symbols, profile, tokens: [...words].filter((w) => w.length >= 1) });
  }
  const byToken = new Map<string, number[]>();
  entries.forEach((e, i) => {
    for (const t of e.tokens) {
      if (!byToken.has(t)) byToken.set(t, []);
      byToken.get(t)!.push(i);
    }
  });
  return { entries, byToken };
}

/** Every entity the headline names, with its level; matches whose words name two or more entities are dropped. */
export function resolve(index: EntityIndex, title: string, snippet: string | null = null): Resolved[] {
  const cand = new Set<number>();
  for (const t of tokensOf(`${title} ${snippet ?? ""}`)) for (const i of index.byToken.get(t) ?? []) cand.add(i);
  const hits: Resolved[] = [];
  for (const i of cand) {
    const e = index.entries[i];
    const r = relevanceOf(title, snippet, e.profile);
    if (r.level === "unrelated" || !r.matched) continue;
    hits.push({ entity: e.id, symbols: e.symbols, level: r.level, matched: r.matched, at: r.at });
  }
  // A longer name over the same words wins ("Delta Air Lines" over "Delta" at the same place).
  const longest = hits.filter((h) => h.at < 0 || !hits.some((o) => o !== h && o.at === h.at && o.matched.length > h.matched.length && o.matched.toLowerCase().startsWith(h.matched.toLowerCase())));
  // Ambiguity: the same words (case-insensitive) claimed by two entities.
  const by = new Map<string, Resolved[]>();
  for (const h of longest) {
    const k = h.matched.toLowerCase().replace(/^\$|['’]s$/g, "");
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push(h);
  }
  return [...by.values()].filter((g) => g.length === 1).flat().sort((a, b) => a.entity.localeCompare(b.entity));
}
