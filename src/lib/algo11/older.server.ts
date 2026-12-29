// algo11: the judges of the older test versions that are judged once on a fixed day (2027-02-15 to 03-15) and had only a
// counter: one reader for all, each entry a line that says which rows, which chance and which bars. The rules are the
// entries' own (research/register.json); a test holds dates and bars to their words. Before the day no settlement is
// selected. An entry that must wait for the props gate says so and stays shut. Store only: no outside host.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import type { Sql } from "../db.ts";
import type { Counts } from "../algo7/looks.server.ts";
import { splits } from "../algo8/looks.ts";
import { compare, M8, platt } from "../models8/score.ts";
import { models8Results } from "../models8-results.ts";
import { stackYesNo } from "../stack.ts";
import { weak3ChallengerParams as W3 } from "../weak3/challengers-params.ts";
import { onceCell, rd, type OnceBar, type OnceCell } from "./cells.ts";
import { groupBy, num, obj, once, versus } from "./eight.server.ts";
import type { OnceEntry } from "./once.server.ts";

type Num = number | null;
export type OldRow = { t: string; day: string; made: number; done: boolean; y: 0 | 1 | null; price: Num; group: string; title: string; label: string; d: Record<string, unknown> };
type Done = OldRow & { y: 0 | 1; ours: number; said: number };

export type OldSpec = {
  id: string; part?: string; date: string; dueBefore: string; rows: number; days: number; bar?: OnceBar;
  kind: string; group?: "Weather" | "Props";
  /** Which row of a contract: its first, kept only if it carries the chance; the first that carries it (algo21, register 2026-12-29-algo21-voices-first-such-row); the last that carries it, before its due time; every one. */
  pick: "first" | "firstSuch" | "last" | "all";
  /** The stored chance; or `said`, a fixed function of the stored rows, one answer a row (null: no unit). */
  field?: string; said?: (rows: readonly OldRow[]) => Num[];
  /** The chance it is held against: detail.ours unless named. */
  against?: string;
  minDiff?: number; madeFrom?: string; only?: readonly [key: string, value: string];
  why?: string; /** other chances on the same row */ beside?: readonly string[]; /** the same contracts' rows of another version */ next?: ReadonlyArray<readonly [name: string, spec: string]>;
  /** The stored quote is no price on these kinds: the price is the last crowd row at or before the write. */
  crowdPrice?: boolean; /** the entry forbids the price beside this cell */ sealPrice?: boolean;
  gate?: true;
};

const inside = (p: Num): p is number => p != null && p > 0 && p < 1;
const stat = (label: string) => ({ rush: "rushing yards", recyds: "receiving yards", rec: "receptions" } as Record<string, string>)[label.trim().split(/\s+/).pop() ?? ""] ?? "other";
const eligible = (r: OldRow) => inside(num(r.d.ours)) && inside(r.price);

/** weak3 Weather: ours^k over the station-day's stored ranges, scaled to add to one; only a station-day whose every range can be used. */
export function sharpened(rows: readonly OldRow[]): Num[] {
  const by = new Map<string, OldRow[]>();
  for (const r of rows) by.set(r.title, [...(by.get(r.title) ?? []), r]);
  const from = Date.parse("2026-12-24T06:00:00Z"), sum = new Map<string, Num>();
  const pow = (r: OldRow) => Math.max(1e-9, num(r.d.ours) ?? 0) ** W3.weather.k;
  for (const [t, xs] of by) sum.set(t, xs.length >= 2 && xs.every((r) => eligible(r) && r.done && r.made >= from) ? xs.reduce((a, r) => a + pow(r), 0) : null);
  return rows.map((r) => { const s = sum.get(r.title); return s == null ? null : pow(r) / s; });
}
const byStat = W3.props.byStat as Record<string, { a: number; c: number }>;
const recalibrated = (rows: readonly OldRow[]): Num[] => rows.map((r) => { const f = byStat[stat(r.label)]; return f && eligible(r) ? platt(num(r.d.ours)!, f) : null; });

type Held = { pooled: { params: { pooledB: number; groups: Record<string, { b: number }> } }; recalibrated: { params: { pooled: { a: number; c: number }; groups: Record<string, { a: number; c: number }> } }; btc15: { params: { a: number; c: number; fitRateAbove: number } } };
const held = () => (models8Results as unknown as { held: Held }).held;
const mixed = (rows: readonly OldRow[]): Num[] => rows.map((r) => (eligible(r) ? stackYesNo(r.price!, num(r.d.ours)!, held().pooled.params.groups[r.group]?.b ?? held().pooled.params.pooledB) : null));
const refitted = (rows: readonly OldRow[]): Num[] => rows.map((r) => (eligible(r) ? platt(num(r.d.ours)!, held().recalibrated.params.groups[r.group] ?? held().recalibrated.params.pooled) : null));
const btc = (rows: readonly OldRow[]): Num[] => rows.map((r) => { const p = num(r.d.pAbove); return p == null ? null : platt(p, held().btc15.params); });

