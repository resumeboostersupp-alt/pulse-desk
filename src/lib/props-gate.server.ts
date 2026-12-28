// The fixed yardstick's freezer for register entry 2026-12-02-props-model-gate (plan item 8). Runs on the deployed
// server only, inside the existing collector pass, and reads Kalshi only through the site's own queued reader.
//
// It replaces what scripts/backtest-props.mjs got wrong (that script is left as it was):
//   - no .slice(0, 450) and no 14-page cap: every settled event of the three prop series is walked, a few a run;
//   - "unmatched" players (most of them did not play) are kept and carry the exchange's settlement;
//   - every unit records its game, so the error bar can be clustered by game;
//   - a unit whose nearest-to-even quote is wider than 0.10 is still written, marked wide, so drops can be counted
//     by week and stat;
//   - the T-6h quotes are frozen as rows (kind "props-gate") and exported to data/props-crowd-2026.json by the script.
// LEARN weeks (2026 weeks 9-12) are frozen at once. EXAM weeks (2026 week 13 to the Super Bowl, and the 2027
// extension) are not read at all until a frozen model and b have been recorded under kv key "props-gate-frozen",
// as the entry requires ("read only after b is frozen").
import type { Sql } from "@/lib/db";
import { REGISTER_ID, chooseNearEven, nextProbe, phaseOf, quoteAt, type Quote } from "@/lib/props-gate";
import { gameKeyOf, nameKey, parseRung } from "@/lib/props-book-line";
import { easternDay, nflWeekOf, type Stat } from "@/lib/props-score";
import { ARCHIVE_SLOT, EMPTY_SLOT, GATE_ARCHIVE_SWITCH, emptyEventStep, historicalCandlesPath, historicalEventMarketsPath, quoteAtAny } from "@/lib/src4/gate-archive";
import { dollarsOf } from "@/lib/src5/gate-settle";
import { eventCandlesPath, eventRange, parseEventCandles, rungQuote, type EventCandles } from "@/lib/src5/event-candles";

const SERIES: Record<Stat, string> = { rush: "KXNFLRSHYDS", recyds: "KXNFLRECYDS", rec: "KXNFLREC" };
/** Candle reads a run may spend; the rest waits for the next run. */
export const MAX_CANDLES = 100;

async function kalshiGet(path: string): Promise<unknown> {
  const { kalshi } = await import("@/lib/odds.functions");
  return kalshi(path, "other", "props gate");
}

type KEvent = { event_ticker?: string };
type KMarket = { ticker?: string; title?: string; yes_sub_title?: string; result?: string; close_time?: string; settlement_value_dollars?: unknown; settlement_ts?: unknown; expiration_value?: unknown };

async function frozenAt(sql: Sql): Promise<string | null> {
  const [row] = await sql<{ value: unknown }>`select value from kv where key = 'props-gate-frozen'`;
  if (!row) return null;
  const v = (typeof row.value === "string" ? JSON.parse(row.value) : row.value) as { frozenAt?: string; b?: number };
  return typeof v?.frozenAt === "string" && typeof v?.b === "number" ? v.frozenAt : null;
}

/** src4: the archive switch (kv src4-gate-archive { on: true }); off, or unreadable, means off. */
export async function gateArchiveOn(sql: Sql): Promise<boolean> {
  try {
    const [row] = await sql<{ value: unknown }>`select value from kv where key = ${GATE_ARCHIVE_SWITCH}`;
    const v = (typeof row?.value === "string" ? JSON.parse(row.value) : row?.value) as { on?: unknown } | null;
    return v?.on === true;
  } catch {
    return false;
  }
}

