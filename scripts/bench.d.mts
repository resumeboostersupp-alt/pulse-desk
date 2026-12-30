import type { Strategy, Whole, World } from "../src/lib/buytest/bench.ts";
export function run(world: World, make: (w: World) => Strategy, every?: number): Partial<Omit<Whole, "refused">> & { refused: string | Record<string, number>; at?: unknown; from?: string; to?: string };
