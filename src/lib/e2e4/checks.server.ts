// e2e4: read-only checks, through GET /api/collect?only=audit1&family=e2e4&step=<step> (cron secret; run by a person
// inside the database window). Store reads only, nothing written, no outside request.
//   step=opps-count&day=YYYY-MM-DD   the Opportunities record of a session against the BUY rows it was made from: every
//                                    BUY, those of another session, those read outside the registered data
//                                    (OUTSIDE_RECORD_NOTE), the share classes left out, and the record's own count
//   step=ttm-corpus[&offset=0&limit=800]  every kept SEC copy (kv sec-fundamentals:<SYMBOL>): how many have four-quarter
//                                    twelve months, how many gain a figure by 2026-12-25-e2e4-sec-ttm-same-twelve-months
//                                    rule 1, and which (revenue first)
//   step=squeeze-sessions            the stored squeeze view's rows: the session-counted chart parts against the
//                                    position-counted ones (what kind squeeze-sessions-day would hold for the view's day)
//   step=sessions-read               sig14: every stored squeeze-sessions-day record read on the stocks squeeze-v1 stored
//                                    for its slot (register 2026-12-26-sig14-sessions-read-v1-stocks), per list shares
import type { Sql } from "../db.ts";
import type { Fundamentals } from "../outside/sec-facts.ts";
import { TTM_FIELDS, sameTwelveYear, ttmWithYear } from "./ttm-year.ts";

const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type OppsCount = {
  day: string;
  buysRead: number;
  otherSession: number;
  outsideRecord: number;
  outsideSymbols: string[];
  oneClassDropped: Array<[string, string]>;
  wouldWrite: number;
  record: { written: boolean; count: number | null; oneClass: number | null };
  lines: string[];
};

/** Pure: the record's arithmetic over a session's BUY inputs (writeOpps's filters, in its order). */
export function oppsArithmetic(day: string, inputs: ReadonlyArray<{ symbol: string; day: string; reason: string | null }>, outsideNote: string): { otherSession: number; outside: string[]; onDay: string[] } {
  const onDayAll = inputs.filter((x) => x.day === day);
  const outside = onDayAll.filter((x) => (x.reason ?? "").includes(outsideNote)).map((x) => x.symbol).sort();
  return { otherSession: inputs.length - onDayAll.length, outside, onDay: onDayAll.filter((x) => !(x.reason ?? "").includes(outsideNote)).map((x) => x.symbol) };
}

export async function oppsCount(sql: Sql, day: string): Promise<OppsCount | { ok: false; error: string }> {
  if (!DAY.test(day)) return { ok: false, error: "day must be YYYY-MM-DD" };
  const [{ readOppInputs }, { OUTSIDE_RECORD_NOTE }, { OPPS_KIND }] = await Promise.all([import("../screener-opps.server.ts"), import("../screener-scan.ts"), import("../screener-opps.ts")]);
  const read = await readOppInputs(sql, day);
  const a = oppsArithmetic(day, read.inputs, OUTSIDE_RECORD_NOTE);
  const kept = read.inputs.filter((x) => a.onDay.includes(x.symbol) && x.day === day);
  const one = await (await import("../sig7/one-class.server.ts")).oneClassOf(sql, kept);
  const [rec] = await sql<{ quoted: number | null; detail: unknown }>`select quoted, detail from estimates where kind = ${OPPS_KIND} and subject = 'stocks' and slot = ${day}`;
  const d = rec ? asJson<{ rows?: unknown[]; oneClass?: unknown[] }>(rec.detail) : null;
  const out: OppsCount = {
    day,
    buysRead: read.inputs.length,
    otherSession: a.otherSession,
    outsideRecord: a.outside.length,
    outsideSymbols: a.outside.slice(0, 60),
    oneClassDropped: one.dropped as Array<[string, string]>,
    wouldWrite: one.kept.length,
    record: { written: !!rec, count: rec ? Number(rec.quoted ?? d?.rows?.length ?? 0) : null, oneClass: d?.oneClass ? d.oneClass.length : null },
    lines: [],
  };
  out.lines.push(`${out.buysRead} BUY rows read for ${day} or later: ${out.otherSession} of another session, ${out.outsideRecord} read outside the registered data, ${out.oneClassDropped.length} share classes left out, ${out.wouldWrite} kept`);
  if (rec) out.lines.push(out.record.count === out.wouldWrite ? `the stored record holds ${out.record.count}: the same` : `the stored record holds ${out.record.count}; the rows today give ${out.wouldWrite} (a row read for a later session moves out of ${day}'s count)`);
  else out.lines.push("no stored record for that session");
  return out;
}

