// e2e10 (2026-12-26, data end to end round 10 of 40): the Props page and its ledger rows traced end to end
// (register 2026-12-26-e2e10-props-hours-to-kickoff).
//   node --experimental-strip-types --test src/lib/e2e10/e2e10.test.ts   (or scripts/e2e10-suite.test.mjs)
import "../../../scripts/no-real-fetch.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { hoursTo, kickoffFields, kickoffOf, nyDay, oursAgain, parseLabel, playerLogs, PROPS_CLOSE_AFTER_KICKOFF_H, traceBoard, traceProps, type SchedGame, type TraceRow } from "./props-trace.ts";
import { propChance, PROP_INFO, recalibrate } from "../props.ts";
import type { GameRec, Line } from "../nfl-model.ts";

const H = 3600_000;
const DAY = 24 * H;
// Relative to the clock (the suite also runs 120 days ahead): a Sunday-like day ten days from now, 18:00Z.
const BASE = Math.floor(Date.now() / DAY) * DAY + 10 * DAY + 18 * H;
const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** A Kalshi market ticker for a game, dated by the game's New York day as the exchange dates it. */
const tickerOf = (series: string, kickoff: number, teams: string, rest: string) => {
  const [y, m, d] = nyDay(kickoff).split("-");
  return `${series}-${y.slice(2)}${MON[Number(m) - 1]}${d}${teams}-${rest}`;
};
const iso = (t: number) => new Date(t).toISOString();
const CAL = { a: -0.1927433293795854, b: 0.8355913883789143 };

test("kickoffOf: the exchange's JAC and WAS against the scoreboard's JAX and WSH, on the game's New York day", () => {
  const early = BASE + 1 * H; // 19:00Z
  const night = BASE + 8 * H + 20 * 60_000; // 02:20Z the next UTC day, still the same New York day
  const games: SchedGame[] = [
    { away: "JAX", home: "WSH", kickoff: early },
    { away: "LAR", home: "SEA", kickoff: night },
    { away: "JAX", home: "WSH", kickoff: early + 14 * DAY },
  ];
  assert.equal(kickoffOf(tickerOf("KXNFLREC", early, "JACWAS", "JACBTJ1-4"), games), early);
  assert.equal(kickoffOf(tickerOf("KXNFLRSHYDS", night, "LARSEA", "SEAKW9-60"), games), night);
  assert.equal(nyDay(night), nyDay(early), "the night game keeps the slate's New York day although its UTC day is the next");
  // A ticker dated a week away matches no game; a malformed one none.
  assert.equal(kickoffOf(tickerOf("KXNFLREC", early + 7 * DAY, "JACWAS", "X-4"), games), null);
  assert.equal(kickoffOf("KXNFLREC-NOPE", games), null);
});

test("kickoffFields: the board's kickoff and the hours to it, rounded as hoursLeft is; null without a kickoff", () => {
  assert.deepEqual(kickoffFields(iso(BASE), BASE - 30 * H - 20 * 60_000), { kickoffAt: iso(BASE), hoursToKickoff: 30 });
  assert.deepEqual(kickoffFields(null, BASE), { kickoffAt: null, hoursToKickoff: null });
  assert.deepEqual(kickoffFields("not a time", BASE), { kickoffAt: null, hoursToKickoff: null });
  assert.equal(hoursTo(BASE, BASE + 2 * H), -2);
});

/** A season record: one receiver's games, weeks 1 to n, and a namesake on another team. */
function season(yards: number[]): { builtAt: string; games: GameRec[] } {
  const line = (pid: string, name: string, team: string, recy: number): Line => ({ pid, name, team, ra: 0, ry: 0, rtd: 0, tgt: 6, rec: 4, recy, rectd: 0 } as Line);
  const games = yards.map((y, i) => ({ id: `g${i}`, week: i + 1, home: "SEA", away: "LAR", homePts: 0, awayPts: 0, lines: [line("00-1", "Cooper Kupp", "SEA", y), line("00-2", "Cooper Kupp", "KC", 99)] }) as unknown as GameRec);
  return { builtAt: iso(BASE - 3 * DAY), games };
}

