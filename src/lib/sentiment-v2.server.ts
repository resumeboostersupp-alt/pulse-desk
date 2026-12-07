// Writer and grader of the tone v2 and attention-acceleration forward records (pure parts in src/lib/sentiment-v2.ts).
// No outside read: the headlines are the sentiment collector's stored reads, the prices the nightly scan's screen_days.
// Collector steps (ledger.server.ts): "sentiment v2" writes session D's record once D's headline window has shut and
// before the entry close; "grade sentiment v2" grades records whose 20th session after entry is stored, and keeps the
// tallies in kv "sentiment-v2-tally".
import type { Sql } from "@/lib/db";
import { latestOcc, readMedia } from "./sentiment.server.ts";
import { windowShutsAt } from "./sentiment.ts";
import { V2_KIND, V2_RULE, gradeV2, v2Dates, v2Entry, v2Tallies, writeBy, type V2Day, type V2Entry, type V2Outcome, type V2Tally } from "./sentiment-v2.ts";

export const V2_TALLY_KEY = "sentiment-v2-tally";
const asJson = <T,>(v: unknown): T => (typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

let gradableMemo: Promise<string[]> | null = null;
const gradable = () => (gradableMemo ??= import("./universe-data.ts").then(({ universe }) => universe.markets.map((m) => m.s.toUpperCase())));

async function write(sql: Sql, rec: V2Day): Promise<void> {
  const due = `${v2Dates(rec.day).exit20}T21:00:00.000Z`;
  await sql`insert into estimates (kind, subject, slot, due_at, quoted, detail) values (${V2_KIND}, ${"day"}, ${rec.day}, ${due}::timestamptz, ${rec.entries.length}::float8, ${JSON.stringify(rec)}::jsonb) on conflict (kind, subject, slot) do nothing`;
}

/** Writes the newest OCC session's record once its window has shut (before the entry close); marks older gaps missed. */
export async function collectSentimentV2(sql: Sql, opts: { now?: Date; symbols?: readonly string[] } = {}): Promise<string> {
  const now = (opts.now ?? new Date()).getTime();
  const occ = await latestOcc(sql);
  if (!occ) return "sentiment v2: no OCC day stored yet";
  const written = new Set((await sql<{ slot: string }>`select slot from estimates where kind = ${V2_KIND}`).map((r) => r.slot));
  const older = (await sql<{ slot: string }>`select slot from estimates where kind = 'options-day' and subject = 'occ' and slot >= ${V2_RULE.firstDay} and slot < ${occ.day}`).map((r) => r.slot);
  let missed = 0;
  for (const d of older) {
    if (written.has(d)) continue;
    await write(sql, { day: d, writtenAt: new Date(now).toISOString(), entries: [], skipped: "no run between its window shutting and the entry close" });
    missed++;
  }
  const notes: string[] = missed ? [`${missed} missed`] : [];
  const day = occ.day;
  if (day < V2_RULE.firstDay) return `sentiment v2: records start with the ${V2_RULE.firstDay} session`;
  if (written.has(day)) return `sentiment v2: ${day} already written${notes.length ? `; ${notes.join("; ")}` : ""}`;
  const shuts = windowShutsAt(day);
  if (now < shuts) return `sentiment v2: ${day} window still open${notes.length ? `; ${notes.join("; ")}` : ""}`;
  const opened = occ.fetchedAt ? Date.parse(occ.fetchedAt) : Date.parse(`${day}T21:00:00Z`);
  if (now >= writeBy(day)) {
    await write(sql, { day, writtenAt: new Date(now).toISOString(), entries: [], skipped: "no run between its window shutting and the entry close" });
    return `sentiment v2: ${day} missed (first run after the entry close)`;
  }
  const media = await readMedia(sql, opts.symbols ?? (await gradable()));
  const entries: V2Entry[] = [];
  for (const [s, rec] of media) {
    const t = Date.parse(rec.readAt);
    if (!(t >= opened && t < shuts)) continue;
    const e = v2Entry(s, rec);
    if (e) entries.push(e);
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  await write(sql, { day, writtenAt: new Date(now).toISOString(), entries, ...(entries.length ? {} : { skipped: "no stock read inside its window" }) });
  return `sentiment v2: wrote ${day} with ${entries.length} stocks (${entries.filter((e) => e[6] === 1).length} accelerating)${notes.length ? `; ${notes.join("; ")}` : ""}`;
}

/** Grades records whose 20th session after entry is stored (or 10 days after it regardless); refreshes the tallies. */
export async function gradeSentimentV2(sql: Sql, now: Date = new Date()): Promise<string> {
  const rows = await sql<{ id: number; detail: unknown }>`select id, detail from estimates where kind = ${V2_KIND} and graded_at is null order by slot`;
  const [latest] = await sql<{ day: string | null }>`select max(day)::text as day from screen_days`;
  let graded = 0;
  for (const row of rows) {
    const rec = asJson<V2Day>(row.detail);
    if (rec.skipped) {
      await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify({ skipped: rec.skipped })}::jsonb where id = ${row.id}`;
      graded++;
      continue;
    }
    const { entry, exit20 } = v2Dates(rec.day);
    const late = now.getTime() > Date.parse(`${exit20}T00:00:00Z`) + 10 * 86400_000;
    if (!(latest?.day && latest.day >= exit20) && !late) continue;
    const symbols = rec.entries.map((e) => e[0]);
    const got = await sql<{ symbol: string; day: string; close: number }>`select symbol, day::text as day, close from screen_days where symbol = any(${symbols}::text[]) and day >= ${entry}::date and day <= ${exit20}::date order by symbol, day`;
    const closes = new Map<string, Array<[string, number]>>();
    for (const g of got) {
      const l = closes.get(g.symbol) ?? [];
      l.push([g.day, Number(g.close)]);
      closes.set(g.symbol, l);
    }
    await sql`update estimates set graded_at = now(), outcome = ${JSON.stringify(gradeV2(rec, closes, now.toISOString()))}::jsonb where id = ${row.id}`;
    graded++;
  }
  const all = await sql<{ detail: unknown; outcome: unknown }>`select detail, outcome from estimates where kind = ${V2_KIND} order by slot`;
  const days = all.map((r) => {
    const out = r.outcome == null ? null : asJson<V2Outcome & { skipped?: string }>(r.outcome);
    return { rec: asJson<V2Day>(r.detail), out: out && !out.skipped ? (out as V2Outcome) : null };
  });
  const kept = await sql<{ value: unknown }>`select value from kv where key = ${V2_TALLY_KEY}`;
  const prev = kept[0] ? asJson<{ tone: V2Tally; accel: V2Tally }>(kept[0].value) : null;
  const fresh = v2Tallies(days, now.toISOString().slice(0, 10));
  // Judged once: a decided tally is kept as it was.
  const keep = (p: V2Tally | undefined, f: V2Tally) => (p && p.status !== "collecting" ? p : f);
  const tallies = { tone: keep(prev?.tone, fresh.tone), accel: keep(prev?.accel, fresh.accel) };
  await sql`insert into kv (key, value, at) values (${V2_TALLY_KEY}, ${JSON.stringify(tallies)}::jsonb, now()) on conflict (key) do update set value = excluded.value, at = excluded.at`;
  return `grade sentiment v2: ${graded} graded; tone ${tallies.tone.counted} counted (${tallies.tone.status.toLowerCase()}), attention ${tallies.accel.counted} counted (${tallies.accel.status.toLowerCase()})`;
}

export async function readV2Tallies(sql: Sql): Promise<{ tone: V2Tally; accel: V2Tally } | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = ${V2_TALLY_KEY}`;
  return row ? asJson<{ tone: V2Tally; accel: V2Tally }>(row.value) : null;
}
