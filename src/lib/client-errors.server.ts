// The store side of browser error reporting (src/lib/client-errors.ts): accept one report, keep 30 days, summarize.
import { createHash } from "node:crypto";
import type { Sql } from "./db.ts";
import { BODY_MAX_BYTES, KEEP_DAYS, SERVER_PER_MIN, cleanReport, summarizeClientErrors, type ClientErrorsBlock, type StoredError } from "./client-errors.ts";

/** A 16-hex hash of the browser's random id: enough to count browsers, not to carry the id itself. */
export function browserHash(client: string): string {
  return client === "none" ? "" : createHash("sha256").update(`pulse-desk-client|${client}`).digest("hex").slice(0, 16);
}

const buckets = new Map<string, { start: number; n: number }>();
/** At most SERVER_PER_MIN reports a minute per key (an address, a browser id) in this server instance. */
export function overLimit(key: string, now: number, perMin = SERVER_PER_MIN): boolean {
  const b = buckets.get(key);
  if (!b || now - b.start >= 60_000) {
    buckets.set(key, { start: now, n: 1 });
    if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.start >= 60_000) buckets.delete(k);
    return false;
  }
  b.n++;
  return b.n > perMin;
}
export const resetClientErrorLimits = () => buckets.clear();

let lastPrune = 0;
const PRUNE_EVERY_MS = 10 * 60_000;

export type Accepted = { status: 204 | 400 | 413 | 429 | 503; why?: string };

/** One POST: size, shape, both limits, then the insert (and at most every ten minutes the 30-day trim). */
export async function acceptReport(body: string, ctx: { ua: string | null; address: string; now: number; sql: () => Promise<Sql> }): Promise<Accepted> {
  if (body.length > BODY_MAX_BYTES) return { status: 413, why: "too large" };
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return { status: 400, why: "not JSON" };
  }
  const row = cleanReport(raw, { ua: ctx.ua, now: ctx.now });
  if (!row) return { status: 400, why: "not a report" };
  if (overLimit(`a|${ctx.address}`, ctx.now) || (row.client !== "none" && overLimit(`c|${row.client}`, ctx.now))) return { status: 429, why: "rate limited" };
  try {
    const sql = await ctx.sql();
    await sql.query(
      `insert into client_errors (client_at, kind, build, path, tab, message, stack, ua, sw, signed_in, browser) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [row.clientAt, row.kind, row.build, row.path, row.tab, row.message, row.stack, row.ua, row.sw, row.signedIn, browserHash(row.client)],
    );
    if (ctx.now - lastPrune > PRUNE_EVERY_MS) {
      lastPrune = ctx.now;
      await sql.query(`delete from client_errors where at < now() - make_interval(days => $1::int)`, [KEEP_DAYS]).catch(() => undefined);
    }
    return { status: 204 };
  } catch {
    return { status: 503, why: "the database did not answer" };
  }
}

/** The last day's reports, summarized (at most 5,000 newest rows are read). */
export async function clientErrorsBlock(sql: Sql, now = Date.now()): Promise<ClientErrorsBlock> {
  try {
    const rows = (await sql.query(
      `select at, kind, build, message, browser, path, tab, ua, sw from client_errors where at > now() - interval '1 day' order by at desc limit 5000`,
      [],
    )) as unknown as Array<{ at: string | Date; kind: string; build: string; message: string; browser: string; path: string; tab: string; ua: string; sw: boolean }>;
    const stored: StoredError[] = rows.map((r) => ({ ...r, at: r.at instanceof Date ? r.at.toISOString() : String(r.at), sw: r.sw === true }));
    return { ...summarizeClientErrors(stored, now), unavailable: null };
  } catch (e) {
    return { ...summarizeClientErrors([], now), level: "green", text: "Browser error reports could not be read.", unavailable: e instanceof Error ? e.message.slice(0, 160) : "the database did not answer" };
  }
}
