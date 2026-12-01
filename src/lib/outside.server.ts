import type { Sql } from "@/lib/db";
import type { BetDetail } from "@/lib/bet-detail.server";
import { READERS } from "@/lib/outside/readers";
import type { OutsideQuestion, OutsideRead } from "@/lib/outside/types";

// An hour: two of the sources are heavy or rationed (an 8 MB nowcast file, a statistics API with a daily allowance).
const MINUTES = 60;
export type OutsideReads = { reads: OutsideRead[]; asked: number; at: string };

/**
 * What every outside source has to say about one question, kept for an hour. Each reader decides for
 * itself whether it applies; one that fails or runs long is left out without holding up the rest.
 */
export async function outsideFor(sql: Sql, key: string, detail: BetDetail): Promise<OutsideReads> {
  const id = `outside:${detail.venue}:${key}`.slice(0, 200);
  const [kept] = await sql<{ value: OutsideReads | string; age: number }>`select value, extract(epoch from (now() - at)) / 60 as age from kv where key = ${id}`;
  const old = kept ? ((typeof kept.value === "string" ? JSON.parse(kept.value) : kept.value) as OutsideReads) : null;
  if (old && Number(kept.age) < MINUTES) return old;
  const question: OutsideQuestion = {
    venue: detail.venue,
    title: detail.title,
    category: detail.category,
    closesAt: detail.closesAt,
    rules: detail.rules,
    outcomes: detail.outcomes.slice(0, 40).map((o) => ({ label: o.outcome, price: o.price })),
  };
  const now = Date.now();
  const late = new Promise<OutsideRead[]>((resolve) => setTimeout(() => resolve([]), 12000));
  const settled = await Promise.all(READERS.map((reader) => Promise.race([reader(question, now).catch(() => [] as OutsideRead[]), late])));
  const reads = settled
    .flat()
    .filter((r) => r && typeof r.source === "string" && typeof r.value === "string" && /^https:\/\//.test(r.url ?? ""))
    .map((r) => ({ ...r, chance: typeof r.chance === "number" && r.chance >= 0 && r.chance <= 1 && r.chanceFor ? r.chance : undefined }))
    .slice(0, 16);
  const fresh: OutsideReads = { reads, asked: READERS.length, at: new Date(now).toISOString() };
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
  const id = `holding-context:${clean}`;
  const [kept] = await sql<{ value: HoldingContext | string; age: number }>`select value, extract(epoch from (now() - at)) / 3600 as age from kv where key = ${id}`;
  const old = kept ? ((typeof kept.value === "string" ? JSON.parse(kept.value) : kept.value) as HoldingContext) : null;
  if (old && Number(kept.age) < 12) return old;
  const lines: HoldingContext["lines"] = [];
  const { positioning, CFTC_PAGE } = await import("@/lib/outside/cftc");
  const { shortVolume, FINRA_PAGE } = await import("@/lib/outside/finra-short");
  const { recentFilings } = await import("@/lib/outside/edgar-search");
  const cap = <T,>(p: Promise<T | null>, ms: number) => Promise.race([p.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
  const [cot, short, filings] = await Promise.all([
    cap(positioning(clean), 10000),
    kind === "equity" || kind === "etf" ? cap(shortVolume([clean], 3), 30000) : Promise.resolve(null),
    kind === "equity" && name ? cap(recentFilings(name, Date.now(), clean), 10000) : Promise.resolve(null),
  ]);
  if (cot?.sentence) lines.push({ source: "CFTC weekly futures positions", url: cot.url || CFTC_PAGE, text: `${cot.sentence} (Counted ${cot.reportDate}.)` });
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
  await sql`insert into kv (key, value, at) values (${id}, ${JSON.stringify(fresh)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return fresh;
}
