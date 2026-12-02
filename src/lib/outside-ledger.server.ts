import type { Sql } from "@/lib/db";
import { READERS } from "@/lib/outside/readers";
import type { OutsideQuestion, OutsideRead } from "@/lib/outside/types";
import { admitMark, entryFor, resultOf, tally, verdictOf, NEEDED_BLOCKS, THRESHOLD, type Tally } from "@/lib/outside-ledger";

const PER_RUN = 12;
const BUDGET_MS = 22000;

/**
 * One pass of the forward record (2026-12-02-outside-forward): takes the most traded questions closing in the
 * next fourteen days that have not been asked about today, reads each one live from its exchange (quotes and
 * rules), asks every outside reader about it, and writes down each chance a source implies beside the bid and
 * ask of that moment. Rows are never edited.
 */
export async function markOutside(sql: Sql): Promise<string> {
  const started = Date.now();
  const { searchQuestions } = await import("@/lib/bets.server");
  const { betDetail } = await import("@/lib/bet-detail.server");
  const seen = new Set((await sql<{ venue: string; event_id: string }>`select venue, event_id from outside_seen where day = current_date`).map((r) => `${r.venue}|${r.event_id}`));
  const soon = (iso: string | null) => iso != null && Date.parse(iso) > Date.now() + 3600000 && Date.parse(iso) < Date.now() + 14 * 86400000;
  const picked: Array<{ venue: string; key: string }> = [];
  for (let offset = 0; offset < 900 && picked.length < PER_RUN; offset += 60) {
    const page = await searchQuestions(sql, { offset, decided: true, floor: "any" });
    if (!page.rows.length) break;
    for (const q of page.rows) if (picked.length < PER_RUN && soon(q.closesAt) && !seen.has(`${q.venue}|${q.key}`) && !seen.has(`${q.venue}|${q.key}#miss2`)) picked.push({ venue: q.venue, key: q.key });
  }
  if (!picked.length) return "outside: every question asked today";
  // The exchanges are asked one question at a time; the outside sources are then asked several at once.
  const details = new Map<string, Awaited<ReturnType<typeof betDetail>>>();
  for (const q of picked) {
    if (Date.now() - started > 9000) break;
    details.set(`${q.venue}|${q.key}`, await betDetail(sql, q.venue, q.key).catch(() => null));
  }
  let asked = 0;
  let written = 0;
  for (let i = 0; i < picked.length && Date.now() - started < BUDGET_MS; i += 4) {
    await Promise.all(
      picked.slice(i, i + 4).map(async (q) => {
        const detail = details.get(`${q.venue}|${q.key}`);
        // Only a question the exchange answered just now is written down: its quotes are of this moment and its
        // rules are in hand. One that did not answer is left for a later run.
        if (!detail || !detail.live) {
          // A question its exchange would not answer is tried once more today and then left until tomorrow, so
          // that a run of unanswered questions cannot hold the front of the queue.
          if (details.has(`${q.venue}|${q.key}`)) await sql`insert into outside_seen (venue, event_id, day) values (${q.venue}, ${`${q.key}#miss${seen.has(`${q.venue}|${q.key}#miss1`) ? 2 : 1}`}, current_date) on conflict do nothing`;
          return;
        }
        await sql`insert into outside_seen (venue, event_id, day) values (${q.venue}, ${q.key}, current_date) on conflict do nothing`;
        const question: OutsideQuestion = { venue: detail.venue, title: detail.title, category: detail.category, closesAt: detail.closesAt, rules: detail.rules, outcomes: detail.outcomes.slice(0, 40).map((o) => ({ label: o.outcome, price: o.price })) };
        const late = new Promise<OutsideRead[]>((resolve) => setTimeout(() => resolve([]), 12000));
        const reads = (await Promise.all(READERS.map((reader) => Promise.race([reader(question, Date.now()).catch(() => [] as OutsideRead[]), late])))).flat();
        asked += 1;
        for (const read of reads) {
          if (typeof read.chance !== "number" || !(read.chance >= 0 && read.chance <= 1) || !read.chanceFor) continue;
          // The outcome must be named exactly once, and its quote must be the one the exchange gave just now: an
          // outcome the live answer left out keeps its stored quote, which may be hours old.
          const named = detail.outcomes.filter((o) => o.outcome.toLowerCase() === String(read.chanceFor).toLowerCase());
          const row = named.length === 1 ? named[0] : null;
          if (!row || !row.fresh) continue;
          // Amendment 1: only a chance that is comparable to the exchange's price is written, and how it was made is kept.
          if (!admitMark(read, { title: detail.title, rules: detail.rules, closesAt: detail.closesAt }, Date.now())) continue;
          await sql`insert into outside_marks (venue, id, source, day, event_id, event, outcome, url, chance, bid, ask, closes_at, rev, method, source_as_of)
            values (${detail.venue}, ${row.id}, ${String(read.id).slice(0, 60)}, current_date, ${q.key}, ${detail.title}, ${row.outcome}, ${detail.url}, ${read.chance}, ${row.bid}, ${row.ask}, ${detail.closesAt}, 2, ${String(read.method ?? "").slice(0, 600)}, ${String(read.asOf ?? "").slice(0, 40)})
            on conflict do nothing`;
          written += 1;
        }
      }),
    );
  }
  return `outside: asked about ${asked} question${asked === 1 ? "" : "s"}, wrote ${written} mark${written === 1 ? "" : "s"}`;
}

