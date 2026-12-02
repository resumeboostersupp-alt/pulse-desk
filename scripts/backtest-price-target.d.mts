export function run(file: Record<string, Array<[string, number]>>, opts?: { dropLast?: boolean }): { verdict: "PASS" | "FAIL"; live: { zq: number[][] } } & Record<string, unknown>;
