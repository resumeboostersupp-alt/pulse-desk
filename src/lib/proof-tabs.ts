// The "proof" tab group's upgrade (2026-12-07, owner: "upgrade every single tab"): Economy, Macro tests, News,
// Holdings, What works, Portfolio, $1K challenge, Model, Record, Tests, Sources and Changelog. Pure helpers only, so
// every lead sentence, ranking and comparison here is tested without a browser. Display only: nothing here decides a
// verdict, writes a record or changes a scored rule; a sentence says only what the figures it is handed say.

/** "in 44 min", "in 5 h", "in 3 days", "out" once the time has passed, "–" when there is no time. */
export function countdownWords(iso: string | null | undefined, now: number): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "–";
  const min = Math.round((t - now) / 60_000);
  if (min <= 0) return "out";
  if (min < 60) return `in ${min} min`;
  if (min < 48 * 60) return `in ${Math.round(min / 60)} h`;
  return `in ${Math.round(min / 1440)} days`;
}

// ------------------------------------------------------------------ Economy: the next releases at a glance

/** The few fields of an economic release card this needs (EconEvent in odds.functions.ts). */
export type GlanceEvent = {
  id: string;
  title: string;
  when: string | null;
  volume: number;
  readAt: string;
  crowdPick: { kind: "middle"; value: number } | { kind: "favorite"; label: string; chance: number } | null;
  ourPick: { basis: "source" | "crowd"; kind: "middle" | "favorite"; value: number | null; label: string | null; source: string | null; agrees: boolean; partial: boolean } | null;
};

export type GlanceRow = {
  id: string;
  title: string;
  when: string | null;
  countdown: string;
  /** The crowd's pick in words: the even-money value of a ladder, or the favourite with its chance. */
  crowd: string | null;
  /** The outside source's own pick, only when a named source states one (never the crowd's copied over). */
  source: string | null;
  sourceName: string | null;
  /** True when the outside source's pick and the crowd's differ. */
  differs: boolean;
  volume: number;
};

const numWords = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 });
const pctWords = (p: number) => (p >= 0.995 ? ">99%" : p < 0.005 ? "<1%" : `${Math.round(p * 100)}%`);

/** The releases still to come, soonest first (a release with no posted time goes last), each in plain words. */
export function econGlance(events: GlanceEvent[] | null | undefined, now: number, limit = 8): GlanceRow[] {
  const rows = (events ?? [])
    .filter((e) => {
      const t = e.when ? Date.parse(e.when) : NaN;
      return !Number.isFinite(t) || t > now;
    })
    .map((e): GlanceRow => {
      const c = e.crowdPick;
      const crowd = !c ? null : c.kind === "middle" ? `${numWords(c.value)} (even money)` : `${c.label} (${pctWords(c.chance)})`;
      const o = e.ourPick;
      const own = o && o.basis === "source" && !o.partial;
      const source = !own ? null : o.kind === "middle" ? (o.value != null ? numWords(o.value) : null) : o.label;
      return { id: e.id, title: e.title, when: e.when, countdown: countdownWords(e.when, now), crowd, source, sourceName: own ? o.source : null, differs: !!own && !o.agrees, volume: Number.isFinite(e.volume) ? e.volume : 0 };
    });
  const at = (r: GlanceRow) => (r.when ? Date.parse(r.when) : Infinity);
  return rows.sort((a, b) => at(a) - at(b)).slice(0, limit);
}

/** The Economy tab's answer sentence: the next release, when, and what the crowd and any named source expect. */
export function econLeadSentence(rows: GlanceRow[]): string {
  const next = rows[0];
  if (!next) return "No economic release with a listed market is coming up right now.";
  const crowd = next.crowd ? ` The crowd's pick: ${next.crowd}.` : "";
  const source = next.source ? ` The outside source (${next.sourceName ?? "–"}) ${next.differs ? "differs" : "agrees"}: ${next.source}.` : " No outside source states its own chance for it.";
  const then = rows.length > 1 ? ` Then ${rows.slice(1, 3).map((r) => `${r.title} (${r.countdown})`).join(" and ")}.` : "";
  return `Next out: ${next.title}, ${next.countdown}.${crowd}${source}${then}`;
}

