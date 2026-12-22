// pipeline12 (brief item 1): put back the previous close a named prev-close repair replaced. Pure; the store side is
// prev-undo.server.ts. The repair (pipeline9/prev-repair.server.ts) keeps what it replaced in kv "prev-repair-log" from
// pipeline12 on. The two applies made before that kept nothing in the store, so their replaced values are taken from
// the applies' own answers (the `fixes` each printed), listed below by the time of the answer.
export const LOG_KEY = "prev-repair-log";
/** Entries kept in the log (newest last). */
export const LOG_KEEP = 5000;

export type RepairEntry = {
  symbol: string;
  day: string;
  /** The previous close the repair replaced, and the older session it was the close of. */
  was: number;
  wasOf: string | null;
  /** The note the row held before (null when the repair did not record it). */
  wasNote: string | null;
  now: number;
  nowOf: string;
  store: string;
  at: string;
  /** Where this entry was read: "log" (kept by the repair) or "answer <time>" (an apply's printed answer). */
  from: string;
};

type Seed = [symbol: string, day: string, was: number, now: number, wasOf: string, store: string, nowOf: string, at: string];
/** universe_names rows changed by the applies of 2026-12-21T13:03Z (29) and 2026-12-22T13:30Z (3), as each printed. */
const SEED: readonly Seed[] = [
  ["ADBT", "2026-12-18", 0.1, 0.0981, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["AFFU", "2026-12-18", 0.003, 0.0031, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["APGOF", "2026-12-18", 1, 1.0001, "2026-12-15", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["BEOB", "2026-12-18", 68, 66, "2026-12-15", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["BYDIF", "2026-12-18", 2.3, 2.31, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["CARR", "2026-12-18", 49.09, 49.14, "2026-12-16", "closes_daily", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["CATL", "2026-12-18", 9.85, 9.845, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["CUBE", "2026-12-18", 43.2, 43.23, "2026-12-16", "closes_daily", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["FTHM", "2026-12-18", 0.012, 0.011, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["FUUFF", "2026-12-18", 0.045, 0.0451, "2026-12-14", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["GLXZ", "2026-12-18", 1.87, 1.86, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["HDGHF", "2026-12-18", 0.001, 0.0011, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["HL", "2026-12-18", 11.36, 11.53, "2026-12-16", "closes_daily", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["HNNMY", "2026-12-18", 3.14, 3.17, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["HNOI", "2026-12-18", 0.0042, 0.00424, "2026-12-14", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["KEYY", "2026-12-18", 9.99, 10, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["LTGR", "2026-12-18", 10.06, 10.055, "2026-12-15", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["MITI", "2026-12-18", 0.002, 0.00184, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["MONI", "2026-12-18", 0.009, 0.0095, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["MTAK", "2026-12-18", 9.94, 9.935, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["MVES", "2026-12-18", 0.001, 0.0014, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["NSTR", "2026-12-18", 1.05, 1.17, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["NWL", "2026-12-18", 5.17, 5.21, "2026-12-16", "closes_daily", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["PMETF", "2026-12-18", 1.49, 1.5, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["SMOFF", "2026-12-18", 0.102, 0.1023, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["SOUTF", "2026-12-18", 0.041, 0.0409, "2026-12-11", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["TIPS", "2026-12-18", 0.0009, 0.0008, "2026-12-16", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["TK", "2026-12-18", 12.55, 12.96, "2026-12-16", "closes_daily", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["XCRT", "2026-12-18", 0.017, 0.0166, "2026-12-09", "universe_bars", "2026-12-17", "2026-12-21T13:03:07.467Z"],
  ["EAI", "2026-12-21", 18.07, 18.065, "2026-12-14", "closes_daily", "2026-12-18", "2026-12-22T13:30:53.757Z"],
  ["MECPF", "2026-12-18", 0.007, 0.154, "2026-12-09", "universe_bars", "2026-12-17", "2026-12-22T13:30:53.757Z"],
  ["SRPT", "2026-12-21", 13.8, 13.795, "2026-12-10", "closes_daily", "2026-12-18", "2026-12-22T13:30:53.757Z"],
];

export const SEEDED: readonly RepairEntry[] = SEED.map(([symbol, day, was, now, wasOf, store, nowOf, at]) => ({ symbol, day, was, wasOf, wasNote: null, now, nowOf, store, at, from: `answer ${at}` }));

export type UndoRow = { symbol: string; day: string | null; price: number | null; prev: number | null; note: string | null };
export type UndoPut = { symbol: string; day: string; from: number; to: number; note: string | null; entry: RepairEntry; line: string };
export type UndoSkip = { symbol: string; why: string };

const same = (a: number | null, b: number): boolean => a != null && b > 0 && Math.abs(a / b - 1) <= 1e-9;
const x = (a: number, b: number): string => { const r = Math.max(a / b, b / a); return `${r >= 10 ? Math.round(r) : Math.round(r * 10) / 10}x`; };

/**
 * For each asked stock, the newest repair of its row that still stands: same session, and the row's previous close is
 * still the value the repair wrote. Anything else is skipped with its reason (a lap rewrote it, or no repair is known).
 */
export type Undone = { symbol: string; day: string; from: number; to: number; at: string; repairAt: string };

export function planUndo(asked: readonly string[], entries: readonly RepairEntry[], rows: ReadonlyMap<string, UndoRow>, undone: readonly Undone[] = []): { put: UndoPut[]; skipped: UndoSkip[] } {
  const put: UndoPut[] = [];
  const skipped: UndoSkip[] = [];
  for (const symbol of asked) {
    const mine = entries.filter((e) => e.symbol === symbol).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    const row = rows.get(symbol);
    if (!mine.length) { skipped.push({ symbol, why: "no prev-close repair of this stock is known (neither the log nor the two earlier applies' answers)" }); continue; }
    if (!row) { skipped.push({ symbol, why: "not in universe_names" }); continue; }
    const e = mine.find((m) => m.day === row.day && same(row.prev, m.now));
    if (!e) {
      const u = undone.find((d) => d.symbol === symbol && d.day === row.day && same(row.prev, d.to));
      if (u) { skipped.push({ symbol, why: `already put back at ${u.at}: ${u.from} -> ${u.to}` }); continue; }
      const m = mine[0];
      skipped.push({ symbol, why: `the repair of ${m.at} set ${m.now} on ${m.day}; the row now holds ${row.prev ?? "no previous close"} on ${row.day ?? "no day"}, so a later read rewrote it and nothing is put back` });
      continue;
    }
    const why = row.price != null && row.price > 0 ? `; ${e.store} ${e.nowOf} ${e.now} is ${x(e.now, row.price)} the row's close ${row.price}, ${e.wasOf ?? "the replaced value"} ${e.was} is ${x(e.was, row.price)}` : "";
    put.push({ symbol, day: e.day, from: e.now, to: e.was, note: e.wasNote, entry: e, line: `${symbol} ${e.now} -> ${e.was} (${e.day}; replaced by the repair of ${e.at}, read from ${e.from}${why})` });
  }
  return { put, skipped };
}
