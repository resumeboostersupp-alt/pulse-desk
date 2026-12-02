// A track record for every outside source: which figures a reader states that can later be checked against how a
// bet settled, turned into rows to write down beside the exchange's live quote. Pure, so it can be tested.
//
// This is apart from the forward record (2026-12-02-outside-forward): nothing here is filtered by admitMark and
// nothing here is scored by the registered rule. It is descriptive measurement, so that sources the paper record
// leaves out (rating models, base rates, the corrected weather forecast, Manifold, the plain bell curves) are
// written down too and their accuracy can one day be read. A reader's behaviour and the OutsideRead contract are
// unchanged: the only addition is an optional machine-readable list a reader MAY carry (see ObservableRead).
import type { OutsideRead } from "./outside/types.ts";
import { parseRange, rangeHolding } from "./outside/nws.ts";

/** A chance a source implies for one named outcome of this question (the outcome's label exactly as the exchange lists it). */
export type ImpliedChance = { outcome: string; chance: number };

/**
 * An OutsideRead as it may arrive. `implied` is optional and machine-readable: every chance the source implies for an
 * outcome of THIS question, not only the one `chance` names. When a reader carries it, it is used in place of
 * reading the figures from `value`. `figure` is a single checkable figure (for example a forecast high), with its unit.
 * Neither changes what the reader shows or what the forward record admits.
 */
export type ObservableRead = OutsideRead & { implied?: ImpliedChance[]; figure?: { value: number; unit: string } };

/** One outcome of the question as the exchange just quoted it (a structural subset of the bet panel's outcome). */
export type ObservedOutcome = { id: string; outcome: string; bid: number | null; ask: number | null; price: number | null; fresh?: boolean; closed?: boolean };
/** The question as the exchange just answered it (a structural subset of the bet panel's detail). */
export type ObservedQuestion = { venue: string; title: string; closesAt: string | null; outcomes: ObservedOutcome[] };

export type ObservationKind = "chance" | "pick";
/** stated: the reader set `chance` itself. implied: from the reader's `implied` list. text: read from the figures the reader shows. */
export type ObservationHow = "stated" | "implied" | "text";

/** One row of outside_observations. */
export type ObservationRow = {
  venue: string;
  id: string;
  source: string;
  sourceName: string;
  eventId: string;
  event: string;
  outcome: string;
  kind: ObservationKind;
  how: ObservationHow;
  /** The source's chance (0 to 1) that this outcome comes true; null for a pick. */
  chance: number | null;
  /** For a pick: the figure that lands in this outcome, and its unit. */
  figure: number | null;
  unit: string | null;
  bid: number | null;
  ask: number | null;
  /** The middle of the live bid and ask, when both are quoted: the exchange's chance on the same row. */
  mid: number | null;
  price: number | null;
  closesAt: string | null;
  method: string;
  asOf: string;
};

/** What a reader's figure is, outside its own `chance`, and how it is turned into checkable rows. */
type Found = { outcome: string; kind: ObservationKind; chance?: number; figure?: number; unit?: string };
type Extractor = {
  /** Reader ids this applies to. */
  ids: RegExp;
  /** What checkable quantity is read, in plain words. */
  what: string;
  /** True when it is read from display text and a machine-readable `implied` list on the reader would be sturdier. */
  fragile: boolean;
  extract: (read: ObservableRead, labels: string[], title: string) => Found[];
};

const num = (s: string) => Number(s.replace(/,/g, ""));
const unit01 = (x: number) => Number.isFinite(x) && x >= 0 && x <= 1;

/** Lower case, accents and punctuation removed, single spaces. */
export function norm(s: string): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const DRAWISH = /^(draw|tie|tied)\b/i;

/**
 * The outcome label a side named by a source stands for, or null. A draw or tie names the outcome that starts with
 * "draw" or "tie". A team or player names the outcome whose words equal its words, or whose words are all among its
 * words (or the other way round), e.g. "Chiefs" and "Kansas City Chiefs". An outcome with digits in it (a spread, a
 * total, a range) never stands for a side. Ambiguity gives null.
 */
export function outcomeForSide(name: string, labels: string[]): string | null {
  const n = norm(name);
  if (!n) return null;
  if (DRAWISH.test(n)) {
    const hits = labels.filter((l) => DRAWISH.test(norm(l)));
    return hits.length === 1 ? hits[0] : null;
  }
  const words = new Set(n.split(" "));
  const exact = labels.filter((l) => norm(l) === n);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const hits = labels.filter((l) => {
    if (/\d/.test(l) || DRAWISH.test(norm(l))) return false;
    const lw = norm(l).split(" ").filter(Boolean);
    if (!lw.length) return false;
    const inName = lw.every((w) => words.has(w)) && lw.some((w) => w.length >= 3);
    const inLabel = [...words].every((w) => lw.includes(w)) && [...words].some((w) => w.length >= 3);
    return inName || inLabel;
  });
  return hits.length === 1 ? hits[0] : null;
}

