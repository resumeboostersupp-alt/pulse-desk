// The Politics tab grouped by race or topic, with each question's price history, venue gap and polls. Pure helpers:
// the tests run them on fixtures. Display only; nothing here is a pick (no registered test of a politics pick passed).

export type RaceGroup = "president-2028" | "senate" | "house" | "governor" | "local" | "congress-laws" | "administration" | "courts" | "world" | "other";

export const RACE_LABEL: Record<RaceGroup, string> = {
  "president-2028": "2028 presidential race",
  senate: "Senate races",
  house: "House races and control",
  governor: "Governors",
  local: "Mayors and local races",
  "congress-laws": "Congress and bills",
  administration: "The administration and the cabinet",
  courts: "Courts",
  world: "World leaders and elections abroad",
  other: "Other political questions",
};
export const RACE_ORDER: RaceGroup[] = ["president-2028", "senate", "house", "governor", "local", "congress-laws", "administration", "courts", "world", "other"];

const RULES: Array<[RaceGroup, RegExp]> = [
  ["president-2028", /\b(2028|presidential (election|nominee|race|primary)|president(ial)? winner|nominee 2028)\b/i],
  ["senate", /\bsenate\b/i],
  ["house", /\b(house (race|seat|control|majority)|congressional district|win the house|control of the house)\b/i],
  ["house", /\b[A-Z]{2}-\d{1,2}\b/],
  ["governor", /\bgovernor|gubernatorial\b/i],
  ["local", /\bmayor|city council|county\b/i],
  ["courts", /\b(supreme court|scotus|justice|court rul|indict|convicted|trial)\b/i],
  ["congress-laws", /\b(act|bill|h\.r\.|signed into law|shutdown|debt ceiling|filibuster|impeach)\b/i],
  ["administration", /\b(cabinet|secretary|fed chair|white house|executive order|tariffs?|pardon|approval rating|trump|vance|press secretary)\b/i],
  ["world", /\b(prime minister|chancellor|parliament|israel|france|french|uk|britain|canada|germany|japan|china|russia|ukraine|iran|taiwan|india|brazil|mexico|eu\b|nato|invade|ceasefire|election in)\b/i],
];

/** The race or topic a question is about, from its title; the first rule that applies wins. */
export function raceOf(title: string): RaceGroup {
  const t = String(title ?? "");
  for (const [g, re] of RULES) if (re.test(t)) return g;
  return "other";
}

export type FieldLike = { venue: "Kalshi" | "Polymarket"; id: string; title: string; volume: number; closes: string | null; outcomes: Array<{ name: string; p: number }> };
export type MatchLike = { kalshi: { id: string }; poly: { id: string }; shared: Array<{ name: string; kalshi: number; poly: number; gap: number }> };

export type VenueGap = { name: string; pts: number; other: string };
export type GroupedField<F extends FieldLike> = F & {
  /** The widest same-name gap with the other venue (this venue less the other), when the question was paired. */
  gap: VenueGap | null;
};

/** Every listed question grouped by race or topic (groups in a fixed order, questions busiest first), with its widest venue gap. */
export function groupPolitics<F extends FieldLike>(fields: F[], matches: MatchLike[]): Array<{ group: RaceGroup; label: string; fields: GroupedField<F>[] }> {
  const gapFor = (f: F): VenueGap | null => {
    const m = matches.find((x) => (f.venue === "Kalshi" ? x.kalshi.id : x.poly.id) === f.id);
    if (!m || !m.shared.length) return null;
    const w = [...m.shared].sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))[0];
    // The gap between the two chances as whole percents (each venue's chance is shown rounded), so 44.5% against 43.4%
    // (shown 45% and 43%) reads 2 pts, not 1.
    const [mine, theirs] = f.venue === "Kalshi" ? [w.kalshi, w.poly] : [w.poly, w.kalshi];
    return { name: w.name, pts: Math.round(mine * 100) - Math.round(theirs * 100), other: f.venue === "Kalshi" ? "Polymarket" : "Kalshi" };
  };
  const by = new Map<RaceGroup, GroupedField<F>[]>();
  for (const f of fields) {
    const g = raceOf(f.title);
    const list = by.get(g) ?? [];
    list.push({ ...f, gap: gapFor(f) });
    by.set(g, list);
  }
  return RACE_ORDER.filter((g) => by.get(g)?.length).map((g) => ({ group: g, label: RACE_LABEL[g], fields: (by.get(g) ?? []).sort((a, b) => (b.volume || 0) - (a.volume || 0)) }));
}