/** Readers that are the same source under several ids are scored together. */
const family = (source: string) => source.replace(/^(cboe)-.*$/, "$1").replace(/^(deribit)-.*$/, "$1").replace(/^(cleveland)-.*$/, "$1").replace(/-(btc|eth)$/, "");
const NAMES: Record<string, string> = { cboe: "Cboe options (S&P 500)", deribit: "Deribit options (coins)", "fed-futures": "Fed funds futures", "espn-moneyline": "Bookmakers' line (via ESPN)", "espn-predictor": "ESPN model", cleveland: "Cleveland Fed nowcast", predictit: "PredictIt", smarkets: "Smarkets", manifold: "Manifold (play money)", "weather-models": "Weather model ensembles", "open-meteo-ensemble": "Weather model ensembles" };

export type OutsideGap = { venue: string; event: string; outcome: string; url: string; source: string; chance: number; bid: number | null; ask: number | null; side: "yes" | "no"; price: number; edge: number; closesAt: string | null; at: string };
export type OutsideSource = { source: string; name: string; marks: number; open: number; settled: Tally; verdict: "usable" | "nothing found" | "filling in"; /** Log loss of the source and of the quote's middle on settled marks: lower is better. */ sourceLoss: number | null; priceLoss: number | null; scored: number };
export type OutsideRecord = { since: string | null; marks: number; needed: number; threshold: number; sources: OutsideSource[]; all: Tally; gaps: OutsideGap[] };

type Mark = { venue: string; id: string; source: string; at: string; event_id: string; event: string; outcome: string; url: string; chance: number; bid: number | null; ask: number | null; closes_at: string | null; yes: boolean | null; settled: boolean };