// ------------------------------------------------------------------ Economy: the OECD tables kept whole

export type OecdTables<C, L> = { cli: C[]; unemployment: L[]; cpi: L[] };

/**
 * A new OECD read with any table that came back empty filled from the last good read (each row keeps its own month,
 * so an older table says how old it is). `incomplete` is true while any table is still empty, so the feed is read
 * again sooner than its daily refresh. Null when neither read holds a single row.
 */
export function mergeOecd<C, L>(prev: OecdTables<C, L> | null | undefined, next: OecdTables<C, L> | null | undefined): (OecdTables<C, L> & { incomplete: boolean }) | null {
  const pick = <T,>(a: T[] | undefined, b: T[] | undefined): T[] => (a && a.length ? a : b && b.length ? b : []);
  const cli = pick(next?.cli, prev?.cli);
  const unemployment = pick(next?.unemployment, prev?.unemployment);
  const cpi = pick(next?.cpi, prev?.cpi);
  if (!cli.length && !unemployment.length && !cpi.length) return null;
  return { cli, unemployment, cpi, incomplete: !cli.length || !unemployment.length || !cpi.length };
}

// ------------------------------------------------------------------ Macro tests

export type MacroLeadInput = {
  readings: Array<{ name: string; date: string; states: Array<{ id: string; label: string; on: boolean | null }> }> | null | undefined;
  /** How many state-market rows held in both halves of history (macroResults' "kept"). */
  kept: number;
  /** The ids of the states with a kept row. */
  keptStates: string[];
  /** How many states were written down. */
  states: number;
};

/** The Macro tab's answer: which states are on now and whether any of them held up on history. */
export function macroLead({ readings, kept, keptStates, states }: MacroLeadInput): { trust: "passed" | "no edge"; sentence: string; asOf: string | null } {
  const on = (readings ?? []).flatMap((r) => r.states.filter((s) => s.on).map((s) => s));
  const dates = (readings ?? []).map((r) => r.date).filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d)).sort();
  const asOf = dates.length ? dates[dates.length - 1] : null;
  const onWords = on.length ? `${on.length} of ${states} written-down states ${on.length === 1 ? "is" : "are"} on now (${on.map((s) => s.label.charAt(0).toLowerCase() + s.label.slice(1)).join("; ")})` : `None of the ${states} written-down states is on now`;
  if (!readings) return { trust: kept ? "passed" : "no edge", sentence: "The latest readings are loading.", asOf: null };
  if (!kept) return { trust: "no edge", sentence: `${onWords}. None of them moved markets the same way in both halves of history, so none is a call on any market.`, asOf };
  const keptOn = on.filter((s) => keptStates.includes(s.id));
  return {
    trust: "passed",
    sentence: `${onWords}. ${kept} state-market ${kept === 1 ? "pair" : "pairs"} held in both halves of history${keptOn.length ? `; ${keptOn.length} of the states on now ${keptOn.length === 1 ? "is" : "are"} among them` : "; none of the states on now is among them"}. Each is a tendency over weeks, not a price target.`,
    asOf,
  };
}

// ------------------------------------------------------------------ Model and Tests: the register's verdicts counted

export type LedgerCounts = { total: number; passed: number; part: number; failed: number; tooFew: number; open: number; other: number };

/** The register's verdicts in five buckets (the words are test-ledger.ts's Verdict values). */
export function ledgerCounts(tests: Array<{ verdict: string }> | null | undefined): LedgerCounts {
  const c: LedgerCounts = { total: 0, passed: 0, part: 0, failed: 0, tooFew: 0, open: 0, other: 0 };
  for (const t of tests ?? []) {
    c.total += 1;
    if (t.verdict === "passed") c.passed += 1;
    else if (t.verdict === "passed in part") c.part += 1;
    else if (t.verdict === "did not pass") c.failed += 1;
    else if (t.verdict === "too few to tell") c.tooFew += 1;
    else if (t.verdict === "running" || t.verdict === "not yet run") c.open += 1;
    else c.other += 1;
  }
  return c;
}

