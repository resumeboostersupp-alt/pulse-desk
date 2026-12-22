// sentiment7 items 3 and 4: two DESCRIPTIVE reads of stored rows, registered before any read
// (2026-12-22-sentiment7-event-score-change, 2026-12-22-sentiment7-bet-stance-lead-or-follow). Pure: no database, no
// network, no clock. The reads are in descriptive.server.ts; the route is /api/sentiment3?part=events|betstance.
// Neither is a test: no p-value is used for a claim and neither enters the register's Benjamini-Hochberg family.

/** Wilson 95% interval of k in n (null for n = 0). */
export function wilson(k: number, n: number): { share: number; lo: number; hi: number } | null {
  if (!(n > 0)) return null;
  const z = 1.959964;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return { share: r(p), lo: r(Math.max(0, c - h)), hi: r(Math.min(1, c + h)) };
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs: readonly number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r3 = (x: number | null) => (x == null ? null : Math.round(x * 1000) / 1000);

// ------------------------------------------------------------------------------------------- 4. bet stance

/** One scored story: its outcome's price move (0..1 a share) in the 24 hours before the site first saw it and after. */
export type StanceMove = { venue: string; event: string; stance: "yes" | "no" | "neutral"; before: number | null; after: number | null; entryAgeHours: number | null };
export type LeadFollowCell = {
  n: number;
  /** Signed stories whose move before was not zero: the share that had already moved the story's way. */
  follows: ({ nonzero: number } & NonNullable<ReturnType<typeof wilson>>) | null;
  /** Signed stories whose move after was not zero: the share that went on to move the story's way. */
  leads: ({ nonzero: number } & NonNullable<ReturnType<typeof wilson>>) | null;
  /** Mean of sign x move, in cents a share. */
  meanBeforeCents: number | null;
  meanAfterCents: number | null;
};
export type LeadFollow = { pooled: LeadFollowCell; byVenue: Record<string, LeadFollowCell>; neutral: { n: number; meanAbsBeforeCents: number | null; meanAbsAfterCents: number | null }; dropped: number; events: number; topEventShare: number | null; entryAgeP50Hours: number | null };

function lfCell(rows: readonly StanceMove[]): LeadFollowCell {
  const signed = rows.filter((r) => r.stance !== "neutral" && r.before != null && r.after != null);
  const s = (r: StanceMove) => (r.stance === "yes" ? 1 : -1);
  const b = signed.filter((r) => r.before !== 0);
  const a = signed.filter((r) => r.after !== 0);
  const fb = wilson(b.filter((r) => s(r) * r.before! > 0).length, b.length);
  const fa = wilson(a.filter((r) => s(r) * r.after! > 0).length, a.length);
  return {
    n: signed.length,
    follows: fb ? { nonzero: b.length, ...fb } : null,
    leads: fa ? { nonzero: a.length, ...fa } : null,
    meanBeforeCents: r3(mean(signed.map((r) => 100 * s(r) * r.before!))),
    meanAfterCents: r3(mean(signed.map((r) => 100 * s(r) * r.after!))),
  };
}

/** Does a story's stance agree with the price move before the site saw it (follows) or after (leads)? */
export function leadOrFollow(rows: readonly StanceMove[]): LeadFollow {
  const usable = rows.filter((r) => r.before != null && r.after != null);
  const byVenue: Record<string, LeadFollowCell> = {};
  for (const v of [...new Set(usable.map((r) => r.venue))].sort()) byVenue[v] = lfCell(usable.filter((r) => r.venue === v));
  const neutral = usable.filter((r) => r.stance === "neutral");
  const perEvent = new Map<string, number>();
  for (const r of usable) perEvent.set(`${r.venue}|${r.event}`, (perEvent.get(`${r.venue}|${r.event}`) ?? 0) + 1);
  const top = Math.max(0, ...perEvent.values());
  const ages = usable.map((r) => r.entryAgeHours).filter((x): x is number => x != null && Number.isFinite(x));
  return {
    pooled: lfCell(usable),
    byVenue,
    neutral: { n: neutral.length, meanAbsBeforeCents: r3(mean(neutral.map((r) => 100 * Math.abs(r.before!)))), meanAbsAfterCents: r3(mean(neutral.map((r) => 100 * Math.abs(r.after!)))) },
    dropped: rows.length - usable.length,
    events: perEvent.size,
    topEventShare: usable.length ? r3(top / usable.length) : null,
    entryAgeP50Hours: r3(median(ages)),
  };
}

/** A stored quote: when it was stored, its bid, ask and price (any may be missing). */
export type Quote = { at: number; bid: number | null; ask: number | null; price: number | null };
/** The mid of bid and ask when both exist, else the stored price. */
export const quoteValue = (q: Quote | null | undefined): number | null => (!q ? null : q.bid != null && q.ask != null ? (q.bid + q.ask) / 2 : q.price);

/** Before and after moves around `seen` from one outcome's quotes (sorted or not): P0 at or before seen, P-24 at or before seen - 24 h, P+24 the first at or after seen + 24 h. */
export function movesAround(quotes: readonly Quote[], seen: number): { before: number | null; after: number | null; entryAgeHours: number | null } {
  const day = 86_400_000;
  let p0: Quote | null = null;
  let pm: Quote | null = null;
  let pp: Quote | null = null;
  for (const q of quotes) {
    if (quoteValue(q) == null) continue;
    if (q.at <= seen && (!p0 || q.at > p0.at)) p0 = q;
    if (q.at <= seen - day && (!pm || q.at > pm.at)) pm = q;
    if (q.at >= seen + day && (!pp || q.at < pp.at)) pp = q;
  }
  const v0 = quoteValue(p0);
  const vm = quoteValue(pm);
  const vp = quoteValue(pp);
  return { before: v0 != null && vm != null ? r3x(v0 - vm) : null, after: v0 != null && vp != null ? r3x(vp - v0) : null, entryAgeHours: p0 ? Math.round(((seen - p0.at) / 3_600_000) * 10) / 10 : null };
}
const r3x = (x: number) => Math.round(x * 1e5) / 1e5;

// ------------------------------------------------------------------------------------------- 3. events

/** Raw media score by symbol on one recorded session (sentiment3-day rows: symbol -> score or null). */
export type ScoreDay = { day: string; scores: ReadonlyMap<string, number | null> };
/** One dated company event: ticker, kind, its session (the first session whose close is after it was first seen), and its stance (+1, -1, 0). */
export type DatedEvent = { ticker: string; kind: string; session: string; stance: 1 | -1 | 0 };
export type EventChangeCell = { kind: string; events: number; dropped: number; meanAbsChange: number | null; medianAbsChange: number | null; signAgrees: ReturnType<typeof wilson> & { signed: number } | null; fromNone: number };
export type EventChange = { sessions: number; firstDay: string | null; lastDay: string | null; cells: EventChangeCell[]; base: { pairs: number; meanAbsChange: number | null; medianAbsChange: number | null; fromNone: number } };

/**
 * The score's change across each event: score on the record of the session after the event minus the record of the
 * session before it (both recorded; a side with no score is "none"). Base: the same tickers' record pairs two
 * recorded sessions apart with no event of theirs in between.
 */
export function eventScoreChange(days: readonly ScoreDay[], events: readonly DatedEvent[]): EventChange {
  const order = [...days].sort((a, b) => (a.day < b.day ? -1 : 1));
  const idx = new Map(order.map((d, i) => [d.day, i]));
  const evAt = new Map<string, Set<number>>();
  const usable: Array<{ e: DatedEvent; before: number | null; after: number | null }> = [];
  let dropped = 0;
  const droppedBy = new Map<string, number>();
  for (const e of events) {
    const i = idx.get(e.session);
    if (i == null || i < 1 || i + 1 >= order.length || !order[i - 1].scores.has(e.ticker) || !order[i + 1].scores.has(e.ticker)) {
      dropped++;
      droppedBy.set(e.kind, (droppedBy.get(e.kind) ?? 0) + 1);
      continue;
    }
    if (!evAt.has(e.ticker)) evAt.set(e.ticker, new Set());
    evAt.get(e.ticker)!.add(i);
    usable.push({ e, before: order[i - 1].scores.get(e.ticker) ?? null, after: order[i + 1].scores.get(e.ticker) ?? null });
  }
  const cellOf = (kind: string, xs: typeof usable): EventChangeCell => {
    const both = xs.filter((x) => x.before != null && x.after != null);
    const ch = both.map((x) => x.after! - x.before!);
    const signed = both.filter((x) => x.e.stance !== 0 && x.after! !== x.before!);
    const agree = signed.filter((x) => Math.sign(x.after! - x.before!) === x.e.stance).length;
    const w = wilson(agree, signed.length);
    return {
      kind,
      events: xs.length,
      dropped: kind === "all" ? dropped : droppedBy.get(kind) ?? 0,
      meanAbsChange: r3(mean(ch.map(Math.abs))),
      medianAbsChange: r3(median(ch.map(Math.abs))),
      signAgrees: w ? { signed: signed.length, ...w } : null,
      fromNone: xs.filter((x) => x.before == null && x.after != null).length,
    };
  };
  const kinds = [...new Set(usable.map((x) => x.e.kind))].sort();
  const cells = [cellOf("all", usable), ...kinds.map((k) => cellOf(k, usable.filter((x) => x.e.kind === k)))];
  // Base: tickers with an event, every recorded pair (i-1, i+1) where the ticker has no event at i-1, i or i+1.
  const base: number[] = [];
  let baseFromNone = 0;
  let basePairs = 0;
  for (const t of evAt.keys()) {
    const at = evAt.get(t)!;
    for (let i = 1; i + 1 < order.length; i++) {
      if (at.has(i - 1) || at.has(i) || at.has(i + 1)) continue;
      if (!order[i - 1].scores.has(t) || !order[i + 1].scores.has(t)) continue;
      basePairs++;
      const b = order[i - 1].scores.get(t) ?? null;
      const a = order[i + 1].scores.get(t) ?? null;
      if (b != null && a != null) base.push(a - b);
      else if (b == null && a != null) baseFromNone++;
    }
  }
  return {
    sessions: order.length,
    firstDay: order[0]?.day ?? null,
    lastDay: order.at(-1)?.day ?? null,
    cells,
    base: { pairs: basePairs, meanAbsChange: r3(mean(base.map(Math.abs))), medianAbsChange: r3(median(base.map(Math.abs))), fromNone: baseFromNone },
  };
}