export type TtmCorpus = {
  read: number;
  offset: number;
  next: number | null;
  fourQuarters: number;
  sameYear: number;
  gained: number;
  gainedRevenue: number;
  byField: Record<string, number>;
  examples: Array<{ s: string; end: string | null; fields: string[]; revenue: number | null }>;
  lines: string[];
};

/** Pure: one kept copy's reading under rule 1. */
export function ttmCase(f: Pick<Fundamentals, "quarters" | "years" | "ttm"> | null | undefined): { four: boolean; sameYear: boolean; fields: string[] } {
  if (!f?.ttm || f.ttm.basis !== "four quarters") return { four: false, sameYear: false, fields: [] };
  const sameYear = sameTwelveYear(f.quarters ?? [], f.years ?? []) != null;
  const before = new Set(f.ttm.fromYear ?? []);
  const t = ttmWithYear({ ...f, ttm: { ...f.ttm, fromYear: undefined } });
  const fields = (t.fromYear ?? []).filter((k) => (TTM_FIELDS as readonly string[]).includes(k));
  // A copy parsed after the deploy already carries its fields; they count the same.
  for (const k of before) if (!fields.includes(k)) fields.push(k);
  return { four: true, sameYear, fields };
}

export async function ttmCorpus(sql: Sql, offset: number, limit: number): Promise<TtmCorpus> {
  const off = Math.max(0, Math.floor(offset) || 0);
  const lim = Math.max(1, Math.min(2000, Math.floor(limit) || 800));
  const rows = await sql<{ key: string; q: unknown; y: unknown; t: unknown }>`
    select key, value->'data'->'quarters' as q, value->'data'->'years' as y, value->'data'->'ttm' as t from kv
    where key like 'sec-fundamentals:%' order by key offset ${off} limit ${lim}`;
  const out: TtmCorpus = { read: rows.length, offset: off, next: rows.length === lim ? off + lim : null, fourQuarters: 0, sameYear: 0, gained: 0, gainedRevenue: 0, byField: {}, examples: [], lines: [] };
  for (const r of rows) {
    const f = { quarters: asJson<Fundamentals["quarters"]>(r.q) ?? [], years: asJson<Fundamentals["years"]>(r.y) ?? [], ttm: asJson<Fundamentals["ttm"]>(r.t) };
    const c = ttmCase(Array.isArray(f.quarters) && Array.isArray(f.years) ? f : null);
    if (!c.four) continue;
    out.fourQuarters++;
    if (c.sameYear) out.sameYear++;
    if (!c.fields.length) continue;
    out.gained++;
    if (c.fields.includes("revenue")) out.gainedRevenue++;
    for (const k of c.fields) out.byField[k] = (out.byField[k] ?? 0) + 1;
    out.examples.push({ s: r.key.slice("sec-fundamentals:".length), end: f.ttm?.end ?? null, fields: c.fields, revenue: f.ttm?.revenue ?? null });
  }
  out.examples.sort((a, b) => Number(b.fields.includes("revenue")) - Number(a.fields.includes("revenue")) || (a.s < b.s ? -1 : 1));
  out.examples = out.examples.slice(0, 80);
  const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(2)}%` : "–");
  out.lines.push(`${out.read} kept copies read (from ${off}); ${out.fourQuarters} with four-quarter twelve months, ${out.sameYear} of them the newest fiscal year; ${out.gained} gain a figure (${pct(out.gained, out.fourQuarters)}), ${out.gainedRevenue} revenue (${pct(out.gainedRevenue, out.fourQuarters)})`);
  if (out.next != null) out.lines.push(`more copies: read again with offset=${out.next}`);
  return out;
}

export async function squeezeSessionsDry(sql: Sql): Promise<unknown> {
  const [{ VIEW_KEY }, { sessionsDayOf }] = await Promise.all([import("../squeeze.server.ts"), import("./squeeze-sessions.ts")]);
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${VIEW_KEY}`;
  const view = row ? asJson<import("../squeeze.server.ts").SqueezeView>(row.value) : null;
  if (!view?.day) return { ok: false, why: "no stored squeeze view" };
  const withParts = view.rows.filter((r) => r.ss != null).length;
  // The view's own scored rows stand in for v1's record (the record is written from the record view, sig3).
  const scored = view.rows.filter((r) => r.day === view.day && r.price != null && r.score != null).map((r) => [r.s, r.score as number, r.watch ? 1 : 0, r.price as number] as [string, number, 0 | 1, number]);
  const rec = sessionsDayOf(view, { day: view.day, version: view.version, writtenAt: view.builtAt, scored, notScored: {} }, new Date());
  return { ok: true, day: view.day, builtAt: view.builtAt, rows: view.rows.length, rowsWithSessionParts: withParts, counts: rec?.counts ?? null, differing: (rec?.rows ?? []).filter((r) => r[2] !== r[3] || r[4] !== r[5]).slice(0, 40) };
}

