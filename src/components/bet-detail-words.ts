// The words an opened question uses for a stored quote's own time (kpm2). Pure, so they are tested without a browser.
import { storedWhen } from "./ui/bet-format.ts";
import { agoText } from "./ui/read-at-text.ts";

/** The time of an outcome's own stored quote; a question kept from before kpm2 carries only the question's. */
export const ownStored = (o: { storedAt?: string | null }, detail: { storedAt: string }): string => o.storedAt || detail.storedAt;

/** When the other exchange's stored quote was read, in words; it is never "now". */
export function otherAge(seenAt: string | null | undefined, now = Date.now()): string {
  const t = seenAt ? Date.parse(seenAt) : NaN;
  return Number.isFinite(t) ? agoText(Math.max(0, now - t)) : "at a time not known";
}

/** The listed stored quotes' times: one when they were read together, else the oldest and the newest. */
export function storedSpan(d: { storedAt: string; storedTo?: string | null; at: string }): string {
  const from = d.storedAt || d.at;
  if (!from) return "the last refresh";
  return d.storedTo ? `between ${storedWhen(from)} and ${storedWhen(d.storedTo)}; each outcome shows its own time` : storedWhen(from);
}