/** One collector step. Never throws; returns a short note. */
export async function collectPropsGate(sql: Sql, maxCandles = MAX_CANDLES, deadline = Date.now() + 45_000): Promise<string> {
  let candles = 0;
  let units = 0;
  try {
    const examOpen = (await frozenAt(sql)) != null;
    // src4 (register 2026-12-25-src4-props-gate-archive-amendment): an event the live list answered with no markets is
    // archived, not empty. It is no longer written "done"; with the switch on it is asked of Kalshi's archive (once,
    // slot "archive"), and an event written "done" with 0 players before this change is asked there once too.
    const eventRows = await sql<{ subject: string; slot: string; players: number | null }>`select subject, slot, (detail->>'players')::int as players from estimates where kind = 'props-gate-event'`;
    const doneEvents = new Map(eventRows.filter((r) => r.slot === "done").map((r) => [r.subject, r.players ?? 0]));
    const emptyEvents = new Set(eventRows.filter((r) => r.slot === EMPTY_SLOT).map((r) => r.subject));
    const archivedEvents = new Set(eventRows.filter((r) => r.slot === ARCHIVE_SLOT).map((r) => r.subject));
    const archiveOn = await gateArchiveOn(sql);
    // src5 (register 2026-12-25-src5-event-candles-same-quote): one event-candles read per live event instead of one per
    // rung, only with kv src5-event-candles on (off until the registered check passes). Same quote rule and window.
    const eventCandlesOn = await (await import("@/lib/src5/src5.server")).eventCandlesOn(sql);
    let eventReads = 0;
    let archiveAsked = 0;
    let archiveUnits = 0;
    for (const stat of ["rush", "recyds", "rec"] as Stat[]) {
      const events: string[] = [];
      let cursor = "";
      for (let page = 0; page < 10; page++) {
        const data = (await kalshiGet(`/events?series_ticker=${SERIES[stat]}&status=settled&limit=200${cursor ? `&cursor=${cursor}` : ""}`)) as { events?: KEvent[]; cursor?: string };
        events.push(...(data.events ?? []).map((e) => e.event_ticker ?? "").filter(Boolean));
        cursor = data.cursor ?? "";
        if (!cursor) break;
      }
      for (const eventTicker of events.sort()) {
        const retry = (doneEvents.has(eventTicker) && doneEvents.get(eventTicker) === 0) || emptyEvents.has(eventTicker);
        if ((doneEvents.has(eventTicker) && !retry) || candles >= maxCandles || Date.now() > deadline) continue;
        if (retry && emptyEventStep({ archiveOn, archiveAsked, alreadyArchived: archivedEvents.has(eventTicker) }) !== "ask archive") continue;
        const m = eventTicker.match(/-(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})[A-Z]+$/);
        if (!m) continue;
        const month = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"].indexOf(m[2]) + 1;
        const day = `20${m[1]}-${String(month).padStart(2, "0")}-${m[3]}`;
        const { season, week } = nflWeekOf(day);
        const phase = phaseOf(season, week);
        if (phase === "outside" || (phase !== "learn" && !examOpen)) continue;
        const markets: KMarket[] = [];
        let mc = "";
        let fromArchive = false;
        if (!retry) {
          for (let page = 0; page < 10; page++) {
            const data = (await kalshiGet(`/markets?event_ticker=${eventTicker}&limit=200${mc ? `&cursor=${mc}` : ""}`)) as { markets?: KMarket[]; cursor?: string };
            markets.push(...(data.markets ?? []));
            mc = data.cursor ?? "";
            if (!mc) break;
          }
        }
        if (!markets.length) {
          // A settled event with no live markets has been archived (Kalshi's docs: settled markets older than the
          // cutoff "will not appear" on the live routes). Never "done" with nobody in it: asked of the archive when
          // the switch is on and this run's archive allowance is not spent, else left for a later run.
          if (emptyEventStep({ archiveOn, archiveAsked, alreadyArchived: archivedEvents.has(eventTicker) }) !== "ask archive") {
            if (!retry) await sql.query("insert into estimates (kind, subject, slot, due_at, detail) values ('props-gate-event', $1, $2, now(), $3::jsonb) on conflict (kind, subject, slot) do nothing", [eventTicker, EMPTY_SLOT, JSON.stringify({ registerId: REGISTER_ID, stat, phase, players: 0, why: "no live markets (archived)" })]);
            continue;
          }
          archiveAsked += 1;
          fromArchive = true;
          // Marked at once, so a run that stops part way (the candle cap) goes straight to the archive next time.
          if (!retry) await sql.query("insert into estimates (kind, subject, slot, due_at, detail) values ('props-gate-event', $1, $2, now(), $3::jsonb) on conflict (kind, subject, slot) do nothing", [eventTicker, EMPTY_SLOT, JSON.stringify({ registerId: REGISTER_ID, stat, phase, players: 0, why: "no live markets (archived)" })]);
          mc = "";
          for (let page = 0; page < 10; page++) {
            const data = (await kalshiGet(historicalEventMarketsPath(eventTicker, mc))) as { markets?: KMarket[]; cursor?: string };
            markets.push(...(data.markets ?? []));
            mc = data.cursor ?? "";
            if (!mc) break;
          }
        }
        const ladders = new Map<string, Array<{ ticker: string; threshold: number; name: string; result: string; close: string; settlementValue: number | null; settlementTs: string | null; expirationValue: string | null }>>();
        for (const mk of markets) {
          const r = parseRung(mk.yes_sub_title ?? mk.title);
          if (!r || !mk.ticker || !mk.close_time) continue;
          const key = nameKey(r.name);
          // src5 (register 2026-12-25-src5-props-gate-settlement-value): Kalshi's settlement fields, from this same list.
          const settle = { settlementValue: dollarsOf(mk.settlement_value_dollars), settlementTs: typeof mk.settlement_ts === "string" && mk.settlement_ts ? mk.settlement_ts : null, expirationValue: typeof mk.expiration_value === "string" ? mk.expiration_value : null };
          ladders.set(key, [...(ladders.get(key) ?? []), { ticker: mk.ticker, threshold: r.threshold, name: r.name, result: String(mk.result ?? ""), close: mk.close_time, ...settle }]);
        }
        // src5: the event's candles, read at most once, only when a rung needs reading (undefined: not asked yet; null: fall back).
        let eventCandles: EventCandles | null | undefined = eventCandlesOn && !fromArchive ? undefined : null;
        const game = gameKeyOf(eventTicker);
        const have = new Set((await sql<{ subject: string }>`select subject from estimates where kind = 'props-gate' and subject like ${`${game}|${stat}|%`}`).map((r) => r.subject));
        let finished = true;
        for (const [key, raw] of ladders) {
          const subject = `${game}|${stat}|${key}`;
          if (have.has(subject)) continue;
          const ladder = [...raw].sort((a, b) => a.threshold - b.threshold);
          const probed: Array<Quote | undefined> = ladder.map(() => undefined);
          let fromEvent = 0;
          let next = nextProbe(ladder.length, probed);
          while (next != null && candles < maxCandles && Date.now() <= deadline) {
            const rung = ladder[next];
            const when = Math.floor(Date.parse(rung.close) / 1000) - 6 * 3600;
            if (eventCandles === undefined) {
              const range = eventRange([...ladders.values()].flat().map((x) => x.close));
              eventCandles = null;
              if (range) {
                candles += 1;
                eventReads += 1;
                try {
                  eventCandles = parseEventCandles(await kalshiGet(eventCandlesPath(SERIES[stat], eventTicker, range.start, range.end)));
                } catch (error) {
                  // A wait signal (refusal cool-off, full queue, 429) stops the run as before; any other answer falls back per rung.
                  const { kalshiWaitReason } = await import("@/lib/kalshi-grade-pace");
                  if (kalshiWaitReason(error)) throw error;
                }
              }
            }
            const fromEv = eventCandles ? rungQuote(eventCandles, rung.ticker, rung.close) : "fall back";
            if (fromEv !== "fall back") {
              probed[next] = fromEv;
              fromEvent += 1;
              next = nextProbe(ladder.length, probed);
              continue;
            }
            candles += 1;
            if (fromArchive) {
              const data = (await kalshiGet(historicalCandlesPath(rung.ticker, when - 6 * 3600, when))) as { candlesticks?: Parameters<typeof quoteAtAny>[0] };
              probed[next] = quoteAtAny(data.candlesticks ?? [], when);
            } else {
              const data = (await kalshiGet(`/series/${SERIES[stat]}/markets/${rung.ticker}/candlesticks?start_ts=${when - 6 * 3600}&end_ts=${when}&period_interval=60`)) as { candlesticks?: Parameters<typeof quoteAt>[0] };
              probed[next] = quoteAt(data.candlesticks ?? [], when);
            }
            next = nextProbe(ladder.length, probed);
          }
          if (next != null) {
            finished = false;
            break;
          }
          const pick = chooseNearEven(ladder.map((r) => r.threshold), probed);
          // With no usable quote the unit is still written, marked wide, at the rung nearest even by its middle price.
          let fallback = -1;
          let fallbackDist = Infinity;
          probed.forEach((pq, i) => {
            if (!pq || !Number.isFinite(pq.bid) || !Number.isFinite(pq.ask)) return;
            const dist = Math.abs((pq.bid + pq.ask) / 2 - 0.5);
            if (dist < fallbackDist) {
              fallback = i;
              fallbackDist = dist;
            }
          });
          const idx = pick?.index ?? (fallback >= 0 ? fallback : 0);
          const rung = ladder[idx];
          const q = probed[idx] ?? null;
          const result = rung.result === "yes" || rung.result === "no" ? rung.result : rung.result || "unsettled";
          // src5: a unit that settled neither yes nor no keeps Kalshi's own settlement fields beside the result word (scores nothing).
          const settled = result === "yes" || result === "no" ? {} : { settlementValue: rung.settlementValue, settlementTs: rung.settlementTs, expirationValue: rung.expirationValue, settlementUnits: "dollars per YES contract (0 to 1)", settlementSource: fromArchive ? "kalshi archive market list" : "kalshi market list" };
          const detail = {
            registerId: REGISTER_ID, game, eventTicker, stat, player: rung.name, playerKey: key, season, week, phase,
            kickoffDay: day, ticker: rung.ticker, threshold: rung.threshold, close: rung.close, at: "T-6h (contract close minus six hours, hourly candle closed at or before it)",
            bid: q?.bid ?? null, ask: q?.ask ?? null, crowd: pick ? pick.mid : null, wide: !pick,
            // A check, not a filter: T-6h must fall on or before the game's own Eastern date. If the exchange's close
            // time sits days after the game, the quote would be priced after the outcome; the script counts these.
            t6: new Date((Math.floor(Date.parse(rung.close) / 1000) - 6 * 3600) * 1000).toISOString(),
            t6AfterGameDay: easternDay((Math.floor(Date.parse(rung.close) / 1000) - 6 * 3600) * 1000) > day,
            ladder: ladder.map((r, i) => ({ threshold: r.threshold, ticker: r.ticker, quote: probed[i] === undefined ? "not read" : probed[i] })),
            frozenOn: easternDay(Date.now()),
            ...(fromArchive ? { source: "kalshi archive (/historical)" } : {}),
            ...(fromEvent ? { eventCandleRungs: fromEvent } : {}),
          };
          await sql.query(
            "insert into estimates (kind, subject, slot, due_at, quoted, detail, graded_at, hit, outcome) values ($1, $2, 'T-6h', $3::timestamptz, $4::float8, $5::jsonb, now(), $6, $7::jsonb) on conflict (kind, subject, slot) do nothing",
            ["props-gate", subject, rung.close, pick ? pick.mid : null, JSON.stringify(detail), result === "yes" ? true : result === "no" ? false : null, JSON.stringify({ result, ...settled })],
          );
          units += 1;
          if (fromArchive) archiveUnits += 1;
        }
        if (finished && fromArchive) await sql.query("insert into estimates (kind, subject, slot, due_at, detail) values ('props-gate-event', $1, $2, now(), $3::jsonb) on conflict (kind, subject, slot) do nothing", [eventTicker, ARCHIVE_SLOT, JSON.stringify({ registerId: REGISTER_ID, stat, phase, players: ladders.size, source: "kalshi archive (/historical)" })]);
        if (finished) await sql.query("insert into estimates (kind, subject, slot, due_at, detail) values ('props-gate-event', $1, 'done', now(), $2::jsonb) on conflict (kind, subject, slot) do nothing", [eventTicker, JSON.stringify({ registerId: REGISTER_ID, stat, phase, players: ladders.size })]);
      }
    }
    const archived = archiveAsked ? `, ${archiveAsked} archived event${archiveAsked === 1 ? "" : "s"} asked of the archive (${archiveUnits} units)` : "";
    const evNote = eventReads ? `, ${eventReads} event candle read${eventReads === 1 ? "" : "s"}` : "";
    return `props-gate ${units} units frozen, ${candles} candles read${evNote}${archived}${examOpen ? "" : " (exam weeks closed until the model and b are frozen)"}`;
  } catch (error) {
    // weak4 W5: Kalshi's own wait signals (the pacer's cool-off after a refusal, a full queue, a 429) are a wait, not a
    // failure: the step picks up where it stopped on the next run (kalshi-grade-pace.ts, the props graders' rule). A
    // cool-off turned the 2026-12-23 20:08Z Watch run red as "a new reason: props-gate".
    const { kalshiWaitReason, partialNote } = await import("@/lib/kalshi-grade-pace");
    const wait = kalshiWaitReason(error);
    // models11: a turn that met the wait before reading anything is given back (due again in 30 minutes, not six hours).
    if (wait) {
      const { gateWaitNote, giveTurnBack } = await import("@/lib/models11/gate-turn");
      return gateWaitNote(partialNote("props-gate", 0, wait), units, candles, candles === 0 && (await giveTurnBack(sql)));
    }
    return `props-gate failed: ${error instanceof Error ? error.message : "unknown"}`;
  }
}

