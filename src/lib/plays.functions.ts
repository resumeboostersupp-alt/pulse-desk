import { createServerFn } from "@tanstack/react-start";
import { plainUnavailable } from "./plain-unavailable.ts";

export type PlayPick = { symbol: string; name: string; sector: string; cap: number; score: number; rank?: number; up12?: boolean | null; month1?: number | null; /** Also in the top tenth over six months. */ six?: boolean; /** Month-ends running on the lead list, this one included. Capped at 13. */ months?: number };
export type PlayLists = {
  /** The month-end the rankings were read at. */
  asOf: string;
  stocks: number;
  lists: Record<string, PlayPick[]>;
  /** On last month's lead list and not on this one. */
  left?: PlayPick[];
};
export type FactorRecord = { months: number; beat: number; top: number | null; all: number | null; pending: number };
export type PlaysResult = { plays: PlayLists | null; updatedAt: string | null; record: FactorRecord | null; unavailable: string | null };

/**
 * The plays lists and their record from a stored copy kept ten minutes (latency round 2026-12-07; about 0.9 s inline,
 * a whole-table count of the record). The lists change once a month; updatedAt is the lists' own stored time.
 */
export const playsAnswer = {
  name: "plays",
  refreshMs: 10 * 60 * 1000,
  compute: () => readPlays(),
  keep: (r: PlaysResult) => r.unavailable == null,
};

export const loadPlays = createServerFn({ method: "GET" }).handler(async (): Promise<PlaysResult> => {
  const { storedAnswer } = await import("@/lib/stored-answer.server");
  return storedAnswer(playsAnswer).catch((error) => ({ plays: null, updatedAt: null, record: null, unavailable: plainUnavailable(error, "The database did not answer.", "plays.functions.ts") }));
});

async function readPlays(): Promise<PlaysResult> {
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const rows = await sql<{ value: PlayLists | string; at: string }>`select value, to_char(at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at from kv where key = 'plays'`;
    const graded = await sql<{ months: number; beat: number; top: number | null; all: number | null; pending: number }>`
      select count(*) filter (where hit is not null) as months,
        count(*) filter (where hit) as beat,
        avg((outcome->>'top')::float8) filter (where hit is not null) as top,
        avg((outcome->>'all')::float8) filter (where hit is not null) as all,
        count(*) filter (where graded_at is null) as pending
      from estimates where kind = 'factor'`;
    const value = rows[0]?.value;
    return { plays: value ? (typeof value === "string" ? (JSON.parse(value) as PlayLists) : value) : null, updatedAt: rows[0]?.at ?? null, record: graded[0] ?? null, unavailable: null };
  } catch (error) {
    return { plays: null, updatedAt: null, record: null, unavailable: plainUnavailable(error, "The database did not answer.", "plays.functions.ts") };
  }
}
