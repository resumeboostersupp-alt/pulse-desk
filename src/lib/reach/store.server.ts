// The private server copy of each family member's watchlist, tracked bets, alert settings, push subscriptions and
// alerts (migration 0135; nextlevel bets 2, 3, 8). Every function takes the person's name as signed in by the family
// gate (or the MCP token's person) and touches only that person's rows. Nothing here is ever written to a log.
import { createHash, randomBytes } from "node:crypto";
import type { Sql } from "../db.ts";
import { MAX_TRACKED, cleanPrefs, cleanSymbols, type Prefs, type TrackedInput } from "./rules.ts";
import { pushAllowed } from "./push.server.ts";

type PrefRow = { immediate: unknown; quiet_from: number; quiet_to: number; tz: string; feed_hash: string | null; feed_made_at: string | null };

const asJson = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const iso = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));

export type PrefsView = Prefs & { feedOn: boolean; feedMadeAt: string | null };

export async function readPrefs(sql: Sql, person: string): Promise<PrefsView> {
  const [r] = await sql<PrefRow>`select immediate, quiet_from, quiet_to, tz, feed_hash, feed_made_at from alert_prefs where person = ${person}`;
  const p = cleanPrefs(r ? { immediate: asJson(r.immediate), quietFrom: Number(r.quiet_from), quietTo: Number(r.quiet_to), tz: r.tz } : null);
  return { ...p, feedOn: !!r?.feed_hash, feedMadeAt: iso(r?.feed_made_at) };
}

export async function writePrefs(sql: Sql, person: string, raw: unknown): Promise<PrefsView> {
  const p = cleanPrefs(raw);
  await sql`insert into alert_prefs (person, immediate, quiet_from, quiet_to, tz, updated_at) values (${person}, ${JSON.stringify(p.immediate)}::jsonb, ${p.quietFrom}, ${p.quietTo}, ${p.tz}, now())
    on conflict (person) do update set immediate = excluded.immediate, quiet_from = excluded.quiet_from, quiet_to = excluded.quiet_to, tz = excluded.tz, updated_at = now()`;
  return readPrefs(sql, person);
}

// ------------------------------------------------------------------ watchlist

export async function readWatchList(sql: Sql, person: string): Promise<string[]> {
  const rows = await sql<{ symbol: string }>`select symbol from person_watch where person = ${person} order by added_at, symbol`;
  return rows.map((r) => r.symbol);
}

/** Replaces the person's server copy with the browser's list (the browser list is the source). */
export async function replaceWatchList(sql: Sql, person: string, raw: unknown): Promise<string[]> {
  const symbols = cleanSymbols(raw);
  await sql`delete from person_watch where person = ${person} and not (symbol = any(${symbols}::text[]))`;
  if (symbols.length) await sql`insert into person_watch (person, symbol) select ${person}, s from unnest(${symbols}::text[]) as s on conflict do nothing`;
  return readWatchList(sql, person);
}

// ------------------------------------------------------------------ tracked bets

export type TrackedRow = { venue: string; id: string; side: "yes" | "no"; paid: number | null; contracts: number | null; note: string; event: string; outcome: string; closes_at: string | null; added_at: string };

export async function readTracked(sql: Sql, person: string): Promise<TrackedRow[]> {
  const rows = await sql<TrackedRow>`select venue, id, side, paid, contracts, note, event, outcome, closes_at, added_at from tracked_bets where person = ${person} order by closes_at nulls last, added_at`;
  return rows.map((r) => ({ ...r, paid: r.paid == null ? null : Number(r.paid), contracts: r.contracts == null ? null : Number(r.contracts), closes_at: iso(r.closes_at), added_at: iso(r.added_at)! }));
}

