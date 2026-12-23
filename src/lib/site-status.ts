// tabs32 (owner 2026-12-22, a photo of the header: "3 feeds late", "Health: 13 red", "2 to fix"; brief: make each link
// to a page that says which, since when and what fixes it). Pure: the header's chips and the Site status panel on
// Tests › Health read the same rows from here, so the counts on the chips and the list they open always agree.
//
// The Health alert (scripts/health-alert.mjs) fails only on a red item that no acknowledgement in
// scripts/health-alert-ack.json covers; the header counted every red item, so an item waiting on an owner decision
// (Pyth Pro, acknowledged to 2027-01-02) read as one more thing to fix. Here an item an active acknowledgement covers is
// "waiting on an owner decision", with the reason and the day it expires; an expired one counts again, as in the alert.
import { ACKABLE_GROUPS, parseAcks, type Ack, type HealthItem } from "./site-health.ts";

export type StatusRow = HealthItem & { since: string | null; ack: Ack | null };
export type StatusGroups = { toFix: StatusRow[]; waiting: StatusRow[]; amber: StatusRow[]; expiredAcks: Ack[] };

/**
 * How long an item has lasted, in the item's own words: "for 9 days", "14 days old", "last answered 2026-12-14 11:43
 * UTC", "(newest 8:11 PM ET)". Null when its text says nothing about time (the panel then says so). Never computed:
 * only quoted, so it can never disagree with the item.
 */
export function sinceWords(text: string): string | null {
  const t = String(text ?? "");
  // Each pattern's whole match is quoted as it stands ("for 9 days", "newest row 14 days old"); "in the last 24 hours" is a
  // window, not a duration, and is never matched.
  const pats: RegExp[] = [
    /\bfor \d[\d,]* (?:days?|hours?|minutes?)\b/i,
    /\blast answered \d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?(?: UTC)?/i,
    /\bnewest row \d[\d,]* (?:days?|hours?) old\b/i,
    /\b(?:last read|written|last ran) \d[\d,]* (?:days?|hours?|h|minutes?|min) ago\b/i,
    /\bthe oldest closed \d[\d,]* days? ago\b/i,
    /\bnewest [0-9:]+ ?[AP]M ET\b/i,
    /\b(?:since|on) \d{4}-\d{2}-\d{2}\b/,
    /\b\d[\d,]* (?:days?|hours?) old\b/i,
  ];
  for (const re of pats) {
    const m = re.exec(t);
    if (m) return m[0].trim();
  }
  return null;
}

/** The acknowledgements that apply today (scripts/health-alert-ack.json, read the same way as the Health alert). */
export function activeAcks(raw: unknown, today: string): { active: Ack[]; expired: Ack[] } {
  const { active, expired } = parseAcks(raw, today);
  return { active, expired };
}

/** Every item not green, split as the Health alert splits it: red to fix, waiting on an owner decision, amber. */
export function statusGroups(items: readonly HealthItem[], ackFile: unknown, today: string): StatusGroups {
  const { active, expired } = activeAcks(ackFile, today);
  const toFix: StatusRow[] = [];
  const waiting: StatusRow[] = [];
  const amber: StatusRow[] = [];
  for (const i of items) {
    if (i.level === "green") continue;
    const ack = ACKABLE_GROUPS.has(i.group) ? (active.find((a) => a.id === i.id) ?? null) : null;
    const row: StatusRow = { ...i, since: sinceWords(i.text), ack };
    if (ack) waiting.push(row);
    else if (i.level === "red") toFix.push(row);
    else amber.push(row);
  }
  // An expired acknowledgement is listed only when its item is still not green (the alert lists them all).
  const open = new Set(items.filter((i) => i.level !== "green").map((i) => i.id));
  return { toFix, waiting, amber, expiredAcks: expired.filter((a) => open.has(a.id)) };
}

/** The daily check's items (kv "daily-health"), split the same way: an acknowledged "daily:<id>" waits on the owner. */
export function dailyGroups<T extends { id: string; level: string }>(items: readonly T[], ackFile: unknown, today: string): { toFix: T[]; waiting: Array<T & { ack: Ack }>; amber: T[] } {
  const { active } = activeAcks(ackFile, today);
  const toFix: T[] = [];
  const waiting: Array<T & { ack: Ack }> = [];
  const amber: T[] = [];
  for (const i of items) {
    if (i.level !== "red" && i.level !== "amber") continue;
    const ack = active.find((a) => a.id === `daily:${i.id}`);
    if (ack) waiting.push({ ...i, ack });
    else if (i.level === "red") toFix.push(i);
    else amber.push(i);
  }
  return { toFix, waiting, amber };
}

/** A feed key's parts: "macro-extra:eia" -> ["macro-extra", "eia"]; "feed:coin-tape:BGSC" -> ["coin-tape", "BGSC"]. */
const keyParts = (key: string): string[] => key.replace(/^feed:/, "").split(":").map((p) => p.toLowerCase());

/**
 * What fixes a late or failing feed, in one line. A feed whose source the source watch has red (the key names it:
 * "macro-extra:eia" and "sources:eia") is late because the source refuses: the fix is the source's, and the line says
 * so with the source's own words. Otherwise: late warmed feeds are re-read by the collector on its own; failing feeds
 * read on a page view are asked again by the next view.
 */
export function feedFix(problem: { key: string; state: string; cls?: string }, sourceItems: readonly HealthItem[]): { fix: string; source: HealthItem | null } {
  const parts = keyParts(problem.key);
  const source = sourceItems.find((s) => s.group === "sources" && s.level !== "green" && parts.includes(s.id.replace(/^sources:/, "").toLowerCase())) ?? null;
  if (source) return { source, fix: `Its source is refusing the site (${source.text.replace(/\.$/, "")}); the feed catches up when the source answers again. The source has its own line in the red list above.` };
  if (problem.state === "late") return { source: null, fix: "The collector re-reads it on its own; pages show its last stored figures with their time. If it stays late, the collector's step for it on Track record › Collector names the error." };
  if (problem.cls === "on-view") return { source: null, fix: "Read when a page asks for it: the next page view asks again. A market whose reads keep failing may no longer be listed at its source." };
  return { source: null, fix: "Its last reads failed: pages show the last good figures with their time, or say the read failed. The collector's step for it on Track record › Collector names the error." };
}

/** The feed chip's words when a check fails and feeds are also late: both counts, not only the worst. */
export function chipLabel(base: string, late: number): string {
  if (!late || /late\b/.test(base)) return base;
  return `${base} · ${late.toLocaleString("en-US")} late`;
}