const FEB = { date: "2027-02-15", dueBefore: "2027-02-14T00:00:00Z" } as const, BAR = { rows: 300, days: 10 } as const, INJ = { rows: 150, days: 6 } as const, SB = { date: "2027-02-16", dueBefore: "2027-02-16T00:00:00Z" } as const;
const W3FROM = "2026-12-24T06:00:00Z";
const wx = { kind: "crowd", group: "Weather" } as const, props = { kind: "crowd", group: "Props" } as const;
export const OLD: readonly OldSpec[] = [
  { id: M8.ids.forward, part: "pooled", ...FEB, ...BAR, bar: "parts", kind: "crowd", pick: "first", said: mixed, madeFrom: M8.forwardFrom },
  { id: M8.ids.forward, part: "recalibrated", ...FEB, ...BAR, bar: "parts", kind: "crowd", pick: "first", said: refitted, madeFrom: M8.forwardFrom },
  { id: M8.ids.forward, part: "btc15", ...FEB, ...BAR, bar: "parts", kind: "btc15", pick: "all", said: btc, against: "pAbove", madeFrom: M8.forwardFrom },
  { id: "2026-12-24-weak3-weather-sharpened-forward", ...FEB, ...BAR, ...wx, pick: "first", said: sharpened, madeFrom: W3FROM },
  { id: "2026-12-24-weak3-props-stat-recalibrated-forward", ...FEB, ...BAR, ...props, pick: "first", said: recalibrated, madeFrom: W3FROM },
  { id: "2026-12-24-weak4-weather-observed-today-forward", ...FEB, ...BAR, ...wx, pick: "all", field: "oursObs" },
  { id: "2026-12-24-weak4-props-injury-news-forward", ...FEB, ...INJ, ...props, pick: "last", field: "oursInj", minDiff: 0.005, why: "injWhy" },
  { id: "2026-12-24-models1-weather-nws-blend-forward", ...FEB, ...BAR, ...wx, pick: "first", field: "oursNws", why: "oursNwsWhy" },
  { id: "2026-12-25-models3-props-injury-late-forward", ...FEB, ...INJ, kind: "props-inj-late", pick: "all", field: "oursLate", minDiff: 0.005, why: "injWhy", crowdPrice: true, next: [["oursInj", "2026-12-24-weak4-props-injury-news-forward"]] },
  { id: "2026-12-25-models5-props-injury-team-week-forward", ...FEB, ...INJ, kind: "props-inj-late2", pick: "all", field: "oursLate", minDiff: 0.005, why: "injWhy", crowdPrice: true, next: [["oursInj", "2026-12-24-weak4-props-injury-news-forward"], ["oursLate v1", "2026-12-25-models3-props-injury-late-forward"], ["oursInj2, the daily rows", "models5 daily"]] },
  { id: "2026-12-26-bp2-props-role-forward", ...SB, rows: 2000, days: 10, ...props, pick: "last", field: "oursRole", why: "roleWhy", gate: true },
  { id: "2026-12-26-bp3-props-book-forward", ...SB, rows: 400, days: 8, ...props, pick: "last", field: "oursBook", only: ["bookSrc", "book"], why: "bookWhy", sealPrice: true, gate: true },
  { id: "2026-12-26-bp3-props-count-forward", ...SB, rows: 600, days: 8, ...props, pick: "last", field: "oursCount", why: "countWhy", gate: true },
  { id: "2026-12-26-bp3-props-book-v2-forward", ...SB, rows: 400, days: 8, ...props, pick: "last", field: "oursBook2", only: ["bookSrc", "book"], why: "bookWhy", beside: ["oursBook"], sealPrice: true, gate: true },
  // Not among the fifteen: the same shape, due within the next month, so the same reader takes them.
  { id: "2026-12-25-models3-weather-voices-ensemble-forward", date: "2027-02-28", dueBefore: "2027-02-27T00:00:00Z", ...BAR, ...wx, pick: "firstSuch", field: "oursEns", why: "oursEnsWhy", beside: ["oursNws"] },
  { id: "2026-12-26-bp5-weather-nbm-centre-forward", date: "2027-03-15", dueBefore: "2027-03-14T00:00:00Z", rows: 600, days: 20, ...wx, pick: "first", field: "oursNbm", why: "oursNbmWhy", beside: ["oursEns", "oursNws"] },
];
/** models5's daily rows: reported beside its late ones, no test of their own. */
const DAILY5: OldSpec = { id: "models5 daily", ...FEB, ...INJ, ...props, pick: "last", field: "oursInj2", minDiff: 0.005 };