/** Adds a bet the person holds. Only a bet in the stored list can be tracked, so it can be named, priced and graded. */
export async function addTracked(sql: Sql, person: string, t: TrackedInput): Promise<{ ok: true } | { ok: false; why: string }> {
  const [bet] = await sql<{ event: string; outcome: string; closes_at: unknown }>`select event, outcome, closes_at from bets where venue = ${t.venue} and id = ${t.id}`;
  if (!bet) return { ok: false, why: "That bet is not in Pulse Desk's stored list of open bets." };
  const [{ n }] = await sql<{ n: number }>`select count(*)::int as n from tracked_bets where person = ${person}`;
  if (Number(n) >= MAX_TRACKED) return { ok: false, why: `At most ${MAX_TRACKED} tracked bets.` };
  await sql`insert into tracked_bets (person, venue, id, side, paid, contracts, note, event, outcome, closes_at)
    values (${person}, ${t.venue}, ${t.id}, ${t.side}, ${t.paid}, ${t.contracts}, ${t.note}, ${String(bet.event ?? "").slice(0, 300)}, ${String(bet.outcome ?? "").slice(0, 300)}, ${iso(bet.closes_at)}::timestamptz)
    on conflict (person, venue, id, side) do update set paid = excluded.paid, contracts = excluded.contracts, note = excluded.note`;
  return { ok: true };
}

export async function removeTracked(sql: Sql, person: string, venue: string, id: string, side: string): Promise<void> {
  await sql`delete from tracked_bets where person = ${person} and venue = ${venue} and id = ${id} and side = ${side}`;
}

// ------------------------------------------------------------------ push subscriptions

export async function addPushSub(sql: Sql, person: string, endpoint: unknown): Promise<boolean> {
  if (typeof endpoint !== "string" || endpoint.length > 1000 || !pushAllowed(endpoint)) return false;
  await sql`insert into push_subs (endpoint, person) values (${endpoint}, ${person}) on conflict (endpoint) do update set person = excluded.person, fails = 0`;
  return true;
}

export async function removePushSub(sql: Sql, person: string, endpoint: unknown): Promise<void> {
  if (typeof endpoint === "string") await sql`delete from push_subs where person = ${person} and endpoint = ${endpoint}`;
}

export async function countPushSubs(sql: Sql, person: string): Promise<number> {
  const [r] = await sql<{ n: number }>`select count(*)::int as n from push_subs where person = ${person}`;
  return Number(r?.n ?? 0);
}

// ------------------------------------------------------------------ private feed token

export const feedHash = (token: string) => createHash("sha256").update(`pulse-desk-feed|${token}`, "utf8").digest("hex");

/** A new feed token for the person; the old one stops working. Returned once, only its hash is kept. */
export async function makeFeedToken(sql: Sql, person: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await sql`insert into alert_prefs (person, feed_hash, feed_made_at) values (${person}, ${feedHash(token)}, now())
    on conflict (person) do update set feed_hash = excluded.feed_hash, feed_made_at = excluded.feed_made_at`;
  return token;
}

export async function revokeFeed(sql: Sql, person: string): Promise<void> {
  await sql`update alert_prefs set feed_hash = null, feed_made_at = null where person = ${person}`;
}

/** The person a feed token belongs to, if they are still on the family list. */
export async function personForFeed(sql: Sql, token: string, stillListed: (name: string) => boolean): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const [r] = await sql<{ person: string }>`select person from alert_prefs where feed_hash = ${feedHash(token)}`;
  return r && stillListed(r.person) ? r.person : null;
}

// ------------------------------------------------------------------ alerts

export type AlertRow = { id: string; kind: string; symbol: string; title: string; body: string; immediate: boolean; made_at: string; released_at: string | null };

export async function recentAlerts(sql: Sql, person: string, opts: { days?: number; limit?: number; releasedOnly?: boolean } = {}): Promise<AlertRow[]> {
  const days = Math.max(1, Math.min(60, opts.days ?? 14));
  const limit = Math.max(1, Math.min(200, opts.limit ?? 100));
  const rows = opts.releasedOnly
    ? await sql<AlertRow>`select id, kind, symbol, title, body, immediate, made_at, released_at from alert_outbox where person = ${person} and released_at > now() - make_interval(days => ${days}) order by released_at desc limit ${limit}`
    : await sql<AlertRow>`select id, kind, symbol, title, body, immediate, made_at, released_at from alert_outbox where person = ${person} and made_at > now() - make_interval(days => ${days}) order by made_at desc limit ${limit}`;
  return rows.map((r) => ({ ...r, made_at: iso(r.made_at)!, released_at: iso(r.released_at) }));
}
