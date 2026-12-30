import type { Sql } from "@/lib/db";
import type { BetDetail } from "@/lib/bet-detail.server";
import { READERS } from "@/lib/outside/readers";
import { readersFor } from "@/lib/outside-prefilter";
import { outsideMemo, withFetchMemo } from "@/lib/fetch-memo";
import type { OutsideQuestion, OutsideRead } from "@/lib/outside/types";
import { fromStopped, stoppedNotes } from "@/lib/outside/stopped";
import { questionStart } from "@/lib/game-start";
import { questionView } from "@/lib/algo25/college-view";
import { isHoldingContext, isOutsideReads, keepOld, parseKept, sharedFill } from "@/lib/bets-guard";

// An hour: two of the sources are heavy or rationed (an 8 MB nowcast file, a statistics API with a daily allowance).
const MINUTES = 60;
export type OutsideReads = { reads: OutsideRead[]; asked: number; at: string; /** True when this is an earlier read kept because the sources did not answer just now. */ kept?: boolean; /** One plain sentence per source that used to speak on such a question and is no longer read. Never stored. */ stopped?: string[] };

const fills = new Map<string, Promise<unknown>>();

/** Waits for a promise for at most `ms`, then gives `fallback`; the timer is cleared either way. */
function capped<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p.catch(() => fallback), new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), Math.max(0, ms)); })]).finally(() => clearTimeout(timer));
}

/** How many hours ago a kept read was made, from its own time; the entry's age when that time is missing. */
function contentAgeHours(at: string | undefined, entryAgeHours: number): number {
  const t = typeof at === "string" ? Date.parse(at) : NaN;
  return Number.isFinite(t) ? (Date.now() - t) / 3600000 : entryAgeHours;
}