test("oursAgain: the stored chance is propChance on the player's own games, then the stored correction (the namesake on another team is not read)", () => {
  const s = season([40, 70, 55, 90, 30]);
  const t = tickerOf("KXNFLRECYDS", BASE, "LARSEA", "SEACKUPP10-50");
  const want = recalibrate(propChance([40, 70, 55, 90, 30], 50, PROP_INFO.recyds.cv)!, CAL);
  assert.equal(oursAgain(playerLogs(s.games), t, "Cooper Kupp", 50, "recyds", CAL), want);
  assert.deepEqual(parseLabel("Cooper Kupp 50+ recyds"), { player: "Cooper Kupp", threshold: 50, stat: "recyds" });
  assert.equal(parseLabel("Cooper Kupp over 50"), null);
});

test("traceProps: the close 48 h after kickoff, hoursLeft 48 more than the hours to kickoff, bands, clusters and the chance again", () => {
  const s = season([40, 70, 55, 90, 30]);
  const early = BASE + 1 * H;
  const night = BASE + 8 * H + 20 * 60_000;
  const schedule: SchedGame[] = [{ away: "LAR", home: "SEA", kickoff: early }, { away: "JAX", home: "WSH", kickoff: night }];
  const ours = recalibrate(propChance([40, 70, 55, 90, 30], 50, PROP_INFO.recyds.cv)!, CAL);
  const row = (subject: string, kickoff: number, madeAt: number, o: number | null, seasonAt: string | null, label: string): TraceRow => {
    const close = kickoff + PROPS_CLOSE_AFTER_KICKOFF_H * H;
    return { subject, slot: iso(madeAt).slice(0, 10), madeAt: iso(madeAt), dueAt: iso(close + 2 * H), quoted: 0.5, ours: o, label, hoursLeft: Math.round((close - madeAt) / H), seasonAt, priceAt: iso(madeAt) };
  };
  const a = tickerOf("KXNFLRECYDS", early, "LARSEA", "SEACKUPP10-50");
  const b = tickerOf("KXNFLREC", night, "JACWAS", "WASTMCL1-5");
  const rows: TraceRow[] = [
    row(a, early, early - 100 * H, ours, s.builtAt, "Cooper Kupp 50+ recyds"), // first row: 100 h before kickoff, 148 to the close
    row(a, early, early - 30 * H, ours, s.builtAt, "Cooper Kupp 50+ recyds"),
    row(b, night, night - 10 * H, 0.4, iso(BASE - 9 * DAY), "Terry McLaurin 5+ rec"), // read another season copy: not checked
  ];
  const t = traceProps(rows, schedule, s, CAL);
  assert.equal(t.kickoff.matched, 3);
  assert.deepEqual(t.kickoff.closeMinusKickoffH, { "48": 3 });
  assert.deepEqual(t.kickoff.hoursLeftMinusToKickoff, { "48": 3 }, "hoursLeft is hours to kickoff plus 48");
  assert.equal(t.kickoff.writtenAfterKickoff, 0);
  // The first row of the receiving line sits at 148 h to the close but 100 h to kickoff; the reception line at 58 / 10.
  assert.deepEqual(Object.fromEntries(t.horizon.map((x) => [x.band, [x.byClose, x.byKickoff]])), { "under 24 h": [0, 1], "24-48 h": [0, 0], "48-72 h": [1, 0], "72-120 h": [0, 1], "120 h and more": [1, 0] });
  // One New York game day, two due UTC days: the night game is due a day later.
  assert.equal(t.clusters.gameDays, 1);
  assert.equal(t.clusters.dueDays, 2);
  assert.equal(t.clusters.slatesOnTwoDueDays, 1);
  assert.deepEqual([t.ours.checked, t.ours.same, t.ours.differ, t.ours.skippedOtherSeason], [2, 2, 0, 1]);
  // A stored chance off by a hair is caught.
  const bad = traceProps([{ ...rows[0], ours: ours + 1e-6 }], schedule, s, CAL);
  assert.equal(bad.ours.differ, 1);
  // Written after kickoff is counted, never hidden.
  const late = traceProps([row(a, early, early + H, ours, s.builtAt, "Cooper Kupp 50+ recyds")], schedule, s, CAL);
  assert.equal(late.kickoff.writtenAfterKickoff, 1);
  assert.match(t.lines[1], /kickoff \+ 48 h on 3 of 3; written after kickoff: 0/);
  for (const l of t.lines) assert.doesNotMatch(l, /NaN|undefined|Infinity/);
});

