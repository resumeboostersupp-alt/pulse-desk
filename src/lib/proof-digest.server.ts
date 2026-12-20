// The weekly digest: gather, write once, read back (rules in proof-digest.ts). Store only: the Track record's scorecard
// (cached), the ledger's stored verdicts, one grouped read of the chances graded this week (estimates, by its
// (kind, graded_at) index), the accuracy and live checks' kv rows, and the changelog shipped with the build. Writes one
// kv row per week (insert ... on conflict do nothing: never rewritten). No outside host.
import { DIGEST_PREFIX, composeDigest, digestDue, digestHealth, digestWeek, readDigest, type Digest, type DigestBets } from "./proof-digest.ts";
import type { RegisterEntry } from "./test-ledger.ts";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

const num = (x: unknown) => (x == null || !Number.isFinite(Number(x)) ? 0 : Number(x));
const parse = (v: unknown) => (typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v);

/** The stored digests, newest first (at most `limit`). */
export async function readDigests(sql: Sql, limit = 12): Promise<Digest[]> {
  const rows = await sql.query<{ value: unknown }>(`select value from kv where key like $1 order by key desc limit $2`, [`${DIGEST_PREFIX}%`, limit]);
  return rows.map((r) => readDigest(parse(r.value))).filter((d): d is Digest => d !== null);
}

/** The newest stored week, for the health item (a key, no content). */
export async function newestDigestWeek(sql: Sql): Promise<string | null> {
  const [row] = await sql.query<{ key: string | null }>(`select max(key) as key from kv where key like $1`, [`${DIGEST_PREFIX}%`]);
  return row?.key ? row.key.slice(DIGEST_PREFIX.length) : null;
}

/** The health block for /api/health: a date and an age only. */
export async function digestHealthBlock(sql: Sql, now = Date.now()) {
  return digestHealth(await newestDigestWeek(sql).catch(() => null), now);
}

/** The chances graded in the digest's week (New York days `from` to `to`, bounded at 05:00 UTC). */
async function betsOfWeek(sql: Sql, fromDate: string, toDate: string): Promise<DigestBets[]> {
  const { CHANCE_KINDS } = await import("./call-scorecard.ts");
  const kinds = CHANCE_KINDS.map((c) => c.kind);
  const sides = CHANCE_KINDS.filter((c) => c.basis === "side").map((c) => c.kind);
  // New York midnight is 04:00 or 05:00 UTC; 05:00 is used for both ends, so an hour a side may shift in summer.
  const rows = await sql.query<Record<string, unknown>>(
    `select kind, count(*)::int as n,
       avg(case when kind = any($2::text[]) then greatest(quoted, 1 - quoted) else quoted end) as said,
       avg((case when hit then 1 else 0 end)::float8) as happened
     from estimates
     where kind = any($1::text[]) and hit is not null and quoted is not null and quoted >= 0 and quoted <= 1
       and graded_at >= $3::timestamptz and graded_at < $4::timestamptz
     group by kind order by kind`,
    [kinds, sides, `${fromDate}T05:00:00Z`, new Date(Date.parse(`${toDate}T05:00:00Z`) + 86400_000).toISOString()],
  );
  return rows
    .map((r) => {
      const def = CHANCE_KINDS.find((c) => c.kind === String(r.kind));
      return { kind: String(r.kind), name: def?.name ?? String(r.kind), whose: def?.whose ?? "", n: num(r.n), said: num(r.said), happened: num(r.happened) };
    })
    .filter((b) => b.n > 0);
}

async function healthLines(sql: Sql, now: number): Promise<Array<{ name: string; level: string; text: string }>> {
  const [{ ACCURACY_KEY, accuracyLine, cleanAccuracy }, { LIVE_CHECK_KEY, liveCheckLine, cleanLiveCheck }] = await Promise.all([import("./accuracy-check.ts"), import("./live-check.ts")]);
  const rows = await sql.query<{ key: string; value: unknown }>(`select key, value from kv where key = any($1::text[])`, [[ACCURACY_KEY, LIVE_CHECK_KEY]]).catch(() => [] as Array<{ key: string; value: unknown }>);
  const of = (k: string) => parse(rows.find((r) => r.key === k)?.value ?? null);
  const acc = accuracyLine(cleanAccuracy(of(ACCURACY_KEY), now), now);
  const live = liveCheckLine(cleanLiveCheck(of(LIVE_CHECK_KEY), now), now);
  return [
    { name: "Accuracy check", level: acc.level, text: acc.text },
    { name: "Live check", level: live.level, text: live.text },
  ];
}

/** Gathers and composes this week's digest without writing it. */
export async function buildDigest(sql: Sql, now: number): Promise<Digest> {
  const { week, from, to } = digestWeek(now);
  const [{ callScorecardCached }, { holdsUpFrom, ledgerReads }, { claimLine }, { CHANGELOG }] = await Promise.all([
    import("./call-scorecard.server.ts"),
    import("./holds-up.server.ts"),
    import("./test-ledger.ts"),
    import("./changelog.ts"),
  ]);
  const card = await callScorecardCached(sql, now).catch(() => null);
  const holds = await holdsUpFrom(card);
  const raw = (await import("../../research/register.json?raw")).default as string;
  const entries = ((JSON.parse(raw) as { entries?: RegisterEntry[] }).entries ?? []).filter((e) => typeof e?.id === "string");
  const inWeek = entries.filter((e) => typeof e.registered === "string" && e.registered >= from && e.registered <= to);
  const verdicts = await ledgerReads(inWeek.map((e) => e.id));
  const register = inWeek.map((e) => ({ id: e.id, registered: String(e.registered), claim: claimLine(typeof e.claim === "string" ? e.claim : ""), verdict: verdicts.get(e.id)?.verdict ?? "see results file" }));
  const [previous] = (await readDigests(sql, 4)).filter((d) => d.week < week);
  const [bets, health] = await Promise.all([betsOfWeek(sql, from, to).catch(() => [] as DigestBets[]), healthLines(sql, now)]);
  return composeDigest({ at: now, holds, previous: previous ?? null, register, bets, health, changelog: CHANGELOG.map((r) => ({ date: r.date, title: r.title })) });
}

/**
 * The job (/api/jobs?mode=proof-digest, proof-digest.yml). Writes only in the scheduled hour unless forced; a forced run
 * mid-week writes last week's digest if it is missing. The answer is content-free (the Actions log is public).
 */
export async function runDigestJob(sql: Sql, now = Date.now(), force = false): Promise<{ ok: boolean; written: boolean; week: string; why: string }> {
  const { week } = digestWeek(now);
  if (!force && !digestDue(now)) return { ok: true, written: false, week, why: "not Sunday evening (from 18:00) in New York" };
  const have = await sql.query<{ key: string }>(`select key from kv where key = $1`, [`${DIGEST_PREFIX}${week}`]);
  if (have.length) return { ok: true, written: false, week, why: "already written for this week (never rewritten)" };
  const digest = await buildDigest(sql, now);
  const rows = await sql.query<{ key: string }>(`insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do nothing returning key`, [`${DIGEST_PREFIX}${digest.week}`, JSON.stringify(digest)]);
  return { ok: true, written: rows.length > 0, week: digest.week, why: rows.length ? "written" : "already written for this week (never rewritten)" };
}
