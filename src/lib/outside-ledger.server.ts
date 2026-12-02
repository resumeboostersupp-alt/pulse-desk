import type { Sql } from "@/lib/db";
import { READERS } from "@/lib/outside/readers";
import type { OutsideQuestion, OutsideRead } from "@/lib/outside/types";
import { entryFor, resultOf, tally, verdictOf, NEEDED_BLOCKS, THRESHOLD, type Tally } from "@/lib/outside-ledger";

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
    for (const q of page.rows) if (picked.length < PER_RUN && soon(q.closesAt) && !seen.has(`${q.venue}|${q.key}`)) picked.push({ venue: q.venue, key: q.key });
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
        if (!detail || !detail.live) return;
        await sql`insert into outside_seen (venue, event_id, day) values (${q.venue}, ${q.key}, current_date) on conflict do nothing`;
        const question: OutsideQuestion = { venue: detail.venue, title: detail.title, category: detail.category, closesAt: detail.closesAt, rules: detail.rules, outcomes: detail.outcomes.slice(0, 40).map((o) => ({ label: o.outcome, price: o.price })) };
        const late = new Promise<OutsideRead[]>((resolve) => setTimeout(() => resolve([]), 12000));
        const reads = (await Promise.all(READERS.map((reader) => Promise.race([reader(question, Date.now()).catch(() => [] as OutsideRead[]), late])))).flat();
        asked += 1;
        for (const read of reads) {
          if (typeof read.chance !== "number" || !(read.chance >= 0 && read.chance <= 1) || !read.chanceFor) continue;
          const row = detail.outcomes.find((o) => o.outcome.toLowerCase() === String(read.chanceFor).toLowerCase());
          if (!row) continue;
          await sql`insert into outside_marks (venue, id, source, day, event_id, event, outcome, url, chance, bid, ask, closes_at)
            values (${detail.venue}, ${row.id}, ${String(read.id).slice(0, 60)}, current_date, ${q.key}, ${detail.title}, ${row.outcome}, ${detail.url}, ${read.chance}, ${row.bid}, ${row.ask}, ${detail.closesAt})
            on conflict do nothing`;
          written += 1;
        }
      }),
    );
  }
  return `outside: asked about ${asked} question${asked === 1 ? "" : "s"}, wrote ${written} mark${written === 1 ? "" : "s"}`;
}

/** Readers that are the same source under several ids are scored together. */
const family = (source: string) => source.replace(/^(cboe)-.*$/, "$1").replace(/^(deribit)-.*$/, "$1").replace(/^(espn)-.*$/, "$1").replace(/-(btc|eth)$/, "");
const NAMES: Record<string, string> = { cboe: "Cboe options (S&P 500)", deribit: "Deribit options (coins)", "fed-futures": "Fed funds futures", espn: "ESPN model and bookmakers' line", predictit: "PredictIt", smarkets: "Smarkets", manifold: "Manifold (play money)", "weather-models": "Weather model ensembles", "open-meteo-ensemble": "Weather model ensembles" };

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
    order by m.at limit 20000`;
  // The first mark of each bet and source that triggers the rule is the entry; later marks of that pair are ignored.
  const entered = new Set<string>();
  const bySource = new Map<string, { marks: number; open: number; rows: Array<{ block: string; result: number; won: boolean; price: number; fee: number }>; sLoss: number; pLoss: number; scored: number }>();
  const gaps: OutsideGap[] = [];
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
      gaps.push({ venue: m.venue, event: m.event, outcome: m.outcome, url: m.url, source: NAMES[source] ?? source, chance: Number(m.chance), bid: m.bid, ask: m.ask, side: entry.side, price: entry.price, edge: entry.edge, closesAt: m.closes_at, at: m.at });
    }
  }
  const sources = [...bySource.entries()].map(([source, s]) => {
    const settled = tally(s.rows);
    return { source, name: NAMES[source] ?? source, marks: s.marks, open: s.open, settled, verdict: verdictOf(settled), sourceLoss: s.scored ? s.sLoss / s.scored : null, priceLoss: s.scored ? s.pLoss / s.scored : null, scored: s.scored };
  }).sort((a, b) => b.marks - a.marks);
  return { since: marks[0]?.at.slice(0, 10) ?? null, marks: marks.length, needed: NEEDED_BLOCKS, threshold: THRESHOLD, sources, all: tally([...bySource.values()].flatMap((s) => s.rows)), gaps: gaps.sort((a, b) => b.edge - a.edge).slice(0, 40) };
}