/** What scripts/backtest-props-gate.mjs reads (--from <file>): every frozen unit. */
export async function exportPropsGate(sql: Sql): Promise<{ registerId: string; exportedAt: string; units: unknown[] }> {
  const units = await sql`select subject, quoted, detail, hit, outcome from estimates where kind = 'props-gate' order by subject`;
  return { registerId: REGISTER_ID, exportedAt: new Date().toISOString(), units };
}

// ---------------------------------------------------------------- what the page reads (read-only)

const figure = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const word = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const group = (v: unknown): Record<string, unknown> => {
  try {
    const o = typeof v === "string" ? JSON.parse(v) : v;
    return o && typeof o === "object" ? (o as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** One frozen quote: a player's near-even number and the exchange's price six hours before the contract closed. */
export type PropsGateUnit = { subject: string; player: string | null; stat: string | null; game: string | null; season: number | null; week: number | null; phase: string | null; kickoffDay: string | null; ticker: string | null; threshold: number | null; bid: number | null; ask: number | null; crowd: number | null; wide: boolean; t6: string | null; t6AfterGameDay: boolean; rungs: number; frozenOn: string | null; result: string | null };

export type PropsGateView = {
  /** When a model and its mixing weight b were frozen, or null while they are not. */
  frozen: { frozenAt: string | null; b: number | null } | null;
  counts: { units: number; priced: number; wide: number; yes: number; no: number; unsettled: number; t6AfterGameDay: number; eventsDone: number };
  byPhase: Array<{ phase: string; units: number }>;
  byWeekStat: Array<{ season: number | null; week: number | null; stat: string; units: number; wide: number }>;
  /** The newest frozen units, newest game first. */
  units: PropsGateUnit[];
};

/** The frozen props-gate quotes for the page. Reads this site's own store only; asks no outside source and writes nothing. */
export async function loadPropsGateView(sql: Sql, limit = 60): Promise<PropsGateView> {
  const cap = Math.max(1, Math.min(200, Math.round(limit)));
  const [frozenRow] = await sql<{ value: unknown }>`select value from kv where key = 'props-gate-frozen'`;
  const fz = frozenRow ? group(frozenRow.value) : null;
  const [c] = await sql<{ units: number; priced: number; wide: number; yes: number; no: number; unsettled: number; late: number }>`
    select count(*)::int as units, count(*) filter (where quoted is not null)::int as priced, count(*) filter (where detail->>'wide' = 'true')::int as wide,
      count(*) filter (where hit = true)::int as yes, count(*) filter (where hit = false)::int as no, count(*) filter (where hit is null)::int as unsettled,
      count(*) filter (where detail->>'t6AfterGameDay' = 'true')::int as late
    from estimates where kind = 'props-gate'`;
  const [e] = await sql<{ n: number }>`select count(*)::int as n from estimates where kind = 'props-gate-event' and slot = 'done'`;
  const phases = await sql<{ phase: string | null; units: number }>`select detail->>'phase' as phase, count(*)::int as units from estimates where kind = 'props-gate' group by 1 order by 1`;
  const weeks = await sql<{ season: string | null; week: string | null; stat: string | null; units: number; wide: number }>`
    select detail->>'season' as season, detail->>'week' as week, detail->>'stat' as stat, count(*)::int as units, count(*) filter (where detail->>'wide' = 'true')::int as wide
    from estimates where kind = 'props-gate' group by 1, 2, 3 order by 1, 2, 3 limit 200`;
  const rows = await sql<{ subject: string; quoted: number | null; detail: unknown; outcome: unknown }>`select subject, quoted, detail, outcome from estimates where kind = 'props-gate' order by due_at desc, subject limit ${cap}`;
  const units: PropsGateUnit[] = rows.map((r) => {
    const d = group(r.detail);
    const o = group(r.outcome);
    return {
      subject: String(r.subject), player: word(d.player), stat: word(d.stat), game: word(d.game), season: figure(d.season), week: figure(d.week), phase: word(d.phase), kickoffDay: word(d.kickoffDay), ticker: word(d.ticker),
      threshold: figure(d.threshold), bid: figure(d.bid), ask: figure(d.ask), crowd: figure(d.crowd) ?? figure(r.quoted), wide: d.wide === true, t6: word(d.t6), t6AfterGameDay: d.t6AfterGameDay === true,
      rungs: Array.isArray(d.ladder) ? d.ladder.length : 0, frozenOn: word(d.frozenOn), result: word(o.result),
    };
  });
  return {
    frozen: fz ? { frozenAt: word(fz.frozenAt), b: figure(fz.b) } : null,
    counts: { units: Number(c?.units ?? 0), priced: Number(c?.priced ?? 0), wide: Number(c?.wide ?? 0), yes: Number(c?.yes ?? 0), no: Number(c?.no ?? 0), unsettled: Number(c?.unsettled ?? 0), t6AfterGameDay: Number(c?.late ?? 0), eventsDone: Number(e?.n ?? 0) },
    byPhase: phases.map((p) => ({ phase: p.phase ?? "–", units: Number(p.units) })),
    byWeekStat: weeks.map((w) => ({ season: figure(w.season), week: figure(w.week), stat: w.stat ?? "–", units: Number(w.units), wide: Number(w.wide) })),
    units,
  };
}
