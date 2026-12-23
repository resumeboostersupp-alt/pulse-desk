// signals1 stage 2: context chips under a Signal card's indicators. News mood (sentiment3's stored daily record), news
// buzz (sentiment4's rule over those records), short interest, insiders' open-market trades and senators' reported
// trades, each from the site's own store. Each is context: marked "not tested yet as a signal", and none of them
// changes the card's reading (cardReading never sees them). Pure: context.server.ts reads the rows.
import { S3_RULE, type S3Row } from "../sentiment3-day.ts";
import { SIG_RULE } from "../sentiment4/signals.ts";

export type ContextId = "mood" | "buzz" | "short" | "insider" | "senate";
export type ContextChip = {
  id: ContextId;
  label: string;
  /** A short figure, or "none stored". */
  value: string;
  /** One plain line of what it says. */
  line: string;
  /** The date the figure is as of (a record day, a settlement date, a filing date), or null when none is stored. */
  asOf: string | null;
  source: string;
  /** Always false: none of these is a tested signal on this card. */
  tested: false;
};

const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(0)}%`;
const money = (x: number) => (x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `$${Math.round(x / 1e3)}K` : `$${Math.round(x)}`);
const signed = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(Math.round(x))}`;

/** News mood and buzz from the asset's rows in sentiment3's daily records, oldest first ([day, row]). */
export function moodChips(records: ReadonlyArray<{ day: string; row: S3Row }>): ContextChip[] {
  const src = "the site's stored news records (sentiment3, one a day)";
  if (!records.length) {
    return [
      { id: "mood", label: "News mood", value: "none stored", line: "No daily news record names this asset.", asOf: null, source: src, tested: false },
      { id: "buzz", label: "News buzz", value: "none stored", line: "No daily news record names this asset.", asOf: null, source: src, tested: false },
    ];
  }
  const last = records[records.length - 1];
  const media = last.row[2];
  const last7 = Number(last.row[4]) || 0;
  const mood: ContextChip =
    media == null
      ? { id: "mood", label: "News mood", value: "too few stories", line: `Under 3 counted stories in 37 days, so no mood is worked out (${last7} in the last 7 days).`, asOf: last.day, source: src, tested: false }
      : { id: "mood", label: "News mood", value: `${signed(media)} of ±100`, line: `${media >= S3_RULE.high ? "Counted stories lean positive" : media <= S3_RULE.low ? "Counted stories lean negative" : "Counted stories are mixed"}; ${last7} in the last 7 days.`, asOf: last.day, source: src, tested: false };
  // sentiment4's buzz rule: last 7 days' count against the median of the earlier records (at least SIG_RULE.usualMin of
  // them, as the Sentiment tab; dataaudit10 L2: this card asked for 5).
  const past = records.slice(0, -1).map((r) => Number(r.row[4]) || 0).sort((a, b) => a - b);
  const usual = past.length >= SIG_RULE.usualMin ? (past.length % 2 ? past[past.length >> 1] : (past[(past.length >> 1) - 1] + past[past.length >> 1]) / 2) : null;
  const buzz: ContextChip =
    usual == null
      ? { id: "buzz", label: "News buzz", value: "not enough history", line: `Fewer than ${SIG_RULE.usualMin} earlier daily records, so there is no usual week to compare with.`, asOf: last.day, source: src, tested: false }
      : { id: "buzz", label: "News buzz", value: `${(last7 / Math.max(1, usual)).toFixed(1)}x usual`, line: `${last7} counted stories in 7 days against a usual ${usual}.`, asOf: last.day, source: src, tested: false };
  return [mood, buzz];
}

export type ShortRow = { settle: string; shares: number | null; previous: number | null; daysToCover: number | null };
/** Short interest from the newest stored settlement (FINRA's twice-monthly figures as the site keeps them). */
export function shortChip(r: ShortRow | null): ContextChip {
  const src = "the site's stored short-interest reports";
  if (!r || r.shares == null) return { id: "short", label: "Short interest", value: "none stored", line: "No short-interest report is stored for this stock.", asOf: null, source: src, tested: false };
  const change = r.previous && r.previous > 0 ? r.shares / r.previous - 1 : null;
  const dtc = r.daysToCover != null && Number.isFinite(r.daysToCover) ? `${r.daysToCover.toFixed(1)} days to cover` : "days to cover not stored";
  return { id: "short", label: "Short interest", value: `${Math.round(r.shares).toLocaleString("en-US")} shares`, line: `${change == null ? "No earlier report to compare" : `${pct(change)} since the report before`}; ${dtc}.`, asOf: r.settle, source: src, tested: false };
}