const number = (k: string) => `jsonb_typeof(detail->'${k}') = 'number'`;
/** An entry's rows. `every`: also the rows where the two chances hardly differ. */
export async function oldRows(sql: Sql, s: OldSpec, settled: boolean, every = false): Promise<OldRow[]> {
  const base = s.against ?? "ours", diff = s.minDiff && !every ? ` and abs((detail->>'${s.field}')::float8 - (detail->>'${base}')::float8) >= ${s.minDiff}` : "";
  const speaks = s.field ? `case when ${number(base)} and ${number(s.field)} then ${diff ? diff.slice(5) : "true"} else false end` : "true";
  const keep = [base, "ours", s.field, s.why, ...(s.beside ?? []), "side", ...(s.only ? [s.only[0]] : [])].filter((k): k is string => k != null);
  const cols = `subject, made_at, due_at, quoted, detail, hit is not null as done${settled ? ", hit" : ""}`;
  const where = `kind = $1${s.group ? ` and detail->>'group' = '${s.group}'` : ""}`;
  const inner = s.pick === "first" ? `select distinct on (subject) ${cols} from estimates where ${where} order by subject, made_at`
    : s.pick === "firstSuch" ? `select distinct on (subject) ${cols} from estimates where ${where} and ${speaks} order by subject, made_at`
    : s.pick === "last" ? `select distinct on (subject) ${cols} from estimates where ${where} and made_at < due_at and ${speaks} order by subject, made_at desc`
    : `select ${cols} from estimates where ${where}`;
  // A station-day needs every range (sharpened drops it whole), so its start date is checked there and not here.
  const rows = await sql.query<Record<string, unknown>>(
    `select subject as t, made_at as made, due_at as due, done${settled ? ", hit" : ""}, detail->>'group' as g, detail->>'title' as title, detail->>'label' as label, (select jsonb_object_agg(k, detail->k) from unnest($2::text[]) k) as d,
       ${s.crowdPrice ? "(select c.quoted from estimates c where c.kind = 'crowd' and c.subject = x.subject and c.made_at <= x.made_at order by c.made_at desc limit 1)" : "quoted"}::float8 as price
     from (${inner}) x where ${s.pick === "last" ? "true" : speaks} and due_at < $3::timestamptz${s.madeFrom && s.said !== sharpened ? ` and made_at >= '${s.madeFrom}'::timestamptz` : ""}${s.only ? ` and detail->>'${s.only[0]}' = '${s.only[1]}'` : ""}
     order by due_at, subject, made_at`, [s.kind, [...new Set(keep)], s.dueBefore]);
  return rows.map((r) => {
    const d = obj(r.d);
    const hit = settled && typeof r.hit === "boolean" ? (s.kind === "btc15" ? (d.side === "above") === r.hit : r.hit) : null;
    return { t: String(r.t), day: new Date(r.due as string).toISOString().slice(0, 10), made: new Date(r.made as string).getTime(), done: r.done === true, y: hit == null ? null : hit ? 1 : 0, price: num(r.price), group: String(r.g ?? ""), title: String(r.title ?? r.t), label: String(r.label ?? ""), d };
  });
}
/** The rows that are units, with what is compared. */
export function oldUnits(s: OldSpec, rows: readonly OldRow[]): Array<OldRow & { ours: number; said: number }> {
  const said = s.said ? s.said(rows) : rows.map((r) => num(r.d[s.field!]));
  return rows.flatMap((r, i) => { const [o, p] = [num(r.d[s.against ?? "ours"]), said[i]]; return o == null || p == null ? [] : [{ ...r, ours: o, said: p }]; });
}
export function oldCounts(s: OldSpec, rows: readonly OldRow[]): Counts & { firstDue: string | null } {
  const mine = oldUnits(s, rows), done = mine.filter((r) => r.done), days = [...new Set(done.map((r) => r.day))].sort();
  return { units: mine.length, graded: done.length, dueDays: days.length, firstDue: days[0] ?? null };
}
const settledOf = (s: OldSpec, rows: readonly OldRow[]) => oldUnits(s, rows).filter((r): r is Done => r.y != null);
export const oldCell = (s: OldSpec, rows: readonly OldRow[]): OnceCell => onceCell(settledOf(s, rows).map((r) => ({ day: r.day, d: (r.ours - r.y) ** 2 - (r.said - r.y) ** 2 })), { rows: s.rows, days: s.days, t: 2 });

