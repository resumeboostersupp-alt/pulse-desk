// The reader framework (backend plan phase 3, feeds round 3, 2026-12-08). Every new outside source is described once as
// a ReaderSpec: its one host, its lane, its cadence, its quota, how it reads, how it parses into typed rows and which
// quality checks those rows must pass. runReader runs it through the existing kept-copy loader (feed-cache.server.ts
// loadFeed: polite-fetch pacing, a day's pause after a refusal, no retry after a refusal, conditional requests, the
// last good copy kept on a failure), so a ReaderSpec behaves exactly like every feed before it ("thin adapters first",
// plan section 6), plus three things loadFeed did not do:
//   - a reader on a refused host (ingest/refused-hosts.ts) never runs: no request, a plain note;
//   - a keyed reader takes its request from the shared quota in the database first (ingest/quota.server.ts);
//   - the parsed rows pass the reader's quality checks before they replace the kept copy: a read whose rows fail a
//     "reject" check is treated as a failed read (the last good copy stays), a "warn" check is noted beside the copy.
// A reader never switches host: the getter it is handed refuses any URL on another host.

import { loadFeed, type FeedDeps, type FeedView, type Getter } from "../feed-cache.server.ts";
import { hostOf } from "../polite-fetch.ts";
import { refusedHost } from "./refused-hosts.ts";

export type Lane = "grade" | "stocks" | "feeds" | "bets" | "house";

export type QualityCheck<Row> = {
  id: string;
  /** "reject": rows failing it are not kept (the last good copy stays). "warn": kept, with the finding noted. */
  level: "reject" | "warn";
  /** Null when the rows pass; else a plain sentence. */
  test: (rows: readonly Row[]) => string | null;
};

export type ReaderSpec<Raw, Row> = {
  /** "treasury:auctions", "fdic:failures". Also names the kept copy: kv "feed:<key>". */
  id: string;
  key: string;
  source: string;
  /** The one host this reader may ask. */
  host: string;
  lane: Lane;
  /** Refresh time in ms: the kept copy is read again only when older than this. */
  cadenceMs: number;
  conditional?: boolean;
  /** A shared quota (ingest/quota.ts QUOTA_RULES id) taken before each read. */
  quota?: string;
  budgetMs: number;
  timeoutMs: number;
  /** Set when the reader is switched off (no key found): no request and no database read; the text says how to switch it on. */
  off?: string | null;
  read: (get: Getter, now: number) => Promise<Raw | null>;
  parse: (raw: Raw, fetchedAt: number) => Row[];
  checks?: ReadonlyArray<QualityCheck<Row>>;
  /** When a row became knowable, for the point-in-time store (phase 4). */
  publicationLagMs?: number;
};

export type ReaderOut<Row> = { rows: Row[]; fetchedAt: number; warnings: string[] };

export type ReaderDeps = FeedDeps & {
  takeQuota?: (id: string, now: number) => Promise<{ ok: boolean; why: string | null }>;
  /** Where a turned-away read is kept (tests); default: ingest_quarantine when a database is attached. */
  quarantine?: (dataset: string, source: string, bad: Array<{ row: unknown; reason: string }>) => Promise<void>;
};

/** Runs the quality checks: the reject findings and the warn findings. Pure. */
export function checkRows<Row>(rows: readonly Row[], checks: ReadonlyArray<QualityCheck<Row>> = []): { reject: string[]; warn: string[] } {
  const reject: string[] = [];
  const warn: string[] = [];
  for (const c of checks) {
    const why = c.test(rows);
    if (why) (c.level === "reject" ? reject : warn).push(`${c.id}: ${why}`);
  }
  return { reject, warn };
}

/** Common checks. */
export const checks = {
  nonEmpty: <Row,>(): QualityCheck<Row> => ({ id: "rows", level: "reject", test: (rows) => (rows.length ? null : "the answer held no rows") }),
  range: <Row,>(field: (r: Row) => number | null, lo: number, hi: number, what: string): QualityCheck<Row> => ({
    id: `range:${what}`,
    level: "reject",
    test: (rows) => {
      const bad = rows.filter((r) => {
        const v = field(r);
        return v != null && !(v >= lo && v <= hi);
      });
      return bad.length ? `${bad.length} ${what} outside ${lo} to ${hi}` : null;
    },
  }),
  uniqueBy: <Row,>(keyOf: (r: Row) => string, what: string): QualityCheck<Row> => ({
    id: `unique:${what}`,
    level: "warn",
    test: (rows) => {
      const seen = new Set<string>();
      let dup = 0;
      for (const r of rows) {
        const k = keyOf(r);
        if (seen.has(k)) dup++;
        seen.add(k);
      }
      return dup ? `${dup} ${what} twice` : null;
    },
  }),
};

/** A getter that may only ask the reader's own host. */
function ownHostOnly(get: Getter, host: string): Getter {
  return async (url, init) => {
    if (hostOf(url) !== host) throw new Error(`reader for ${host} may not read ${hostOf(url)}`);
    return get(url, init);
  };
}

/** One reader through the kept-copy loader. Never throws for a source's failure. */
export async function runReader<Raw, Row>(spec: ReaderSpec<Raw, Row>, deps: ReaderDeps = {}): Promise<FeedView<ReaderOut<Row>>> {
  const refused = refusedHost(spec.host, "any");
  if (refused) return { source: spec.source, data: null, readAt: null, note: null, off: `Not read: ${spec.host} is on the refused list (${refused.why}).` };
  let warnings: string[] = [];
  return loadFeed<ReaderOut<Row>>(
    {
      key: spec.key,
      source: spec.source,
      refreshMs: spec.cadenceMs,
      budgetMs: spec.budgetMs,
      timeoutMs: spec.timeoutMs,
      conditional: spec.conditional,
      off: spec.off ?? null,
      read: async (get) => {
        const now = deps.now ?? Date.now();
        if (spec.quota) {
          const take = deps.takeQuota ?? (async (id: string, at: number) => {
            if (typeof process === "undefined" || !process.env?.DATABASE_URL) return { ok: true, why: null };
            const [{ getSql }, q] = await Promise.all([import("../db.ts"), import("./quota.server.ts")]);
            return q.takeQuota(await getSql(), id, at);
          });
          const got = await take(spec.quota, now);
          if (!got.ok) return null;
        }
        const raw = await spec.read(ownHostOnly(get, spec.host), now);
        if (raw == null) return null;
        const rows = spec.parse(raw, now);
        const found = checkRows(rows, spec.checks);
        if (found.reject.length) {
          // pipeline3: the whole read is turned away (the last good copy stays); it is counted in ingest_quarantine by
          // the reader, with its reasons and a few of its rows, so Data status shows a source that sends bad data.
          const keep = deps.quarantine ?? (async (dataset: string, source: string, bad: Array<{ row: unknown; reason: string }>) => {
            if (typeof process === "undefined" || !process.env?.DATABASE_URL) return;
            const [{ getSql }, q] = await Promise.all([import("../db.ts"), import("./door.server.ts")]);
            await q.quarantine(await getSql(), dataset, source, bad, now);
          });
          const reason = found.reject.join("; ").slice(0, 200);
          await keep(`feed:${spec.key}`, spec.id, rows.length ? rows.map((row) => ({ row: row as unknown, reason })) : [{ row: null, reason }]).catch(() => undefined);
          return null;
        }
        warnings = found.warn;
        return { rows, fetchedAt: now, warnings };
      },
    },
    deps,
  );
}
