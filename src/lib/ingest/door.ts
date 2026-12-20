// Validate at the door (pipeline2, owner 2026-12-19: "upgrading the way we handle data from end to end"). Pure: each
// live store declares the shape of a row it accepts (types, units, plausible ranges, required fields) once, here, and
// every collector that writes the store sorts what it received into rows to store and rows to quarantine BEFORE the
// write. A quarantined row never reaches the live table; door.server.ts keeps it in ingest_quarantine (migration 0285)
// with the reason, and Data status counts them by source. Before this, each writer dropped what it disliked in its own
// filter, silently: a feed that started sending zeros or a wrong unit looked the same as a feed that sent nothing.

export type FieldRule =
  | { type: "number"; required?: boolean; /** Inclusive bounds of a plausible value. */ min?: number; max?: number; /** A strict lower bound (price > 0). */ above?: number; unit: string }
  | { type: "string"; required?: boolean; maxLength?: number; pattern?: RegExp; oneOf?: readonly string[] }
  | { type: "day"; required?: boolean; /** Latest plausible day: "today" (UTC) or a fixed YYYY-MM-DD passed per call as `through`. */ notAfter?: "today" | "through"; earliest?: string }
  | { type: "time"; required?: boolean; /** How far past `now` a time may be (clock skew), in ms. */ maxAheadMs?: number; /** How far before `now`, in ms. */ maxAgoMs?: number };

export type Shape = {
  /** The live store, as Data status names it: "price_points", "closes_daily", "universe_names". */
  dataset: string;
  fields: Readonly<Record<string, FieldRule>>;
  /** Checks across fields (a high under its low), run after every field passed; each returns a reason or null. */
  rowRules?: ReadonlyArray<(row: Readonly<Record<string, unknown>>) => string | null>;
};