const round = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "number" ? rd(x) : x)));
async function oldAlso(sql: Sql, s: OldSpec, rows: readonly OldRow[]) {
  const mine = settledOf(s, rows), priced = mine.filter((r) => inside(r.price));
  const [ours, said, price] = [(r: Done) => r.ours, (r: Done) => r.said, (r: Done) => r.price];
  const rate = held().btc15.params.fitRateAbove;
  const c = compare(mine.map((r) => ({ y: r.y, current: r.ours, challenger: r.said, baseline: s.kind === "btc15" ? rate : 0.5, day: r.day, event: r.title })));
  const every = s.minDiff ? settledOf(s, await oldRows(sql, s, true, true)) : null;
  const next: Record<string, unknown> = {};
  for (const [name, id] of s.next ?? []) {
    const o = id === DAILY5.id ? DAILY5 : OLD.find((x) => x.id === id)!;
    const theirs = new Map(settledOf(o, await oldRows(sql, o, true, true)).map((r) => [r.t, r.said]));
    next[name] = versus(mine, said, (r) => theirs.get(r.t) ?? null);
  }
  const daily = s.next?.some(([, id]) => id === DAILY5.id) ? oldCell(DAILY5, await oldRows(sql, DAILY5, true)) : null;
  return round({
    note: "no verdict; a gap under 0 = this version has the smaller miss",
    againstOurs: versus(mine, said, ours),
    againstPrice: s.sealPrice ? "not printed: its entry keeps it shut until the sportsbook line's own test is decided" : s.kind === "btc15" ? { againstFixedRate: c.vsBaseline } : versus(priced, said, price),
    signFlipShare: c.placebo, byEventT: c.vsCurrentEvent?.t ?? null, bands: { ours: c.bands.current, said: c.bands.challenger },
    byCell: splits(mine, (r) => (s.group === "Props" || s.kind.startsWith("props") ? stat(r.label) : r.t.split("-")[0]), ours, said), byGroup: s.group ? null : splits(mine, (r) => r.group || null, ours, said),
    byReason: s.why ? splits(mine, (r) => (r.d[s.why!] == null ? "none stored" : String(r.d[s.why!])), ours, said).slice(0, 40) : null,
    beside: Object.fromEntries((s.beside ?? []).map((k) => [k, versus(mine, said, (r) => num(r.d[k]))])), next, dailyRows: daily,
    everyRow: every ? versus(every, said, ours) : null,
    whereThePriceIsHigher: s.gate ? splits(mine.filter((r) => r.price != null && r.price - r.ours >= 0.12), () => "price at least 12 points above ours", ours, said) : null,
    otherSources: s.only ? await otherSources(sql, s) : null,
  });
}
/** bp3's secondary cells: the rows its sportsbook had no line for, and all together (never the sportsbook rows against the price). */
async function otherSources(sql: Sql, s: OldSpec) {
  const all = settledOf(s, await oldRows(sql, { ...s, only: undefined, beside: ["bookSrc"] }, true));
  const game = all.filter((r) => r.d.bookSrc === "game");
  return { all: versus(all, (r) => r.said, (r) => r.ours), game: versus(game, (r) => r.said, (r) => r.ours), gameAgainstPrice: versus(game, (r) => r.said, (r) => r.price), bySource: groupBy(all, (r) => String(r.d.bookSrc ?? "none"), (xs) => xs.length) };
}

/** Whether an entry that must wait for the props gate may be read, and if not why. */
export function gateWait(verdict: string): string | null {
  if (verdict === "running") return "the date has come; it waits for the props gate's verdict, as its entry says";
  if (verdict === "did not pass") return "the props gate failed, so its exam weeks stay shut to this entry; bp3's entries are then read on units due from 2027-09-01 to the end of week 8";
  return null;
}
export type OlderDeps = { gateVerdict?: () => Promise<string> };
const theGate = async () => (await import("../props-gate-results.ts")).propsGate.verdict as string;

