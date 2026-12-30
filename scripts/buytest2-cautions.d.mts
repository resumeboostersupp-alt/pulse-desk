import type { World } from "../src/lib/buytest/bench.ts";
export type Twice = { t: number; start: number; cost: number; wayOut: number; all: number };
export const CANNOT: Record<string, string>;
export function twice(w: World, name: string, t: number, x: { hold: number; from?: number; seen?: "open"; best?: boolean; short?: boolean; cost: (price: number) => number }): Twice | null;
export function tell(rows: readonly Twice[]): { trades: number; days: number; points: number };
