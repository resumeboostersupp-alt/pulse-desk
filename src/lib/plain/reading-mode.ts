// Simple / Detailed, kept per browser. Simple shows the three-part plain line, the scale bar and at most five key
// columns; Detailed shows the full tables as they were. Nothing is removed from the site: what Simple hides is
// hidden with CSS (html[data-reading]) and one click brings it back. Pure: the browser pieces are in
// src/components/plain/reading.tsx.
import { DEFAULT_READING_MODE } from "./config.ts";

export type ReadingMode = "simple" | "detailed";
export const READING_MODES: readonly ReadingMode[] = ["simple", "detailed"];

/** The mode for a stored value: only the two known words count; anything else is the default. */
export const readingModeOf = (stored: unknown): ReadingMode => (stored === "simple" || stored === "detailed" ? stored : DEFAULT_READING_MODE);

export const READING_WORDS: Record<ReadingMode, { label: string; hint: string }> = {
  simple: { label: "Simple", hint: "Plain words, a scale bar and the key columns. Everything else is one click away." },
  detailed: { label: "Detailed", hint: "Every column, figure and research note, as the page was before." },
};

/** At most this many columns show in Simple. */
export const SIMPLE_MAX_COLUMNS = 5;

/**
 * The columns a table shows in Simple: the ones it names as key, in its own order, only those it has, and never more
 * than SIMPLE_MAX_COLUMNS. A table that names none keeps its first columns up to the cap.
 */
export function simpleColumns(all: readonly string[], key: readonly string[]): ReadonlySet<string> {
  const named = all.filter((c) => key.includes(c));
  return new Set((named.length ? named : all).slice(0, SIMPLE_MAX_COLUMNS));
}
