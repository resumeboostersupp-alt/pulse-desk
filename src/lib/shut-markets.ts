// Markets an exchange has said are not trading (kpm2-b, 2026-12-30). The most-traded re-read asks both exchanges about
// 200 markets each half hour; on 2026-12-30 at 06:33 UTC 75 of Kalshi's 200 answered "not trading" and the answer was
// only counted, so a game that was over kept its last price at the top of the board until the list came round to it,
// hours later. The answers are kept now, with the exchange's own reason, and such a market leaves every list a visitor
// sees. It comes back by itself: any later read that finds it trading (the list, which holds only trading markets, or a
// re-read) is newer than the answer, and the answer no longer counts. SHOWN lists only: the recorders behind registered
// tests read the stored rows and displayBoard, which this file does not touch. Pure.

/** "waiting": closed, its result not final yet. "ended": closed on Polymarket, which does not say more in this answer. */
export type ShutWhy = "paused" | "waiting" | "settled" | "not open yet" | "ended" | "not trading";
export type ShutEntry = { at: string; why: ShutWhy };
/** By "venue|id". */
export type ShutStore = Record<string, ShutEntry>;

export const SHUT_KEY = "bets-not-trading";
/** An answer older than this is dropped: a stored market not read for two days is taken off the list by then. */
export const SHUT_KEEP_HOURS = 72;

const KALSHI: Record<string, ShutWhy> = { inactive: "paused", paused: "paused", initialized: "not open yet", unopened: "not open yet", closed: "waiting", determined: "waiting", disputed: "waiting", amended: "waiting", finalized: "settled", settled: "settled" };
const WHYS: ReadonlySet<string> = new Set<ShutWhy>(["paused", "waiting", "settled", "not open yet", "ended", "not trading"]);

/** Why a market that is not trading is not, in the exchange's own terms; a word it has not used before is not guessed at. */
export function whyShut(venue: string, m: Record<string, unknown>): ShutWhy {
  if (venue === "kalshi") return KALSHI[String(m.status ?? "")] ?? "not trading";
  return m.closed === true ? "ended" : m.active === false ? "not open yet" : "not trading";
}

const VENUE: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
export function shutWords(venue: string, why: ShutWhy): string {
  const v = VENUE[venue] ?? "the exchange";
  switch (why) {
    case "paused":
      return `paused on ${v}`;
    case "waiting":
      return "closed, waiting for its result";
    case "settled":
      return `settled on ${v}`;
    case "ended":
      return `closed on ${v}`;
    case "not open yet":
      return `not open yet on ${v}`;
    default:
      return `not trading on ${v}`;
  }
}

export function asShutStore(v: unknown): ShutStore {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: ShutStore = {};
  for (const [k, e] of Object.entries(v as Record<string, { at?: unknown; why?: unknown } | null>)) if (e && typeof e.at === "string" && Number.isFinite(Date.parse(e.at)) && WHYS.has(String(e.why))) out[k] = { at: e.at, why: e.why as ShutWhy };
  return out;
}

/** The store after one round of answers: a market that answered with a quote is trading again and leaves it. */
export function nextShut(prev: ShutStore, shut: Readonly<Record<string, ShutWhy>>, trading: Iterable<string>, now: number): ShutStore {
  const out: ShutStore = {};
  for (const [k, e] of Object.entries(prev)) if (now - Date.parse(e.at) < SHUT_KEEP_HOURS * 3600_000) out[k] = e;
  for (const k of trading) delete out[k];
  for (const [k, why] of Object.entries(shut)) out[k] = { at: new Date(now).toISOString(), why };
  return out;
}

/** The answer that still holds for a stored row, or null: a row read after the answer was trading at that later moment. */
export function shutNow(store: ShutStore, r: { venue: string; id: string; seenAt?: string | null }): ShutEntry | null {
  const e = store[`${r.venue}|${r.id}`];
  if (!e) return null;
  const seen = r.seenAt ? Date.parse(r.seenAt) : NaN;
  return Number.isFinite(seen) && seen > Date.parse(e.at) ? null : e;
}

/** Rows parted into the ones trading as far as anyone knows and the ones their exchange said are not. */
export function partShut<T extends { venue: string; id: string; seenAt?: string | null }>(rows: readonly T[], store: ShutStore): { open: T[]; shut: Array<{ r: T; e: ShutEntry }> } {
  const open: T[] = [];
  const shut: Array<{ r: T; e: ShutEntry }> = [];
  for (const r of rows) {
    const e = shutNow(store, r);
    if (e) shut.push({ r, e });
    else open.push(r);
  }
  return { open, shut };
}

/** How many of each reason, in words: "12 paused, 40 waiting for a result, 23 settled". */
export function shutCounts(list: ReadonlyArray<{ why: ShutWhy }>): string {
  const names: Array<[ShutWhy, string]> = [["waiting", "waiting for a result"], ["settled", "settled"], ["ended", "closed"], ["paused", "paused"], ["not open yet", "not open yet"], ["not trading", "not trading"]];
  return names.map(([w, s]) => [list.filter((x) => x.why === w).length, s] as const).filter(([n]) => n > 0).map(([n, s]) => `${n} ${s}`).join(", ");
}

type SetLeg = { event: string; label?: string };
/** Whether a kept lock-in set holds a leg whose exchange has said, since the set was checked, that it is not trading. A kept set carries its legs' names, not their ids. */
export function lockShut(l: { legs: readonly SetLeg[]; labels?: string[]; checkedAt: string }, shut: ReadonlyArray<{ event: string; outcome: string; saidAt: string }>): boolean {
  const checked = Date.parse(l.checkedAt);
  return l.legs.some((g, i) => {
    const label = (l.labels?.[i] ?? g.label ?? "").trim();
    return shut.some((s) => s.event === g.event && (!label || label === s.outcome || label === s.event) && !(Date.parse(s.saidAt) < checked));
  });
}

type PickLeg = { venue: string; id: string; quoteAt?: string | null };
/** The kept picture of "What to buy and bet on" with the bets a visitor cannot make now taken out; the picture itself, and the daily records written from it, are not changed. */
export function openPicks<V extends { bets: { candidates: number; rows: Array<{ venue: string; id: string; band: string; quoteAt: string | null }> }; best?: { rows: Array<{ key: string; leg: PickLeg; second: PickLeg | null; other: PickLeg | null }> } }>(view: V, store: ShutStore): V & { best?: V["best"] & { notTrading?: string[] } } {
  const off = (l: PickLeg | null) => (l && l.id ? shutNow(store, { venue: l.venue, id: l.id, seenAt: l.quoteAt }) : null);
  const rows = view.bets.rows.filter((r) => !off(r));
  const gone = view.bets.rows.filter((r) => r.band === "A" && off(r)).length;
  const notTrading = (view.best?.rows ?? []).filter((r) => off(r.leg) || off(r.second) || off(r.other)).map((r) => r.key);
  return { ...view, bets: { ...view.bets, rows, candidates: Math.max(0, view.bets.candidates - gone) }, ...(view.best ? { best: { ...view.best, notTrading } } : {}) };
}