/** The injury record's two entries (Holm over two arms, by the code that has kept its tally since week 14) and Sleeper's lists. */
function ownRules(sql: Sql, now: number): OnceEntry[] {
  const INJ_KIND = "nfl-injury-benefit", id1 = "2026-12-08-nfl-injury-benefit-forward", id2 = "2026-12-25-models2-injury-report-pre-kickoff-read";
  // hit is set only for a case where the two named players differ, which is what the sixty counts.
  const cases = async (late: boolean): Promise<Counts> => {
    const [r] = await sql<{ units: number; graded: number; weeks: number }>`select count(*)::int as units, count(*) filter (where hit is not null)::int as graded, count(distinct detail->>'week') filter (where hit is not null)::int as weeks
      from estimates where kind = ${INJ_KIND} and (coalesce(detail->'reportRead'->>'kind', '') = 'pre-kickoff') = ${late}`;
    return { units: Number(r?.units ?? 0), graded: Number(r?.graded ?? 0), dueDays: Number(r?.weeks ?? 0), note: "dueDays counts weeks" };
  };
  const main = once(() => cases(false));
  const tallied = async (late: boolean) => {
    const [{ injuryRows }, { tally }] = [await import("../nfl-injury.server.ts"), await import("../nfl-injury.ts")];
    return tally((await injuryRows(sql)).filter((r) => r.late === late), now, late ? { min: 20, due: true } : { due: true });
  };
  const cell = async (late: boolean): Promise<OnceCell> => {
    const [t, c] = [await tallied(late), await cases(late)];
    return { rows: t.a.n, dueDays: c.dueDays, meanD: rd(t.a.mean), t: rd(t.a.t, 3), z: null, halves: [], p: null, enough: t.a.n >= (late ? 20 : 30), barsOk: t.verdict.a === "passed", own: { "a, the player ranked first": t.verdict.a, "b, the estimated share": t.verdict.b } };
  };
  const drops = async (): Promise<Counts> => {
    const [r] = await sql<{ units: number; graded: number; days: number }>`select count(*)::int as units, count(*) filter (where l.settled and l.priced)::int as graded, count(distinct l.slot) filter (where l.settled and l.priced)::int as days from (
      select e.slot, e.hit is not null as settled, exists (select 1 from estimates c where c.kind = 'crowd' and c.subject = e.subject and c.made_at <= e.made_at and c.quoted is not null) as priced from estimates e where e.kind = 'props-sleeper' and e.quoted is not null and e.detail->>'list' = 'drop') l`;
    return { units: Number(r?.units ?? 0), graded: Number(r?.graded ?? 0), dueDays: Number(r?.days ?? 0) };
  };
  const sleeper = once(async () => (await import("../src4/sleeper-props.server.ts")).readSleeperProps(sql, now));
  return [
    { id: id1, date: "2027-02-16", bar: "own", counts: main, early: (c) => c.graded >= 60, cell: () => cell(false), also: () => tallied(false) },
    // "Judged at inj-v1's own time": the day the first entry opens.
    { id: id2, date: "2027-02-16", bar: "own", counts: async () => ({ ...(await cases(true)), note: `opens with ${id1}` }), early: async () => (await main()).graded >= 60, cell: () => cell(true), also: () => tallied(true) },
    {
      id: "2026-12-25-src4-sleeper-props-pre-kickoff-forward", date: "2027-02-17", bar: "own", counts: drops, early: (c) => c.graded >= 40 && c.dueDays >= 4, also: sleeper,
      cell: async () => { const r = await sleeper(), d = r.cells.drop as import("../src4/sleeper-props.ts").CellRead; return { rows: d.n, dueDays: d.days, meanD: rd(d.meanPriceResid), t: null, z: null, halves: [], p: null, enough: d.n >= 20 && d.days >= 3, barsOk: r.verdict === "passes", own: { "players on the drop list": r.verdict } }; },
    },
  ];
}

/** Every older entry this round gave a judge, in date order of their entries. */
export function olderJudges(sql: Sql, now: number, deps: OlderDeps = {}): OnceEntry[] {
  // One read a set of rows: models8's two crowd cells share theirs.
  const reads = new Map<string, () => Promise<OldRow[]>>();
  const read = (s: OldSpec, settled: boolean) => {
    const k = `${s.said === mixed || s.said === refitted ? "models8 crowd" : `${s.id}${s.part ?? ""}`} ${settled}`;
    if (!reads.has(k)) reads.set(k, once(() => oldRows(sql, s, settled)));
    return reads.get(k)!();
  };
  const own = ownRules(sql, now);
  return [
    ...OLD.map((s): OnceEntry => ({
      id: s.id, part: s.part, date: s.date, bar: s.bar ?? "register", counts: async () => oldCounts(s, await read(s, false)), cell: async () => oldCell(s, await read(s, true)), also: async () => oldAlso(sql, s, await read(s, true)),
      ...(s.gate ? { waits: async () => gateWait(await (deps.gateVerdict ?? theGate)()) } : {}),
    })),
    ...own,
  ];
}
