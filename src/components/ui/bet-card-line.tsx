// One card layout for every bet row (betsnext2, betsread2 item 3): the facts line and the day's move, drawn the same way
// on the question list, the market board and the event list, on both exchanges. Words from src/lib/bet-card.ts.
import type { ReactNode } from "react";
import { MOOD_TEST_ID, freshWords, parseStamp, moodChip, moveWords, quietWords, volumeWords, type MoodChipIn } from "@/lib/bet-card";
import { ReadAt } from "@/components/ui/read-at";
import { whenText } from "@/lib/plain/say-b";

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const TONE = { up: "text-up", down: "text-down", flat: "text-muted" } as const;

/** The day's move, in points of chance, with its basis in the title (Polymarket's own figure is named as such). */
export function BetMove({ venue, change, suffix, className = "" }: { venue: string; change: number | null | undefined; suffix?: string; className?: string }) {
  const m = moveWords(venue, change);
  if (!m) return <span className={`text-muted ${className}`} title="No move over the last day is stored for this price">–</span>;
  return (
    <span className={`font-mono tabular-nums ${TONE[m.tone]} ${className}`} title={m.title}>
      {m.text}
      {suffix ? <span className="font-sans text-muted"> {suffix}</span> : null}
    </span>
  );
}

/**
 * The facts under a bet's question, in one order everywhere: when it closes (or that it is past its close), what traded
 * in the last day, the exchange (when the page shows both), how old the price is, then any row-specific extras.
 */
export function BetFacts({ venue, eventKey, closesAt, volumeDay, price, dollarsDay, showVenue, readAt, live = false, lead, extra, className = "", title, starts }: {
  venue: string;
  /** The question's own title: a game names two sides (kpm5). */
  title?: string | null;
  /** The stated end is when the event starts, by the listing's own rules (rule-marks.server.ts). */
  starts?: boolean;
  /** The event or question id gameWhenText reads a game's start from. */
  eventKey: string;
  closesAt: string | null;
  volumeDay?: number | null;
  /** The price Kalshi contracts are valued at (dollars beside contracts). */
  price?: number | null;
  /** Where the row holds dollars already (the event cards), they are shown as they are, on both exchanges. */
  dollarsDay?: number | null;
  showVenue: boolean;
  /** When the shown price was read (ISO or the list's "YYYY-MM-DD HH:MM" UTC); null hides the stamp. */
  readAt?: string | null;
  live?: boolean;
  /** Row-specific facts placed before the common ones (a mover's 1h move, a subject). */
  lead?: ReactNode;
  /** Row-specific chips placed after them (coverage, money on the table, not trading). */
  extra?: ReactNode;
  className?: string;
}) {
  const now = Date.now();
  const when = whenText({ venue, key: eventKey, closesAt, now, title, starts });
  const fresh = freshWords(readAt ?? null, now, live);
  const quiet = live ? null : quietWords(venue, readAt ?? null, now);
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] leading-snug text-muted ${className}`} suppressHydrationWarning>
      {lead ? <span className="min-w-0">{lead}</span> : null}
      {lead ? <span aria-hidden="true">·</span> : null}
      <span className="text-fg/80" suppressHydrationWarning>{when}</span>
      <span aria-hidden="true">·</span>
      <span>{dollarsDay !== undefined ? volumeWords("polymarket", dollarsDay, null) : volumeWords(venue, volumeDay, price)}</span>
      {showVenue ? (
        <>
          <span aria-hidden="true">·</span>
          <span>{VENUE[venue] ?? venue}</span>
        </>
      ) : null}
      {fresh ? (
        <span className={`rounded bg-surface-2 px-1 text-xs ${live ? "text-up" : "text-muted"}`} title={live ? "The price was asked of the exchange just now" : venue === "polymarket" ? "When Polymarket's price shown here was read; each half hour the site re-reads Polymarket's 600 most traded events, so a quieter question can be older" : "When the exchange's price shown here was read; the stored list is re-read every half hour, the most traded more often"} suppressHydrationWarning>
          {live || !readAt ? fresh : <ReadAt at={parseStamp(readAt)} every="30 min" />}
        </span>
      ) : null}
      {quiet ? <span className="text-xs text-muted" title={quiet.title} data-quiet-row="" suppressHydrationWarning>{quiet.text}</span> : null}
      {extra}
    </span>
  );
}

const MOOD_TONE = { up: "border-up/40 text-up", down: "border-down/40 text-down", flat: "border-border text-muted" } as const;

/**
 * bets4: the event's stored coverage mood (sentiment4) as a chip with its untested status, the same on the board, the
 * question list and the event list. Nothing when there is no lean to report.
 */
export function BetMoodChip({ mood }: { mood: MoodChipIn | null | undefined }) {
  const m = moodChip(mood, MOOD_TEST_ID);
  if (!m) return null;
  return (
    <span className={`max-w-full rounded-md border px-1.5 text-[11px] ${MOOD_TONE[m.tone]}`} title={m.title}>
      {m.text} · <span className="uppercase tracking-wide">not tested</span>
    </span>
  );
}