export type InsiderRow = { filed: string; code: string; shares: number | null; price: number | null };
/**
 * What the site has read of this stock's Form 4s (dataaudit10 F3). The insider rows fill only for stocks whose insider
 * block was opened or that the Under $10 context step walks, and only for the newest 12 filings: `read` false means the
 * SEC's list was never read for it, so "none" would be a claim the store cannot make; `since` is the oldest filing day the
 * read covers when the 12-filing cap cuts it short of 90 days (null when the read reaches back further).
 */
export type InsiderCover = { read: boolean; since: string | null };
/** Insiders' open-market buys (code P) and sales (code S) filed in the last 90 days. Grants and option exercises are left out. */
export function insiderChip(rows: readonly InsiderRow[], today: string, cover: InsiderCover = { read: true, since: null }): ContextChip {
  const src = "the site's stored SEC Form 4 rows";
  if (!cover.read && !rows.length) return { id: "insider", label: "Insider trades", value: "not read", line: "This stock's Form 4 filings have not been read yet (they are read when its insider block is opened or it is on the Under $10 list), so nothing can be said about insider trades.", asOf: null, source: src, tested: false };
  const ninety = new Date(Date.parse(`${today}T00:00:00Z`) - 90 * 86_400_000).toISOString().slice(0, 10);
  const cut = cover.since && cover.since > ninety ? cover.since : null;
  const since = cut ?? ninety;
  const span = cut ? `since ${cut}` : "in 90 days";
  const open = rows.filter((r) => r.filed >= since && (r.code === "P" || r.code === "S"));
  if (!open.length) return { id: "insider", label: "Insider trades", value: `none ${span}`, line: `No open-market insider buy or sale stored ${cut ? `since ${cut} (the newest 12 filings read reach back only that far)` : "in the last 90 days"} (grants and exercises not counted).`, asOf: rows.length ? rows.map((r) => r.filed).sort().at(-1)! : null, source: src, tested: false };
  const tally = (code: string) => {
    const xs = open.filter((r) => r.code === code);
    return { n: xs.length, v: xs.reduce((s, r) => s + (r.shares ?? 0) * (r.price ?? 0), 0) };
  };
  const b = tally("P");
  const s = tally("S");
  return { id: "insider", label: "Insider trades", value: `${b.n} buys · ${s.n} sales`, line: `Open-market trades filed ${span}: about ${money(b.v)} bought, ${money(s.v)} sold.`, asOf: open.map((r) => r.filed).sort().at(-1)!, source: src, tested: false };
}

export type SenateRow = { filed: string; tx: string | null };
/** Senators' reported trades in this stock filed in the last 365 days (amounts are ranges, so only counts are shown). */
export function senateChip(rows: readonly SenateRow[], today: string, heldSince: string | null = null): ContextChip {
  const chip = senateChipOf(rows, today);
  // audit12: while the Senate reader is held after a refusal, nothing filed since is stored: the line says up to when.
  return heldSince ? { ...chip, line: `${chip.line} Reports filed after ${heldSince} are not stored: the Senate's site refused the reader that day and it waits for the owner.` } : chip;
}
function senateChipOf(rows: readonly SenateRow[], today: string): ContextChip {
  const src = "the site's stored Senate periodic transaction reports";
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  const xs = rows.filter((r) => r.filed >= since);
  if (!xs.length) return { id: "senate", label: "Senate trades", value: "none in a year", line: "No senator's reported trade in this stock is stored for the last 365 days.", asOf: null, source: src, tested: false };
  const tx = (r: SenateRow) => String(r.tx ?? "").toLowerCase();
  const buys = xs.filter((r) => /^purchase|^buy/.test(tx(r))).length;
  const sales = xs.filter((r) => /sale|sell/.test(tx(r))).length;
  return { id: "senate", label: "Senate trades", value: `${buys} buys · ${sales} sales`, line: `Reports filed in the last 365 days (${xs.length} in all); reports can come up to 45 days after a trade.`, asOf: xs.map((r) => r.filed).sort().at(-1)!, source: src, tested: false };
}
