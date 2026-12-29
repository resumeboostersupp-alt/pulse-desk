import { ensureEnvAliases } from "./outside/env-alias.ts";
// The connection check: asks every outside source in CONNECTIONS once whether it answers, and keeps the whole
// result in the kv table for 30 minutes so a page showing it never probes on every visit.
//
// Rules kept here:
// - at most six probes at once, never two to one host at once, each with an 8-second limit;
// - a source whose key is not set is reported "needs key" with no request; a key's value never leaves this
//   function (it is read from process.env, put on the request, and dropped; results say only whether it is set);
// - Kalshi is asked only through the site's paced queue (hostTurn), and not at all while it is cooling off;
// - a 429 or 403 is "refusing", is written into the site's refusal list (noteRefusal), and that host is not asked
//   again by this check for six hours; a host the site is already cooling off from is not asked.
import type { Sql } from "@/lib/db";
import { getJson, hostTurn, noteRefusal, parseKept, refusedSince, sharedFill } from "@/lib/bets-guard";
import {
  CONNECTIONS,
  KEYED,
  isConnReport,
  gateNote,
  lastAnswer,
  lastWords,
  mayReuse,
  pageConnectionPlan,
  probeUrl,
  runPool,
  stateFor,
  summarise,
  type Connection,
  type ConnReport,
  type ConnResult,
} from "@/lib/connections";

import { checkHold } from "@/lib/ingest/stored-pauses";

const KV_KEY = "connections:-v2";
const KEEP_MINUTES = 30;
const LIMIT_MS = 8000;
const AT_ONCE = 6;

const fills = new Map<string, Promise<ConnReport>>();

const keyOf = (env: string | null): string | undefined => {
  if (!env) return undefined;
  ensureEnvAliases();
  const v = process.env[env]?.trim();
  return v || undefined;
};

function base(c: Connection, at: number): Omit<ConnResult, "state" | "ok" | "status" | "ms" | "note"> {
  return { id: c.id, name: c.name, host: c.host, file: c.file, needsKey: c.needsKey, keySet: c.needsKey ? keyOf(c.needsKey) != null : null, at: new Date(at).toISOString() };
}

/** One probe. Never throws; never puts a key, an address or an error message in what it returns. */
async function probe(c: Connection, prev: ConnResult | undefined): Promise<ConnResult> {
  const now = Date.now();
  const key = keyOf(c.needsKey);
  // A missing key is reported first (no request is made either way), so a source that is never probed still says it needs one.
  if (c.needsKey && !key) return { ...base(c, now), state: "needs key", ok: false, status: null, ms: null, note: `Set ${c.needsKey} on the server to use this source.` };
  if (c.noProbe) return { ...base(c, now), state: "not probed", ok: false, status: null, ms: null, note: c.noProbe };
  const gated = gateNote(c);
  // weak47: neither a gated host nor one in a stored pause is asked; the last real answer is shown with the reason.
  const last = lastAnswer(prev);
  if (gated) return { ...base(c, now), state: "not probed", ok: false, status: null, ms: null, note: gated + lastWords(last), ...(last ? { last } : {}) };
  const held = checkHold(c.host, now);
  if (held) return { ...base(c, now), state: "cooling off", ok: false, status: null, ms: null, note: `Not asked: ${c.host} is paused after a refusal (${held}).${lastWords(last)}`, ...(last ? { last } : {}) };
  const cooling = refusedSince(c.host, now);
  if (cooling != null) return { ...base(c, now), state: "cooling off", ok: false, status: null, ms: null, note: `Refused this site at ${new Date(cooling).toISOString()}; not asked while it cools off.` };
  if (mayReuse(prev, c, now) && prev) return { ...prev, keySet: base(c, now).keySet };

  const url = probeUrl(c, now);
  if (c.paced) {
    // Kalshi: the site's own queue and refusal list, through the same getJson every other Kalshi request uses.
    const started = Date.now();
    const got = await getJson(url, { timeoutMs: LIMIT_MS });
    const ms = Date.now() - started;
    if (got.skipped && got.status === 0) return { ...base(c, Date.now()), state: "not probed", ok: false, status: null, ms: null, note: "The site's Kalshi queue is busy; not asked this time." };
    if (got.skipped) {
      const since = refusedSince(c.host);
      return { ...base(c, Date.now()), state: "cooling off", ok: false, status: null, ms: null, note: since != null ? `Refused this site at ${new Date(since).toISOString()}; not asked while it cools off.` : "Refused this site recently; not asked while it cools off." };
    }
    return { ...base(c, Date.now()), ...stateFor(got.status, c.answers), status: got.status, ms };
  }

  // The key goes on the request only: in a header, or in the query of an address that is never stored or logged.
  let target = url;
  const headers: Record<string, string> = { "User-Agent": c.ua ?? "PulseDesk/1.0", Accept: "*/*" };
  if (c.contentType) headers["Content-Type"] = c.contentType;
  if (key && c.keyIn) {
    if ("header" in c.keyIn) headers[c.keyIn.header] = (c.keyIn.prefix ?? "") + key;
    else target = `${url}${url.includes("?") ? "&" : "?"}${encodeURIComponent(c.keyIn.query)}=${encodeURIComponent(key)}`;
  }
  const started = Date.now();
  let status = 0;
  try {
    const res = await fetch(target, { method: c.method ?? "GET", headers, body: c.body != null ? probeUrl({ ...c, probe: c.body }, now) : undefined, signal: AbortSignal.timeout(LIMIT_MS), redirect: key ? "manual" : "follow" });
    // A keyed probe never follows a redirect, so a key in the query cannot be carried on to another address.
    status = res.status;
    // Only the status is wanted: the body (some are megabytes) is not read.
    await res.body?.cancel().catch(() => undefined);
  } catch {
    status = 0;
  }
  const ms = Date.now() - started;
  if (status === 429 || status === 403) noteRefusal(c.host);
  return { ...base(c, Date.now()), ...stateFor(status, c.answers), status, ms };
}