/** One sentence over the counts, plain and in the order a visitor asks: how many passed, then how many did not. */
export function ledgerSentence(c: LedgerCounts): string {
  if (!c.total) return "No registered test could be read.";
  const bits = [
    `${c.passed} passed`,
    c.part ? `${c.part} passed in part` : "",
    `${c.failed} did not pass`,
    c.tooFew ? `${c.tooFew} had too few cases to tell` : "",
    c.open ? `${c.open} ${c.open === 1 ? "is" : "are"} still collecting or not yet run` : "",
    c.other ? `${c.other} ${c.other === 1 ? "is" : "are"} void, withdrawn, closed or a plain record` : "",
  ].filter(Boolean);
  return `Of ${c.total} tests written down before their data was read, ${bits.slice(0, -1).join(", ")}${bits.length > 1 ? " and " : ""}${bits[bits.length - 1]}.`;
}

// ------------------------------------------------------------------ What works and Portfolio: the fund rule today

export type FundNow = { symbol: string; price: number; up: boolean | null; exit: number | null; line: number | null };

/** The room to the level the next month-end close must beat (the exit line, else the plain ten-month average). */
export function roomToLine(f: FundNow): number | null {
  const level = f.exit ?? f.line;
  const r = level ? f.price / level - 1 : null;
  return r != null && Number.isFinite(r) ? r : null;
}

/**
 * The funds whose reading would change if the month ended at the last close: held but below the line (would go
 * out), or out but above it (would come in). The reading itself changes only at the month-end check.
 */
export function wouldFlip(funds: FundNow[]): Array<{ symbol: string; to: "in" | "out"; room: number }> {
  const out: Array<{ symbol: string; to: "in" | "out"; room: number }> = [];
  for (const f of funds) {
    const room = roomToLine(f);
    if (room == null || f.up == null) continue;
    if (f.up && room < 0) out.push({ symbol: f.symbol, to: "out", room });
    else if (!f.up && room >= 0) out.push({ symbol: f.symbol, to: "in", room });
  }
  return out;
}

/** What works' answer sentence: what the rule holds, the cash share, and what would change at the next check. */
export function fundsLeadSentence(funds: FundNow[], cash: number | null, checkOn: string | null): string {
  if (!funds.length) return "The fund prices did not load.";
  const held = funds.filter((f) => f.up !== false).map((f) => f.symbol);
  const flips = wouldFlip(funds);
  const cashWords = cash != null && Number.isFinite(cash) ? `, ${Math.round(cash * 100)}% in cash` : "";
  const flipWords = flips.length
    ? ` If the month ended at the last close, ${flips.map((f) => `${f.symbol} would ${f.to === "out" ? "go out" : "come in"}`).join(", ")}; the reading changes only at the ${checkOn ?? "month-end"} check.`
    : ` No fund is on the other side of its line, so nothing would change if the month ended at the last close.`;
  return `The tested uptrend rule holds ${held.length} of ${funds.length} funds${held.length ? ` (${held.join(", ")})` : ""}${cashWords}.${flipWords}`;
}

/**
 * The funds an account holds that the rule's reading now puts in cash, and the funds the rule holds that the account
 * does not. Display only: the account re-sets on its own schedule.
 */
export function holdingsAgainstRule(held: string[], funds: FundNow[]): { extra: string[]; missing: string[] } {
  const on = new Set(funds.filter((f) => f.up !== false).map((f) => f.symbol));
  const known = new Set(funds.map((f) => f.symbol));
  const have = new Set(held);
  return { extra: held.filter((s) => known.has(s) && !on.has(s)), missing: [...on].filter((s) => !have.has(s)) };
}