test("traceProps: a price outside (0, 1), a chance outside [0, 1] and a duplicate row are counted", () => {
  const r: TraceRow = { subject: "KXNFLREC-26JAN01AAABBB-X-1", slot: "2027-01-01", madeAt: iso(BASE), dueAt: iso(BASE + 50 * H), quoted: 1, ours: 1.2, label: null, hoursLeft: 50, seasonAt: null, priceAt: null };
  const t = traceProps([r, r], [], null, CAL);
  assert.deepEqual(t.values, { quotedOutside: 2, oursOutside: 2, dupSubjectSlot: 1 });
  assert.equal(t.kickoff.unmatched, 2);
  assert.equal(t.ours.noLabel, 2);
});

test("traceBoard: the kept board's chance worked again and the page's shown text (cents, percent, gap in points)", () => {
  const s = season([40, 70, 55, 90, 30]);
  const t = tickerOf("KXNFLRECYDS", BASE, "LARSEA", "SEACKUPP10-50");
  const ours = recalibrate(propChance([40, 70, 55, 90, 30], 50, PROP_INFO.recyds.cv)!, CAL);
  const out = traceBoard([{ ticker: t, player: "Cooper Kupp", stat: "recyds", threshold: 50, crowd: 0.475, ours }], s, CAL);
  assert.deepEqual([out.checked, out.same, out.differ], [1, 1, 0]);
  assert.equal(out.shown[0].kalshi, `${Math.round(0.475 * 100)}¢`);
  assert.equal(out.shown[0].projection, `${Math.round(ours * 100)}%`);
  const d = Math.round(ours * 100) - Math.round(47.5);
  assert.equal(out.shown[0].gap, d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "0");
  assert.deepEqual(traceBoard([{ ticker: t, player: "Cooper Kupp", stat: "recyds", threshold: 50, crowd: 0.5, ours }], null, CAL).checked, 0);
});

test("the route (family=e2e10&step=props-trace) on a fake store: reads only the listed columns, never an outcome or a challenger field, and works the chance again from the season copy it loads", async () => {
  const { runE2e10 } = await import("./checks.server.ts");
  const { nflSeason } = await import("../nfl-season.ts");
  const { propsResults } = await import("../props-results.ts");
  // A real player line from the built-in season file, written as a row that read that same copy.
  const g = nflSeason.games.find((x) => x.kickoff && x.lines.some((l) => l.recy > 0))!;
  const l = g.lines.find((x) => x.recy > 0)!;
  const kickoff = Date.parse(g.kickoff!);
  const ticker = tickerOf("KXNFLRECYDS", kickoff, `${g.away}${g.home}`, `X-40`);
  const ours = oursAgain(playerLogs(nflSeason.games), ticker, l.name, 40, "recyds", propsResults.calibration);
  const made = kickoff - 70 * H;
  const texts: string[] = [];
  const sql = Object.assign(
    async (strings: TemplateStringsArray) => {
      const q = strings.join("?");
      texts.push(q);
      if (/from saved_snapshots/.test(q)) return [];
      if (/from estimates/.test(q)) return [{ subject: ticker, slot: iso(made).slice(0, 10), made_at: iso(made), due_at: iso(kickoff + 50 * H), quoted: 0.5, ours: ours == null ? null : String(ours), label: `${l.name} 40+ recyds`, hours_left: String(Math.round((kickoff + 48 * H - made) / H)), season_at: nflSeason.builtAt, price_at: iso(made), kickoff_at: null, to_kickoff: null }];
      if (/key = 'nfl-desk-core'/.test(q)) return [{ value: { data: { matchups: [] } } }];
      if (/key = 'page:props'/.test(q)) return [];
      return [];
    },
    { query: async () => [] },
  );
  const out = (await runE2e10(sql as never, new URLSearchParams("step=props-trace&days=7"))) as { kickoff: { matched: number; closeMinusKickoffH: Record<string, number> }; ours: { checked: number; same: number }; lines: string[] };
  const est = texts.find((q) => /from estimates/.test(q))!;
  assert.doesNotMatch(est, /\bhit\b|outcome|oursInj|oursRole|oursBook|oursLate/, "no outcome and no challenger field is read");
  assert.match(est, /kind = 'crowd' and detail->>'group' = 'Props'/);
  assert.equal(out.kickoff.matched, 1);
  assert.deepEqual(out.kickoff.closeMinusKickoffH, { "48": 1 });
  assert.deepEqual([out.ours.checked, out.ours.same], [1, 1]);
  for (const line of out.lines) assert.doesNotMatch(line, /NaN|undefined|Infinity/);
  assert.deepEqual(await runE2e10(sql as never, new URLSearchParams("step=nope")), { ok: false, error: "step is props-trace" });
});