// ------------------------------------------------------------------ Polymarket history of the leading name

export type PmLead = { slug: string; title: string; name: string; token: string; price: number | null; endDate: string | null; resolutionSource: string | null };
export type PmSpark = { first: number | null; last: number | null; low: number | null; high: number | null; from: string | null; to: string | null; points: number[] };

const num = (x: unknown): number | null => {
  const v = typeof x === "string" ? Number(x) : x;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
};
const list = (x: unknown): unknown[] => {
  if (Array.isArray(x)) return x;
  if (typeof x === "string") {
    try {
      const v = JSON.parse(x);
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }
  return [];
};

/** Gamma events: for each, the open market with the highest "Yes" price (the leading name) and its token. */
export function parseLeads(json: unknown): PmLead[] {
  if (!Array.isArray(json)) return [];
  const out: PmLead[] = [];
  for (const e of json as Array<Record<string, unknown>>) {
    const slug = typeof e?.slug === "string" ? e.slug : null;
    if (!slug) continue;
    const markets = (Array.isArray(e.markets) ? (e.markets as Array<Record<string, unknown>>) : []).filter((m) => m && m.closed !== true && m.active !== false && list(m.clobTokenIds).length >= 1);
    // An inactive placeholder (Gamma keeps one beside the live market under the same name, priced 0.49) is never a
    // lead (dataaudit2 W1): the filter above leaves out active === false.
    let best: { m: Record<string, unknown>; p: number } | null = null;
    for (const m of markets) {
      const p = num(list(m.outcomePrices)[0]);
      if (p == null) continue;
      if (!best || p > best.p) best = { m, p };
    }
    if (!best) continue;
    const token = String(list(best.m.clobTokenIds)[0]);
    if (!/^\d{6,}$/.test(token)) continue;
    const name = typeof best.m.groupItemTitle === "string" && best.m.groupItemTitle ? best.m.groupItemTitle : typeof best.m.question === "string" ? best.m.question : "Yes";
    const rs = typeof e.resolutionSource === "string" && e.resolutionSource.trim() ? e.resolutionSource.trim() : typeof best.m.resolutionSource === "string" && (best.m.resolutionSource as string).trim() ? (best.m.resolutionSource as string).trim() : null;
    out.push({ slug, title: typeof e.title === "string" ? e.title : slug, name, token, price: best.p, endDate: typeof e.endDate === "string" ? e.endDate : null, resolutionSource: rs });
  }
  return out;
}

/** prices-history {history:[{t, p}]} as a spark of at most `max` points, oldest first, with its span. */
export function parseSpark(json: unknown, max = 40): PmSpark | null {
  const h = (json as { history?: unknown } | null)?.history;
  if (!Array.isArray(h)) return null;
  const pts = (h as Array<Record<string, unknown>>)
    .map((x) => ({ t: num(x?.t), p: num(x?.p) }))
    .filter((x): x is { t: number; p: number } => x.t != null && x.p != null && x.p >= 0 && x.p <= 1)
    .sort((a, b) => a.t - b.t);
  if (!pts.length) return null;
  const step = Math.max(1, Math.ceil(pts.length / max));
  const kept = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
  const ps = pts.map((x) => x.p);
  return { first: ps[0], last: ps[ps.length - 1], low: Math.min(...ps), high: Math.max(...ps), from: new Date(pts[0].t * 1000).toISOString(), to: new Date(pts[pts.length - 1].t * 1000).toISOString(), points: kept.map((x) => Math.round(x.p * 1000) / 1000) };
}

// ------------------------------------------------------------------ polls

export type PollLine = { type: string; subject: string; pollster: string; end: string; sample: number | null; population: string | null; url: string | null; answers: Array<{ choice: string; pct: number }> };

/** The newest poll per pollster in the last `days` days, newest first, at most `max`. Partisan polls are left out. */
export function latestPolls(polls: Array<PollLine & { partisan?: boolean }>, now: number, days = 30, max = 8): PollLine[] {
  const since = new Date(now - days * 86_400_000).toISOString().slice(0, 10);
  const seen = new Set<string>();
  const out: PollLine[] = [];
  for (const p of [...polls].filter((x) => !x.partisan && x.end >= since).sort((a, b) => b.end.localeCompare(a.end))) {
    const k = `${p.type}|${p.subject}|${p.pollster}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ type: p.type, subject: p.subject, pollster: p.pollster, end: p.end, sample: p.sample, population: p.population, url: p.url, answers: p.answers });
    if (out.length >= max) break;
  }
  return out;
}

// ------------------------------------------------------------------------------- tabs11: the kept polling average

/** One stored day of the polling average (poll_daily, bets8): the plain mean of the polls the site held that day. */
export type PollDayRow = { day: string; type: string; subject: string; choice: string; pct: number; polls: number; newest: string };
export type PollAverageLine = { type: string; subject: string; choice: string; points: Array<{ day: string; pct: number; polls: number; newest: string }> };
export type PollAverages = { asOf: string | null; days: number; lines: PollAverageLine[] };

/**
 * The kept daily averages as one line per poll type, subject and answer, oldest day first. Per type and subject only
 * the `top` answers by their newest average are kept (approve and disapprove; the two parties). Pure.
 */
export function pollAverageLines(rows: readonly PollDayRow[], top = 2): PollAverages {
  const by = new Map<string, PollAverageLine>();
  const days = new Set<string>();
  for (const r of rows) {
    if (!r || !Number.isFinite(r.pct) || !/^\d{4}-\d\d-\d\d/.test(r.day)) continue;
    const day = r.day.slice(0, 10);
    days.add(day);
    const k = `${r.type}|${r.subject}|${r.choice}`;
    const line = by.get(k) ?? { type: r.type, subject: r.subject, choice: r.choice, points: [] };
    line.points.push({ day, pct: r.pct, polls: r.polls, newest: r.newest.slice(0, 10) });
    by.set(k, line);
  }
  const groups = new Map<string, PollAverageLine[]>();
  for (const line of by.values()) {
    line.points.sort((a, b) => a.day.localeCompare(b.day));
    const g = `${line.type}|${line.subject}`;
    groups.set(g, [...(groups.get(g) ?? []), line]);
  }
  const lines: PollAverageLine[] = [];
  for (const g of [...groups.keys()].sort()) {
    const kept = groups.get(g)!.sort((a, b) => b.points[b.points.length - 1].pct - a.points[a.points.length - 1].pct || a.choice.localeCompare(b.choice));
    lines.push(...kept.slice(0, top));
  }
  const sorted = [...days].sort();
  return { asOf: sorted[sorted.length - 1] ?? null, days: sorted.length, lines };
}

/**
 * bets9 item 5: the kept daily polling average that speaks to one listed question: approval questions read the approval
 * average (the subject named in the title when the average has one), generic-ballot questions the generic ballot. One
 * line per answer kept, with its latest day, the day the trend starts and the source; null for any other question. Pure.
 */
export type QuestionPollLine = { label: string; text: string; points: number[] };
export function pollLinesFor(title: string, averages: PollAverages | null | undefined): QuestionPollLine[] | null {
  if (!averages?.lines.length) return null;
  const type = /\bapprov(al|e)\b|\bapproval rating\b/i.test(title) ? "approval" : /\bgeneric (congressional )?ballot\b/i.test(title) ? "generic-ballot" : null;
  if (!type) return null;
  const own = averages.lines.filter((l) => l.type === type);
  const named = own.filter((l) => l.subject && new RegExp(`\\b${l.subject.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(title));
  const lines = named.length ? named : own.filter((l) => !l.subject).length ? own.filter((l) => !l.subject) : own.length && new Set(own.map((l) => l.subject)).size === 1 ? own : [];
  if (!lines.length) return null;
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  return lines.map((l) => {
    const first = l.points[0];
    const last = l.points[l.points.length - 1];
    const move = l.points.length > 1 ? ` (${first.pct.toFixed(1)}% on ${day(first.day)})` : "";
    return { label: `${l.choice}: the kept daily poll average`, text: `${l.choice} ${last.pct.toFixed(1)}% on ${day(last.day)}${move}, ${last.polls} ${last.polls === 1 ? "poll" : "polls"}, VoteHub`, points: l.points.map((p) => p.pct / 100) };
  });
}