/** Only reads a page can show: a named source, a figure, a link a person can open, and a chance only when it is one. */
function cleanReads(list: unknown[]): OutsideRead[] {
  return (list.filter((r) => r != null && typeof r === "object") as OutsideRead[])
    .filter((r) => typeof r.source === "string" && typeof r.value === "string" && typeof r.url === "string" && /^https:\/\//.test(r.url) && !fromStopped(r))
    .map((r) => ({ ...r, label: typeof r.label === "string" ? r.label : "", detail: typeof r.detail === "string" ? r.detail : "", chance: typeof r.chance === "number" && r.chance >= 0 && r.chance <= 1 && r.chanceFor ? r.chance : undefined }));
}

/**
 * What every outside source has to say about one question, kept for an hour. Each reader decides for
 * itself whether it applies; one that fails or runs long is left out without holding up the rest.
 */
export async function outsideFor(sql: Sql, key: string, detail: BetDetail): Promise<OutsideReads> {
  const id = `outside:${detail.venue}:${key}`.slice(0, 200);
  const reads = await sharedFill(fills as Map<string, Promise<OutsideReads>>, id, () => fillOutside(sql, id, detail));
  const q = questionOf(detail);
  // algo25: a college game also says that this site has no tested view of the sport.
  const stopped = [...questionView(q), ...stoppedNotes(q)];
  return stopped.length ? { ...reads, stopped } : reads;
}

const questionOf = (detail: BetDetail): OutsideQuestion => ({
  venue: detail.venue,
  title: detail.title,
  category: detail.category,
  closesAt: detail.closesAt,
  rules: detail.rules,
  outcomes: detail.outcomes.slice(0, 40).map((o) => ({ label: o.outcome, price: o.price })),
  start: questionStart(detail),
});

async function fillOutside(sql: Sql, id: string, detail: BetDetail): Promise<OutsideReads> {
  const [kept] = await sql<{ value: unknown; age: number }>`select value, extract(epoch from (now() - at)) / 60 as age from kv where key = ${id}`;
  // A kept entry that is not the right shape (or not JSON at all) is read as missing, never as a broken page.
  const keptReads = parseKept(kept?.value, isOutsideReads);
  const old: OutsideReads | null = keptReads ? { ...keptReads, reads: cleanReads(keptReads.reads) } : null;
  if (old && Number(kept?.age) < MINUTES) return old;
  const question = questionOf(detail);
  const now = Date.now();
  // Only the readers that could apply to this question are asked (a reader skipped here is one whose own first check
  // would have said nothing; see src/lib/outside-prefilter.ts), and they share one memory of source pages with each
  // other and with the collector, so a feed read a minute ago for another question is not fetched again.
  // "asked" still counts every source: each one was considered, and those skipped had nothing to say.
  const settled = await withFetchMemo(outsideMemo, () => Promise.all(readersFor(READERS, question).map((reader) => capped(reader(question, now), 12000, [] as OutsideRead[]))));
  const reads = cleanReads(settled.flatMap((r) => (Array.isArray(r) ? r : []))).slice(0, 16);
  const fresh: OutsideReads = { reads, asked: READERS.length, at: new Date(now).toISOString() };
  // Stale while error: sources that timed out answer "nothing", which must not wipe what they said earlier today.
  // The earlier read is judged by when its sources spoke (its own `at`), not by when the entry was last written,
  // and it is written back, so the next visitors within the hour do not ask every source (two are rationed) again
  // and wait out the same timeouts.
  if (keepOld(fresh, old, contentAgeHours(old?.at, Number(kept?.age) / 60), (x) => x.reads.length === 0)) {
    const held: OutsideReads = { ...(old as OutsideReads), kept: true };
    await sql`insert into kv (key, value, at) values (${id}, ${JSON.stringify(held)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    return held;
  }
  // A question nothing spoke about is remembered too, so it is not asked again on every visit.
  await sql`insert into kv (key, value, at) values (${id}, ${JSON.stringify(fresh)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return fresh;
}

export type HoldingContext = { lines: Array<{ source: string; url: string; text: string }>; at: string };

/**
 * Background on something held: how futures traders are positioned (funds with a matching futures market), how
 * much of recent trading was short sales, and recent company filings (stocks). Kept twelve hours. None of it is a
 * tested signal here, and each line says what it is.
 */
export async function holdingContext(sql: Sql, symbol: string, kind: string, name: string): Promise<HoldingContext> {
  const clean = symbol.toUpperCase().replace(/[^A-Z0-9.-]/g, "").slice(0, 12);
  // The stored sentence uses the caller's name and kind, so both are part of the key: one caller cannot set another's text.
  const id = `holding-context:${clean}:${kind.toLowerCase().replace(/[^a-z]/g, "").slice(0, 12)}:${name.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim().slice(0, 80)}`;
  return sharedFill(fills as Map<string, Promise<HoldingContext>>, id, () => fillHolding(sql, id, clean, kind, name));
}

async function fillHolding(sql: Sql, id: string, clean: string, kind: string, name: string): Promise<HoldingContext> {
  const [kept] = await sql<{ value: unknown; age: number }>`select value, extract(epoch from (now() - at)) / 3600 as age from kv where key = ${id}`;
  const keptContext = parseKept(kept?.value, isHoldingContext);
  const old: HoldingContext | null = keptContext ? { lines: (keptContext.lines as HoldingContext["lines"]).filter((l) => l != null && typeof l.text === "string" && typeof l.url === "string" && typeof l.source === "string"), at: keptContext.at } : null;
  if (old && Number(kept?.age) < 12) return old;
  const lines: HoldingContext["lines"] = [];
  const { positioning, CFTC_PAGE } = await import("@/lib/outside/cftc");
  const { shortVolume, FINRA_PAGE } = await import("@/lib/outside/finra-short");
  const { recentFilings } = await import("@/lib/outside/edgar-search");
  const cap = <T,>(p: Promise<T | null>, ms: number) => capped<T | null>(p, ms, null);
  const [cot, short, filings] = await Promise.all([
    cap(positioning(clean), 10000),
    kind === "equity" || kind === "etf" ? cap(shortVolume([clean], 3), 30000) : Promise.resolve(null),
    kind === "equity" && name ? cap(recentFilings(name, Date.now(), clean), 10000) : Promise.resolve(null),
  ]);
  if (cot?.sentence) lines.push({ source: "CFTC weekly futures positions", url: cot.url || CFTC_PAGE, text: cot.sentence });
  const row = short?.symbols?.[0];
  if (row?.sentence && row.average != null) lines.push({ source: "FINRA daily short-sale volume", url: short?.url || FINRA_PAGE, text: row.sentence });
  if (filings && filings.mentions > 0) {
    const newest = filings.newest[0] as { date?: string; filed?: string } | undefined;
    const when = newest?.date ?? newest?.filed ?? null;
    lines.push({
      source: "SEC filings search",
      url: filings.searchUrl,
      text: `${filings.own > 0 ? `${name} filed ${filings.own} notice${filings.own === 1 ? "" : "s"} of a material event (form 8-K)` : `${filings.mentions}${filings.capped ? " or more" : ""} filings by others mention ${name}`} from ${filings.from} to ${filings.to}${when ? `, the newest on ${when}` : ""}. A filing is a fact to read, not a signal.`,
    });
  }
  const fresh: HoldingContext = { lines, at: new Date().toISOString() };
  // Stale while error: three sources that all failed must not replace what they said this morning.
  if (keepOld(fresh, old, Number(kept?.age), (x) => x.lines.length === 0)) return old as HoldingContext;
  await sql`insert into kv (key, value, at) values (${id}, ${JSON.stringify(fresh)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return fresh;
}