/** The forward record so far: per source, the paper trades the registered rule made and how the settled ones did; and the gaps open now. */
export async function outsideRecord(sql: Sql): Promise<OutsideRecord> {
  const marks = await sql<Mark>`
    select m.venue, m.id, m.source, to_char(m.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at, m.event_id, m.event, m.outcome, m.url, m.chance, m.bid, m.ask,
      to_char(m.closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as closes_at, r.yes, (r.venue is not null) as settled
    from outside_marks m left join bet_results r on r.venue = m.venue and r.id = m.id
    where m.rev >= 2
    order by m.at limit 400000`;
  // The first mark of each bet and source that triggers the rule is the entry; later marks of that pair are ignored.
  const entered = new Set<string>();
  const bySource = new Map<string, { marks: number; open: number; rows: Array<{ block: string; result: number; won: boolean; price: number; fee: number }>; sLoss: number; pLoss: number; scored: number }>();
  // What is open now is read from the latest mark of each bet and source, not from the entry, whose quote may be days old.
  const latest = new Map<string, Mark>();
  const hold = (x: number) => Math.min(0.995, Math.max(0.005, x));
  const now = Date.now();
  for (const m of marks) {
    const source = family(m.source);
    const s = bySource.get(source) ?? { marks: 0, open: 0, rows: [], sLoss: 0, pLoss: 0, scored: 0 };
    bySource.set(source, s);
    s.marks += 1;
    if (m.settled && m.yes != null && m.bid != null && m.ask != null && m.ask > m.bid) {
      const mid = (Number(m.bid) + Number(m.ask)) / 2;
      s.sLoss += -Math.log(m.yes ? hold(Number(m.chance)) : 1 - hold(Number(m.chance)));
      s.pLoss += -Math.log(m.yes ? hold(mid) : 1 - hold(mid));
      s.scored += 1;
    }
    const key = `${m.venue}|${m.id}|${source}`;
    latest.set(key, m);
    if (entered.has(key)) continue;
    const entry = entryFor(m.venue, Number(m.chance), m.bid == null ? null : Number(m.bid), m.ask == null ? null : Number(m.ask));
    if (!entry) continue;
    entered.add(key);
    if (m.settled) {
      if (m.yes == null) continue;
      const result = resultOf(entry, m.yes);
      s.rows.push({ block: `${source}|${m.venue}|${m.event_id}`, result, won: result > 0, price: entry.price, fee: entry.fee });
    } else if (!m.closes_at || Date.parse(m.closes_at) > now) {
      s.open += 1;
    }
  }
  const gaps: OutsideGap[] = [];
  for (const m of latest.values()) {
    if (m.settled || (m.closes_at && Date.parse(m.closes_at) <= now)) continue;
    const entry = entryFor(m.venue, Number(m.chance), m.bid == null ? null : Number(m.bid), m.ask == null ? null : Number(m.ask));
    if (!entry) continue;
    const source = family(m.source);
    gaps.push({ venue: m.venue, event: m.event, outcome: m.outcome, url: m.url, source: NAMES[source] ?? source, chance: Number(m.chance), bid: m.bid, ask: m.ask, side: entry.side, price: entry.price, edge: entry.edge, closesAt: m.closes_at, at: m.at });
  }
  const sources = [...bySource.entries()].map(([source, s]) => {
    const settled = tally(s.rows);
    return { source, name: NAMES[source] ?? source, marks: s.marks, open: s.open, settled, verdict: verdictOf(settled), sourceLoss: s.scored ? s.sLoss / s.scored : null, priceLoss: s.scored ? s.pLoss / s.scored : null, scored: s.scored };
  }).sort((a, b) => b.marks - a.marks);
  return { since: marks[0]?.at.slice(0, 10) ?? null, marks: marks.length, needed: NEEDED_BLOCKS, threshold: THRESHOLD, sources, all: tally([...bySource.values()].flatMap((s) => s.rows.map((r) => ({ ...r, block: r.block.slice(r.block.indexOf("|") + 1) })))), gaps: gaps.sort((a, b) => b.edge - a.edge).slice(0, 40) };
}

export type Pick = {
  venue: string;
  key: string;
  title: string;
  url: string;
  closesAt: string | null;
  /** Who or what to pick, its chance by the exchange's price, what a share costs and what a dollar staked returns if it is right. */
  pick: string;
  chance: number;
  /** True when the pick is the "yes" side of the bet the exchange lists, false when it is "no" (or the second of two named sides). */
  yesSide: boolean;
  cost: number | null;
  returns: number | null;
  /** Buyers and sellers within three cents of each other. */
  firm: boolean;
  /** What outside sources read in the last two days say about the same outcome, as a chance for the pick. */
  sources: Array<{ name: string; chance: number }>;
  /** strong: firm quote and an outside source agrees, none disagrees. contested: a source differs by five points or more. price: nothing outside to check it against. */
  strength: "strong" | "contested" | "price";
};
export type Upside = OutsideGap & { /** What a dollar staked returns if the source is right, after the fee. */ returns: number; /** The return to expect per dollar if the source's chance is the true one. */ expected: number };
export type PicksBoard = { winners: Pick[]; wrong: Upside[]; marks: number; since: string | null; /** Sources the forward record has found usable so far. */ usable: string[] };

/**
 * The two lists a visitor wants first: the likeliest winners among heavily traded questions closing within a
 * month, each checked against whatever outside sources have said about it; and the bets where an outside source
 * says the price is wrong, ordered by what they would return if the source is right. The first list is the
 * exchange's own price, which the audit found accurate. The second is unproven until the forward record matures.
 */