/** sig14 (register 2026-12-26-sig14-sessions-read-v1-stocks): every stored session record, read on squeeze-v1's stored stocks of its slot. */
export async function sessionsRead(sql: Sql): Promise<Record<string, unknown>> {
  const [{ SESSIONS_DAY_KIND }, { DAY_KIND }, { readSessionsRecord, readShares, readLine }] = await Promise.all([import("./squeeze-sessions.ts"), import("../squeeze.server.ts"), import("../sig14/sessions-read.ts")]);
  const recs = await sql<{ slot: string; made: string | null; detail: unknown }>`select slot::text as slot, made_at::text as made, detail from estimates where kind = ${SESSIONS_DAY_KIND} order by slot`;
  const v1s = recs.length ? await sql<{ slot: string; made: string | null; detail: unknown }>`select slot::text as slot, made_at::text as made, detail from estimates where kind = ${DAY_KIND} and slot = any(${recs.map((r) => String(r.slot))})` : [];
  const v1By = new Map(v1s.map((r) => [String(r.slot), r]));
  const records = recs.map((r) => {
    const d = asJson<{ day?: string; rows?: import("./squeeze-sessions.ts").SessionsRow[] }>(r.detail);
    const v1 = v1By.get(String(r.slot));
    const scored = v1 ? (asJson<{ scored?: Array<[string, ...unknown[]]> }>(v1.detail).scored ?? []).map((x) => String(x[0])) : null;
    return { ...readSessionsRecord({ day: d.day ?? String(r.slot), rows: d.rows ?? [] }, scored), madeAt: r.made, v1MadeAt: v1?.made ?? null };
  });
  return { ok: true, registerId: "2026-12-26-sig14-sessions-read-v1-stocks", records, shares: readShares(records), lines: records.map(readLine) };
}

export async function runE2e4(sql: Sql, params: URLSearchParams): Promise<unknown> {
  const step = params.get("step") ?? "";
  const at = new Date().toISOString();
  if (step === "opps-count") return { at, ...(await oppsCount(sql, params.get("day") ?? "")) };
  if (step === "ttm-corpus") return { at, ...(await ttmCorpus(sql, Number(params.get("offset") ?? 0), Number(params.get("limit") ?? 800))) };
  if (step === "squeeze-sessions") return { at, ...((await squeezeSessionsDry(sql)) as object) };
  if (step === "sessions-read") return { at, ...(await sessionsRead(sql)) };
  return { ok: false, error: "step must be one of opps-count, ttm-corpus, squeeze-sessions, sessions-read" };
}