function keyedNow(): ConnReport["keyed"] {
  return KEYED.map((k) => ({ ...k, set: keyOf(k.env) != null }));
}

/** Probes every connection once (or reuses a rationed or refusing source's last result). */
export async function runCheck(prev: ConnReport | null): Promise<ConnReport> {
  const before = new Map((prev?.results ?? []).map((r) => [r.id, r]));
  const results = await runPool(
    CONNECTIONS,
    AT_ONCE,
    (c) => c.host,
    (c) => probe(c, before.get(c.id)),
    (c) => ({ ...base(c, Date.now()), state: "down" as const, ok: false, status: null, ms: null, note: "The check itself failed for this source." }),
  );
  return { at: new Date().toISOString(), fresh: true, counts: summarise(results), results, keyed: keyedNow() };
}

/** Whether a kept report is out of date because a key that was missing has since been set. */
function keyAdded(report: ConnReport): boolean {
  return report.results.some((r) => r.state === "needs key" && r.needsKey != null && keyOf(r.needsKey) != null);
}

/**
 * The connection report: read from the kv table when it is under 30 minutes old (fresh: false), otherwise probed
 * now and stored. Never throws for a source failing; a database failure is passed on.
 */
export async function checkConnections(sql: Sql): Promise<ConnReport> {
  return sharedFill(fills, KV_KEY, async () => {
    const [kept] = await sql<{ value: unknown; age: number }>`select value, extract(epoch from (now() - at)) / 60 as age from kv where key = ${KV_KEY}`;
    const old = parseKept(kept?.value, isConnReport);
    if (old && Number(kept?.age) < KEEP_MINUTES && !keyAdded(old)) return { ...old, fresh: false, keyed: keyedNow() };
    // weak47: first the hosts that refused every ask for a week, so this check does not ask them again.
    await (await import("@/lib/weak47/refused-week.server")).listRefusedWeek(sql).catch(() => null);
    const report = await runCheck(old);
    await sql`insert into kv (key, value, at) values (${KV_KEY}, ${JSON.stringify(report)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
    return report;
  });
}

/** A page's copy is served up to a day old while a fresh check runs after the answer (tabs upgrade 2026-12-07). */
export const PAGE_SERVE_MINUTES = 24 * 60;

export type PageDeps = {
  /** Runs the refresh after the answer is sent (the host's waitUntil); default hostDefer from stored-answer.server. */
  defer?: (p: Promise<unknown>) => void;
  /** Takes the cross-instance refresh lock; default takeAnswerLock from stored-answer.server. */
  lock?: (sql: Sql, name: string, now: number) => Promise<boolean>;
  check?: (sql: Sql) => Promise<ConnReport>;
  now?: () => number;
};

/**
 * The Model page's connection report without the wait (the page used to run every probe inline when the kept copy
 * was past 30 minutes: 9.3 s in the 2026-12-07 sweep). A kept report under a day old is returned at once, marked
 * fresh: false with its own check time (`at`), and when it is past 30 minutes ONE fresh check runs after the answer,
 * single-flight across instances by a kv lock. No kept copy, or a key set since, is checked inline as before. This is a
 * status report (which hosts answer), not a price; the source watch keeps calling checkConnections for a fresh one.
 */
export async function connectionsForPage(sql: Sql, deps: PageDeps = {}): Promise<ConnReport> {
  const [kept] = await sql<{ value: unknown; age: number }>`select value, extract(epoch from (now() - at)) / 60 as age from kv where key = ${KV_KEY}`;
  const old = parseKept(kept?.value, isConnReport);
  const age = Number(kept?.age);
  const check = deps.check ?? checkConnections;
  const plan = pageConnectionPlan({ hasCopy: old != null, ageMinutes: age, keyAdded: old != null && keyAdded(old), running: fills.has(KV_KEY), keepMinutes: KEEP_MINUTES, serveMinutes: PAGE_SERVE_MINUTES });
  if (plan === "inline" || !old) return check(sql);
  if (plan === "serve+refresh") {
    const sa = deps.lock && deps.defer ? null : await import("@/lib/stored-answer.server");
    const lock = deps.lock ?? sa!.takeAnswerLock;
    const defer = deps.defer ?? sa!.hostDefer;
    if (await lock(sql, "connections", (deps.now ?? Date.now)())) defer(check(sql).catch(() => undefined));
  }
  return { ...old, fresh: false, keyed: keyedNow() };
}