export async function picksBoard(sql: Sql, venueIn?: string): Promise<PicksBoard> {
  const venue = venueIn === "kalshi" || venueIn === "polymarket" ? venueIn : undefined;
  const { searchQuestions } = await import("@/lib/bets.server");
  const { leaderOf } = await import("@/lib/bets");
  const { feeAt } = await import("@/lib/outside-ledger");
  const rows: Awaited<ReturnType<typeof searchQuestions>>["rows"] = [];
  // The most traded questions, in order of trading; those with a clear favourite are kept below and shown surest first.
  for (let offset = 0; offset < 900; offset += 60) {
    const page = await searchQuestions(sql, { venue, offset });
    rows.push(...page.rows);
    if (page.rows.length < 60) break;
  }
  // One pick per family of questions: a ladder of "Bitcoin above ___" bets is one question asked many ways.
  const families = new Set<string>();
  const recent = await sql<{ venue: string; id: string; source: string; chance: number }>`
    select distinct on (venue, id, source) venue, id, source, chance from outside_marks where rev >= 2 and at > now() - interval '2 days' order by venue, id, source, at desc`;
  const byBet = new Map<string, Array<{ name: string; chance: number }>>();
  for (const m of recent) {
    const k = `${m.venue}|${m.id}`;
    const name = NAMES[family(m.source)] ?? family(m.source);
    if (!byBet.has(k)) byBet.set(k, []);
    if (!byBet.get(k)!.some((x) => x.name === name)) byBet.get(k)!.push({ name, chance: Number(m.chance) });
  }
  const month = Date.now() + 30 * 86400000;
  const winners: Pick[] = [];
  for (const q of rows) {
    if (winners.length >= 30) break;
    if (!q.closesAt || Date.parse(q.closesAt) > month || Date.parse(q.closesAt) < Date.now()) continue;
    const lead = leaderOf(q.top.map((t) => ({ ...t })) as Parameters<typeof leaderOf>[0], q.exclusive);
    const top = q.top[0];
    // Above 95 in 100 a pick is all but settled and pays almost nothing; below 60 there is no clear favourite.
    if (!lead || !top || lead.chance < 0.6 || lead.chance > 0.95) continue;
    const stem = `${q.venue}|${q.title.split(":")[0].replace(/\d[\d,.]*/g, "#").trim().toLowerCase()}`;
    if (families.has(stem)) continue;
    // A pick whose asking price is far from its chance has a stale or one-sided quote: its return would mislead.
    if (lead.cost == null || Math.abs(lead.cost - lead.chance) > 0.06) continue;
    families.add(stem);
    // The same test leaderOf uses to treat a question as a field of named outcomes.
    const yesIsPick = q.exclusive && q.top.filter((t) => t.price != null).length > 1 ? true : !lead.against && !(top.other && lead.label === top.other);
    const sources = (byBet.get(`${q.venue}|${top.id}`) ?? []).map((x) => ({ name: x.name, chance: yesIsPick ? x.chance : 1 - x.chance }));
    const firm = top.bid != null && top.ask != null && top.ask - top.bid <= 0.03;
    const off = sources.some((x) => Math.abs(x.chance - lead.chance) >= 0.05);
    const agree = sources.some((x) => Math.abs(x.chance - lead.chance) < 0.05);
    const fee = lead.cost != null ? feeAt(q.venue, lead.cost) : 0;
    winners.push({
      venue: q.venue, key: q.key, title: q.title, url: q.url, closesAt: q.closesAt,
      pick: lead.named ? lead.label : lead.against ? "No" : "Yes",
      chance: lead.chance, yesSide: yesIsPick, cost: lead.cost, returns: lead.cost != null && lead.cost > 0 ? (1 - lead.cost - fee) / (lead.cost + fee) : null,
      firm, sources, strength: off ? "contested" : firm && agree ? "strong" : "price",
    });
  }
  winners.sort((a, b) => b.chance - a.chance);
  winners.splice(14);
  const record = await outsideRecord(sql);
  const wrong = record.gaps
    .filter((g) => !venue || g.venue === venue)
    .map((g) => {
      const fee = feeAt(g.venue, g.price);
      const side = g.side === "yes" ? g.chance : 1 - g.chance;
      return { ...g, returns: (1 - g.price - fee) / (g.price + fee), expected: side / (g.price + fee) - 1 };
    })
    .sort((a, b) => b.expected - a.expected)
    .slice(0, 12);
  return { winners, wrong, marks: record.marks, since: record.since, usable: record.sources.filter((s) => s.verdict === "usable").map((s) => s.name) };
}
