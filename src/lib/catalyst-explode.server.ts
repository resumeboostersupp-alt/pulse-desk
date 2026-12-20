// "Most likely to explode next" and "Just happened" over the site's stores (catalysts4 stage C), and the forward record
// of register entry 2026-12-13-catalysts4-explode-next-forward. Reads only: the catalyst calendar and size store
// (catalysts.server.ts), the newest stored short interest, the Under $10 context store (offering papers), closes_daily,
// and the catalyst identifier's events. No outside request.
import type { Sql } from "./db.ts";
import { lastClosedSession, newYorkNow, nextSession, previousSession, sessionsBetween } from "./nyse-calendar.ts";
import { EXPLODE_ID, EXPLODE_KIND, EXPLODE_VERSION, RULE, gradeMove, justHappenedWords, rankExplode, scoreExplode, whyWords, wrongWords, type ExplodeInput, type ExplodeRow } from "./catalyst-explode.ts";
import type { IdChip } from "./catalyst-id.server.ts";

const DAY_MS = 86_400_000;
const asJson = <T,>(v: unknown): T | null => (v == null ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export type ExplodeView = {
  day: string;
  rows: Array<ExplodeRow & { why: string; wrong: string[] }>;
  just: Array<{ chip: IdChip; price: number | null; reaction: number | null; record: string; after: string | null }>;
  tally: ExplodeTally | null;
  notes: string[];
};
export type ExplodeTally = { rows: number; reports: number; graded: number; dateMoved: number; top: { graded: number; big: number; mid: number }; rest: { graded: number; big: number; mid: number }; firstDay: string | null };

type OfferingStore = { symbols?: Record<string, { filings?: { data?: { offerings?: Array<{ form: string; date: string }> } | null } }> };

/** Closes (adjusted to the newest basis) for the symbols, oldest first, ending on or before `through`. */
async function closesFor(sql: Sql, symbols: readonly string[], through: string, sessions = RULE.longVol + 5): Promise<Map<string, Array<{ day: string; close: number }>>> {
  const out = new Map<string, Array<{ day: string; close: number }>>();
  if (!symbols.length) return out;
  const from = new Date(Date.parse(`${through}T00:00:00Z`) - Math.ceil(sessions * 1.6) * DAY_MS).toISOString().slice(0, 10);
  const rows = await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close * adj_factor as close from closes_daily where symbol = any(${symbols as string[]}::text[]) and day >= ${from}::date and day <= ${through}::date order by symbol, day`.catch(() => []);
  for (const r of rows) {
    const a = out.get(r.symbol) ?? [];
    a.push({ day: r.day, close: Number(r.close) });
    out.set(r.symbol, a);
  }
  return out;
}

/** The ranked list of stocks with a dated report in the next 20 sessions, every factor shown. */
export async function explodeList(sql: Sql, nowMs = Date.now()): Promise<{ day: string; rows: ExplodeRow[]; notes: string[] }> {
  const notes: string[] = [];
  const { loadCatalystIndex } = await import("./catalysts.server.ts");
  const idx = await loadCatalystIndex(sql, nowMs);
  const today = newYorkNow(nowMs).day;
  const through = lastClosedSession(nowMs);
  const upcoming: Array<{ s: string; date: string; timing: "b" | "a" | "-" }> = [];
  for (const [s, lite] of Object.entries(idx.recs)) {
    const e = lite.e;
    if (!e) continue;
    const away = sessionsBetween(through, e[0]);
    if (e[0] < today || away > RULE.horizonSessions) continue;
    upcoming.push({ s, date: e[0], timing: e[1] });
  }
  if (!upcoming.length) notes.push("No stored earnings date falls in the next 20 sessions.");
  const symbols = upcoming.map((u) => u.s);
  const [closes, si, ctx] = await Promise.all([
    closesFor(sql, symbols, through),
    (async () => { try { return await (await import("./short-interest.server.ts")).newestStoredRows(sql); } catch { return null; } })(),
    sql<{ value: unknown }>`select value from kv where key = 'cheap-context'`.then((r) => asJson<OfferingStore>(r[0]?.value)).catch(() => null),
  ]);
  if (!si) notes.push("No stored short interest: squeeze fuel is not counted for any row.");
  const { sizeOfRow } = await import("./catalyst-size.ts");
  const rows: ExplodeRow[] = [];
  for (const u of upcoming) {
    const size = sizeOfRow(idx.sizes[u.s]);
    const cs = closes.get(u.s) ?? [];
    const dtc = si?.rows[u.s]?.[3];
    const offers = ctx?.symbols?.[u.s]?.filings?.data?.offerings;
    const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - RULE.dilutionDays * DAY_MS).toISOString().slice(0, 10);
    const newest = offers?.filter((o) => o.date >= cutoff).sort((a, b) => b.date.localeCompare(a.date))[0];
    const input: ExplodeInput = {
      symbol: u.s, reportDate: u.date, timing: u.timing, sessionsAway: sessionsBetween(through, u.date),
      close: cs.length ? cs[cs.length - 1].close : (size?.close ?? null),
      typical: size?.typical ?? null, pastReports: size?.m ?? 0,
      daysToCover: typeof dtc === "number" && Number.isFinite(dtc) ? dtc : null,
      closes: cs.map((c) => c.close),
      dilution: offers === undefined ? undefined : newest ? { form: newest.form, date: newest.date } : null,
      implied: size?.implied ?? null,
    };
    rows.push(scoreExplode(input));
  }
  return { day: through, rows: rankExplode(rows), notes };
}

/** Identified catalysts of the last 2 sessions, each with its type's size record and, for earnings, continue vs fade. */
export async function justHappened(sql: Sql, nowMs = Date.now()): Promise<ExplodeView["just"]> {
  const { catalystIndex } = await import("./catalyst-id.server.ts");
  const idx = await catalystIndex(sql, nowMs);
  const through = lastClosedSession(nowMs);
  const from = previousSession(through);
  const chips = Object.values(idx.bySymbol).filter((c) => c.day != null && c.day >= from && c.type !== "solicitation");
  const closes = await closesFor(sql, chips.map((c) => c.symbol), through, 10);
  return chips
    .map((chip) => {
      const cs = closes.get(chip.symbol) ?? [];
      const price = cs.length ? cs[cs.length - 1].close : null;
      // The reaction so far: the close before the event day to the newest close.
      const before = cs.filter((c) => c.day < chip.day!).pop()?.close ?? null;
      const reaction = before && price ? Math.log(price / before) : null;
      const w = justHappenedWords(chip.type, chip.subtype, price, reaction);
      return { chip, price, reaction, record: w.record, after: w.after };
    })
    .sort((a, b) => Math.abs(b.reaction ?? 0) - Math.abs(a.reaction ?? 0) || a.chip.symbol.localeCompare(b.chip.symbol));
}

/** Writes today's rows once per session after the close (16:30 New York or later). Never rewrites a row. */
export async function recordExplodeForward(sql: Sql, nowMs = Date.now()): Promise<string> {
  const { day, minute } = newYorkNow(nowMs);
  const through = lastClosedSession(nowMs, 30);
  if (through !== day || minute < 16 * 60 + 30) return "explode forward: waits for 16:30 New York on a session day";
  const [done] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = ${EXPLODE_KIND} and slot like ${`${day}:%`}`;
  if ((done?.n ?? 0) > 0) return `explode forward: ${day} already written`;
  const { rows } = await explodeList(sql, nowMs);
  const ranked = rows.filter((r) => r.score != null);
  let n = 0;
  for (const r of ranked) {
    const due = `${nextSession(r.reportDate)}T21:30:00Z`;
    const detail = { v: EXPLODE_VERSION, registerId: EXPLODE_ID, day, reportDate: r.reportDate, timing: r.timing, rank: r.rank, listSize: r.listSize, topFifth: r.topFifth, close: r.close, bucket: r.bucket, base: r.base, factors: r.factors.map((f) => ({ key: f.key, value: f.value, lit: f.lit })), own: r.factors.find((f) => f.key === "own")!.value, dilution: r.dilution ?? null, implied: r.implied ?? null };
    const got = await sql<{ id: number }>`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${EXPLODE_KIND}, ${r.symbol}, ${`${day}:${r.reportDate}`}, ${due}::timestamptz, ${r.score}, ${JSON.stringify(detail)}::jsonb) on conflict (kind, subject, slot) do nothing returning id`;
    n += got.length;
  }
  return `explode forward: ${n} rows written for ${day} (${ranked.length} ranked)`;
}

/** Sessions that must close after the "after" session before a missing close voids the row (jobs1). */
export const CLOSE_WAIT_SESSIONS = 2;
/** Whether CLOSE_WAIT_SESSIONS sessions have closed since `after` (so the nightly scan has had its nights). */
export function closeWaitOver(after: string, through: string): boolean {
  let d = after;
  for (let i = 0; i < CLOSE_WAIT_SESSIONS; i++) d = nextSession(d);
  return d <= through;
}

/** Grades each report once, from its last row before the report day; earlier rows are closed as superseded. */
export async function gradeExplodeForward(sql: Sql, nowMs = Date.now()): Promise<string> {
  const through = lastClosedSession(nowMs);
  const open = await sql<{ id: number; subject: string; slot: string; detail: unknown }>`select id, subject, slot, detail from estimates where kind = ${EXPLODE_KIND} and graded_at is null and due_at <= ${new Date(nowMs).toISOString()}::timestamptz order by subject, slot`;
  const byReport = new Map<string, typeof open>();
  for (const r of open) {
    const d = asJson<{ reportDate: string }>(r.detail);
    if (!d?.reportDate) continue;
    const k = `${r.subject}|${d.reportDate}`;
    byReport.set(k, [...(byReport.get(k) ?? []), r]);
  }
  let graded = 0, moved = 0;
  for (const [k, list] of byReport) {
    const [symbol, reportDate] = k.split("|");
    const after = nextSession(reportDate);
    if (after > through) continue;
    const before = previousSession(reportDate);
    const last = list.filter((r) => r.slot.split(":")[0] < reportDate).sort((a, b) => a.slot.localeCompare(b.slot)).pop();
    const cs = await sql<{ day: string; close: number }>`select day::text as day, close * adj_factor as close from closes_daily where symbol = ${symbol} and day in (${before}::date, ${after}::date)`;
    const at = (d: string) => cs.find((c) => c.day === d)?.close ?? null;
    const g = gradeMove(at(before), at(after));
    // jobs1 (2026-12-20): closes_daily gets a session's close from the NIGHTLY scan, but this grader runs from 16:15 New
    // York on the session after the report, so it found no close and voided the report for good (68 of 90 in the week
    // to 12-19 closed ungraded, most as superseded rows, the rest as "no close around it"). A missing close now waits
    // until CLOSE_WAIT_SESSIONS more sessions have closed; only then is the report closed as not gradable. Same rule.
    if (!g && !closeWaitOver(after, through)) continue;
    for (const r of list) {
      if (r === last && g) {
        await sql`update estimates set graded_at = now(), hit = ${g.big}, outcome = ${JSON.stringify({ move: g.move, big: g.big, mid: g.mid, before, after })}::jsonb where id = ${r.id}`;
        graded++;
      } else {
        const why = r === last ? "date moved or no close around it" : "superseded by a later row before the report";
        if (r === last) moved++;
        await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ ungraded: why })}::jsonb where id = ${r.id}`;
      }
    }
  }
  return `grade explode forward: ${graded} reports graded, ${moved} not gradable`;
}

/** The live tally the list shows until the entry is judged. */
export async function explodeTally(sql: Sql): Promise<ExplodeTally> {
  const rows = await sql<{ subject: string; detail: unknown; graded: boolean; outcome: unknown }>`select subject, detail, graded_at is not null as graded, outcome from estimates where kind = ${EXPLODE_KIND}`.catch(() => []);
  const t: ExplodeTally = { rows: rows.length, reports: 0, graded: 0, dateMoved: 0, top: { graded: 0, big: 0, mid: 0 }, rest: { graded: 0, big: 0, mid: 0 }, firstDay: null };
  const reports = new Set<string>();
  for (const r of rows) {
    const d = asJson<{ reportDate: string; topFifth?: boolean; day: string }>(r.detail);
    const o = asJson<{ move?: number; big?: boolean; mid?: boolean; ungraded?: string }>(r.outcome);
    if (d) reports.add(`${r.subject}|${d.reportDate}`);
    if (d && (!t.firstDay || d.day < t.firstDay)) t.firstDay = d.day;
    if (!r.graded || !o) continue;
    if (o.ungraded === "date moved or no close around it") t.dateMoved++;
    if (o.move == null) continue;
    t.graded++;
    const side = d?.topFifth ? t.top : t.rest;
    side.graded++;
    if (o.big) side.big++;
    if (o.mid) side.mid++;
  }
  t.reports = reports.size;
  return t;
}

/** The page's one read. */
export async function explodeView(sql: Sql, nowMs = Date.now()): Promise<ExplodeView> {
  const [list, just, tally] = await Promise.all([explodeList(sql, nowMs), justHappened(sql, nowMs).catch(() => []), explodeTally(sql).catch(() => null)]);
  return { day: list.day, rows: list.rows.map((r) => ({ ...r, closes: [], why: whyWords(r), wrong: wrongWords(r) })), just, tally, notes: list.notes };
}