export type Bad<Row> = { row: Row; reason: string };
export type Sorted<Row> = { good: Row[]; bad: Array<Bad<Row>> };
export type DoorContext = { now: number; /** For notAfter "through": the session the batch is for. */ through?: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Why a value breaks its rule, or null when it is fine. Reasons are short and stable, so they can be counted. */
export function fieldProblem(name: string, rule: FieldRule, value: unknown, ctx: DoorContext): string | null {
  if (value == null || value === "") return rule.required ? `${name} missing` : null;
  switch (rule.type) {
    case "number": {
      const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
      if (!Number.isFinite(n)) return `${name} not a number`;
      if (rule.above != null && !(n > rule.above)) return `${name} at or below ${rule.above} ${rule.unit}`;
      if (rule.min != null && n < rule.min) return `${name} below ${rule.min} ${rule.unit}`;
      if (rule.max != null && n > rule.max) return `${name} above ${rule.max} ${rule.unit}`;
      return null;
    }
    case "string": {
      if (typeof value !== "string") return `${name} not text`;
      if (rule.maxLength != null && value.length > rule.maxLength) return `${name} longer than ${rule.maxLength}`;
      if (rule.pattern && !rule.pattern.test(value)) return `${name} badly formed`;
      if (rule.oneOf && !rule.oneOf.includes(value)) return `${name} not one of ${rule.oneOf.join(", ")}`;
      return null;
    }
    case "day": {
      if (typeof value !== "string" || !DAY.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || utcDay(Date.parse(`${value}T00:00:00Z`)) !== value) return `${name} not a date`;
      const latest = rule.notAfter === "today" ? utcDay(ctx.now) : rule.notAfter === "through" ? ctx.through : undefined;
      if (latest && value > latest) return `${name} after ${rule.notAfter === "today" ? "today" : "the batch's session"}`;
      if (rule.earliest && value < rule.earliest) return `${name} before ${rule.earliest}`;
      return null;
    }
    case "time": {
      const t = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : value instanceof Date ? value.getTime() : NaN;
      if (!Number.isFinite(t)) return `${name} not a time`;
      if (rule.maxAheadMs != null && t > ctx.now + rule.maxAheadMs) return `${name} in the future`;
      if (rule.maxAgoMs != null && t < ctx.now - rule.maxAgoMs) return `${name} too old`;
      return null;
    }
  }
}

/** The first problem of a row against its shape (fields in declared order), or null. */
export function rowProblem(shape: Shape, row: Readonly<Record<string, unknown>>, ctx: DoorContext): string | null {
  for (const [name, rule] of Object.entries(shape.fields)) {
    const p = fieldProblem(name, rule, row[name], ctx);
    if (p) return p;
  }
  for (const rule of shape.rowRules ?? []) {
    const p = rule(row);
    if (p) return p;
  }
  return null;
}

/** Rows to store and rows to quarantine, in their given order. `view` maps a row to the shape's field names. */
export function sortAtDoor<Row>(shape: Shape, rows: readonly Row[], ctx: DoorContext, view: (r: Row) => Readonly<Record<string, unknown>> = (r) => r as Readonly<Record<string, unknown>>): Sorted<Row> {
  const good: Row[] = [];
  const bad: Array<Bad<Row>> = [];
  for (const row of rows) {
    const reason = rowProblem(shape, view(row), ctx);
    if (reason) bad.push({ row, reason });
    else good.push(row);
  }
  return { good, bad };
}

/** Bad rows grouped by reason: the count and at most `keep` sample rows each (what ingest_quarantine stores). */
export function groupBad<Row>(bad: ReadonlyArray<Bad<Row>>, keep = 5): Array<{ reason: string; n: number; samples: Row[] }> {
  const by = new Map<string, { reason: string; n: number; samples: Row[] }>();
  for (const b of bad) {
    const g = by.get(b.reason) ?? { reason: b.reason, n: 0, samples: [] };
    g.n++;
    if (g.samples.length < keep) g.samples.push(b.row);
    by.set(b.reason, g);
  }
  return [...by.values()].sort((a, b) => b.n - a.n || a.reason.localeCompare(b.reason));
}

// ---------------------------------------------------------------- the declared shapes of the live stores

const HOUR = 3_600_000;

/** price_points: one live price a feed at its own quote time (ledger.server.ts collectPrices). */
export const PRICE_POINT: Shape = {
  dataset: "price_points",
  fields: {
    symbol: { type: "string", required: true, maxLength: 80 },
    kind: { type: "string", required: true, maxLength: 20 },
    // The quote's own time: a few minutes of clock skew ahead; a quote older than two weeks is not "live".
    at: { type: "time", required: true, maxAheadMs: 10 * 60_000, maxAgoMs: 14 * 24 * HOUR },
    // Dollars (or the quote currency). Above zero; under 10 million a unit (BRK.A is about 0.7 million).
    price: { type: "number", required: true, above: 0, max: 10_000_000, unit: "dollars" },
  },
};

/** closes_daily: one session's close a stock, on the stored basis (closes-daily.server.ts, marketstack stepFill). */
export const DAILY_CLOSE: Shape = {
  dataset: "closes_daily",
  fields: {
    symbol: { type: "string", required: true, maxLength: 40 },
    day: { type: "day", required: true, notAfter: "through", earliest: "1990-01-01" },
    close: { type: "number", required: true, above: 0, max: 10_000_000, unit: "dollars" },
  },
};

/** universe_names: a listing's newest close, its previous close and the close's day (universe-wide.server.ts). */
export const LISTING_CLOSE: Shape = {
  dataset: "universe_names",
  fields: {
    symbol: { type: "string", required: true, maxLength: 40 },
    close: { type: "number", required: true, above: 0, max: 10_000_000, unit: "dollars" },
    prev: { type: "number", above: 0, max: 10_000_000, unit: "dollars" },
    day: { type: "day", notAfter: "today", earliest: "2000-01-01" },
  },
};

const num = (v: unknown): number | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const DOLLARS = { type: "number", above: 0, max: 10_000_000, unit: "dollars" } as const;

/** screen_days: the nightly scan's row a stock a session; returns are fractions (0.05 = 5%), never below -100%. */
export const SCREEN_DAY: Shape = {
  dataset: "screen_days",
  fields: {
    symbol: { type: "string", required: true, maxLength: 40 },
    day: { type: "day", required: true, notAfter: "through", earliest: "1990-01-01" },
    close: { ...DOLLARS, required: true },
    // A fraction: -1 is a total loss; +100 (10,000%) is past any real 20-session move, a unit or split slip.
    ret1: { type: "number", min: -1, max: 100, unit: "as a fraction" },
    ret5: { type: "number", min: -1, max: 100, unit: "as a fraction" },
    ret20: { type: "number", min: -1, max: 100, unit: "as a fraction" },
    z: { type: "number", min: -1000, max: 1000, unit: "standard deviations" },
  },
};

/** marketstack_eod: one end-of-day bar (open, high, low, close, volume) a listing a session. */
export const EOD_BAR: Shape = {
  dataset: "marketstack_eod",
  fields: {
    symbol: { type: "string", required: true, maxLength: 40 },
    day: { type: "day", required: true, notAfter: "today", earliest: "1990-01-01" },
    close: { ...DOLLARS, required: true },
    open: DOLLARS,
    high: DOLLARS,
    low: DOLLARS,
    volume: { type: "number", min: 0, unit: "shares" },
  },
  rowRules: [
    (r) => {
      const [h, l, c] = [num(r.high), num(r.low), num(r.close)];
      if (h != null && l != null && h < l) return "high below low";
      // A close more than 2% outside its own day's range is a mixed-up bar (a slack wide enough for a late print or
      // rounding, so a real bar is never turned away).
      if (h != null && l != null && c != null && (c > h * 1.02 + 0.01 || c < l * 0.98 - 0.01)) return "close outside the day's range";
      return null;
    },
  ],
};

/** bets: an outcome a prediction market lists; prices are chances from 0 to 1. */
export const BET_ROW: Shape = {
  dataset: "bets",
  fields: {
    venue: { type: "string", required: true, oneOf: ["kalshi", "polymarket"] },
    id: { type: "string", required: true, maxLength: 300 },
    eventId: { type: "string", required: true, maxLength: 300 },
    event: { type: "string", required: true },
    price: { type: "number", min: 0, max: 1, unit: "as a chance" },
    closesAt: { type: "time" },
  },
};

/** sec_filings: one filing from a company's SEC list. */
export const SEC_FILING: Shape = {
  dataset: "sec_filings",
  fields: {
    cik: { type: "string", required: true, pattern: /^\d{1,10}$/ },
    accession: { type: "string", required: true, pattern: /^\d{10}-\d{2}-\d{6}$/ },
    form: { type: "string", required: true, maxLength: 40 },
    filed: { type: "day", required: true, notAfter: "today", earliest: "1993-01-01" },
  },
};

/** observations: one reading of a macro or outside series (store/pit.server.ts); value may be absent (a gap). */
export const OBSERVATION: Shape = {
  dataset: "observations",
  fields: {
    seriesId: { type: "string", required: true, maxLength: 120 },
    periodStart: { type: "day", required: true, earliest: "1800-01-01" },
    value: { type: "number", unit: "the series' own unit" },
    // Known in the future is impossible: a clock or a parse slip, which would leak a reading before its time.
    knownAt: { type: "time", required: true, maxAheadMs: 24 * HOUR },
  },
};

export const SHAPES: readonly Shape[] = [PRICE_POINT, DAILY_CLOSE, LISTING_CLOSE, SCREEN_DAY, EOD_BAR, BET_ROW, SEC_FILING, OBSERVATION];
