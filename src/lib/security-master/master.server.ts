// The security master's collector step and its readers (datafound stage B; rules in build.ts). Store only: the listing
// master, the SEC ticker list and Marketstack's queue are already kept by their own steps; no outside request here.
import type { ListedRow } from "../symbol-master.ts";
import { masterNote, planMaster, type IdRow, type Scheme, type Security } from "./build.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export const MASTER_KEY = "security-master";
const CHUNK = 2000;
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const dayOf = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

async function chunked<T>(rows: readonly T[], write: (part: readonly T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) await write(rows.slice(i, i + CHUNK));
}

/** The collector step "security master": once per new listing-master read. */
export async function runSecurityMaster(sql: Sql, opts: { until: number; force?: boolean; directory?: { builtAt: string; rows: ListedRow[]; source: string } }): Promise<string> {
  const dir = opts.directory ?? (await (await import("../symbol-master.server.ts")).readDirectory(sql));
  if (dir.source !== "daily read") return "security master waits: no daily listing read is stored";
  const today = dir.builtAt.slice(0, 10);
  const [kept] = await sql<{ value: unknown }>`select value from kv where key = ${MASTER_KEY}`;
  const last = kept ? asJson<{ day?: string }>(kept.value)?.day : undefined;
  if (!opts.force && last === today) return `security master up to date (${today})`;
  if (opts.until - Date.now() < 15_000) return "security master waits for a run with more time";

  const [openRows, secRows, changeRows, ciksRow, msRows] = await Promise.all([
    sql<{ security_id: string; scheme: Scheme; value: string; valid_from: unknown }>`select security_id, scheme, value, valid_from from security_ids where valid_to is null`,
    sql<{ security_id: string; kind: string; name: string; exchange: string; cik: string | null; active: boolean; first_seen: unknown; last_seen: unknown }>`select security_id, kind, name, exchange, cik, active, first_seen, last_seen from securities`,
    sql<{ symbol: string; from: string | null }>`select symbol, detail->>'from' as from from listing_events where day = ${today}::date and event = 'ticker-change' and detail ? 'from'`.catch(() => []),
    sql<{ map: unknown }>`select value->'map' as map from kv where key = 'sec-tickers'`.catch(() => []),
    sql<{ symbol: string; ms_symbol: string | null }>`select symbol, ms_symbol from marketstack_queue where ms_symbol is not null and rank < 1000000`.catch(() => []),
  ]);
  const map = asJson<Record<string, string | number> | null>(ciksRow[0]?.map ?? null) ?? {};
  const plan = planMaster({
    today,
    directory: dir.rows,
    open: openRows.map((r): IdRow => ({ securityId: r.security_id, scheme: r.scheme, value: r.value, validFrom: dayOf(r.valid_from) })),
    securities: secRows.map((r): Security => ({ securityId: r.security_id, kind: r.kind, name: r.name, exchange: r.exchange, cik: r.cik, active: r.active, firstSeen: dayOf(r.first_seen), lastSeen: dayOf(r.last_seen) })),
    changes: changeRows.filter((r) => r.from).map((r) => ({ from: r.from!, to: r.symbol })),
    ciks: new Map(Object.entries(map).map(([k, v]) => [k, String(v)])),
    marketstack: new Map(msRows.map((r) => [r.symbol, r.ms_symbol!])),
  });
  if (plan.skipped) return masterNote(plan);
  await chunked(plan.close, (part) =>
    sql.query(
      `update security_ids s set valid_to = x.valid_to from jsonb_to_recordset($1::jsonb) as x(scheme text, value text, valid_from date, valid_to date)
       where s.scheme = x.scheme and s.value = x.value and s.valid_from = x.valid_from and s.valid_to is null`,
      [JSON.stringify(part.map((c) => ({ scheme: c.scheme, value: c.value, valid_from: c.validFrom, valid_to: c.validTo })))],
    ),
  );
  await chunked(plan.open, (part) =>
    sql.query(
      `insert into security_ids (security_id, scheme, value, valid_from, source)
       select security_id, scheme, value, valid_from, source from jsonb_to_recordset($1::jsonb) as x(security_id text, scheme text, value text, valid_from date, source text)
       on conflict (scheme, value, valid_from) do nothing`,
      [JSON.stringify(part.map((o) => ({ security_id: o.securityId, scheme: o.scheme, value: o.value, valid_from: o.validFrom, source: o.source })))],
    ),
  );
  await chunked(plan.securities, (part) =>
    sql.query(
      `insert into securities (security_id, kind, name, exchange, cik, active, first_seen, last_seen, updated_at)
       select security_id, kind, name, exchange, cik, active, first_seen, last_seen, now() from jsonb_to_recordset($1::jsonb) as x(security_id text, kind text, name text, exchange text, cik text, active boolean, first_seen date, last_seen date)
       on conflict (security_id) do update set kind = excluded.kind, name = excluded.name, exchange = excluded.exchange, cik = coalesce(excluded.cik, securities.cik), active = excluded.active, last_seen = greatest(securities.last_seen, excluded.last_seen), updated_at = now()`,
      [JSON.stringify(part.map((s) => ({ security_id: s.securityId, kind: s.kind, name: s.name, exchange: s.exchange, cik: s.cik, active: s.active, first_seen: s.firstSeen, last_seen: s.lastSeen })))],
    ),
  );
  // buys8: a copy of every listing that has left (last closes, stopped-on day, why): stopped_listings, migration 0366.
  const kept8 = await (await import("../buys8/stopped.server.ts")).keepStopped(sql, today).catch((e) => `stopped listings not kept: ${e instanceof Error ? e.message.slice(0, 80) : "error"} (tried again on the next listing read)`);
  const note = `${masterNote(plan)}; ${kept8}`;
  await sql`insert into kv (key, value, at) values (${MASTER_KEY}, ${JSON.stringify({ day: today, note, counts: plan.counts })}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return note;
}

/**
 * The security a symbol named on a day (any scheme's spelling; default: today, the open rows). null when the master
 * has no row for it. A history test asks with the day of its decision, so a ticker reused later is not confused.
 */
export async function securityOf(sql: Sql, symbol: string, opts: { scheme?: Scheme; day?: string } = {}): Promise<string | null> {
  const scheme = opts.scheme ?? "ticker";
  const rows = opts.day
    ? await sql<{ security_id: string }>`select security_id from security_ids where scheme = ${scheme} and value = ${symbol} and valid_from <= ${opts.day}::date and (valid_to is null or valid_to > ${opts.day}::date) limit 1`
    : await sql<{ security_id: string }>`select security_id from security_ids where scheme = ${scheme} and value = ${symbol} and valid_to is null limit 1`;
  return rows[0]?.security_id ?? null;
}

/** Every identifier a security has had, oldest first. */
export async function identifiersOf(sql: Sql, securityId: string): Promise<Array<{ scheme: string; value: string; validFrom: string; validTo: string | null }>> {
  const rows = await sql<{ scheme: string; value: string; valid_from: unknown; valid_to: unknown }>`select scheme, value, valid_from, valid_to from security_ids where security_id = ${securityId} order by valid_from, scheme`;
  return rows.map((r) => ({ scheme: r.scheme, value: r.value, validFrom: dayOf(r.valid_from), validTo: r.valid_to == null ? null : dayOf(r.valid_to) }));
}

/** One universe count with its date (D9, M16): how many active securities of the given kinds the master lists. */
export async function universeCount(sql: Sql, kinds: readonly string[] = ["s", "a"]): Promise<{ n: number; asOf: string | null }> {
  const [r] = await sql<{ n: number; as_of: unknown }>`select count(*)::int as n, max(last_seen) as as_of from securities where active and kind = any(${kinds}::text[])`;
  return { n: Number(r?.n ?? 0), asOf: r?.as_of == null ? null : dayOf(r.as_of) };
}