/** The biggest gains and falls since a reference close, best first and worst first; rows with no price are left out. */
export function moversSince(rows: Array<{ symbol: string; close: number | null }>, priceOf: (symbol: string) => number | null | undefined, n = 3): { best: Array<{ symbol: string; move: number }>; worst: Array<{ symbol: string; move: number }>; priced: number } {
  const moves = rows
    .map((r) => {
      const p = priceOf(r.symbol);
      const move = p != null && r.close != null && r.close > 0 && Number.isFinite(p) && p > 0 ? p / r.close - 1 : null;
      return { symbol: r.symbol, move };
    })
    .filter((m): m is { symbol: string; move: number } => m.move != null && Number.isFinite(m.move));
  const best = [...moves].sort((a, b) => b.move - a.move).filter((m) => m.move > 0).slice(0, n);
  const worst = [...moves].sort((a, b) => a.move - b.move).filter((m) => m.move < 0).slice(0, n);
  return { best, worst, priced: moves.length };
}

// ------------------------------------------------------------------ News: the most-named companies and coins

/** The tickers (high-confidence tags only) and coins named most often in items newer than `hours`, most first. */
export function mostNamed(items: Array<{ at: string; tags: Array<{ symbol: string; confidence: string }>; coins: string[] }>, now: number, hours = 24, n = 8): { rows: Array<{ symbol: string; count: number }>; items: number } {
  const from = now - hours * 3_600_000;
  const count = new Map<string, number>();
  let seen = 0;
  for (const i of items) {
    const t = Date.parse(i.at);
    if (!Number.isFinite(t) || t < from || t > now + 3_600_000) continue;
    seen += 1;
    const names = new Set([...i.tags.filter((tag) => tag.confidence === "high").map((tag) => tag.symbol), ...i.coins]);
    for (const s of names) count.set(s, (count.get(s) ?? 0) + 1);
  }
  const rows = [...count.entries()].map(([symbol, c]) => ({ symbol, count: c })).filter((r) => r.count >= 2).sort((a, b) => b.count - a.count || a.symbol.localeCompare(b.symbol)).slice(0, n);
  return { rows, items: seen };
}

// ------------------------------------------------------------------ Holdings: find a market to add

export type BoardRow = { id: string; symbol: string; name: string; kind: string; price: number; asOf?: number | null };

/** Markets on the board whose symbol or name matches the words typed: exact symbol first, then symbol starts, then names. */
export function matchBoard<T extends BoardRow>(board: T[], query: string, limit = 8): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/).filter(Boolean);
  const score = (row: T): number | null => {
    const sym = row.symbol.toLowerCase();
    const hay = `${sym} ${row.name.toLowerCase()}`;
    if (!words.every((w) => hay.includes(w))) return null;
    if (sym === q || sym.replace(/-usd$|=x$|=f$/, "") === q) return 0;
    if (sym.startsWith(q)) return 1;
    return 2;
  };
  return board
    .map((row) => ({ row, s: score(row) }))
    .filter((x): x is { row: T; s: number } => x.s != null)
    .sort((a, b) => a.s - b.s || a.row.symbol.length - b.row.symbol.length || a.row.symbol.localeCompare(b.row.symbol))
    .slice(0, limit)
    .map((x) => x.row);
}

/** A typed price: a positive finite number, else null ("12.5", "$1,200.00" read as 12.5 and 1200). */
export function parsePrice(text: string): number | null {
  const n = Number(String(text).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// ------------------------------------------------------------------ Changelog: find and page by day

export type LogRelease = { date: string; title: string; changes: Array<{ kind: string; text: string }> };

/** The releases matching the words and kind, grouped by day (newest first), each day with its releases in page order. */
export function changelogDays(releases: LogRelease[], find: string, kind: string): Array<{ date: string; releases: LogRelease[]; changes: number }> {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const days: Array<{ date: string; releases: LogRelease[]; changes: number }> = [];
  for (const r of releases) {
    const changes = r.changes.filter((c) => (kind === "all" || c.kind === kind) && words.every((w) => `${r.title} ${c.text}`.toLowerCase().includes(w)));
    if (!changes.length) continue;
    const day = days.find((d) => d.date === r.date) ?? (days.push({ date: r.date, releases: [], changes: 0 }), days[days.length - 1]);
    day.releases.push({ ...r, changes });
    day.changes += changes.length;
  }
  return days.sort((a, b) => b.date.localeCompare(a.date));
}
