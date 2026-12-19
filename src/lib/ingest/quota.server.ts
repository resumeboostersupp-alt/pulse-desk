// The database side of the shared quotas (ingest/quota.ts; migration 0052_api_quota.sql).
import { periods, providerStops, QUOTA_RULES } from "./quota.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export type QuotaAnswer = { ok: boolean; why: string | null };

/**
 * Takes one request from a keyed source's quota, in the database. Not ok (and nothing taken) when the provider's own
 * report says 80% is spent, or the day's or month's cap is reached. A database that does not answer leaves the
 * reader's own in-process caps as the only guard (ok, with the reason), so a database outage never stops a reader that
 * was within its limits.
 */
export async function takeQuota(sql: Sql, id: string, now: number = Date.now()): Promise<QuotaAnswer> {
  const rule = QUOTA_RULES[id];
  if (!rule) return { ok: true, why: null };
  const p = periods(now);
  try {
    const [rep] = await sql<{ provider_used: number | null; provider_limit: number | null; provider_remaining: number | null; reported_at: string }>`select provider_used, provider_limit, provider_remaining, reported_at::text as reported_at from api_quota_provider where id = ${id}`;
    if (rep && providerStops(rule, { used: rep.provider_used, limit: rep.provider_limit, remaining: rep.provider_remaining, reportedAt: Date.parse(rep.reported_at) }, now)) return { ok: false, why: `${rule.name} reports 80% or more of its limit spent this month` };
    // Minute rows are only needed for the minute they count: older ones are dropped as the next is taken.
    if (rule.perMinute != null) await sql`delete from api_quota where id = ${id} and win = 'minute' and period < ${new Date(now - 3600_000).toISOString().slice(0, 16)}`.catch(() => undefined);
    for (const [win, period, cap] of [["minute", p.minute, rule.perMinute], ["day", p.day, rule.perDay], ["month", p.month, rule.perMonth]] as const) {
      if (cap == null) continue;
      const got = await sql<{ used: number }>`insert into api_quota (id, win, period, used, cap) values (${id}, ${win}, ${period}, 1, ${cap}) on conflict (id, win, period) do update set used = api_quota.used + 1, cap = excluded.cap, updated_at = now() where api_quota.used < excluded.cap returning used`;
      if (!got.length) return { ok: false, why: `${rule.name}: this ${win}'s cap of ${cap} requests is reached` };
    }
    return { ok: true, why: null };
  } catch {
    return { ok: true, why: "quota table not reachable; the reader's own caps apply" };
  }
}

/**
 * Keeps a provider's own report of its use (from its answer headers). Never throws. `now`: the reader's clock, the one
 * providerStops judges the report's month by (ops1 2026-12-19: the database's now() against a reader's injected time
 * dropped the report whenever the two months differed).
 */
export async function noteProviderQuota(sql: Sql, id: string, report: { used: number | null; limit?: number | null; remaining: number | null }, now: number = Date.now()): Promise<void> {
  if (report.used == null && report.remaining == null) return;
  await sql`insert into api_quota_provider (id, provider_used, provider_limit, provider_remaining, reported_at) values (${id}, ${report.used}, ${report.limit ?? QUOTA_RULES[id]?.providerLimit ?? null}, ${report.remaining}, ${new Date(now).toISOString()}::timestamptz) on conflict (id) do update set provider_used = excluded.provider_used, provider_limit = excluded.provider_limit, provider_remaining = excluded.provider_remaining, reported_at = excluded.reported_at`.catch(() => undefined);
}

/** Today's and this month's counts per source, for the health page. */
export async function quotaCounts(sql: Sql, now: number = Date.now()): Promise<Array<{ id: string; win: string; used: number; cap: number }>> {
  const p = periods(now);
  return sql<{ id: string; win: string; used: number; cap: number }>`select id, win, used, cap from api_quota where (win = 'day' and period = ${p.day}) or (win = 'month' and period = ${p.month}) order by id, win`.catch(() => []);
}
