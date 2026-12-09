// The header's feed chip, read from /api/health?detail=1 (platform-health round, 2026-12-08). Before this the chip
// counted the page's own start-up loads ("Feeds 9/9"), which said nothing about whether the 200-odd kept feeds were
// fresh. Now it shows the server's own verdict: each kept feed judged against its own cadence (feed-cadence.ts: late =
// past twice its refresh time) plus the site's yes-or-no checks (collector, prices, scan, ranking, bets lists).
// A feed with no cadence recorded yet is "unknown": it is counted and said plainly, never shown as an alarm, because
// each feed records its cadence at its next read. Pure, so it is tested in node (feed-chip.test.ts).

/** The always-live block (feed-live.ts): per warmed feed, the share of the last 24 hours within its cadence. */
export type LiveBlockLite = { target: number; samples: number; level: string; worst: { key: string; share: number } | null; below: Array<{ key: string; share: number }>; text: string };
export type FeedsBlock = { text: string; counts: Partial<Record<"ok" | "late" | "paused" | "failing" | "empty" | "unknown", number>>; problems: Array<{ key: string; state: string; text: string }>; live?: LiveBlockLite | null };
export type HealthBody = { ok?: boolean; checks?: Array<{ id: string; ok: boolean; text: string }>; feeds?: FeedsBlock | null };
export type ChipTone = "up" | "warn" | "down" | "muted";
export type FeedChip = { tone: ChipTone; label: string; title: string; lines: Array<{ tone: ChipTone; text: string; /** The feed's key, for a feed line ("feed:coin-tape:ALGO"). */ key?: string }> };

const n = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.round(x) : 0);
const plural = (k: number, one: string, many: string) => `${k.toLocaleString("en-US")} ${k === 1 ? one : many}`;

/**
 * What the chip says. `body` is the parsed /api/health?detail=1 answer (null while it has not answered, undefined when
 * the read failed). Failing checks or failing/empty feeds are red, late feeds amber; all on time green; nothing judged
 * yet grey. Paused feeds (a host refused and the reader waits a day, by design) and unknown ones are never an alarm.
 */
export function feedChip(body: HealthBody | null | undefined): FeedChip {
  if (body === null) return { tone: "muted", label: "Feeds …", title: "Reading the site's health check", lines: [] };
  if (body === undefined || typeof body !== "object") return { tone: "muted", label: "Feeds –", title: "The site's health check did not answer just now; nothing is judged from that alone.", lines: [{ tone: "muted", text: "The health check did not answer just now." }] };
  const badChecks = (body.checks ?? []).filter((c) => c && c.ok === false);
  const f = body.feeds ?? null;
  const c = f?.counts ?? {};
  const ok = n(c.ok), late = n(c.late), paused = n(c.paused), failing = n(c.failing), empty = n(c.empty), unknown = n(c.unknown);
  const total = ok + late + paused + failing + empty + unknown;
  const lines: FeedChip["lines"] = [];
  for (const check of badChecks) lines.push({ tone: "down", text: check.text });
  // Steps held by a standing refusal (health.ts STANDING_ID): said in amber, never counted as a failing check.
  for (const check of body.checks ?? []) if (check && check.ok && check.id === "standing-refusals") lines.push({ tone: "warn", text: check.text });
  for (const p of f?.problems ?? []) lines.push({ tone: p.state === "late" ? "warn" : "down", text: p.text, key: p.key });
  // Feeds round 3: the always-live monitor names the worst warmed feed of the last 24 hours (the header's "worst one").
  const live = f?.live ?? null;
  const pctOf = (x: number) => `${(Math.floor(x * 1000) / 10).toFixed(1)}%`;
  const under = live ? live.below.length : 0;
  if (live?.worst) lines.push({ tone: live.worst.share < live.target ? "warn" : "up", text: `${live.worst.key}: within its cadence ${pctOf(live.worst.share)} of the last 24 hours (target ${pctOf(live.target)}); the worst warmed feed.`, key: live.worst.key });
  const sentence = f?.text ?? (f === null ? "The feed list was not part of this answer." : "");
  const broken = failing + empty;
  let tone: ChipTone;
  let label: string;
  if (badChecks.length) {
    tone = "down";
    label = `${plural(badChecks.length, "check", "checks")} failing`;
  } else if (broken) {
    tone = "down";
    label = `${plural(broken, "feed", "feeds")} failing`;
  } else if (late) {
    tone = "warn";
    label = `${plural(late, "feed", "feeds")} late`;
  } else if (under && live?.worst) {
    tone = "warn";
    label = `${plural(under, "feed", "feeds")} under ${pctOf(live.target)} live`;
  } else if (!f || total === 0) {
    tone = "muted";
    label = "Feeds –";
  } else if (ok === 0) {
    // Nothing judged yet (every feed still "unknown" or paused): say how many are kept, in grey, not as an alarm.
    tone = "muted";
    label = `Feeds ${total.toLocaleString("en-US")}`;
  } else {
    tone = "up";
    label = `Feeds ${ok.toLocaleString("en-US")} on time`;
  }
  const notes = [
    unknown ? `${plural(unknown, "feed has", "feeds have")} no refresh time recorded yet, so lateness is not judged for ${unknown === 1 ? "it" : "them"} (each records it at its next read).` : null,
    paused ? `${plural(paused, "feed is", "feeds are")} paused for a day after a host refused (by design, not retried).` : null,
  ].filter((x): x is string => !!x);
  const title = [sentence, ...notes].filter(Boolean).join(" ");
  return { tone, label, title, lines };
}

/**
 * A feed line in words (round 4): whose feed it is and what the state means, with the key's own prefix taken off the
 * server's sentence. `sources` maps a feed name (the part after "feed:") to the source its reader names.
 */
export function feedLineWords(line: { text: string; key?: string }, sources: Readonly<Record<string, string>>): { source: string | null; what: string; text: string } {
  const key = line.key ?? "";
  const m = key.match(/^feed:([a-z0-9-]+)(?::(.+))?$/);
  const name = m?.[1] ?? null;
  const item = m?.[2] ?? null;
  const source = name ? (sources[name] ?? null) : null;
  const what = name ? `${name.replace(/-/g, " ")}${item ? ` (${item})` : ""}` : key;
  const text = key && line.text.startsWith(`${key}: `) ? line.text.slice(key.length + 2) : line.text;
  return { source, what, text };
}

/** The Sources page row that names a feed's source: the first row whose name contains it, else its first word. */
export function sourceRowFor(source: string | null, rows: readonly string[]): string | null {
  if (!source) return null;
  const s = source.toLowerCase();
  const first = s.split(/[\s,(]+/)[0];
  return rows.find((r) => r.toLowerCase().includes(s)) ?? (first.length >= 3 ? rows.find((r) => r.toLowerCase().includes(first)) : undefined) ?? null;
}

/** What a reader should make of the chip's state, in one line. */
export const CHIP_HELP: Record<ChipTone, string> = {
  warn: "Late means a feed was not read for over twice its usual refresh time. Pages keep showing its last stored figures, each with its time; the collector retries on its own, so there is nothing to do.",
  down: "Failing means the last reads of a feed or a check did not work. Pages show the last good figures with their time, or say the read failed; the daily check emails the owner.",
  up: "Every judged feed was read within twice its usual refresh time.",
  muted: "Nothing judged yet, or the health check did not answer.",
};
