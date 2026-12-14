import { freshLevel } from "./freshness.ts";
/**
 * The dashboard layout (UI round 5, 2026-12-08; owner: "an enterprise grade dashboard"). Each tab's cards sit on a
 * 12-column grid from 1280 px; a reader can widen, narrow or fold any card and pin it to "My desk", and the site
 * remembers that in this browser (localStorage) per tab. Pure data and pure functions, so the rules are tested in node
 * (desk-layout.test.ts). Nothing here reads or changes a figure: it only says where a card sits and how wide it is.
 */

/** Card widths on the 12-column grid: a third, half, two thirds, full. */
export const SPANS = [4, 6, 8, 12] as const;
export type Span = (typeof SPANS)[number];

export type CardPref = { span?: Span; collapsed?: boolean };
/** tab id → card id → the reader's choice for that card. */
export type Layout = Record<string, Record<string, CardPref>>;

export const LAYOUT_KEY = "pulse-desk-layout-v1";
export const DENSITY_KEY = "pulse-desk-density";
export const MY_DESK_KEY = "pulse-desk-mydesk-v1";

export type Density = "compact" | "comfortable";

const isSpan = (x: unknown): x is Span => typeof x === "number" && (SPANS as readonly number[]).includes(x);
const ID = /^[a-z0-9][a-z0-9.:_-]{0,63}$/i;

/** A stored layout read back safely: anything malformed is dropped, never thrown. */
export function readLayout(raw: string | null | undefined): Layout {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const out: Layout = {};
  for (const [tab, cards] of Object.entries(parsed as Record<string, unknown>)) {
    if (!ID.test(tab) || !cards || typeof cards !== "object" || Array.isArray(cards)) continue;
    for (const [card, pref] of Object.entries(cards as Record<string, unknown>)) {
      if (!ID.test(card) || !pref || typeof pref !== "object") continue;
      const p = pref as Record<string, unknown>;
      const clean: CardPref = {};
      if (isSpan(p.span)) clean.span = p.span;
      if (p.collapsed === true) clean.collapsed = true;
      if (Object.keys(clean).length) (out[tab] ??= {})[card] = clean;
    }
  }
  return out;
}

/** The layout with one card's choice changed; an empty choice removes the card's entry. Never mutates. */
export function setCardPref(layout: Layout, tab: string, card: string, change: Partial<CardPref>): Layout {
  const was = layout[tab]?.[card] ?? {};
  const next: CardPref = { ...was, ...change };
  if (!isSpan(next.span)) delete next.span;
  if (next.collapsed !== true) delete next.collapsed;
  const cards = { ...(layout[tab] ?? {}) };
  if (Object.keys(next).length) cards[card] = next;
  else delete cards[card];
  const out = { ...layout };
  if (Object.keys(cards).length) out[tab] = cards;
  else delete out[tab];
  return out;
}

/** The width a card takes: the reader's choice, else the card's own default, else full width. */
export function spanOf(layout: Layout, tab: string, card: string, fallback: Span = 12): Span {
  return layout[tab]?.[card]?.span ?? fallback;
}

/** The next width when the width button is pressed: a third → half → two thirds → full → a third. */
export function nextSpan(span: Span): Span {
  const i = SPANS.indexOf(span);
  return SPANS[(i + 1) % SPANS.length];
}

/** "1/3", "1/2", "2/3", "Full": the width in words for the button's label. */
export function spanLabel(span: Span): string {
  return ({ 4: "1/3 width", 6: "1/2 width", 8: "2/3 width", 12: "Full width" } as const)[span];
}

/** Forget one tab's choices (the "Reset layout" button). */
export function resetTab(layout: Layout, tab: string): Layout {
  const out = { ...layout };
  delete out[tab];
  return out;
}

export function readDensity(raw: string | null | undefined): Density {
  return raw === "comfortable" ? "comfortable" : "compact";
}

/** A card pinned to My desk: the card's id and the tab it lives on. */
export type PinnedCard = { tab: string; card: string };

export function readPinned(raw: string | null | undefined): PinnedCard[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: PinnedCard[] = [];
    for (const p of parsed) {
      if (!p || typeof p !== "object" || !ID.test(String(p.tab)) || !ID.test(String(p.card))) continue;
      const key = `${p.tab}/${p.card}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ tab: String(p.tab), card: String(p.card) });
    }
    return out.slice(0, 40);
  } catch {
    return [];
  }
}

export const isPinned = (pins: readonly PinnedCard[], tab: string, card: string): boolean => pins.some((p) => p.tab === tab && p.card === card);

/** Pin or unpin one card; a new pin goes to the end of My desk. */
export function togglePin(pins: readonly PinnedCard[], tab: string, card: string): PinnedCard[] {
  return isPinned(pins, tab, card) ? pins.filter((p) => !(p.tab === tab && p.card === card)) : [...pins, { tab, card }];
}

/** Move a pinned card one place up (−1) or down (+1) on My desk. */
export function movePin(pins: readonly PinnedCard[], tab: string, card: string, by: -1 | 1): PinnedCard[] {
  const i = pins.findIndex((p) => p.tab === tab && p.card === card);
  const j = i + by;
  if (i < 0 || j < 0 || j >= pins.length) return [...pins];
  const out = [...pins];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/**
 * A card's freshness chip, the same words on every card (owner brief: "live / delayed N min / stale since"):
 * streaming → "Live"; a source that is delayed on purpose (a 15-minute quote) → "Delayed 15 min"; read within its own
 * cycle → "As of 4 min ago"; past one cycle → amber "Late: as of 12 min ago"; past three → "Stale since 2:05 PM" (New
 * York time) in red (src/lib/freshness.ts).
 */
export type ChipState = { tone: "live" | "ok" | "late" | "delayed" | "stale"; text: string; title: string };

export function freshnessChip(opts: { at?: number | string | null; everyMs?: number | null; live?: boolean; delayMin?: number | null; now: number }): ChipState | null {
  const t = typeof opts.at === "number" ? opts.at : typeof opts.at === "string" ? Date.parse(opts.at) : NaN;
  const known = Number.isFinite(t);
  const when = known ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) : "";
  if (opts.live) return { tone: "live", text: "Live", title: known ? `Streaming; last tick ${when} New York time.` : "Streaming." };
  if (!known) return null;
  const age = Math.max(0, opts.now - t);
  const level = freshLevel(age, opts.everyMs);
  if (level === "red" && opts.everyMs) {
    const time = new Date(t).toLocaleString("en-US", age > 20 * 3600_000 ? { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" } : { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
    return { tone: "stale", text: `Stale since ${time}`, title: `Last read ${when} New York time; normally re-read every ${Math.round(opts.everyMs / 60_000)} min.` };
  }
  if (opts.delayMin && opts.delayMin > 0) return { tone: "delayed", text: `Delayed ${opts.delayMin} min`, title: `The source is delayed ${opts.delayMin} minutes; read ${when} New York time.` };
  const min = Math.round(age / 60_000);
  const ago = age < 45_000 ? "just now" : min < 60 ? `${Math.max(1, min)} min ago` : min < 36 * 60 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} d ago`;
  // fresh1 (2026-12-14): past one cycle the chip turns amber (src/lib/freshness.ts, the site's one rule).
  if (level === "amber" && opts.everyMs) return { tone: "late", text: `Late: as of ${ago}`, title: `Read ${when} New York time; normally re-read every ${Math.round(opts.everyMs / 60_000)} min.` };
  return { tone: "ok", text: `As of ${ago}`, title: `Read ${when} New York time.` };
}