/** Splits on commas that are not inside brackets: "A 55% (-150), B 45% (+130)" gives two parts. */
function parts(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of value ?? "") {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * "Home win 45%, draw 27%, Away win 28%" or "Home 55% (-150), Away 45% (+130)" as named chances, each matched to one
 * outcome. Kept only when every named side matches a different outcome and the chances add to about 1, so a
 * partial or mismatched read gives nothing rather than half an answer.
 */
export function namedChances(value: string, labels: string[]): Found[] {
  const named: Array<{ name: string; chance: number }> = [];
  for (const part of parts(value)) {
    const m = part.match(/^(.*?)\s+(?:win\s+)?(\d+(?:\.\d+)?)%/i);
    if (!m) return [];
    named.push({ name: m[1].trim(), chance: num(m[2]) / 100 });
  }
  if (named.length < 2) return [];
  const sum = named.reduce((a, x) => a + x.chance, 0);
  if (sum < 0.97 || sum > 1.03) return [];
  const found: Found[] = [];
  for (const x of named) {
    const outcome = outcomeForSide(x.name, labels);
    if (outcome == null || !unit01(x.chance)) continue;
    if (found.some((f) => f.outcome === outcome)) return [];
    found.push({ outcome, kind: "chance", chance: x.chance });
  }
  return found;
}

/** "60-61°: 12%, 62-63°: 30%": each listed share whose label is exactly one of the question's outcomes. */
export function listedShares(value: string, labels: string[]): Found[] {
  const found: Found[] = [];
  for (const label of labels) {
    const at = (value ?? "").indexOf(`${label}: `);
    if (at < 0 || (at > 0 && (value ?? "").slice(at - 2, at) !== ", ")) continue;
    const m = (value ?? "").slice(at + label.length + 2).match(/^(\d+(?:\.\d+)?)%/);
    if (!m) continue;
    const chance = num(m[1]) / 100;
    if (unit01(chance)) found.push({ outcome: label, kind: "chance", chance });
  }
  return found;
}

/** A temperature figure and the one outcome range it falls in, as a pick. */
function tempPick(f: number, labels: string[]): Found[] {
  if (!Number.isFinite(f)) return [];
  if (labels.filter((l) => parseRange(l) != null).length < 2) return [];
  const holding = rangeHolding(labels.map((label) => ({ label })), f);
  return holding ? [{ outcome: holding, kind: "pick", figure: f, unit: "°F" }] : [];
}

/** Questions whose winner is not simply who wins the game: a team's win chance says nothing about these. */
const NOT_WINNER = /spread|handicap|margin|by more than|total|over\/under|combined|half|quarter|period|\b[12]H\b|\b[1-4]Q\b|race to|first to/i;

/**
 * Per reader id: what checkable quantity can be read beyond the reader's own `chance`. One table, so what is and is
 * not recorded can be seen at a glance. A reader not listed here is recorded only through `chance` (and `implied`
 * when it carries one).
 */
export const EXTRACTORS: Extractor[] = [
  {
    ids: /^clubelo$/,
    what: "ClubElo's three chances for the 90-minute result: home win, draw, away win",
    fragile: true,
    extract: (read, labels, title) => (NOT_WINNER.test(title) ? [] : namedChances(read.value, labels)),
  },
  {
    // ESPN gives win chances for every game it finds, but sets `chance` only when the rules settle on who wins the
    // game; the other side is read from its figures only then.
    ids: /^espn-(predictor|moneyline)$/,
    what: "the win chance for each side (and a tie, where the model gives one), on full-game winner questions only",
    fragile: true,
    extract: (read, labels, title) => (typeof read.chance === "number" && !NOT_WINNER.test(title) ? namedChances(read.value, labels) : []),
  },
  {
    ids: /^moneypuck$/,
    what: "MoneyPuck's win chance for each side (in regulation time, with the tie, when the question settles on regulation)",
    fragile: true,
    extract: (read, labels, title) => (NOT_WINNER.test(title) ? [] : namedChances(read.value, labels)),
  },
  {
    ids: /^tennis-elo$/,
    what: "the win chance the Elo ratings imply for the named player, and its complement for the other",
    fragile: true,
    extract: (read, labels) => {
      const m = (read.value ?? "").match(/^(.+?) -?\d+, (.+?) -?\d+: (.+?) wins about (\d+(?:\.\d+)?)% of the time/);
      if (!m) return [];
      const p = num(m[4]) / 100;
      const first = norm(m[3]) === norm(m[1]);
      if (!first && norm(m[3]) !== norm(m[2])) return [];
      const a = outcomeForSide(m[1], labels);
      const b = outcomeForSide(m[2], labels);
      const out: Found[] = [];
      if (a) out.push({ outcome: a, kind: "chance", chance: first ? p : 1 - p });
      if (b && b !== a) out.push({ outcome: b, kind: "chance", chance: first ? 1 - p : p });
      return out.filter((f) => unit01(f.chance!));
    },
  },
  {
    ids: /^(acis-climatology|open-meteo-ensemble)$/,
    // Only when the reader itself judged its figure a chance (it sets `chance` then): on a day already under way the
    // ensemble cannot see the readings taken, and within a week climatology is not what the reader offers as a chance.
    what: "the share given to each listed temperature range (historical frequency; ensemble members), when the reader states a chance",
    fragile: true,
    extract: (read, labels) => (typeof read.chance === "number" ? listedShares(read.value, labels) : []),
  },
  {
    ids: /^open-meteo-corrected$/,
    what: "the corrected forecast high (whole °F) and the range it falls in",
    fragile: true,
    extract: (read, labels) => {
      const m = (read.value ?? "").match(/^about (-?\d+(?:\.\d+)?)°F/);
      return m ? tempPick(num(m[1]), labels) : [];
    },
  },
  {
    ids: /^nws-forecast$/,
    what: "the official forecast high or low (whole °F) and the range it falls in",
    fragile: false,
    extract: (read, labels) => {
      const m = (read.value ?? "").match(/^(-?\d+(?:\.\d+)?)°F$/);
      return m ? tempPick(num(m[1]), labels) : [];
    },
  },
  {
    ids: /^open-meteo-models$/,
    what: "the plain average of the weather models' forecasts (°F) and the range it falls in",
    fragile: true,
    extract: (read, labels) => {
      const fs = [...(read.value ?? "").matchAll(/(-?\d+(?:\.\d+)?)°F/g)].map((m) => num(m[1]));
      return fs.length ? tempPick(fs.reduce((a, b) => a + b, 0) / fs.length, labels) : [];
    },
  },
  {
    ids: /^gdpnow$/,
    what: "the GDPNow estimate (% at an annual rate) and each outcome it falls in",
    fragile: true,
    extract: (read, labels) => {
      const v = (read.value ?? "").match(/^(-?\d+(?:\.\d+)?)%/);
      const sentence = (read.detail ?? "").match(/That figure falls in (.*?)\. /);
      if (!v || !sentence) return [];
      return labels.filter((l) => sentence[1].includes(`"${l}"`)).map((outcome) => ({ outcome, kind: "pick" as const, figure: num(v[1]), unit: "% a year" }));
    },
  },
  {
    // Only the "which company is first/second/third" read: its value begins with the outcome's own label.
    ids: /^lmarena-text$/,
    what: "the company holding the asked-about place on the leaderboard now",
    fragile: false,
    extract: (read, labels) => {
      if (!/^Which company is/.test(read.label ?? "")) return [];
      const hits = labels.filter((l) => (read.value ?? "").startsWith(`${l}, `));
      return hits.length === 1 ? [{ outcome: hits[0], kind: "pick" }] : [];
    },
  },
];

/** The extractor for a reader id, if any. */
export function extractorFor(id: string): Extractor | null {
  return EXTRACTORS.find((e) => e.ids.test(id)) ?? null;
}

const RANK: Record<ObservationHow, number> = { stated: 0, implied: 1, text: 2 };
/** Most rows written for one question in one run: a large field of outcomes cannot flood the table. */
export const MAX_ROWS = 80;

/**
 * The observation rows for one question: for every read, every checkable figure it states, filed against the one
 * outcome it is for, beside that outcome's live quote. Only outcomes the exchange's live answer included and still
 * trading are written, so the quote is of this moment. Per source and outcome, a chance the reader set itself wins
 * over one from its `implied` list, which wins over one read from text, which wins over a pick.
 */
export function observationsFor(question: ObservedQuestion, reads: ReadonlyArray<ObservableRead | null | undefined>, eventId: string): ObservationRow[] {
  const outcomes = (question.outcomes ?? []).slice(0, 60);
  const labels = outcomes.map((o) => o.outcome);
  const byLabel = (label: string) => {
    const hits = outcomes.filter((o) => o.outcome.toLowerCase() === String(label ?? "").toLowerCase());
    return hits.length === 1 ? hits[0] : null;
  };
  const kept = new Map<string, ObservationRow>();
  const better = (a: ObservationRow, b: ObservationRow) => (a.kind !== b.kind ? (a.kind === "chance" ? a : b) : RANK[a.how] <= RANK[b.how] ? a : b);
  for (const read of reads) {
    if (!read || typeof read !== "object" || typeof read.id !== "string" || !read.id) continue;
    const found: Array<Found & { how: ObservationHow }> = [];
    if (typeof read.chance === "number" && unit01(read.chance) && read.chanceFor) found.push({ outcome: read.chanceFor, kind: "chance", chance: read.chance, how: "stated" });
    if (Array.isArray(read.implied)) for (const x of read.implied) if (x && typeof x.chance === "number" && unit01(x.chance) && typeof x.outcome === "string") found.push({ outcome: x.outcome, kind: "chance", chance: x.chance, how: "implied" });
    const ex = extractorFor(read.id);
    if (ex) {
      try {
        for (const f of ex.extract(read, labels, question.title ?? "")) found.push({ ...f, how: "text" });
      } catch {
        /* a reader's text that cannot be read gives nothing */
      }
    }
    if (read.figure && Number.isFinite(read.figure.value) && /°F/.test(read.figure.unit ?? "")) for (const f of tempPick(read.figure.value, labels)) found.push({ ...f, unit: read.figure.unit, how: "implied" });
    for (const f of found) {
      const o = byLabel(f.outcome);
      if (!o || !o.fresh || o.closed) continue;
      // Two-sided only, as the forward record counts a quote (entryFor): a bid of 0 or an ask of 1 is no one on that
      // side, and halving it would give the market a chance nobody offered.
      const mid = o.bid != null && o.ask != null && o.bid > 0 && o.ask < 1 && o.ask >= o.bid ? (o.bid + o.ask) / 2 : null;
      const method =
        f.how === "text"
          ? `Read from the figures this source shows (${ex?.what ?? "its figures"}).${read.method ? ` ${read.method}` : ""}`
          : f.how === "implied"
            ? `From the reader's machine-readable list of implied figures.${read.method ? ` ${read.method}` : ""}`
            : String(read.method ?? "");
      const row: ObservationRow = {
        venue: question.venue,
        id: o.id,
        source: read.id.slice(0, 60),
        sourceName: String(read.source ?? "").slice(0, 120),
        eventId: String(eventId ?? "").slice(0, 200),
        event: String(question.title ?? "").slice(0, 400),
        outcome: o.outcome.slice(0, 200),
        kind: f.kind,
        how: f.how,
        chance: f.kind === "chance" ? f.chance ?? null : null,
        figure: f.figure ?? null,
        unit: f.unit ?? null,
        bid: o.bid,
        ask: o.ask,
        mid,
        price: o.price,
        closesAt: question.closesAt,
        method: method.slice(0, 600),
        asOf: String(read.asOf ?? "").slice(0, 40),
      };
      const k = `${row.source}|${row.id}`;
      const had = kept.get(k);
      kept.set(k, had ? better(had, row) : row);
    }
  }
  // The cap is shared out in turn, one row per source at a time, so on a large field of outcomes the sources listed
  // first cannot take every row and leave later ones with none.
  const bySource = new Map<string, ObservationRow[]>();
  for (const row of kept.values()) bySource.set(row.source, [...(bySource.get(row.source) ?? []), row]);
  const lists = [...bySource.values()];
  const out: ObservationRow[] = [];
  for (let i = 0; out.length < MAX_ROWS && lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length && out.length < MAX_ROWS) out.push(l[i]);
  return out;
}

/** Below this many settled questions a source's numbers are shown with these words and no reading of them. */
export const ENOUGH_QUESTIONS = 100;
export const NOT_YET = "not yet enough to say";

/** Cluster-robust standard error of a mean, grouped by question: groups of (sum, count). Pure; mirrors the SQL. */
export function groupedMean(groups: Array<{ sum: number; n: number }>): { mean: number; se: number | null; n: number; groups: number } {
  const n = groups.reduce((a, g) => a + g.n, 0);
  const G = groups.length;
  if (!n) return { mean: 0, se: null, n: 0, groups: 0 };
  const mean = groups.reduce((a, g) => a + g.sum, 0) / n;
  if (G < 2) return { mean, se: null, n, groups: G };
  const v = groups.reduce((a, g) => a + (g.sum - mean * g.n) ** 2, 0);
  return { mean, se: Math.sqrt((v * G) / (G - 1)) / n, n, groups: G };
}

/** Log loss of a chance for an outcome that did or did not come true, with the chance held inside 0.001 to 0.999 (the SQL uses the same hold). */
export function logLoss(p: number, came: boolean): number {
  const q = Math.min(0.999, Math.max(0.001, p));
  return -Math.log(came ? q : 1 - q);
}
